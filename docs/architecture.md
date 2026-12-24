# How a seat becomes a ticket

The browser and HTTP server share the contracts in [model.ts](../src/web/model.ts). A single Node process serves a fixed set of assets and a small JSON API. The data model lives in [schema.sql](../src/server/schema.sql). The [store](../src/server/store.ts) owns queue admission, inventory and checkout. All money is integer USD cents.

## Storage

```mermaid
erDiagram
    SHOWS ||--|{ SEATS : offers
    SHOWS ||--o{ QUEUE : admits
    QUEUE ||--o| HOLDS : owns
    HOLDS ||--|{ HELD_SEATS : contains
    SEATS ||--o| HELD_SEATS : reserved
    SHOWS ||--o{ ORDERS : receives
    ORDERS ||--|{ TICKETS : issues
    SEATS ||--o| TICKETS : sold
    SHOWS {
        int id PK
        text date UK
    }
    SEATS {
        int show_id PK,FK
        text code PK
        int cents
        int blocked
    }
    QUEUE {
        int seq PK
        text owner UK
        int show_id FK
        int admitted
        int active_until
    }
    HOLDS {
        text token PK
        text owner FK,UK
        int show_id FK
        int expires
    }
    HELD_SEATS {
        int show_id PK,FK
        text code PK,FK
        text token FK
    }
    ORDERS {
        text id PK
        text token UK
        text owner
        int show_id FK
        int created
        int total
    }
    TICKETS {
        int show_id PK,FK
        text code PK,FK
        text order_id FK
        int price
    }
```

A fresh database seeds three dates starting on a Friday at least 60 days after initialization. The concert, venue and 8 PM local start are fixed demo content. Availability starts with a deterministic pattern of house seats held back. A seat's price belongs to the performance. Tickets keep a copy of the unit price. Each order includes $5 per seat in service fees. Historical orders survive queue cleanup.

## Concurrency contract

1. Each request takes a SQLite `BEGIN IMMEDIATE` transaction. The clock is read after acquiring the writer lock. Expired holds are deleted before reading inventory, and dependent rows cascade. Cleanup is lazy. It runs on traffic and commits with successful requests.
2. Every visitor has a random 32-byte session cookie. Only its digest is stored. The waiting room grants the earliest sequence numbers up to `CAPACITY` per show. Admitted and waiting browsers refresh every four seconds. An inactive session loses its place after 30 seconds unless it has a live hold.
3. One session can hold up to six seats on one date. Explicitly changing date releases the current selection. A reconnect follows the session's active date. Replacing seats requires the latest token. The replacement gets a new token and retains the original five-minute deadline. Bad updates roll back the full transaction.
4. Approval checks ownership and token, prices the actual held rows and writes the order and tickets. Deleting the queue entry releases its hold inside the same transaction. A unique key on `(show_id, code)` prevents duplicate tickets even if an application check regresses.
5. Retrying checkout with the same token and owner returns the existing order, even after queue removal. A declined demo payment leaves the selection intact. No external payment call occurs inside the transaction.

The tradeoff is serialized writes, including heartbeats. WAL allows concurrent readers, but one writer can hold up the process. Keep the database on a local disk. The [SQLite transaction reference](https://www.sqlite.org/lang_transaction.html) explains the locking modes. To handle a larger service, move inventory to a transactional server database, lock selected seat rows in stable order and separate queue admission from inventory updates. Real payments require a provider, webhook verification, durable reconciliation and a refund policy.

## HTTP contract

All booking calls use `POST`, same-origin `Origin`, `Content-Type: application/json` and the session cookie. Bodies are limited to 2,048 decoded characters. Times are epoch milliseconds. `GET /health` performs a database read. The static handler serves only allowlisted files.

| Path            | Example body                                             | Success                                            |
| --------------- | -------------------------------------------------------- | -------------------------------------------------- |
| `/api/join`     | `{"show":1,"resume":true}`                               | Snapshot for the active performance or a new place |
| `/api/join`     | `{"show":2}`                                             | Explicitly switch date                             |
| `/api/state`    | `{"show":1}`                                             | Refresh the heartbeat and seat map                 |
| `/api/select`   | `{"show":1,"seats":["A7","B7"],"token":null}`            | Snapshot with a hold                               |
| `/api/select`   | `{"show":1,"seats":[],"token":"current-token"}`          | Release all selected seats                         |
| `/api/checkout` | `{"show":1,"token":"current-token","payment":"approve"}` | Order with id, show, seats and total               |

`position=0` means admitted. Waiting visitors receive a positive one-based position and an empty seat list. Use `payment="decline"` to exercise the 402 path. Errors have an `error` message. Codes include 400 for invalid input, 403 for cross-origin or waiting callers, 409 for conflicts, 410 for a lost place and 413 for oversized bodies. On 409, refresh and review the selection. On 410, rejoin with `resume=true`. If checkout times out, retry the same token or open My tickets.

## Boundaries

The application is a portfolio demo. There is no identity recovery, fraud screening, inventory administration, email delivery, gate validation or payment processing. The cookie expires after 30 days. Clearing it loses access to those orders. Order rows remain on disk until the operator retires the dataset. Dates do not roll over automatically. Seed a fresh demo database for another run and keep the previous volume if its history matters.
