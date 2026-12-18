# Feedluma

Feedluma keeps the output of a data application tied to a finalized, policy-governed source. The reference policy covers Bangladesh’s national electricity-access observation for 2022. It permits a distribution switch from World Bank WDI to UN SDG 7.1.1 while explicitly preserving their shared World Bank lineage.

The app reads the finalized Clarke V2 Registry and the matching Adjudicator decision and consumed grant. The live pilot switched from World Bank v0 to UN electricity v1. Reviewers can inspect the data, grant and receipt links without connecting a wallet.

[Live reviewer demo](https://feedluma.vercel.app) · [On-chain verification](docs/verification.md)

## Run locally

Use Node 24 LTS and Python 3.12.

```sh
npm ci
npm run dev
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.lock
python -m pip check
GENVM_VERSION=v0.6.0-rc14 genvm-lint check contracts/adjudicator_v2.py
GENVM_VERSION=v0.6.0-rc14 genvm-lint check contracts/activation_registry.py
GENVM_VERSION=v0.6.0-rc14 python -m pytest -q tests/direct
python scripts/probe_clarke.py dry-run
```

The last command is a read-only network simulation. The direct suite uses in-memory storage, synthetic evidence and mocked message delivery. The browser suite has both an unconfigured reviewer preview and an explicitly mocked Clarke RPC fixture.

The default addresses in `src/deployment.json` are the verified Clarke V2 pair. Override the public identifiers in `.env.local` only for an isolated test. The Vite development server and Vercel use the same evidence handler. Vercel’s production build is `npm run build` with `dist` as static output and `api/observation.ts` as a Node function. No wallet secret or API key belongs in browser settings.

## Project guides

- [Architecture and deployment sequence](docs/architecture.md)
- [Security boundaries and test obligations](docs/security.md)
- [Wallet-free reviewer walkthrough](docs/reviewer.md)
- [Verification record](docs/verification.md)
- [Projects submission package](submission-assets/submission.md)

[MIT license](LICENSE)
