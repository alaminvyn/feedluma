import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import { abi, decodeInputData } from "genlayer-js";
import type { CalldataEncodable } from "genlayer-js/types";
import { canonical, policy } from "../../src/sources";

const adjudicator = "0x0000000000000000000000000000000000000101";
const registry = "0x0000000000000000000000000000000000000102";
const controller = "0x0000000000000000000000000000000000000103";
const digest = createHash("sha256").update(canonical(policy)).digest("hex");
const decisionId = "1".repeat(64);
const evidenceDigest = "2".repeat(64);
const time = 1797508800;

test("configured app changes the data route only on finalized registry readback", async ({ page }) => {
  let activationFinal = false;
  let dataDrift = false;
  let sawFinalRead = false;
  const decision = {
    id: decisionId, source: "un-electricity", evidence_digest: evidenceDigest, verdict: "COMPATIBLE",
    expected_version: 0, evidence: { value: "99.4" }, policy_digest: digest, time,
    findings: {}, code: "POLICY_MATCH",
  };
  const base = { version: 0, source: "world-bank", kind: "GENESIS", time, decision_id: "",
    evidence_digest: "", policy_digest: digest };
  const switched = { version: 1, source: "un-electricity", kind: "ACTIVATION", time,
    evidence_digest: evidenceDigest, decision_id: decisionId, policy_digest: digest };
  await page.route("https://rpc.clarke.genlayer.com/**", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*",
        "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" } });
      return;
    }
    const { id, method: rpc, params } = route.request().postDataJSON();
    if (rpc === "gen_getContractCode") {
      await route.fulfill({ json: { jsonrpc: "2.0", id, result: "0x00" },
        headers: { "access-control-allow-origin": "*" } });
      return;
    }
    expect(rpc).toBe("gen_call");
    const input = params[0] as { status: string; transaction_hash_variant: string; to: `0x${string}`; data: `0x${string}` };
    const finalView = input.status === "finalized" && input.transaction_hash_variant === "latest-final";
    sawFinalRead ||= finalView;
    const call = decodeInputData(input.data, input.to);
    const data = call && "callData" in call ? call.callData as Map<string, CalldataEncodable> : new Map();
    const method = data.get("method") ?? data.get("");
    const active = activationFinal || !finalView ? switched : base;
    const known: Record<string, unknown> = {
      identity: { controller, agent: controller, registry, adjudicator, policy_digest: digest },
      active_route: active, recent_routes: active.version ? [switched, base] : [base],
      recent_decisions: [decision], decision, grant: { ...decision, consumed: true },
    };
    const encoded = abi.calldata.encode(JSON.stringify(known[String(method)]));
    await route.fulfill({ json: { jsonrpc: "2.0", id, result: { status: { code: 0 },
      data: Buffer.from(encoded).toString("hex") } }, headers: { "access-control-allow-origin": "*" } });
  });
  await page.route("**/api/observation?*", route => {
    const source = new URL(route.request().url()).searchParams.get("source");
    return route.fulfill({ json: { source, status: "live", value: dataDrift ? "99.1" : "99.4",
      digest: dataDrift ? "3".repeat(64) : evidenceDigest } });
  });
  await page.goto("/");
  const output = page.getByLabel("Application observation");
  await expect(output).toContainText("Live data · finalized route", { timeout: 12_000 });
  expect(sawFinalRead).toBe(true);
  await expect(output).toContainText("World Bank WDI");
  await expect(output).toContainText("Route v0");
  await expect(page.locator("#history")).toContainText("Registry genesis");

  activationFinal = true;
  await page.reload();
  await expect(output).toContainText("Live data · finalized route", { timeout: 12_000 });
  await expect(output).toContainText("UN SDG Global Database");
  await expect(output).toContainText("Route v1");
  await expect(page.locator("#history")).toContainText("Finalized activation");

  dataDrift = true;
  await page.reload();
  await expect(output).toContainText("Saved approved value", { timeout: 12_000 });
  await expect(output).toContainText("99.4");
  await expect(output).not.toContainText("99.1");
  await expect(page.getByText("Wallet signing opens when a measured Clarke fee profile is available.")).toBeVisible();
});

test("wallet cancellation leaves the reviewer in control without sending a transaction", async ({ page }) => {
  await page.route("https://rpc.clarke.genlayer.com/**", route => route.abort());
  await page.addInitScript(() => {
    const methods: string[] = [];
    Object.assign(window, {
      walletMethods: methods,
      ethereum: {
        request: async ({ method }: { method: string }) => {
          methods.push(method);
          if (method === "eth_chainId") return "0x107d";
          if (method === "eth_requestAccounts") throw Object.assign(new Error("Rejected"), { code: 4001 });
          throw new Error("Unexpected wallet request");
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByText("Wallet request cancelled.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeEnabled();
  expect(await page.evaluate(() => (window as Window & { walletMethods?: string[] }).walletMethods))
    .toEqual(["eth_chainId", "eth_chainId", "eth_requestAccounts"]);
});
