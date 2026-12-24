import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { server } from "./http.js";
import { Store } from "./store.js";

const dbPath = process.env.DB_PATH ?? "data/ticketflow.sqlite";
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error("PORT must be in the range 0 through 65535");
const capacity = Number(process.env.CAPACITY ?? 12);
if (!Number.isSafeInteger(capacity) || capacity < 1)
  throw new Error("CAPACITY must be a positive integer");
const origin = process.env.PUBLIC_ORIGIN;
if (origin && new URL(origin).origin !== origin)
  throw new Error("Use an origin without a trailing slash");
mkdirSync(dirname(dbPath), { recursive: true });
const store = new Store(dbPath, capacity);
export const app = server(store, new URL("../../dist/web/", import.meta.url), origin);
const host = process.env.HOST ?? "127.0.0.1";

app.listen(port, host, () => console.log(`TicketFlow on http://${host}:${port}`));

export function shutdown() {
  process.off("SIGINT", shutdown);
  process.off("SIGTERM", shutdown);
  app.close(() => store.db.close());
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, shutdown);
