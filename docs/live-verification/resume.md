# Historical V1 commissioning notes

This file records the V1 commissioning workflow. See the [current V2 verification](../verification.md) for finalized production evidence.

Use MetaMask Account 2 on Clarke and keep the same localhost origin for its transaction journal. The [evidence record](clarke-2026-12-17.json) contains both public deployment IDs, source checks and the fee ledger. The two network-verified deposits total 0.006000000000036858 GEN. The ceiling is 0.25 GEN of cumulative quoted deposits.

On-chain appeal deadlines from the Clarke ConsensusData contract, decision 1 for each deployment

- Adjudicator 2026-12-17 14:11:38 UTC.
- Activation Registry 2026-12-17 14:14:31 UTC.

Read the existing lifecycle statuses. An Accepted decision with NoOp cannot be bound yet. If a keeper has not finalized after Finalize becomes available, each SDK finalization action needs its own MetaMask confirmation. After both receipts report Finalized and successful execution, compare their finalized source and run the registry binding preflight.

The localhost commissioning page has bind, compatible, incompatible, unavailable, finalize-adjudicator, and finalize-registry stages. Each stage presents a quote and uses MetaMask to request an individual signature. The application may use a live network quote for its first controller activation only with the explicit localhost commissioning setting enabled. The deployment and subsequent signatures share the stage deposit ceiling.
