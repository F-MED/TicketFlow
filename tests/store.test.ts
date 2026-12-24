import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Store } from "../src/server/store.js";
import type { Snapshot } from "../src/web/model.js";

let store: Store, now: number;
beforeEach(() => {
  now = Date.UTC(2027, 0, 1);
  store = new Store(":memory:", 2, () => now);
});
afterEach(() => store.db.close());
const call = (who: string, action = "join", data: object = {}) =>
  store.request(who, action, { show: 1, ...data }) as Snapshot;
const select = (who: string, seats: unknown, token: string | null = null) =>
  call(who, "select", { seats, token });
test("catalog, isolation, all-or-nothing update and non-renewable expiry", () => {
  const first = call("a");
  expect(first.shows).toHaveLength(3);
  expect(first.seats).toHaveLength(140);
  call("b");
  const token = select("a", ["A7"]).hold?.token;
  expect(call("b", "state").seats.find((s) => s.code === "A7")?.status).toBe("taken");
  expect(() => select("b", ["A8", "A7"])).toThrow("unavailable");
  expect(call("b").hold).toBeNull();
  now += 280000;
  const cart = select("a", ["A7", "A8"], token);
  expect(cart.hold?.expires).toBe(now + 20000);
  expect(cart.hold?.token).not.toBe(token);
  expect(() => call("a", "checkout", { token, payment: "approve" })).toThrow("changed");
  now += 20000;
  expect(() => call("a", "checkout", { token: cart.hold?.token, payment: "approve" })).toThrow(
    "expired",
  );
  call("b");
  expect(select("b", ["A7"]).hold).toBeTruthy();
});
test("order is priced by server, durable, private and retry-safe", () => {
  call("a");
  call("b");
  const token = select("a", ["J8", "D7", "A7"]).hold?.token;
  const pay = (owner: string, payment: string) =>
    call(owner, "checkout", { token, payment, total: 0 });
  expect(() => pay("a", "decline")).toThrow("declined");
  expect(() => pay("a", "??")).toThrow("demo payment");
  expect(() => pay("b", "approve")).toThrow("changed");
  const order = pay("a", "approve");
  expect(order).toMatchObject({ seats: ["A7", "D7", "J8"], total: 32000 });
  expect(pay("a", "approve")).toEqual(order);
  expect(call("a").orders).toEqual([order]);
  expect(call("b").orders).toEqual([]);
  expect(() => select("b", ["A7"])).toThrow("unavailable");
  expect(() => store.db.prepare("INSERT INTO tickets SELECT * FROM tickets").run()).toThrow(
    "UNIQUE",
  );
});
test("invalid actions and input cannot change inventory", () => {
  expect(() => call("a", "join", { show: "1" })).toThrow("Unknown performance");
  expect(() => call("a", "state")).toThrow("rejoin");
  const snapshot = call("a");
  expect(() => call("a", "nope")).toThrow("Unknown action");
  for (const list of [null, "A7", ["A7", "A7"], [7], ["1", "2", "3", "4", "5", "6", "7"]])
    expect(() => select("a", list)).toThrow("six");
  for (const code of ["X1", snapshot.seats.find((s) => s.status === "taken")?.code])
    expect(() => select("a", [code])).toThrow("unavailable");
  expect(() => call("a", "checkout", { token: null })).toThrow("first");
  const hold = select("a", ["A7"]).hold;
  expect(select("a", [], hold?.token).hold).toBeNull();
});
test("FIFO per date, heartbeat timeout, active holds keep a place", () => {
  store.capacity = 1;
  call("a");
  select("a", ["A7"]);
  expect(call("b").position).toBe(1);
  expect(call("c").position).toBe(2);
  expect(() => select("c", ["A8"])).toThrow("admission");
  now += 25000;
  call("b");
  call("c");
  now += 10000;
  expect(call("c").position).toBe(2);
  expect(call("a", "join", { show: 2 }).hold).toBeNull();
  expect(call("c").position).toBe(1);
  expect(call("b").position).toBe(0);
  now += 25000;
  call("c", "state");
  now += 5000;
  expect(call("c", "state").position).toBe(0);
  expect(select("c", ["A7"]).hold).toBeTruthy();
});
test("six independent SQLite connections race for one ticket", async () => {
  const folder = mkdtempSync("data-race-");
  const file = join(folder, "db.sqlite");
  const initial = new Store(file);
  initial.db.close();
  const workers = Array.from(
    { length: 6 },
    (_, owner) =>
      new Worker(new URL("./racer.mjs", import.meta.url), {
        workerData: { file, owner: String(owner) },
        execArgv: [],
      }),
  );
  try {
    await Promise.all(workers.map((w) => once(w, "message")));
    const results = Promise.all(workers.map((w) => once(w, "message")));
    for (const w of workers) w.postMessage("go");
    const outcomes = (await results).flat();
    expect(outcomes.filter((v) => v === 409)).toHaveLength(5);
    expect(outcomes).toContainEqual(expect.objectContaining({ seats: ["A7"] }));
    const reopened = new Store(file);
    expect(reopened.db.prepare("SELECT count(*) AS n FROM tickets").get()?.n).toBe(1);
    reopened.db.close();
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20000);
