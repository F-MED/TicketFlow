import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { Problem, type Store } from "./store.js";

async function payload(req: IncomingMessage) {
  let body = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    body += part;
    if (body.length > 2048) throw new Problem("Body too large.", 413);
  }
  try {
    const data = JSON.parse(body);
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  throw new Problem("Expected a JSON object.");
}

export function server(store: Store, root: URL, origin?: string) {
  const files = new Map<string, [string, Buffer]>();
  for (const [file, mime] of Object.entries({
    "index.html": "text/html; charset=utf-8",
    "app.css": "text/css",
    "app.js": "text/javascript",
    "model.js": "text/javascript",
    "hero.png": "image/png",
    "font.woff2": "font/woff2",
    "font-license.txt": "text/plain",
    "icon.svg": "image/svg+xml",
  })) {
    files.set(`/${file}`, [mime, readFileSync(new URL(file, root))]);
  }
  const secure = origin?.startsWith("https://");
  const key = secure ? "__Host-ticketflow" : "ticketflow";
  return createServer(async (req, res) => {
    const path = String(req.url).replace(/\?.*$/, "");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
      if (req.method === "GET") {
        if (path === "/health") {
          store.db.prepare("SELECT 1 FROM shows").get();
          res.end('{"ok":true}');
          return;
        }
        const asset = files.get(path === "/" ? "/index.html" : path);
        if (!asset) throw new Problem("Not found.", 404);
        res.setHeader("Content-Type", asset[0]);
        res.end(asset[1]);
        return;
      }
      if (req.method !== "POST" || !path.startsWith("/api/"))
        throw new Problem("Method not allowed.", 405);
      if (
        req.headers.origin !== (origin ?? `http://${req.headers.host}`) ||
        req.headers["content-type"] !== "application/json"
      )
        throw new Problem("Expected same-origin JSON.", 403);
      const data = await payload(req);
      const cookie = req.headers.cookie
        ?.split(/;\s*/)
        .find((c) => c.startsWith(`${key}=`))
        ?.slice(key.length + 1);
      let session = cookie;
      if (!session || !/^[a-f0-9]{64}$/.test(session)) {
        session = randomBytes(32).toString("hex");
        res.setHeader(
          "Set-Cookie",
          `${key}=${session}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`,
        );
      }
      const owner = createHash("sha256").update(session).digest("hex");
      res.end(JSON.stringify(store.request(owner, path.slice(5), data)));
    } catch (error) {
      if (error instanceof Problem) {
        res.statusCode = error.status;
        res.end(JSON.stringify({ error: error.message }));
      } else {
        console.error(error);
        res.statusCode = 500;
        res.end('{"error":"Service unavailable. Please retry."}');
      }
    }
  });
}
