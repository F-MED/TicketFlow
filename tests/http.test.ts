import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { server } from "../src/server/http.js";
import { Store } from "../src/server/store.js";

const assets = new URL("../dist/web/", import.meta.url);
async function fixture(origin?: string) {
  const store = new Store(":memory:");
  const app = server(store, assets, origin).listen(0, "127.0.0.1");
  await once(app, "listening");
  const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const get = (path: string) => fetch(url + path);
  const post = (path: string, body = '{"show":1}', headers: Record<string, string> = {}) =>
    fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: origin ?? url, ...headers },
      body,
    });
  return {
    get,
    post,
    store,
    stop: () => {
      app.close();
      app.closeAllConnections();
      store.db.close();
    },
  };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
test("allowlisted files, policies, parser, cookie and origin checks", async ({
  onTestFinished,
}) => {
  const { get, post, stop, store } = await fixture();
  onTestFinished(stop);
  expect(await (await get("/health")).json()).toEqual({ ok: true });
  for (const path of [
    "/",
    "/app.js?cache=1",
    "/app.css",
    "/hero.png",
    "/font.woff2",
    "/font-license.txt",
    "/icon.svg",
    "/model.js",
  ]) {
    const response = await get(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    await response.arrayBuffer();
  }
  expect((await get("/server/store.js")).status).toBe(404);
  expect((await post("/")).status).toBe(405);
  expect((await post("/api/join", undefined, { origin: "https://other.example" })).status).toBe(
    403,
  );
  expect((await post("/api/join", "{}", { "Content-Type": "text/plain" })).status).toBe(403);
  for (const invalid of ["{", "[]", "null", "12"])
    expect((await post("/api/join", invalid)).status).toBe(400);
  expect((await post("/api/join", "a".repeat(2100))).status).toBe(413);
  const response = await post("/api/join", undefined, { cookie: "other=2; ticketflow=invalid" });
  const cookie = String(response.headers.get("set-cookie")).split(";")[0] as string;
  expect(cookie).toMatch(/^ticketflow=[a-f0-9]{64}$/);
  const res = await post("/api/state", undefined, { cookie });
  expect(res.status).toBe(200);
  expect(res.headers.has("set-cookie")).toBe(false);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(store, "request").mockImplementation(() => {
    throw Error("private");
  });
  const broken = await post("/api/join");
  expect(broken.status).toBe(500);
  expect(await broken.text()).not.toContain("private");
  expect(log).toHaveBeenCalled();
});
test("secure cookie when behind HTTPS", async ({ onTestFinished }) => {
  const { post, stop } = await fixture("https://tickets.example");
  onTestFinished(stop);
  expect((await post("/api/join")).headers.get("set-cookie")).toMatch(
    /^__Host-ticketflow=.*HttpOnly; SameSite=Strict; Secure/,
  );
});
test("reject invalid configuration then start and gracefully stop", async () => {
  vi.stubEnv("PORT", "-1");
  await expect(import("../src/server/main.js")).rejects.toThrow("PORT");
  vi.resetModules();
  vi.stubEnv("PORT", "65536");
  await expect(import("../src/server/main.js")).rejects.toThrow("PORT");
  vi.resetModules();
  vi.stubEnv("PORT", "invalid");
  await expect(import("../src/server/main.js")).rejects.toThrow("PORT");
  vi.resetModules();
  vi.stubEnv("PORT", undefined);
  vi.stubEnv("CAPACITY", "0");
  await expect(import("../src/server/main.js")).rejects.toThrow("CAPACITY");
  vi.resetModules();
  vi.stubEnv("CAPACITY", undefined);
  vi.stubEnv("PUBLIC_ORIGIN", "https://demo.example/");
  await expect(import("../src/server/main.js")).rejects.toThrow("origin");
  vi.resetModules();
  vi.stubEnv("PUBLIC_ORIGIN", undefined);
  vi.stubEnv("HOST", undefined);
  vi.stubEnv("PORT", "0");
  vi.stubEnv("DB_PATH", ":memory:");
  const { app, shutdown } = await import("../src/server/main.js");
  await once(app, "listening");
  expect(app.listening).toBe(true);
  const stopped = once(app, "close");
  shutdown();
  await stopped;
  expect(app.listening).toBe(false);
});
