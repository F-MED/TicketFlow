import { fee, limit, rows, type Seat, type Snapshot, type Ticket, tiers, width } from "./model.js";

const get = (id: string) => document.getElementById(id) as HTMLElement;
const button = (id: string) => get(id) as HTMLButtonElement;
const modal = document.querySelector("dialog") as HTMLDialogElement;
const content = get("dialog-content");
const currency = (value: number) => `$${(value / 100).toFixed(2)}`;
const tier = (seat: Seat) => tiers.find((t) => t.cents === seat.cents) as (typeof tiers)[number];
let state: Snapshot;
let pending = Promise.resolve();
function enqueue(work: () => Promise<void>) {
  pending = pending.then(work);
}
let offset = 0;
let reviewing: string | undefined;
let show = Number(location.hash.slice(1));
if (![1, 2, 3].includes(show)) show = 1;

function element(tag: string, text = "", style = "") {
  const el = document.createElement(tag);
  el.className = style;
  el.textContent = text;
  return el;
}
function action(label: string, run: () => void, style = "option") {
  const el = element("button", label, style);
  el.onclick = run;
  return el;
}

function date(id: number) {
  const iso = state.shows.find((s) => s.id === id)?.date;
  return `${new Date(`${iso}T12:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })} · 8:00 PM`;
}
function progress(step: number) {
  for (const i of [1, 2, 3]) {
    const el = get(`step${i}`);
    if (i === step) el.setAttribute("aria-current", "step");
    else el.removeAttribute("aria-current");
  }
}
function open(title: string, step = 1) {
  get("heading").textContent = title;
  content.replaceChildren();
  get("problem").textContent = "";
  progress(step);
  if (!modal.open) modal.showModal();
}
function close() {
  modal.close();
  reviewing = undefined;
  progress(1);
}
button("close").onclick = close;
modal.oncancel = close;

function receipt(order: Ticket) {
  const card = element("article");
  card.append(
    element("strong", "Nova Vale — Afterglow Tour"),
    element("p", `${date(order.show)} · Aurora Hall, Austin`),
    element("div", `Seats ${order.seats.join(", ")} · ${currency(order.total)}`),
    element("small", `Demo order ${order.id}`),
  );
  return card;
}
function tickets(orders: Ticket[], success = false) {
  reviewing = undefined;
  open(success ? "Booking confirmed" : "My tickets", success ? 3 : 1);
  if (!orders.length) content.append(element("p", "No bookings yet. Choose seats to get started."));
  else {
    content.append(
      ...orders.map(receipt),
      element(
        "p",
        "Demo tickets are saved in this browser for up to 30 days. Save a copy before clearing cookies.",
      ),
      action("Print or save PDF", () => window.print(), "primary"),
    );
  }
}

function countdown() {
  const hold = state?.hold;
  const timer = get("timer");
  timer.hidden = !hold;
  if (!hold) return;
  const seconds = Math.max(0, Math.ceil((hold.expires - Date.now() - offset) / 1000));
  timer.textContent = `Seats held for ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  if (reviewing) get("remaining").textContent = timer.textContent;
  if (!seconds) {
    button("checkout").disabled = true;
    if (reviewing) close();
    enqueue(() => sync());
  }
}
const mine = () => state.seats.filter((s) => s.status === "mine");
function select(code: string) {
  const target = show;
  enqueue(async () => {
    if (target !== show || state.position) return;
    const selected = mine().map((s) => s.code);
    const seats = selected.includes(code)
      ? selected.filter((c) => c !== code)
      : [...selected, code];
    if (seats.length > limit) {
      get("alert").textContent = "You can select up to 6 seats.";
      return;
    }
    await sync("select", { seats, token: state.hold?.token ?? null });
  });
}
function drawMap() {
  const map = get("seating");
  const focused = document.activeElement?.id;
  map.replaceChildren();
  for (const [index, row] of [...rows].entries()) {
    const line = element("div", "", "row");
    line.append(element("span", row));
    for (const [i, s] of state.seats.slice(index * width, (index + 1) * width).entries()) {
      if (i === 4 || i === 10) line.append(element("span"));
      const selected = s.status === "mine";
      const seat = action(
        selected ? "✓" : "",
        () => select(s.code),
        s.status === "open" ? tier(s).color : s.status,
      ) as HTMLButtonElement;
      seat.id = `seat-${s.code}`;
      seat.disabled = s.status === "taken";
      seat.title = `${s.code} · ${tier(s).name} · ${currency(s.cents)}${seat.disabled ? " · Unavailable" : ""}`;
      seat.setAttribute("aria-label", seat.title);
      seat.setAttribute("aria-pressed", String(selected));
      line.append(seat);
    }
    line.append(element("span", row));
    map.append(line);
  }
  if (focused?.startsWith("seat-")) get(focused).focus({ preventScroll: true });
  get("live").textContent = state.seats.some((s) => s.status === "open")
    ? "Live availability"
    : "No open seats";
}
function drawCart() {
  const seats = mine();
  const cart = get("cart");
  cart.replaceChildren();
  const total = seats.reduce((sum, s) => sum + s.cents + fee, 0);
  get("count").textContent = String(seats.length);
  get("total").textContent = currency(total);
  button("checkout").disabled = !seats.length;
  if (!seats.length) {
    const empty = element("div", "", "empty");
    empty.append(
      button("tickets").firstElementChild?.cloneNode(true) as Node,
      element("div", "No seats selected"),
      element("p", "Choose a seat on the map to begin."),
    );
    cart.append(empty);
  } else {
    for (const s of seats) {
      const item = element("div", "", "line item");
      const label = element("span", `Row ${s.code[0]} · Seat ${s.code.slice(1)}`);
      label.append(element("small", tier(s).name));
      const remove = action("×", () => select(s.code), "");
      remove.setAttribute("aria-label", `Remove ${s.code}`);
      item.append(label, element("span", currency(s.cents)), remove);
      cart.append(item);
    }
    const fees = element("div", "", "line");
    fees.append(element("small", "Service fees"), element("small", currency(fee * seats.length)));
    cart.append(fees);
  }
  countdown();
}
function render(next: Snapshot) {
  const previous = state;
  state = next;
  show = next.show;
  history.replaceState(null, "", `#${show}`);
  offset = next.now - Date.now();
  if (reviewing && reviewing !== next.hold?.token) close();
  if (
    previous?.hold &&
    !next.hold &&
    previous.show === show &&
    next.orders.length === previous.orders.length &&
    Date.now() + offset >= previous.hold.expires
  )
    get("alert").textContent = "Your hold expired. Select seats again.";
  button("tickets").disabled = false;
  button("date").disabled = false;
  get("date-label").textContent = date(show);
  get("booking").hidden = !!next.position;
  get("waiting").hidden = !next.position;
  if (next.position) {
    get("place").textContent = `Your position in line is ${next.position}.`;
    return;
  }
  if (
    JSON.stringify(previous?.seats) !== JSON.stringify(next.seats) ||
    get("live").textContent === "Reconnecting"
  )
    drawMap();
  if (!previous || previous.position || previous.hold?.token !== next.hold?.token) drawCart();
}

class Failure extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function api(operation: string, body: object) {
  const response = await fetch(`/api/${operation}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ show, ...body }),
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  if (!response.ok) throw new Failure(result.error, response.status);
  return result;
}

async function sync(operation = "state", body: object = {}) {
  try {
    if (operation !== "state") get("alert").textContent = "";
    const result = await api(operation, body);
    if (operation === "checkout") {
      tickets([result], true);
      render(await api("join", {}));
    } else render(result);
    if (get("alert").textContent?.startsWith("Connection")) get("alert").textContent = "";
  } catch (err) {
    const known = err instanceof Failure;
    if (known && [409, 410].includes(err.status)) {
      close();

      await sync("join", { resume: true });
      if (err.status === 410) return;
    }
    const message = known ? err.message : "Connection interrupted. Retrying automatically.";
    if (!known) get("live").textContent = "Reconnecting";
    get(modal.open ? "problem" : "alert").textContent = message;
  }
}

button("date").onclick = () => {
  open("Choose a performance");
  if (state.hold) content.append(element("p", "Switching dates releases your selected seats."));
  for (const choice of state.shows)
    content.append(
      action(date(choice.id) + (choice.id === show ? " ✓" : ""), () => {
        close();
        if (choice.id !== show) enqueue(() => sync("join", { show: choice.id }));
      }),
    );
};
button("tickets").onclick = () => tickets(state.orders);
button("checkout").onclick = () => {
  reviewing = state.hold?.token;
  const token = reviewing;
  open("Review & pay", 2);
  const remaining = element("p", get("timer").textContent as string);
  remaining.id = "remaining";
  const pay = (payment: string) => enqueue(() => sync("checkout", { payment, token }));
  content.append(
    element("h3", "Nova Vale — Afterglow Tour"),
    element("p", date(show)),
    element(
      "strong",
      "Seats " +
        mine()
          .map((s) => s.code)
          .join(", "),
    ),
    remaining,
    element("p", "Simulated payment including service fees. No money will be charged."),
    action(`Pay ${get("total").textContent}`, () => pay("approve"), "primary"),
    action("Simulate a decline", () => pay("decline")),
  );
};
for (const [style, name] of [
  ...tiers.map((t) => [t.color, `${t.name} $${t.cents / 100}`] as const),
  ["mine", "Selected"] as const,
  ["taken", "Unavailable"] as const,
]) {
  const key = element("span", name);
  key.prepend(element("i", "", style));
  get("legend").append(key);
}
setInterval(countdown, 1000);
setInterval(() => {
  if (!state || state.position || !document.hidden)
    enqueue(() => sync(state ? "state" : "join", { resume: true }));
}, 4000);
enqueue(() => sync("join", { resume: true }));
