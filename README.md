# TicketFlow

[![Quality](https://github.com/F-MED/TicketFlow/actions/workflows/quality.yml/badge.svg)](https://github.com/F-MED/TicketFlow/actions/workflows/quality.yml)
[![Security](https://github.com/F-MED/TicketFlow/actions/workflows/security.yml/badge.svg)](https://github.com/F-MED/TicketFlow/actions/workflows/security.yml)

What happens when six buyers click the same concert seat at once? TicketFlow lets you try it. A five-minute hold protects each selection, and a database constraint lets exactly one ticket exist for that seat and date.

![Two premium seats selected for Nova Vale at Aurora Hall](docs/desktop.png)

[Mobile preview](docs/mobile.png) · [Database diagram and API](docs/architecture.md) · [Deployment and rollback](docs/deployment.md) · [CI runs](https://github.com/F-MED/TicketFlow/actions)

## Run locally

Use Node.js 24.15 or later in the 24.x line. All npm packages are development dependencies. The compiled server uses Node's built-in HTTP and SQLite modules.

```sh
git clone https://github.com/F-MED/TicketFlow.git
cd TicketFlow
npm ci --ignore-scripts
npm run dev
```

Open **http://127.0.0.1:3000**. The server seeds three performances, each with 140 seats across three price tiers. Changes persist in `data/ticketflow.sqlite`. Restart after editing the source to rebuild. For Docker, run `docker compose up --build --wait` and open the same address.

## Try the booking flow

1. Open the concert in a regular window and a private window. These represent different guests. Reserve A7 in the first. Watch the second map update within a few seconds.
2. Add a second seat. The countdown keeps its original deadline. The server calculates ticket prices and service fees.
3. Choose **Continue to checkout**, then **Simulate a decline**. The hold survives. Approve the demo payment and use **Print or save PDF** to keep the receipt.
4. Refresh and open **My tickets**. The order belongs to the browser session. No card details or email addresses are collected.
5. To see the waiting room, start the server with `CAPACITY=1` and use two browser profiles. Change date in the first profile to admit the waiting guest.

## Engineering decisions

| Problem                       | Approach                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| Simultaneous requests         | SQLite write transactions plus unique performance and seat keys                          |
| Lost checkout response        | A repeated checkout token returns the original order                                     |
| Stale checkout in another tab | Changing the cart rotates the token and closes outdated payment reviews                  |
| Abandoned sessions            | FIFO admission with a 30-second inactivity timeout and a fixed five-minute hold deadline |
| Untrusted prices              | The server reads integer prices from the seat inventory                                  |
| Repeatable tests              | An injected clock, temporary databases, worker threads and isolated Chromium sessions    |

A single-host deployment keeps the transaction boundary easy to inspect. Each active browser polls every four seconds. This is a simulated checkout for a fictional concert. Real payment collection, user accounts, ticket validation and multi-host scaling are outside this version.

## Verify

```sh
npx playwright install chromium
npm run verify
```

- `npm run check` type-checks the app and tests, then runs Biome.
- `npm run coverage` builds the project and runs Vitest with V8 coverage over every TypeScript module under `src/`. Open `coverage/index.html` for branch details.
- `npm run e2e` runs Playwright against the built app and an isolated in-memory database. The browser test exercises three guests, desktop and touch layouts, a payment decline, a retry and order history.
- The [race test](tests/store.test.ts) releases six workers against the same SQLite file and checks that five requests conflict and one ticket survives reopening the database.

Local verification on Node 24.22.1 passed 15 Vitest cases and one Playwright scenario. V8 recorded 343/343 lines, 409/409 statements, 75/75 functions and 236/236 branches in the TypeScript application. HTML, CSS, SQL and build tooling are outside that metric.

GitHub Actions runs quality checks, a container smoke test, npm advisory checks and CodeQL analysis of TypeScript and the workflows. Dependabot checks npm, Docker and action versions weekly. Test coverage and audit reports are attached to workflow runs.

## Project layout

| Directory                     | Contents                                                                  |
| ----------------------------- | ------------------------------------------------------------------------- |
| [src/server](src/server)      | Request validation, sessions, SQLite schema, seat holds, queue and orders |
| [src/web](src/web)            | Shared contracts, seat map, checkout and ticket history                   |
| [public](public)              | HTML, responsive CSS, icon and original AI-generated concert artwork      |
| [tests](tests) and [e2e](e2e) | Database, HTTP, DOM and browser tests                                     |
| [deploy](deploy)              | Example Nginx TLS proxy configuration                                     |

DM Sans is bundled locally from Fontsource. The build copies its SIL Open Font License to `/font-license.txt`.
