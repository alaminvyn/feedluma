import { commissioningActivation, stageAccount } from "./commissioning";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { FeeSuggestions, SubmitInput } from "@genlayer/transaction-kit";
import {
  connectWallet, deployment, injectedWallet, inspectOperation, loadProfile, operationKey,
  readState, sameAddress, storedOperation, txExplorer, usableGrant, verificationLinks, walletError,
} from "./chain";
import type { Decision, FinalizedState, Hex, Operation } from "./chain";
import { candidates, checkNames, checks, policy, savedEvidence, sources } from "./sources";
import type { Candidate, Evidence, SourceId } from "./sources";

const Transaction = lazy(() => import("./wallet"));
const arrow = <span aria-hidden="true">↗</span>;

function useEvidence(source: SourceId) {
  const [evidence, setEvidence] = useState<Evidence>({ source, status: "loading", value: null });
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/observation?source=${source}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Observation unavailable");
        const result = await response.json() as Evidence;
        if (result.source !== source || !["live", "no-observation"].includes(result.status)) {
          throw new Error("Invalid evidence response");
        }
        setEvidence(result);
      })
      .catch(() => { if (!controller.signal.aborted) setEvidence(savedEvidence(source)); });
    return () => controller.abort();
  }, [source]);
  return evidence.source === source ? evidence : { source, status: "loading", value: null } as Evidence;
}

const evidenceLabel: Record<Evidence["status"], string> = {
  live: "Fetched from publisher", "no-observation": "No observation returned", saved: "Saved reference · live fetch unavailable",
  unavailable: "Unavailable", loading: "Checking publisher…",
};

function Status({ children, tone = "neutral" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`status ${tone}`}><i aria-hidden="true" />{children}</span>;
}

function RouteMap({ active, selection, onSelect, live, version, decision }: {
  active: SourceId | null; selection: Candidate; onSelect: (source: Candidate) => void;
  live: boolean; version?: number; decision?: Decision;
}) {
  const current = active ? sources[active] : null;
  return <section className="route" aria-labelledby="route-title" id="routing">
    <div className="route-head">
      <div><div className="eyebrow mint">Source routing</div><h2 id="route-title">The decision path</h2></div>
      <Status tone={live ? "jade" : "amber"}>{live ? `Finalized · v${version}` : deployment ? "Registry paused" : "Reviewer preview"}</Status>
    </div>
    <div className="route-grid">
      <svg className="route-lines" viewBox="0 0 1000 246" preserveAspectRatio="none" aria-hidden="true">
        <path className={active === "world-bank" ? "wire active-wire" : "wire"} d="M225 39H302C382 39 350 124 455 124" />
        <path className={active === "un-electricity" ? "wire active-wire" : `wire ${selection === "un-electricity" ? "selected-wire" : ""}`} d="M225 94H315C381 94 363 124 455 124" />
        <path className={`wire ${selection === "un-cooking" ? "selected-wire" : ""}`} d="M225 150H315C381 150 363 124 455 124" />
        <path className={`wire ${selection === "un-coverage" ? "selected-wire" : ""}`} d="M225 205H302C382 205 350 124 455 124" />
        <path className={active ? "wire active-wire" : "wire"} d="M455 124H790" />
        <circle cx="386" cy="124" r="4" fill="#e7b678" />
        <circle cx="724" cy="124" r="4" fill="#58dcc1" opacity=".64" />
      </svg>
      <div className="source-nodes" aria-label="Source candidates">
        <div className={`node baseline ${active === "world-bank" ? "is-active" : ""}`}>
          <span className="node-symbol">WB</span><span><strong>World Bank WDI</strong><small>Baseline · Electricity access</small></span><i />
        </div>
        {candidates.map((id) =>
          <button type="button" className={`node ${active === id ? "is-active" : ""}`} aria-pressed={selection === id} key={id} onClick={() => onSelect(id)}>
            <span className="node-symbol">{id === "un-coverage" ? "–" : "UN"}</span>
            <span><strong>{sources[id].measure}</strong><small>{id === "un-coverage" ? "UN SDG · Year 1900" : `UN SDG · ${sources[id].indicator}`}</small></span><i />
          </button>)}
      </div>
      <div className="policy-node"><span className="policy-glyph" aria-hidden="true"><b /><b /><b /></span><strong>Policy gate</strong><small>{decision ? decision.verdict.toLowerCase() : "Intelligent Consensus"}</small></div>
      <div className="output-node"><span className="mini">Application output</span><strong>{current?.short ?? (deployment ? "Awaiting route" : "World Bank")}</strong>
        <small>{current ? current.indicator : deployment ? "Finalized state required" : "Baseline preview"}</small></div>
    </div>
    <div className="route-foot"><span><i className="legend live-legend" /> Finalized route</span><span><i className="legend proposed-legend" /> Selected evidence</span><a href="#policy">View policy <span aria-hidden="true">↓</span></a></div>
  </section>;
}

function candidateFacts(selection: Candidate) {
  if (selection === "un-cooking") return ["Different outcome", "WHO clean cooking model", "Bangladesh · 2022", "Percent of people", "Clean cooking monitoring", "WHO Global Health Observatory"];
  if (selection === "un-coverage") return ["No observed record", "No observed record", "Historical probe · 1900", "No observed record", "Coverage check only", "World Bank series"];
  return ["Electricity access", "SDG 7.1.1 electrification estimates", "Bangladesh · 2022", "Percent of people", "Descriptive SDG monitoring", "Shared World Bank lineage"];
}

export default function App() {
  const [selection, setSelection] = useState<Candidate>("un-electricity");
  const [state, setState] = useState<FinalizedState | null>(null);
  const [stateError, setStateError] = useState("");
  const [profile, setProfile] = useState<FeeSuggestions | null>(null);
  const [account, setAccount] = useState<Hex | null>(null);
  const [walletMessage, setWalletMessage] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [tx, setTx] = useState<SubmitInput | null>(null);
  const [operation, setOperation] = useState(storedOperation);
  const [transactionStatus, setTransactionStatus] = useState("");
  const [clock, setClock] = useState(() => Math.floor(Date.now() / 1000));

  const selected = sources[selection];
  const selectedEvidence = useEvidence(selection);
  const outputEvidence = useEvidence(state?.active.source ?? "world-bank");
  const latestDecision = state?.decisions.find((item) => item.source === selection);
  const proposalAllowed = Boolean(state && account && (sameAddress(account, state.controller) || sameAddress(account, state.agent)));

  const remember = useCallback((value: Operation) => {
    try { localStorage.setItem(operationKey, JSON.stringify(value)); } catch { /* Session remains recoverable by hash. */ }
    setOperation(value);
  }, []);

  const refresh = useCallback(async () => {
    if (!deployment) return;
    try {
      setState(await readState());
      setStateError("");
    } catch {
      setState(null);
      setStateError("Finalized Clarke state is unavailable. The application output is paused.");
    }
  }, []);

  useEffect(() => {
    void refresh();
    void loadProfile().then(setProfile);
    const interval = window.setInterval(() => {
      setClock(Math.floor(Date.now() / 1000));
      void refresh();
    }, 18_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  useEffect(() => {
    const provider = injectedWallet();
    const onChange = () => {
      setAccount(null);
      setWalletMessage("Wallet account or network changed. Reconnect before signing.");
    };
    provider?.on?.("chainChanged", onChange);
    provider?.on?.("accountsChanged", onChange);
    return () => {
      provider?.removeListener?.("chainChanged", onChange);
      provider?.removeListener?.("accountsChanged", onChange);
    };
  }, []);

  useEffect(() => {
    if (!operation || operation.finished) return;
    let alive = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const result = await inspectOperation(operation);
        if (!alive) return;
        setTransactionStatus(result.text);
        if (result.terminal || result.id !== operation.id) {
          remember({ ...operation, id: result.id, finished: result.terminal });
          if (result.terminal) void refresh();
          return;
        }
      } catch {
        if (alive) setTransactionStatus("Tracking interrupted or awaiting inclusion. Retrying with the same hash.");
      }
      if (alive) timer = window.setTimeout(poll, 9_000);
    };
    void poll();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [operation, remember, refresh]);

  const matchGrant = useMemo(() => state?.decisions.find(({ id, source }) => source === selection &&
    usableGrant(state.grants[id], state.active, clock)), [clock, selection, state]);
  const evidenceReady = (selectedEvidence.status === "live" && Boolean(selectedEvidence.digest)) ||
    (selection === "un-coverage" && selectedEvidence.status === "no-observation");
  const unsigned = !operation || operation.finished;
  const sameSource = state?.active.source === selection;
  const canPropose = Boolean(profile && state && evidenceReady && proposalAllowed && unsigned && !sameSource);
  const allowActivationQuote = Boolean(profile ||
    (commissioningActivation && account && sameAddress(account, stageAccount)));
  const canActivate = Boolean(matchGrant && state && allowActivationQuote && account &&
    sameAddress(account, state.controller) && unsigned);

  const authoritativeOutput = outputEvidence.status === "live" && (
    state?.active.version === 0 || (Boolean(state?.active.evidence_digest) && outputEvidence.digest === state?.active.evidence_digest));
  const liveValue = deployment ? state && authoritativeOutput ? outputEvidence.value : null : outputEvidence.value;
  const outputValue = deployment && state && !authoritativeOutput ?
    state.activeDecision?.evidence?.value ?? null : liveValue;
  const outputStatus = !deployment ? `Baseline preview · ${evidenceLabel[outputEvidence.status]}` :
    stateError || (!state ? "Reading finalized registry…" :
      authoritativeOutput ? "Live data · finalized route" :
      outputValue ? "Saved approved value · live evidence unavailable or changed" : "Waiting for verified publisher data");

  async function connect() {
    const provider = injectedWallet();
    if (!provider) { setWalletMessage("Open Feedluma in a browser with an EIP-1193 wallet."); return; }
    setConnecting(true);
    try {
      setAccount(await connectWallet(provider));
      setWalletMessage("");
    } catch (error) {
      setWalletMessage(walletError(error));
    } finally {
      setConnecting(false);
    }
  }

  function prepareProposal() {
    if (!deployment || !state || !canPropose || tx) return;
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const expiry = Math.floor(Date.now() / 1000) + 86_400;
    setTx({ kind: "write", address: deployment.adjudicator, method: "propose",
      args: [selection, selectedEvidence.digest ?? "", state.active.version, expiry, nonce] });
  }

  function prepareActivation() {
    if (!deployment || !matchGrant || !canActivate || tx) return;
    setTx({ kind: "write", address: deployment.registry, method: "activate", args: [matchGrant.id] });
  }

  const sourceName = state ? sources[state.active.source].name : deployment ? "Finalized route pending" : "World Bank WDI";
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top"><div className="wrap top-inner">
      <a className="brand" href="#main"><img src="/brand/logo.svg" alt="" /><span>Feed<span>luma</span></span></a>
      <nav aria-label="Main navigation"><a href="#routing">Routing</a><a href="#policy">Policy</a><a href="#history">History</a></nav>
      <div className="top-actions"><span className="network"><i /> Clarke testnet</span>
        {deployment && <button className="button small outline" onClick={() => void connect()} disabled={connecting}>{account ? `${account.slice(0, 6)}…${account.slice(-4)}` : connecting ? "Connecting…" : "Connect wallet"}</button>}
        {!deployment && <a className="button small outline" href="#verification">Verify {arrow}</a>}
      </div>
    </div></header>

    <main id="main" className="wrap">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><i /> Governed data routing</span>
          <h1>Change the source.<br /><em>Keep the standard.</em></h1>
          <p>Propose a new data source and let GenLayer validators assess it against an immutable policy. A finalized, eligible decision can unlock the next route.</p>
          <a className="button primary" href="#evidence">Review a candidate <span aria-hidden="true">↓</span></a>
        </div>
        <aside className="reading" aria-label="Application observation">
          <div className="reading-top"><span className="eyebrow">Application output</span><span className="region">BD / 2022</span></div>
          <h2>Access to electricity</h2>
          <div className="reading-value">{outputValue ?? "—"}{outputValue && <span>%</span>}</div>
          <p>Share of Bangladesh’s population</p>
          <div className="reading-source"><span><i /> {sourceName}</span><span>{state ? `Route v${state.active.version}` : deployment ? "Awaiting registry" : "Preview"}</span></div>
          <small aria-live="polite">{outputStatus}</small>
        </aside>
      </section>

      {walletMessage && <p className="notice" role="status">{walletMessage}</p>}
      {deployment && !profile && <p className="notice">{commissioningActivation ? "Local verification mode. The controller can request a live quote for the first finalized activation." : "Wallet signing opens when a measured Clarke fee profile is available. Wallet-free reads remain open."}</p>}
      {operation && <section className="notice transaction" aria-live="polite">
        <strong>{operation.label}</strong><span>{transactionStatus || (operation.finished ? "Tracking finished" : "Checking transaction…")}</span>
        {operation.evm && <a href={txExplorer(operation.evm)} target="_blank" rel="noreferrer">Chain receipt {arrow}</a>}
        {operation.id && <code title={operation.id}>IC {operation.id.slice(0, 12)}…</code>}
      </section>}

      <RouteMap active={state?.active.source ?? null} selection={selection} onSelect={setSelection}
        live={Boolean(state)} version={state?.active.version} decision={latestDecision} />

      <div className="review-grid">
        <section className="panel inspector" id="evidence" aria-labelledby="evidence-title">
          <div className="panel-head"><div><span className="eyebrow">Evidence inspector</span><h2 id="evidence-title">{selected.measure}</h2></div>
            <Status tone={latestDecision?.verdict === "COMPATIBLE" ? "jade" : "neutral"}>{latestDecision?.verdict.toLowerCase() ?? "Candidate"}</Status>
          </div>
          <div className="tabs" aria-label="Evidence scenarios">{candidates.map((id) =>
            <button key={id} type="button" aria-pressed={selection === id} onClick={() => setSelection(id)}>{sources[id].measure}</button>)}</div>
          <div className="evidence-reading"><div><strong>{selected.name}</strong><p>{selected.summary}</p></div>
            <span className="evidence-value">{selectedEvidence.value === null ? "—" : `${selectedEvidence.value}%`}</span></div>
          <p className="muted evidence-status" aria-live="polite">{evidenceLabel[selectedEvidence.status]}{selectedEvidence.status === "saved" && selectedEvidence.value === null ? " · 0 records in the saved response" : ""}</p>
          <dl className="comparison">{checks.map((key, index) => <div key={key}>
            <dt>{checkNames[key]}</dt><dd>{candidateFacts(selection)[index]}</dd>
            {latestDecision && <dd className={`finding ${latestDecision.findings[key]?.toLowerCase()}`}>{latestDecision.findings[key]?.toLowerCase()}</dd>}
          </div>)}</dl>
          {latestDecision && <p className="muted decision-note">Finalized decision <code title={latestDecision.id}>{latestDecision.id.slice(0, 12)}…</code> · {latestDecision.code.replaceAll("_", " ").toLowerCase()}</p>}
          {selectedEvidence.digest && <p className="muted decision-note">Snapshot SHA-256 <code title={selectedEvidence.digest}>{selectedEvidence.digest.slice(0, 16)}…</code></p>}
          <div className="evidence-links"><a href={selected.data} target="_blank" rel="noreferrer">Publisher data {arrow}</a>
            <a href={selected.metadata} target="_blank" rel="noreferrer">Methodology {arrow}</a></div>
          <div className="proposal">
            {!deployment ? <span>Reviewer mode · signing opens after deployment and fee verification.</span> :
              !account ? <button className="button primary" onClick={() => void connect()} disabled={connecting}>{connecting ? "Connecting…" : "Connect to propose"}</button> :
              <button className="button primary" disabled={!canPropose || Boolean(tx)} onClick={prepareProposal}>Review proposal fee {arrow}</button>}
            {canActivate && <button className="button outline" disabled={Boolean(tx)} onClick={prepareActivation}>Review activation fee {arrow}</button>}
          </div>
          {deployment && account && !proposalAllowed && state && <p className="muted">This wallet can inspect the route. Proposals require an authorized account.</p>}
        </section>

        <section className="panel policy" id="policy" aria-labelledby="policy-title">
          <span className="eyebrow">Immutable policy</span><h2 id="policy-title">Electricity access</h2>
          <p className="muted">Bangladesh · National total · 2022</p>
          <dl>{checks.map((key) => <div key={key}><dt>{checkNames[key]}</dt><dd>{policy[key]}</dd></div>)}</dl>
          <div className="lineage-note"><span aria-hidden="true">◇</span><p>World Bank WDI and UN SDG 7.1.1 share an upstream dataset. The policy allows endpoint continuity only.</p></div>
        </section>
      </div>

      <section className="panel history" id="history" aria-labelledby="history-title">
        <div className="panel-head"><div><span className="eyebrow">Activation registry</span><h2 id="history-title">Finalized route history</h2></div>
          <Status tone={state ? "jade" : "neutral"}>{state ? "Registry read" : "Awaiting verification"}</Status></div>
        {state?.routes.length ? <ol>{state.routes.map(route => <li key={route.version}>
          <strong>v{route.version}</strong><span>{sources[route.source].name}</span>
          <span>{route.kind === "GENESIS" ? "Registry genesis" : "Finalized activation"}</span><time dateTime={new Date(route.time * 1000).toISOString()}>
            {new Date(route.time * 1000).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</time>
        </li>)}</ol> : <p className="muted">Finalized registry records will appear here when the contracts are connected.</p>}
      </section>

      {state?.activeGrant && <section className="panel history" aria-label="Finalized grant evidence">
        <h2>Finalized grant consumed</h2>
        <p>Decision <code style={{ overflowWrap: "anywhere" }}>{state.activeGrant.id}</code></p>
        <p>Evidence digest <code style={{ overflowWrap: "anywhere" }}>{state.activeGrant.evidence_digest}</code></p>
      </section>}
      <section className="verification" id="verification" aria-label="Public verification">
        <div><span className="eyebrow">Public verification</span><h2>Follow the record.</h2></div>
        <div>{verificationLinks.map(link => <a key={link.label} href={link.href} target="_blank" rel="noreferrer">{link.label} {arrow}</a>)}</div>
      </section>
    </main>
    <footer className="wrap footer"><a className="brand" href="#main"><img src="/brand/logo.svg" alt="" /><span>Feedluma</span></a><span>Governed by GenLayer Intelligent Consensus</span></footer>
    {tx && account && (profile || (allowActivationQuote && tx.kind === "write" && tx.method === "activate")) && <Suspense fallback={<div className="notice wallet-loading">Loading fee review…</div>}>
      <Transaction tx={tx} profile={profile} account={account}
        onClose={() => setTx(null)} onOperation={remember} onRefresh={() => void refresh()} />
    </Suspense>}
  </>;
}
