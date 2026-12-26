# Pivot levels 0.1.0

## Goal
Deliver a keyless, embeddable chart and a strict TypeScript ESM package and CLI for completed UTC daily and Monday-based weekly levels across ten venues.

## Decisions
- Normalize SDK daily candles, require complete contiguous source days and show gaps explicitly. Use previous close for Woodie and decimal arithmetic for venue rounding.
- Keep the plain browser script and iframe public only. Serve an allowlisted loopback API and support offline snapshot export.
- Limit placement to a single limit order per invocation. Use SDK signing and default attribution, explicit live confirmation and environment credentials. Atomically reserve global caps in a durable journal before submission, bind ownership to the credential identity and fail closed on ambiguous outcomes.

## Acceptance criteria
All venues supply validated data or an isolated error. All three methods, nearest levels, stale and error states render accessibly. Dry runs never call private endpoints. Live calls respect all four caps and cancel only verified owned orders. Publishable artifacts contain typed exports, CLI, browser assets, license and instructions.

## Test plan
Check hand-calculated formulas, UTC boundaries, invalid input, CLI, server, embeds, export, journal races and failures offline. Capture public and signed SDK traffic at local mocks for all venues. Check type safety, lint, build, packed installation and the live gate. Run only explicitly enabled keyless integration checks against public data.
