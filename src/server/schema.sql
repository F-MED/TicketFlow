BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS shows (
  id INTEGER PRIMARY KEY, date TEXT UNIQUE NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS seats (
  show_id INTEGER NOT NULL REFERENCES shows, code TEXT NOT NULL,
  cents INTEGER NOT NULL CHECK(cents > 0), blocked INTEGER NOT NULL CHECK(blocked IN (0,1)),
  PRIMARY KEY(show_id, code)
) STRICT;
CREATE TABLE IF NOT EXISTS queue (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL UNIQUE,
  show_id INTEGER NOT NULL REFERENCES shows, admitted INTEGER NOT NULL CHECK(admitted IN (0,1)),
  active_until INTEGER NOT NULL, UNIQUE(owner, show_id)
) STRICT;
CREATE INDEX IF NOT EXISTS queue_order ON queue(show_id,admitted,seq);
CREATE TABLE IF NOT EXISTS holds (
  token TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, show_id INTEGER NOT NULL,
  expires INTEGER NOT NULL, UNIQUE(token, show_id),
  FOREIGN KEY(owner,show_id) REFERENCES queue(owner,show_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS held_seats (
  show_id INTEGER NOT NULL, code TEXT NOT NULL, token TEXT NOT NULL,
  PRIMARY KEY(show_id,code),
  FOREIGN KEY(show_id,code) REFERENCES seats,
  FOREIGN KEY(token,show_id) REFERENCES holds(token,show_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS held_by_token ON held_seats(token);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
  show_id INTEGER NOT NULL REFERENCES shows, created INTEGER NOT NULL,
  total INTEGER NOT NULL CHECK(total>0), UNIQUE(id, show_id)
) STRICT;
CREATE INDEX IF NOT EXISTS order_history ON orders(owner,created DESC);
CREATE TABLE IF NOT EXISTS tickets (
  show_id INTEGER NOT NULL, code TEXT NOT NULL, order_id TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price>0),
  PRIMARY KEY(show_id,code),
  FOREIGN KEY(show_id,code) REFERENCES seats,
  FOREIGN KEY(order_id,show_id) REFERENCES orders(id,show_id)
) STRICT;
CREATE INDEX IF NOT EXISTS order_items ON tickets(order_id);
PRAGMA user_version = 1;
COMMIT;

