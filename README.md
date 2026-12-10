# Story Contract

Catch missing Storybook states and removed story links before merge. One command and no browser, account, runtime dependencies, or network calls.

A full-page Checkout story doesn't tell you whether **Payment failed** has its own story. Story Contract checks that the exact ID you committed to still exists in [Storybook's generated index](https://storybook.js.org/docs/api/main-config/main-config-indexers). Give it an index from your base branch as well, and it catches old IDs that vanished (including renames that break deep links).

## Try it

Requires Node.js 20 or later. From this source directory:

```sh
node bin/story-contract.mjs --index examples/index.json --contract examples/contract.json
```

For your own project, build Storybook using its existing build command. Use the resulting `storybook-static/index.json` (or the index in your configured output directory). To find the right ID, open the corresponding story and look for `?path=/story/<id>` in its URL, or search the generated index.

Save a small `story-contract.json` next to the project's source:

```json
{
  "version": 1,
  "required": [
    { "id": "checkout--loading", "label": "Checkout / Loading" },
    { "id": "checkout--payment-failed", "label": "Checkout / Payment failed" }
  ]
}
```

Each item needs an exact story `id`. The human-readable `label` is optional. Documentation entries aren't stories. A page-level story won't cover a separate required ID.

## Check pull requests

Keep a copy of the generated index from a successful build of your target branch. Build Storybook for the proposed change, then add a CI step that passes both indexes:

```sh
node bin/story-contract.mjs --index storybook-static/index.json --contract story-contract.json --baseline baseline/index.json
```

Use a baseline from the actual target branch, not the PR under review. The baseline is optional for required-state checks. Omit the contract if you only want to check for removed links. New story IDs are reported but never fail the check on their own. If you move or rename a story, consider keeping its original ID to preserve links.

A deliberate removal can be documented in the contract with a reason:

```json
{
  "version": 1,
  "required": [{ "id": "checkout--loading" }],
  "allowRemoved": [
    { "id": "checkout--legacy-error", "reason": "The old payment provider was retired." }
  ]
}
```

An allowed removal can't also be marked required. A removal without an exception still fails even if a new story with the same display name exists under another ID.

Example output:

```text
MISSING  Checkout / Payment failed (checkout--payment-failed)
REMOVED  profile--edit (existing story links may break)
FAIL: 1/2 required stories present; 1 unexpected removals.
```

Flags: `--json` returns machine-readable results; `--help` shows usage. Exit codes: **0** pass, **1** missing states or unexpected removals, **2** invalid or unreadable input (reported to stderr even with `--json`).

## Scope

Story Contract checks the generated story inventory, not UI behavior. It doesn't render components, validate whether a story really depicts its declared state, check accessibility, or scan inbound links. Keep your interaction tests, visual checks, and accessibility checks. Older Storybook configurations that only emit `stories.json` aren't supported.

`npm test` runs the CLI tests. `npm pack` creates a local installable tarball; nothing needs to be published to use it. MIT licensed.
