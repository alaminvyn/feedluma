# Feedluma V2 rehearsal

V2 is a separate Adjudicator implementation. The immutable policy, publisher catalog, evidence schema and Registry interface are retained. V1 deployment records stay in [the Clarke checkpoint](clarke-2026-12-17.json).

## Consensus and authority

Each validator independently retrieves the same fixed publisher URLs, verifies observation identity and the pinned metadata PDF, and computes the same canonical evidence digest. The committee compares evidence status, canonical evidence and all six policy findings. Definition and methodology still require independent semantic evaluation for electricity. The catalog and policy determine the intended use, lineage, geographic and temporal scope, and units. A verified clean-cooking observation has a different outcome and compiler, so its policy conflict requires no model. An optional bounded model diagnostic stays outside the vote and the decision record. Contract code derives the verdict and reason from the agreed record. Missing evidence, changed evidence, malformed model output and unresolved semantic findings are ineligible.

The controller and agent rules, nonce, expiry, expected route version, source restriction, and explicit finalized grant emission are unchanged. The Registry checks the finalized parent decision and waits for a finalized grant before consuming it once.

## Verified on 17 December 2026

| Check | Result |
|---|---|
| GenVM lint and schema validation | V2 and the unchanged Registry passed with the pinned v0.4 runner |
| Direct and in-process GLSim suite | 39 tests passed, including V1 regressions |
| Clarke read-only GenVM constructor simulation | Status code 0 for V2 SHA-256 `a26ae6ed89d44519c4863de53d73f6aee5bd7e32fb17fdaf4c533b5b8d8ed086` |
| Preserved V1 source | SHA-256 `b94c6fce414a9bddbd2b8c2dfaad76b41f8c385b7d09fb27b9ac380fc4f16b2c`, matching the live checkpoint |
| Preserved Registry source | SHA-256 `c23f146d7e71b2b94ea4badb5020bda8e9940eb1051ff5a70cb0f98db166a0bf`, matching the live checkpoint |
| Preserved Clarke checkpoint | SHA-256 `c6cf9e334ed38483a8060e50f54826b88547df8832866c004050d7bd81849da5`, matching this turn's initial snapshot |

The tests reconstructed publisher rows from the saved Clarke receipts, verified the exact receipt evidence digests with both original hash-pinned UN metadata PDFs and mocked independently supplied model responses. In the five-validator GLSim rehearsal, coverage and clean cooking passed 5–0 without a model call. The electricity run rolled back at 2–3 and advanced at 3–2 under different model judgments. The actual Registry code refused delivery without the finalized parent and refused activation without the finalized grant, then consumed the grant once and changed World Bank v0 to UN electricity v1. Direct tests also covered both proposal roles, an unauthorized caller, stale versions, nonce replay, malformed responses, publisher errors, pinned metadata and observation drift, and edits to each of the six canonical policy findings.

GLSim runs Python locally. The test harness adapts its older method key and models the finalized parent/child views and message release at their boundaries. It does not emulate Clarke's appeal, fee settlement or independent validator provider infrastructure. The Clarke GenVM constructor check confirms exact source loading and construction. It does not exercise the deployed web or model flow. Publisher access and real committee agreement for definition and methodology remain live risks.

## Reproduce

Install the pinned dependencies from [requirements.lock](../../requirements.lock). The in-process rehearsal additionally needs `genlayer-test[sim]==0.30.2`.

```sh
GENVM_VERSION=v0.6.0-rc14 genvm-lint check contracts/adjudicator_v2.py
GENVM_VERSION=v0.6.0-rc14 genvm-lint check contracts/activation_registry.py
GENVM_VERSION=v0.6.0-rc14 python -m pytest -q tests/direct tests/rehearsal
```

For an exact frozen replay, save the authoritative [7.1.1 PDF](https://unstats.un.org/sdgs/metadata/files/Metadata-07-01-01.pdf) and [7.1.2 PDF](https://unstats.un.org/sdgs/metadata/files/Metadata-07-01-02.pdf) as `7.1.1.pdf` and `7.1.2.pdf` and set `FEEDLUMA_V2_PINNED_PDFS` to their directory. The suite checks the pinned hashes. Without that setting, the tests re-pin a synthetic PDF in memory while separately checking the saved original observation digest.

## Deployment gate

1. Obtain owner approval for a new Clarke pair and a fee ceiling that explicitly accounts for prior deposits. Quote each action before the owner signs. Side effects require owner wallet confirmation.
2. Deploy V2, then deploy the unchanged Registry pointed at that exact Adjudicator and policy digest. Verify both successful finalized receipts and exact source bytes. Bind once and verify finalized identities and the World Bank v0 route.
3. Run one electricity proposal with a quoted child-message budget. Verify its canonical decision, finalized grant delivery, one-time controller activation and finalized route v1. Use read-only simulations for the negative cases first. Submit new negative-case transactions only if V2-specific public receipts are required.
4. Record V2 addresses, receipts and measured fees separately from V1. Repoint the frontend after the finalized route is verified. Generate a measured V2 fee profile from its own receipts. Keep V1 addresses and evidence in the historical record.
