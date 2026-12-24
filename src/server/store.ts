import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  fee,
  limit,
  rows,
  type Seat,
  type Show,
  type Snapshot,
  type Ticket,
  tiers,
  width,
} from "../web/model.js";

export class Problem extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export class Store {
  db: DatabaseSync;
  capacity: number;
  clock: () => number;

  constructor(file: string, capacity = 12, clock = Date.now) {
    this.db = new DatabaseSync(file);
    this.capacity = capacity;
    this.clock = clock;
    this.db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
    this.db.exec(readFileSync(join(import.meta.dirname, "schema.sql"), "utf8"));
    this.transaction((now) => {
      if (this.db.prepare("SELECT 1 FROM shows").get()) return;
      const start = new Date(now + 60 * 86400000);
      start.setUTCDate(start.getUTCDate() + ((12 - start.getUTCDay()) % 7));
      const insert = this.db.prepare("INSERT INTO seats VALUES (?,?,?,?)");
      for (let id = 1; id <= 3; id++) {
        const date = new Date(start.getTime() + (id - 1) * 86400000).toISOString().slice(0, 10);
        this.db.prepare("INSERT INTO shows VALUES (?,?)").run(id, date);
        for (const [r, row] of [...rows].entries()) {
          for (let n = 1; n <= width; n++) {
            const tier = tiers[r < 3 ? 0 : r < 7 ? 1 : 2];
            const blocked =
              (r * 37 + n * 11 + id * 19) % 23 < (r < 4 ? 8 : 4) && n !== 7 && n !== 8;
            insert.run(id, row + n, tier.cents, Number(blocked));
          }
        }
      }
    });
  }

  transaction<T>(fn: (now: number) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn(this.clock());
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  // The selection token is a revision. A stale tab must never pay for a different cart.
  request(owner: string, action: string, input: Record<string, unknown>): Snapshot | Ticket {
    return this.transaction((now) => {
      const db = this.db;
      db.prepare("DELETE FROM holds WHERE expires<=?").run(now);
      db.prepare(
        "DELETE FROM queue WHERE active_until<=? AND owner NOT IN (SELECT owner FROM holds)",
      ).run(now);
      const shows = db.prepare("SELECT * FROM shows ORDER BY id").all() as unknown as Show[];
      let show = shows.find((item) => item.id === input.show)?.id;
      if (!show) throw new Problem("Unknown performance.");
      // Automatic recovery follows the active tab without discarding its hold.
      if (action === "join" && input.resume === true) {
        const active = db.prepare("SELECT show_id FROM queue WHERE owner=?").get(owner);
        if (active) show = Number(active.show_id);
      }
      const history = () =>
        (
          db
            .prepare(
              "SELECT id,show_id AS show,total FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC",
            )
            .all(owner) as unknown as Omit<Ticket, "seats">[]
        ).map((order) => ({
          ...order,
          seats: db
            .prepare(
              "SELECT code FROM tickets WHERE order_id=? ORDER BY substr(code,1,1),length(code),code",
            )
            .all(order.id)
            .map((s) => String(s.code)),
        }));
      if (action === "checkout" && typeof input.token === "string") {
        const paid = db
          .prepare("SELECT id FROM orders WHERE token=? AND owner=? AND show_id=?")
          .get(input.token, owner, show);
        if (paid) return history().find((o) => o.id === paid.id) as Ticket;
      }
      if (action === "join") {
        // A deliberate date change gives up both the old place and any pending seats.
        db.prepare("DELETE FROM queue WHERE owner=? AND show_id<>?").run(owner, show);
        db.prepare(
          "INSERT OR IGNORE INTO queue(owner,show_id,admitted,active_until) VALUES (?,?,0,?)",
        ).run(owner, show, now + 30000);
      }
      const refreshed = db
        .prepare("UPDATE queue SET active_until=? WHERE owner=? AND show_id=?")
        .run(now + 30000, owner, show);
      if (!refreshed.changes) throw new Problem("Please rejoin this performance.", 410);
      db.prepare(`UPDATE queue SET admitted=1 WHERE seq IN
 (SELECT seq FROM queue WHERE show_id=? AND admitted=0 ORDER BY seq LIMIT
 (SELECT max(0,?-count(*)) FROM queue WHERE show_id=? AND admitted=1))`).run(
        show,
        this.capacity,
        show,
      );
      const entry = db.prepare("SELECT seq,admitted FROM queue WHERE owner=?").get(owner);
      const position = entry?.admitted
        ? 0
        : Number(
            db
              .prepare("SELECT count(*) AS n FROM queue WHERE show_id=? AND admitted=0 AND seq<=?")
              .get(show, Number(entry?.seq))?.n,
          );
      const current = () =>
        db.prepare("SELECT token,expires FROM holds WHERE owner=?").get(owner) as
          | { token: string; expires: number }
          | undefined;
      const hold = current();
      const inventory = () =>
        db
          .prepare(`SELECT s.code,s.cents, CASE
 WHEN t.code IS NOT NULL OR s.blocked=1 THEN 'taken'
 WHEN h.owner=? THEN 'mine' WHEN h.owner IS NULL THEN 'open' ELSE 'taken' END AS status
 FROM seats s LEFT JOIN tickets t USING(show_id,code)
 LEFT JOIN held_seats a USING(show_id,code) LEFT JOIN holds h ON h.token=a.token
 WHERE s.show_id=? ORDER BY substr(s.code,1,1),length(s.code),s.code`)
          .all(owner, show) as unknown as Seat[];
      if (action === "select" || action === "checkout") {
        if (position) throw new Problem("Wait for admission.", 403);
        if (input.token !== (hold?.token ?? null))
          throw new Problem("Your selection expired or changed. Review your seats.", 409);
        if (action === "select") {
          const codes = input.seats;
          if (
            !Array.isArray(codes) ||
            codes.length > limit ||
            new Set(codes).size !== codes.length ||
            codes.some((x) => typeof x !== "string")
          )
            throw new Problem("Choose up to six different seats.");
          const available = inventory().filter((s) => s.status !== "taken");
          if (codes.some((code) => !available.some((s) => s.code === code)))
            throw new Problem("A seat is unavailable. Choose another.", 409);
          db.prepare("DELETE FROM holds WHERE owner=?").run(owner);
          if (codes.length) {
            const token = randomUUID();
            db.prepare("INSERT INTO holds VALUES (?,?,?,?)").run(
              token,
              owner,
              show,
              hold?.expires ?? now + 300000,
            );
            for (const code of codes)
              db.prepare("INSERT INTO held_seats VALUES (?,?,?)").run(show, code, token);
          }
        } else {
          if (!hold) throw new Problem("Select seats first.");
          if (input.payment === "decline")
            throw new Problem("Demo payment declined. Try again.", 402);
          if (input.payment !== "approve") throw new Problem("Choose a demo payment.");
          const items = inventory().filter((s) => s.status === "mine");
          const total = items.reduce((sum, s) => sum + s.cents + fee, 0);
          const id = randomUUID();
          db.prepare("INSERT INTO orders VALUES (?,?,?,?,?,?)").run(
            id,
            hold.token,
            owner,
            show,
            now,
            total,
          );
          for (const s of items)
            db.prepare("INSERT INTO tickets VALUES (?,?,?,?)").run(show, s.code, id, s.cents);
          db.prepare("DELETE FROM queue WHERE owner=?").run(owner);
          return { id, show, seats: items.map((s) => s.code), total };
        }
      } else if (action !== "join" && action !== "state") throw new Problem("Unknown action.", 404);
      return {
        shows,
        show,
        now,
        position,
        seats: position ? [] : inventory(),
        hold: current() ?? null,
        orders: history(),
      };
    });
  }
}
