# Verification for 0.1.0

- Node 24: 17 CLI tests passed. These run the command in subprocesses.
- The packed npm tarball installed without network access in a clean directory. Its installed binary passed the example contract.
- A scratch project built with Storybook 10.6.10 and the HTML/Vite renderer generated the indexes for an integration check. The original build passed the two-state contract (exit 0). Renaming the `PaymentFailed` export to `PaymentRetry` and rebuilding produced a missing required state, a removed link, and an added ID (exit 1). The restricted test runner needed a harness-only fallback for Storybook's network-interface enumeration. Neither the CLI nor the Storybook-generated JSON was modified for this check.

No CastLori data or code was used. Windows and other Storybook versions were not tested in this run.
