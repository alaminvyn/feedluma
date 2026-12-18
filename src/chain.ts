import release from "./deployment.json";
import { commissioningActivation } from "./commissioning";
import type { CalldataEncodable, TransactionHash } from "genlayer-js/types";
import type { Eip1193Provider, FeeSuggestions } from "@genlayer/transaction-kit";
import { canonical, isSource, policy } from "./sources";
import type { Candidate, Check, Observation, SourceId } from "./sources";

export type Hex = `0x${string}`;
export const isAddress = (value: unknown): value is Hex =>
  typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value);
export const isHash = (value: unknown): value is Hex =>
  typeof value === "string" && /^0x[0-9a-f]{64}$/i.test(value);
export const sameAddress = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

const zero = "0x0000000000000000000000000000000000000000";
const scan = "https://scan.testnet-chain.genlayer.com";
const adjudicator = import.meta.env.VITE_FEEDLUMA_ADJUDICATOR ?? release.adjudicator.address;
const registry = import.meta.env.VITE_FEEDLUMA_REGISTRY ?? release.registry.address;
const adjudicatorDeploy = import.meta.env.VITE_FEEDLUMA_ADJUDICATOR_DEPLOY_TX ?? (deploymentMatchesRelease() ? release.adjudicator.evm : undefined);
const registryDeploy = import.meta.env.VITE_FEEDLUMA_REGISTRY_DEPLOY_TX ?? (deploymentMatchesRelease() ? release.registry.evm : undefined);
function deploymentMatchesRelease() { return adjudicator === release.adjudicator.address && registry === release.registry.address; }
export const deployment = isAddress(adjudicator) && isAddress(registry) ? { adjudicator, registry } : null;

export const verificationLinks = [
  ...(deploymentMatchesRelease() ? [
    { label: "Clarke compatibility proposal", href: txExplorer(release.electricityRetry.evm as Hex) },
    { label: "Clarke activation", href: txExplorer(release.activation.evm as Hex) },
    { label: "Clarke finalization and fees", href: txExplorer(release.settlement.evm as Hex) },
    { label: "Historical and simulated evidence", href: "/verification/reviewer.html" },
  ] : []),
  { label: "Clarke chain explorer", href: scan },
  ...(deployment ? [
    { label: "Adjudicator contract", href: `${scan}/address/${deployment.adjudicator}` },
    { label: "Activation Registry", href: `${scan}/address/${deployment.registry}` },
  ] : []),
  ...(isHash(adjudicatorDeploy) ? [{ label: "Adjudicator deployment", href: txExplorer(adjudicatorDeploy) }] : []),
  ...(isHash(registryDeploy) ? [{ label: "Registry deployment", href: txExplorer(registryDeploy) }] : []),
];

export type Route = {
  version: number; source: SourceId; decision_id: string; evidence_digest: string;
  policy_digest: string; time: number; kind: "GENESIS" | "ACTIVATION";
};
export type Decision = {
  id: string; source: Candidate; policy_digest: string; evidence_digest: string; expected_version: number;
  verdict: "COMPATIBLE" | "INCOMPATIBLE" | "INCONCLUSIVE";
  findings: Record<Check, "MATCH" | "MISMATCH" | "UNKNOWN">;
  code: string; time: number; proposer: Hex; evidence: Observation | null;
};
export type Grant = {
  id: string; source: SourceId; evidence_digest: string; expected_version: number;
  policy_digest: string; expiry: number; consumed: boolean;
};
export type FinalizedState = {
  active: Route; activeDecision: Decision | null; activeGrant: Grant | null; decisions: Decision[]; routes: Route[];
  controller: Hex; agent: Hex; grants: Record<string, Grant | null>;
};
type Identity = { policy_digest: string; controller: Hex; adjudicator: Hex; registry: Hex; agent: Hex };

export function txExplorer(hash: Hex): string {
  return `${scan}/tx/${hash}`;
}

// Clarke limits concurrent GenVM calls. Keep a single queue per browser tab
// so a finalized snapshot and its grant checks do not overwhelm the endpoint.
let finalizedReadQueue: Promise<void> = Promise.resolve();
let nextFinalizedReadAt = 0;

function readFinal<T>(address: Hex, method: string, args: CalldataEncodable[] = []): Promise<T> {
  const queued = finalizedReadQueue.then(async () => {
    const delay = nextFinalizedReadAt - Date.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    nextFinalizedReadAt = Date.now() + 675;
    return callFinalized<T>(address, method, args);
  });
  finalizedReadQueue = queued.then(() => undefined, () => undefined);
  return queued;
}

async function callFinalized<T>(address: Hex, method: string, args: CalldataEncodable[]): Promise<T> {
  const { abi, client } = await import("./clarke");
  const call = abi.calldata.encode(abi.calldata.makeCalldataObject(method, args, undefined));
  const result = await client.request({
    method: "gen_call",
    params: [{
      type: "read", from: zero, to: address, data: abi.transactions.serialize([call, false]),
      status: "finalized", transaction_hash_variant: "latest-final",
    }],
  }) as { status?: { code: number }; data?: string } | string;
  const hex = typeof result === "string" ? result : result?.status?.code === 0 ? result.data : undefined;
  if (!hex || !/^(?:0x)?(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("Finalized read failed");
  const bytes = Uint8Array.from(hex.replace(/^0x/, "").match(/../g)!, (byte) => parseInt(byte, 16));
  const decoded = abi.calldata.decode(bytes);
  if (typeof decoded !== "string") throw new Error("Unrecognized contract response");
  return JSON.parse(decoded) as T;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const policyHash = () => sha256(new TextEncoder().encode(canonical(policy)));

async function deployedCodeHash(address: Hex): Promise<string> {
  const { client } = await import("./clarke");
  const code: unknown = await client.transport.request({
    method: "gen_getContractCode",
    params: [{ address, status: "finalized" }],
  });
  return sha256(decodePublishedCode(code));
}

export function decodePublishedCode(code: unknown): Uint8Array<ArrayBuffer> {
  if (typeof code !== "string" || !code || code.length > 500_000) {
    throw new Error("Finalized contract code unavailable");
  }
  if (/^0x(?:[0-9a-f]{2})+$/i.test(code)) {
    return Uint8Array.from(code.slice(2).match(/../g)!, (byte) => parseInt(byte, 16));
  }
  return Uint8Array.from(atob(code), (byte) => byte.charCodeAt(0));
}

export async function readState(): Promise<FinalizedState> {
  if (!deployment) throw new Error("No deployment set");
  const { adjudicator, registry } = deployment;
  const [a, r, active, decisions, routes, digest] = await Promise.all([
    readFinal<Identity>(adjudicator, "identity"),
    readFinal<Identity>(registry, "identity"),
    readFinal<Route>(registry, "active_route"),
    readFinal<Decision[]>(adjudicator, "recent_decisions", [0]),
    readFinal<Route[]>(registry, "recent_routes", [0]),
    policyHash(),
  ]);
  if (a.policy_digest !== digest || r.policy_digest !== digest || active.policy_digest !== digest ||
    !sameAddress(r.adjudicator, adjudicator) || !sameAddress(a.registry, registry) ||
    !isAddress(r.controller) || !sameAddress(r.controller, a.controller) || !isSource(active.source) ||
    routes[0]?.version !== active.version || routes[0]?.source !== active.source ||
    (active.version === 0 ? active.source !== "world-bank" || active.kind !== "GENESIS" :
      active.source !== "un-electricity" || active.kind !== "ACTIVATION")) {
    throw new Error("Finalized deployment identity or route changed during read");
  }

  const qualified = decisions.filter((decision) => decision.verdict === "COMPATIBLE" &&
    decision.policy_digest === digest && decision.expected_version === active.version).slice(0, 6);
  const [grants, activeDecision, activeGrant] = await Promise.all([
    Promise.all(qualified.map(async ({ id }) => [id, await readFinal<Grant | null>(registry, "grant", [id])] as const)),
    active.version > 0 ? readFinal<Decision | null>(adjudicator, "decision", [active.decision_id]) : null,
    active.version > 0 ? readFinal<Grant | null>(registry, "grant", [active.decision_id]) : null,
  ]);
  if (active.version > 0 && (!activeDecision || activeDecision.verdict !== "COMPATIBLE" ||
    activeDecision.source !== active.source || activeDecision.evidence_digest !== active.evidence_digest ||
    !activeGrant?.consumed || activeGrant.id !== active.decision_id || activeGrant.source !== active.source ||
    activeGrant.policy_digest !== digest || activeGrant.evidence_digest !== active.evidence_digest ||
    activeGrant.expected_version !== active.version - 1)) {
    throw new Error("No matching finalized compatibility evidence for the active route");
  }
  return { active, activeDecision, activeGrant, decisions, routes, controller: r.controller, agent: a.agent,
    grants: Object.fromEntries(grants) };
}

export async function loadProfile(): Promise<FeeSuggestions | null> {
  if (!deployment) return null;
  try {
    const response = await fetch("/verification/fee-profile.json", { cache: "no-store" });
    const profile = await response.json() as FeeSuggestions & {
      source_hashes?: { adjudicator?: string; registry?: string };
      receipts?: Record<string, Hex[]>;
    };
    if (!profile || Number(profile.chainId) !== 4221 || !profile.measuredAt ||
      BigInt(profile.methods?.propose?.totalMessageFees ?? 0) <= 0n ||
      BigInt(profile.methods?.activate?.executionBudgetPerRound ?? 0) <= 0n ||
      !["bind_registry", "propose", "receive_grant", "activate"].every(
        (method) => profile.receipts?.[method]?.length && profile.receipts[method].every(isHash)
      )) return null;

    const [adjudicatorCode, registryCode] = await Promise.all([
      deployedCodeHash(deployment.adjudicator), deployedCodeHash(deployment.registry),
    ]);
    if (adjudicatorCode === profile.source_hashes?.adjudicator &&
      registryCode === profile.source_hashes?.registry) return profile;
  } catch {
    // Missing or malformed profiles leave signing disabled.
  }
  return null;
}

export type WalletProvider = Eip1193Provider & {
  isMetaMask?: boolean;
  isBraveWallet?: boolean;
  providers?: WalletProvider[];
  on?: (event: string, callback: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, callback: (...args: unknown[]) => void) => void;
};
export function injectedWallet(): WalletProvider | undefined {
  const provider = (window as Window & { ethereum?: WalletProvider }).ethereum;
  if (!commissioningActivation) return provider;
  const isMetaMask = (item: WalletProvider) => item.isMetaMask && !item.isBraveWallet;
  return provider?.providers?.find(isMetaMask) ??
    (provider && isMetaMask(provider) ? provider : undefined);
}

export async function connectWallet(provider: WalletProvider): Promise<Hex> {
  const chainHex = "0x107d";
  if (await provider.request({ method: "eth_chainId" }) !== chainHex) {
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
    } catch (error) {
      if ((error as { code?: number }).code !== 4902) throw error;
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: chainHex, chainName: "GenLayer Testnet", nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
          rpcUrls: ["https://rpc.testnet-chain.genlayer.com"], blockExplorerUrls: [scan] }],
      });
    }
  }
  if (await provider.request({ method: "eth_chainId" }) !== chainHex) {
    throw new Error("Switch your wallet to the GenLayer Testnet before continuing.");
  }
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!Array.isArray(accounts) || !isAddress(accounts[0])) throw new Error("No wallet account connected.");
  return accounts[0];
}

export function usableGrant(grant: Grant | null | undefined, active: Route, time: number): grant is Grant {
  return Boolean(grant && !grant.consumed && grant.expiry > time && grant.source === "un-electricity" &&
    grant.source !== active.source && grant.expected_version === active.version &&
    grant.policy_digest === active.policy_digest);
}

export type Operation = { label: string; evm?: Hex; id?: Hex; finished?: boolean };
export const operationKey = "feedluma-clarke-operation-v1";

export function storedOperation(): Operation | null {
  try {
    const value = JSON.parse(localStorage.getItem(operationKey) ?? "null") as Operation | null;
    return value && typeof value.label === "string" && (isHash(value.id) || isHash(value.evm)) ? value : null;
  } catch {
    return null;
  }
}

export function walletError(error: unknown): string {
  const { code, message = "" } = error as { code?: number; message?: string } ?? {};
  if (code === 4001 || /rejected|denied/i.test(message)) return "Wallet request cancelled.";
  if (/insufficient funds|insufficient balance/i.test(message)) return "The wallet has insufficient test GEN for this quote and network gas.";
  if (/quote|price|maxcap/i.test(message)) return "The fee quote needs refreshing. Review the new quote before signing.";
  return typeof message === "string" && message.length < 180 ? message || "Wallet request failed." : "Wallet request failed.";
}

// keccak256 of CreatedTransaction(bytes32,uint256) in the pinned ConsensusMain ABI.
const createdEvent = "0x8620e7f03a280a3d2aa84bd41ba19524c2d7f1dbfa9d79cb81877b0f8c963f9b";
export async function inspectOperation(operation: Operation) {
  const { chain, client, isSuccessful } = await import("./clarke");
  let id = operation.id;
  if (!id && operation.evm) {
    const receipt = await client.getTransactionReceipt({ hash: operation.evm });
    if (receipt.status === "reverted") return { text: "EVM submission reverted", terminal: true, id };
    const contract = chain.consensusMainContract?.address;
    if (!contract) throw new Error("Clarke preset lacks ConsensusMain");
    const topic = receipt.logs.find((log) => sameAddress(log.address, contract) &&
      log.topics[0] === createdEvent)?.topics[1];
    if (!isHash(topic)) throw new Error("Clarke transaction ID still unavailable");
    id = topic;
  }
  if (!id) return { text: "Waiting for wallet submission", terminal: false, id };
  const transaction = await client.getTransaction({ hash: id as TransactionHash });
  const name = String(transaction.statusName ?? transaction.status ?? "Submitted");
  const finalized = name.toUpperCase() === "FINALIZED" || name === "7";
  const canceled = name.toUpperCase() === "CANCELED" || name === "8";
  const successful = finalized && isSuccessful(transaction);
  return {
    text: finalized ? successful ? "Finalized · execution succeeded" :
      `Finalized · ${transaction.txExecutionResultName ?? "execution unresolved"}` :
      canceled ? "Cancelled on chain" : `Consensus · ${name.replaceAll("_", " ").toLowerCase()}`,
    terminal: finalized || canceled, id,
  };
}
