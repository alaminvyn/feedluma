# Contract and application architecture

## Policy and identity

The Adjudicator computes a SHA-256 digest over the canonical constructor-independent policy. It fixes the controller and one optional agent at construction. The agent can propose and the controller can propose and activate. The policy has no edit or upgrade method. The registry starts with the World Bank route at version zero.

Deploy the Adjudicator first, then deploy the registry with the Adjudicator address and finalized policy digest. After the registry finalizes, the controller binds it once. The Adjudicator reads the registry identity at finalized state and checks the Adjudicator address, controller and digest. The registry has no rebinding method. The application verifies both identities against one another and its own digest on read.

## Proposal to route

1. The frontend computes the canonical observation digest. The wallet submits a proposal binding the sender, chain and contracts, immutable policy, source, expected observation hash and active version, deadline, and nonce.
2. The leader and validators independently retrieve a fixed authoritative response and verify series identity, geography, year, reporting scope, units, lineage, value bounds and a pinned methodology document hash. V2 derives objective catalog facts deterministically and independently evaluates ambiguous definition and methodology with bounded semantic assessments. All six canonical findings enter agreement. Consensus compares the entire canonical consequence record. Deterministic rules override a clean-cooking match and prevent a grant for every source except the policy’s electricity alternative.
3. A compatible parent emits a grant at `on="finalized"`. The registry accepts the message only from its fixed Adjudicator, confirms the matching eligible decision through a finalized view and checks replay, policy, expiry and version.
4. The controller submits a separate activation. The registry requires its own grant to be visible at finalized state, rechecks current version and expiry, consumes the grant once and appends a route. The application reads finalized state explicitly via Clarke’s `gen_call`. It compares the current live publisher row against the approved digest and can display the approved snapshot with a saved-data label if the publisher changes it.
5. An EVM submission receipt confirms chain inclusion. The GenLayer receipt and finalized registry read authorize product state changes. The application resumes tracking by IC or EVM hash and avoids automatic resubmission.

## Clarke release

The production UI defaults to the deployed V2 pair. A verified fee profile binds signing to their finalized SHA-256 source hashes. A compatible electricity proposal uses a fresh SDK quote and a method-specific internal allocation with the Registry address, `receive_grant` call key, finalized phase, and no descendants. Readback verifies the consumed grant against the route and decision. See the [verified receipts](verification.md).

Semantic consensus is needed because methodology and definition equivalence cannot be established by an HTTP status or matching number. Finalized cross-contract authorization is needed because a provisional decision can change during appeal, and a compatible decision must authorize one specific route version and evidence digest only once.
