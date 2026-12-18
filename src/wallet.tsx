import { createClient, deriveInternalMessageCallKey, encodeInternalMessageFeeParams, MessageType } from "genlayer-js";
import type { CalldataEncodable, MessageFeeAllocationInput } from "genlayer-js/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { createTransactionKit } from "@genlayer/transaction-kit";
import type { FeeSuggestions, PolicyQuote, SubmitInput } from "@genlayer/transaction-kit";
import { GenLayerTransactionPanel } from "@genlayer/transaction-kit-react";
import "@genlayer/transaction-kit-react/styles.css";
import { deployment, injectedWallet, isHash, sameAddress } from "./chain";
import type { Hex, Operation } from "./chain";
import { chain, client } from "./clarke";
import { commissioningActivation, recordStageDeposit, stageAccount, stageRemaining } from "./commissioning";

export default function Transaction({ tx, profile, account, onClose, onOperation, onRefresh }: {
  tx: SubmitInput; profile: FeeSuggestions | null; account: Hex;
  onClose: () => void; onOperation: (operation: Operation) => void; onRefresh: () => void;
}) {
  const bootstrap = commissioningActivation && tx.kind === "write" && tx.method === "activate" &&
    sameAddress(account, stageAccount) && !profile;
  const modal = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const label = tx.kind === "write" && tx.method === "activate" ? "Activate finalized source" : "Submit source proposal";

  useEffect(() => { modal.current?.showModal(); }, []);
  const kit = useMemo(() => {
    const provider = injectedWallet();
    if (!provider) return null;
    const issued = new WeakMap<PolicyQuote, number>();
    let envelope: Hex | undefined;
    let sending = false;
    let signedDeposit = 0n;
    const pinned = new WeakMap<PolicyQuote, MessageFeeAllocationInput>();
    const forwarding = {
        async request(request: Parameters<typeof provider.request>[0]) {
          const result = await provider.request(request);
          if (request.method === "eth_sendTransaction" && isHash(result)) {
            envelope = result;
            onOperation({ label, evm: result });
            if (commissioningActivation) recordStageDeposit(result, signedDeposit);
          }
          return result;
        },
    };
    const core = createTransactionKit({ chain, account, suggestions: profile ?? undefined, provider: forwarding });
    const walletClient = createClient({ chain, account, provider: forwarding });

    return {
      ...core,
      async estimate(...args: Parameters<typeof core.estimate>) {
        const [input, action] = args;
        let allocation: MessageFeeAllocationInput | undefined;
        if (action?.kind === "write" && action.method === "propose" && action.args?.[0] === "un-electricity") {
          if (!deployment || !profile?.methods?.receive_grant || action.address !== deployment.adjudicator) {
            throw new Error("A verified Registry and grant fee profile are required.");
          }
          const { rotationsPerRound, ...childProfile } = profile.methods.receive_grant;
          const child = await client.estimateTransactionFees({
            ...childProfile, rotations: [rotationsPerRound ?? 0],
          });
          allocation = {
            messageType: MessageType.Internal, onAcceptance: false, recipient: deployment.registry,
            callKey: deriveInternalMessageCallKey("receive_grant"), budget: child.feeValue,
            feeParams: encodeInternalMessageFeeParams(child.distribution),
          };
        }
        const override = allocation || (action?.kind === "write" && action.method === "propose");
        const quote = await core.estimate(override ?
          { ...input, overrides: { ...input.overrides, totalMessageFees: allocation?.budget ?? 0n } } : input, action);
        if (allocation) {
          if (quote.verification.status !== "verified" || quote.distribution.totalMessageFees !== allocation.budget) {
            throw new Error("Pinned grant allocation did not match the verified quote.");
          }
          pinned.set(quote, allocation);
        }
        if (quote.source !== "developer" && !bootstrap) throw new Error("A measured Clarke fee profile is required for this action.");
        if (commissioningActivation && (quote.total > stageRemaining() || quote.verification.status !== "verified")) {
          throw new Error("Quote exceeds the remaining verification ceiling or has not been verified.");
        }
        issued.set(quote, Date.now());
        return quote;
      },
      async submit(...[quote, action]: Parameters<typeof core.submit>) {
        if (sending || envelope) throw new Error("A submission is already in progress. Follow its transaction hash.");
        const stamp = issued.get(quote);
        if (stamp === undefined || Date.now() - stamp > 120_000 || quote.verification.status === "mismatch") {
          throw new Error("This fee quote expired or prices changed. Refresh the quote before signing.");
        }
        sending = true;
        setSubmitting(true);
        try {
          const [balance, network, accounts] = await Promise.all([
            provider.request({ method: "eth_getBalance", params: [account, "latest"] }),
            provider.request({ method: "eth_chainId" }),
            provider.request({ method: "eth_accounts" }),
          ]);
          if (network !== "0x107d" || !Array.isArray(accounts) || typeof accounts[0] !== "string" ||
            !sameAddress(accounts[0], account)) throw new Error("Reconnect on Clarke before signing.");
          if (typeof balance !== "string" || BigInt(balance) <= quote.total) {
            throw new Error("Insufficient balance for the deposit and chain gas.");
          }
          const submit = async () => {
            if (commissioningActivation && quote.total > stageRemaining()) {
              throw new Error("Quote exceeds the remaining verification ceiling.");
            }
            signedDeposit = quote.feeValue;
            const allocation = pinned.get(quote);
            if (action.kind === "write" && action.method === "propose" && action.args?.[0] === "un-electricity") {
              if (!allocation) throw new Error("Missing pinned grant allocation.");
              const genlayerTxId = await walletClient.writeContract({
                address: action.address, functionName: action.method, args: action.args as CalldataEncodable[],
                fees: { distribution: quote.distribution, feeValue: quote.feeValue, messageAllocations: [allocation] },
              });
              return { genlayerTxId, evmTxHash: envelope };
            }
            return core.submit(quote, action);
          };
          const result = commissioningActivation
            ? await navigator.locks.request("feedluma-clarke-deposit", submit)
            : await submit();
          onOperation({ label, id: result.genlayerTxId, evm: result.evmTxHash ?? envelope });
          return result;
        } finally {
          sending = false;
          setSubmitting(false);
        }
      },
    };
  }, [account, bootstrap, label, onOperation, profile]);

  return <dialog ref={modal} className="wallet-dialog" aria-labelledby="wallet-title"
    onCancel={(event) => { event.preventDefault(); if (!submitting) onClose(); }}>
    <div className="wallet-head"><div><span className="eyebrow">Clarke testnet</span><h2 id="wallet-title">{label}</h2></div>
      <button type="button" className="button small outline" disabled={submitting} onClick={onClose}>Close</button></div>
    <p className="muted">Review the quoted deposit and caps, then approve the transaction in your wallet. Route changes appear after finalized registry readback.</p>
    {bootstrap && <p className="muted">First activation measurement. This quote uses Clarke’s current network defaults.</p>}
    {kit ? <GenLayerTransactionPanel key={attempt} kit={kit} tx={tx} theme="light" network="Clarke"
      trackUntil="finalized" onDone={onRefresh} /> : <p role="status">No wallet provider available.</p>}
    <button className="button small outline" disabled={submitting} onClick={() => setAttempt(value => value + 1)}>Refresh quote</button>
  </dialog>;
}
