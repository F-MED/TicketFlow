// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Problem, Store } from "../src/server/store.js";

let store: Store;
let offline = false;
const el = (selector: string) => document.querySelector(selector) as HTMLElement;
const settle = () => vi.advanceTimersByTimeAsync(0);
const click = async (selector: string) => {
  el(selector).click();
  await settle();
};
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  offline = false;
  store = new Store(":memory:", 1, () => Date.now());
  document.body.innerHTML =
    readFileSync("public/index.html", "utf8").split("<body>")[1]?.split("</body>")[0] ?? "";
  history.replaceState(null, "", "/#1");
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal("print", vi.fn());
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (offline) throw Error("Disconnected");
    try {
      const reply = store.request("me", path.slice(5), JSON.parse(String(init.body)));
      return Response.json(reply);
    } catch (error) {
      if (error instanceof Problem)
        return Response.json({ error: error.message }, { status: error.status });
      throw error;
    }
  });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  store.db.close();
});
async function start() {
  await import("../src/web/app.js");
  await settle();
}
test("checkout, rejection, receipt and history", async () => {
  await start();
  await click("#tickets");
  expect(el("dialog").textContent).toContain("No bookings");
  await click("#close");
  el("#seat-A7").focus();
  await click("#seat-A7");
  expect(document.activeElement?.id).toBe("seat-A7");
  await click("#seat-D7");
  await click("#cart button");
  expect(el("#total").textContent).toBe("$100.00");
  await click("#checkout");
  await vi.advanceTimersByTimeAsync(1000);
  expect(el("#remaining").textContent).toContain("4:59");
  await click("dialog .option");
  expect(el("#problem").textContent).toContain("declined");
  await click("dialog .primary");
  expect(el("#heading").textContent).toBe("Booking confirmed");
  await click("dialog .primary");
  expect(window.print).toHaveBeenCalled();
  await click("#close");
  await click("#tickets");
  expect(el("article").textContent).toContain("Seats D7");
});
test("toggle and cap selection, change dates and expire hold during checkout", async () => {
  history.replaceState(null, "", "/#invalid");
  await start();
  await click("#date");
  await click("dialog .option");
  for (const id of ["A7", "A8", "B7", "B8", "C7", "C8", "D7"]) await click(`#seat-${id}`);
  expect(el("#alert").textContent).toContain("6 seats");
  await click("#seat-A8");
  expect(el("#count").textContent).toBe("5");
  await click("#date");
  expect(el("dialog").textContent).toContain("releases");
  await click("dialog .option:nth-of-type(2)");
  expect(location.hash).toBe("#2");
  expect(el("#count").textContent).toBe("0");
  await click("#seat-A7");
  await click("#checkout");
  vi.setSystemTime(Date.now() + 299000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(el("#alert").textContent).toContain("expired");
  expect(el("dialog").hasAttribute("open")).toBe(false);
});
test("line admission, disconnect, recovery and stale inventory", async () => {
  store.request("other", "join", { show: 1 });
  await start();
  expect(el("#place").textContent).toContain("1");
  await vi.advanceTimersByTimeAsync(32000);
  expect(el("#booking").hidden).toBe(false);
  offline = true;
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("#alert").textContent).toContain("Connection");
  offline = false;
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("#alert").textContent).toBe("");
  store.request("me", "select", { show: 1, token: null, seats: ["B8"] });
  await click("#seat-A7");
  expect(el("#alert").textContent).toContain("changed");
  expect(el("#count").textContent).toBe("1");
  store.request("me", "join", { show: 2 });
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("#count").textContent).toBe("0");
});
test("retry on initial failure and guard expired checkout", async () => {
  offline = true;
  await start();
  offline = false;
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("#live").textContent).toBe("Live availability");
  await click("#seat-A7");
  await click("#checkout");
  store.request("me", "join", { show: 3 });
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("dialog").hasAttribute("open")).toBe(false);
});
test("a stale tab follows another date without releasing the active hold", async () => {
  await start();
  await click("#seat-A7");
  await click("#checkout");
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("dialog").hasAttribute("open")).toBe(true);
  const snapshot = store.request("me", "state", { show: 1 });
  if (!("hold" in snapshot)) throw Error("Missing snapshot");
  store.request("me", "select", { show: 1, token: snapshot.hold?.token, seats: ["D8"] });
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("dialog").hasAttribute("open")).toBe(false);
  store.request("me", "join", { show: 2 });
  store.request("me", "select", { show: 2, token: null, seats: ["B7"] });
  await vi.advanceTimersByTimeAsync(4000);
  expect(location.hash).toBe("#2");
  expect(el("#seat-B7").getAttribute("aria-pressed")).toBe("true");
});
test("a rapid click from a previous date cannot reserve a seat on the new one", async () => {
  await start();
  await click("#date");
  el("dialog .option:nth-of-type(2)").click();
  el("#seat-A7").click();
  await settle();
  expect(el("#count").textContent).toBe("0");
  store.db.exec("UPDATE seats SET blocked=1");
  await vi.advanceTimersByTimeAsync(4000);
  expect(el("#live").textContent).toBe("No open seats");
});
test("a background tab skips polls but still expires its cart", async () => {
  await start();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  try {
    await click("#seat-A7");
    const observed = vi.spyOn(store, "request");
    await vi.advanceTimersByTimeAsync(4000);
    expect(observed).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 295000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(el("#count").textContent).toBe("0");
    expect(el("#alert").textContent).toContain("expired");
  } finally {
    hidden.mockRestore();
  }
});
