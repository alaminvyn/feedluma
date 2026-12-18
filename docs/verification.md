# Verification record

## Live Clarke V2 · chain 4221

- [V2 Adjudicator](https://scan.testnet-chain.genlayer.com/address/0x99f27d023e152178391fc516057b4c8ee0eb65b2) `0x99f27d023e152178391fc516057b4c8ee0eb65b2`
- [Activation Registry](https://scan.testnet-chain.genlayer.com/address/0xdd85713cb9ea4f4a9ef242cb99aa3479fb50b9e3) `0xdd85713cb9ea4f4a9ef242cb99aa3479fb50b9e3`
- [Raw V2 receipts and finalized readback](live-verification/clarke-v2-2026-12-17.json)
- [V1 historical receipts](live-verification/clarke-2026-12-17.json)

| Clarke action | GenLayer transaction ID | EVM explorer |
| --- | --- | --- |
| V2 Adjudicator deployment | `0x0c0b547c23e2cbdeb6b106be6ace5a0e6272de93bd56e3c0b8c216e74f6e094e` | [Submission](https://scan.testnet-chain.genlayer.com/tx/0x17cab469fa940bc798ebae88967da0a4004659bcd88a648f307741080447338d) |
| V2 Registry deployment | `0xd32571007196780103627c49c2cdde569d7dfb5939c435f7ab7ba2120e28d55f` | [Submission](https://scan.testnet-chain.genlayer.com/tx/0xb35c831012da8a06ce3f5324bed477819954dfd039a7e7dcbdd43888a930e05d) |
| Registry binding | `0xf66d5aeaa8da1a954904c694da7bc95268a9a16fc65be31545781a991cb321ff` | [Submission](https://scan.testnet-chain.genlayer.com/tx/0x4f18e46a1bfdb97621ef0014f8608ed84081b2425a20443faa6b9140831ccd13) |
| Initial V2 proposal (execution error) | `0x15ed59b82be4eb86b4d62391ba4c4a9b07f16c79d3b283ad69b49bb462f13ad1` | [Submission](https://scan.testnet-chain.genlayer.com/tx/0x1fcb648a50d91d63392466e23fe3b7f8f7dc5a981c8347def4b097f7b6056781) |
| Compatible proposal (4/5) | `0x62e2f3368e84a6b539d801ae2d75ce9f7d638306e73fefa02f256198e1bc45fe` | [Submission](https://scan.testnet-chain.genlayer.com/tx/0x431782531489256230ba891a2582af9078fbfdcbb4e1fd4fe51d4c7482634ed0) |
| Finalized grant delivery | `0x9cbe280f015949d8cdb6a03a7c5b4de677a8072a929a028e481a152cfd8a40ad` | Internal transaction, identified by its GenLayer receipt |
| Finalized activation | `0xb442362ec357cc08a3d8d30b8b95d43484b9ab4f736b3307d74951c07eaa940f` | [Submission](https://scan.testnet-chain.genlayer.com/tx/0x023cfd503d482ac0840f720bee68060b3244facea2601260e5916d8eeb7512d3) |

The controlled retry reached MajorityAgree with four matching validators out of five and six canonical MATCH findings. The finalized parent delivered a separate successful finalized grant. The controller consumed it once, changing World Bank v0 to UN SDG electricity v1.

- Decision ID `e7b8c1bcbe0aae53ea6315bb3b9df9f9684d9d36e164b8e18e114a919705e0d6`
- Evidence SHA-256 `81ade955c71e400e7b8c6ba8f0285aace2f1b6c1c78029614b7826c17c91d37c`
- Retry deposit 0.007000300000028781 test GEN with 0.004000000000010352 test GEN pinned to the Registry's finalized `receive_grant` call.
- Activation deposit 0.003000000000018429 test GEN. Refund 0.002997519810017135 test GEN. Retained protocol fee 0.000002480190001294 test GEN. Submission gas cost 0.00002242946 test GEN. [Finalization and settlement logs](https://scan.testnet-chain.genlayer.com/tx/0x81a75d9499a71f9865c1b0712ffc46fe89922e446fd3c2cc11b0db181dd29bfa)
- Cumulative quoted deposits across the verification history were 0.048000900000252204 test GEN under the 0.25 test GEN ceiling.

V1 electricity and clean-cooking attempts returned MajorityDisagree. The V1 historical coverage attempt is recorded separately. The initial V2 proposal reached semantic agreement on compatible evidence and finished with an execution error using the open message budget. The exact runtime exception was unavailable. The authorized pinned-fee retry succeeded. No successful live V2 negative scenario is claimed.

## Historical local and tooling checks

The following checks describe the original local implementation. V2 committee and finalized-delivery rehearsals are separately documented in the [V2 rehearsal record](live-verification/v2-rehearsal.md).

## Exact contract source

| Source | SHA-256 | Clarke read-only constructor simulation |
|---|---|---|
| [Adjudicator](../contracts/adjudicator.py) | `b94c6fce414a9bddbd2b8c2dfaad76b41f8c385b7d09fb27b9ac380fc4f16b2c` | success, status code 0 |
| [Activation Registry](../contracts/activation_registry.py) | `c23f146d7e71b2b94ea4badb5020bda8e9940eb1051ff5a70cb0f98db166a0bf` | success, status code 0 |

The pinned runner is GenVM Python v0.4, with the local manager bundle v0.6.0-rc14. Clarke is chain 4221 and uses a deployment-specific consensus registry. The exact Transaction Kit pins returned a verified live network-default quote through a read-only provider. The pinned SDK independently read a successful finalized transaction already on Clarke. Clarke also returned deployed source bytes as base64 for an existing contract. These public checks concern the network and tooling. The public receipt predates Feedluma. [Clarke network](https://docs.genlayer.com/developers/networks) · [Existing public chain receipt](https://scan.testnet-chain.genlayer.com/tx/0x1f4760e7836a75254d4368fadbd1742cde1ceef186de90acee2f18a9428290b2)

## Live publisher checks through the local app

| Source | Observed | Canonical Feedluma evidence digest |
|---|---|---|
| World Bank WDI, Bangladesh 2022 | 99.4%, unpacked from official WDI bulk CSV | Existing baseline |
| UN SDG 7.1.1, Bangladesh 2022 | 99.4%, World Bank lineage | `81ade955c71e400e7b8c6ba8f0285aace2f1b6c1c78029614b7826c17c91d37c` |
| UN SDG 7.1.2, Bangladesh 2022 | 27%, WHO lineage and different definition | `bc47a39761c8f84357fef6222da6ea383f1c4ccb219e6a66e954befdda8a6f38` |
| UN SDG 7.1.1, Bangladesh 1900 | Valid publisher response with zero observations | Inconclusive coverage probe |

[World Bank WDI](https://api.worldbank.org/v2/en/indicator/EG.ELC.ACCS.ZS?downloadformat=csv) · [UN electricity methodology](https://unstats.un.org/sdgs/metadata/files/Metadata-07-01-01.pdf) · [UN clean cooking methodology](https://unstats.un.org/sdgs/metadata/files/Metadata-07-01-02.pdf)

## Local checks

- Both contracts passed GenVM lint and schema checks. **13 direct tests passed** using the pinned SDK and isolated VM storage. The suite replays the validator, checks finalized message emission, rejects false and missing grants, and proves guard behavior for expiry, stale versions, caller authorization, failed consensus and replay.
- **6 frontend unit tests and 4 Playwright tests passed.** The browser fixture exercises the app’s real Clarke read adapter with simulated RPC state, including withheld provisional activation and observed finalized activation. The wallet-free browser tests cover source selection, authentic-status presentation under controlled inputs, mobile overflow, reduced motion and axe WCAG A/AA checks. A wallet fixture verifies cancellation without submission.
- Production TypeScript and Vite builds passed. Vite reports a large lazy-loaded GenLayer SDK chunk. npm and the OSV check of 54 locked Python packages reported zero known advisories. A targeted scan found no normal private-key markers or common token patterns in source files.
- The [portal logo](../submission-assets/project-logo.png) is a verified 1024 × 1024 PNG, below 2 MB. [Desktop screenshot](../submission-assets/feedluma-desktop.png) · [Mobile screenshot](../submission-assets/feedluma-mobile.png). These are real localhost previews with no deployment configured.
