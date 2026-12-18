import { describe, expect, it } from "vitest";
import { extractUn, extractWorldBank } from "../api/observation";
import { zipSync } from "fflate";
import { canonical, percent, sources } from "./sources";
import { decodePublishedCode, usableGrant, walletError } from "./chain";
import type { Grant, Route } from "./chain";

describe("publisher evidence", () => {
  it("normalizes percentages the same way as the contract", () => {
    expect(percent("099.400")).toBe("99.4");
    expect(percent("100.0")).toBe("100");
    for (const invalid of ["100.01", "-7", "23%", "4e1"]) expect(() => percent(invalid)).toThrow();
    expect(canonical({ y: 1, a: "value" })).toBe('{"a":"value","y":1}');
  });

  it("requires the correct WDI country, series, and year", () => {
    const table = '"Country Name","Country Code","Indicator Name","Indicator Code","2022",\n' +
      '"Bangladesh","BGD","Electricity access","EG.ELC.ACCS.ZS","99.4",';
    const archive = zipSync({ "API_EG.ELC.ACCS.ZS_DS2.csv": new TextEncoder().encode(table) });
    expect(extractWorldBank(archive)).toBe("99.4");
    expect(() => extractWorldBank(zipSync({ "wrong.csv": new TextEncoder().encode(table) }))).toThrow();
  });

  it("distinguishes empty evidence from wrong series lineage or ambiguous results", () => {
    const source = sources["un-electricity"];
    const row = {
      series: source.series, indicator: [source.indicator], geoAreaCode: "50",
      geoAreaName: "Bangladesh", timePeriodStart: 2022, source: "World Bank",
      seriesDescription: "Access to electricity", value: "99.4",
      attributes: { Nature: "C", Units: "PERCENT" },
      dimensions: { Location: "ALLAREA", "Reporting Type": "G" },
    };
    expect(extractUn("un-electricity", { data: [row], totalPages: 1, totalElements: 1 })?.value).toBe("99.4");
    expect(extractUn("un-coverage", { data: [], totalPages: 0, totalElements: 0 })).toBeNull();
    expect(() => extractUn("un-electricity", { data: [row, row], totalPages: 1, totalElements: 2 })).toThrow();
    expect(() => extractUn("un-cooking", { data: [row], totalPages: 1, totalElements: 1 })).toThrow();
  });
});

describe("wallet and finalized-state guards", () => {
  const route: Route = {
    version: 0, source: "world-bank", decision_id: "", evidence_digest: "",
    policy_digest: "c", time: 100, kind: "GENESIS",
  };
  const grant: Grant = {
    id: "d", source: "un-electricity", evidence_digest: "e", expected_version: 0,
    policy_digest: "c", expiry: 200, consumed: false,
  };

  it("rejects duplicate, stale, expired, policy-mismatched, and absent grants", () => {
    expect(usableGrant(grant, route, 100)).toBe(true);
    expect(usableGrant({ ...grant, consumed: true }, route, 100)).toBe(false);
    expect(usableGrant(grant, { ...route, version: 1 }, 100)).toBe(false);
    expect(usableGrant(grant, route, 200)).toBe(false);
    expect(usableGrant({ ...grant, policy_digest: "x" }, route, 100)).toBe(false);
    expect(usableGrant(null, route, 100)).toBe(false);
  });

  it("decodes finalized source bytes from the live RPC base64 or documented hex form", () => {
    expect([...decodePublishedCode("IyB2")]).toEqual([35, 32, 118]);
    expect([...decodePublishedCode("0x232076")]).toEqual([35, 32, 118]);
    expect(() => decodePublishedCode("")).toThrow();
  });

  it("explains wallet cancellation, insufficient balance, and stale quotes", () => {
    expect(walletError({ code: 4001 })).toMatch(/cancelled/);
    expect(walletError(new Error("insufficient balance"))).toMatch(/insufficient test GEN/);
    expect(walletError(new Error("quote expired"))).toMatch(/refreshing/);
  });
});
