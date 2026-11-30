# Dependency notes

Maintained by the dependabot-update-reviewer agent. Records per-dependency review state and feature decisions so later reviews do not repeat work. Usage details come from the dependency map, not from this file.

## @atproto/lex
reviewed: 0.7.1 (2026-11-30)
fingerprint: 82c48f2692ea
- feature `xrpcStream()` (0.5.0): not relevant. The project calls only `getRecord` and `create` through `Client` in scripts/sync-standard-site-records.ts, and both return JSON.
- feature `xrpcSubscribe()` (0.6.0): not relevant. The project has no subscription or websocket code.
- feature `redirect` option on `Client` and XRPC requests (0.7.0): not relevant. The project does not set a redirect mode, and the default stays "follow".
- feature re-exported websocket connection errors (0.7.1): not relevant. The project has no subscription or websocket code.

## @playwright/test
reviewed: 1.65.1 (2026-11-28)
fingerprint: b16698046c25
- feature `testProject.default` (1.64.0): not relevant. playwright.config.ts has one active project (chromium); the others are commented out.
- feature `onlyFailures` reporter option (1.65.0): not relevant. playwright.config.ts uses the list reporter and @schalkneethling/axe-aggregate-reporter only.

## vitest
reviewed: 5.1.1 (2026-11-30)
fingerprint: 83fd7d742811
