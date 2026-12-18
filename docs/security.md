# Security notes

| Risk | Control |
|---|---|
| Provisional or appealed adjudication | Emit grants at parent finalization and confirm the eligible decision through a finalized view. Activate only a finalized registry grant. Application output reads finalized route state explicitly. |
| Forged grants, unauthorized users and replay | Immutable role separation, exact sender checks, scoped proposer nonces, domain-separated decision IDs, one-time grant consumption and immutable history. |
| Stale writes and interleaving | Expected version on both contracts, expiry from transaction time, and activation-time rechecks. A pending grant cannot change the route. |
| Forged or malformed evidence | Fixed HTTPS destinations and query templates, row validation, byte limits, metadata pin, strict digest from canonical fields and constrained output. Browser-side upstream fetches reject redirects. The GenVM web interface exposes response content and headers, so the contract relies on pinned bytes and row identity rather than a separately verifiable final redirect URL. |
| Model prompt injection or inconsistent judgments | A closed output schema and independently rerun assessments. Only an exact canonical consequence record can agree. Hard catalog and identity constraints defeat an affirmative model result for clean cooking. Unknown or invalid findings cannot grant. |
| RPC, wallet or publisher interruption | Readback failure pauses live routing. Drift after activation can display only the labeled approved snapshot. No automatic fallback switch. Wallet and stale-quote checks, interrupted tracking by saved hash and explicit review for each signature. |

The reviewed methodology summaries are bundled policy interpretation. Each validator checks the hash of the original publisher document, validates the structured row and independently weighs the bounded materials. A revised document requires policy review and a new deployment. The catalog is restricted to the demo’s authoritative cases. Users cannot submit arbitrary URLs. World Bank and UN SDG access endpoints do not provide independent source corroboration.

The Clarke pilot finalized the compatible decision, its separate grant, and the controller activation. The browser reads the finalized grant and route before presenting a live approved endpoint. The retry used a pinned fee allocation restricted to the Registry's finalized `receive_grant` method. Historical failures and synthetic tests have separate [evidence labels](verification.md).
