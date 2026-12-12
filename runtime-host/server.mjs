import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.dirname(fileURLToPath(import.meta.url));

export function parseParentOrigin(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("APPBLOX_PARENT_ORIGIN is required.");
  let url;
  try { url = new URL(value); } catch { throw new Error("APPBLOX_PARENT_ORIGIN is invalid."); }
  if (url.origin !== value || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("APPBLOX_PARENT_ORIGIN must be a bare origin without credentials, path, query, or fragment.");
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1")
    throw new Error("APPBLOX_PARENT_ORIGIN must use HTTPS (HTTP is allowed only for localhost).");
  return url.origin;
}

export function securityHeaders(parentOrigin) {
  return {
    "Content-Security-Policy": [
      "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
      "connect-src 'self'", "frame-src 'self' about:", "object-src 'none'", "base-uri 'none'",
      "form-action 'none'", "frame-ancestors " + parentOrigin
    ].join("; "),
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=(), clipboard-write=()",
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"
  };
}

export function createRuntimeServer(parentOrigin) {
  const origin = parseParentOrigin(parentOrigin);
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://runtime.invalid");
    const headers = securityHeaders(origin);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { ...headers, Allow: "GET, HEAD" }).end(); return;
    }
    let file, contentType;
    if (url.pathname === "/") {
      const appId = url.searchParams.get("appId") ?? "";
      const version = url.searchParams.get("version") ?? "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(appId) || !/^[1-9][0-9]{0,8}$/.test(version)) {
        res.writeHead(400, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
        res.end(req.method === "HEAD" ? undefined : "A valid appId and version are required."); return;
      }
      file = "index.html"; contentType = "text/html; charset=utf-8";
    } else if (url.pathname === "/runtime.js") { file = "runtime.js"; contentType = "text/javascript; charset=utf-8";
    } else if (url.pathname === "/runtime.css") { file = "runtime.css"; contentType = "text/css; charset=utf-8";
    } else if (url.pathname === "/runtime-config.js") {
      const body = "window.AppBloxRuntimeConfig = Object.freeze({ parentOrigin: " + JSON.stringify(origin) + " });";
      res.writeHead(200, { ...headers, "Content-Type": "text/javascript; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : body); return;
    } else {
      res.writeHead(404, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : "Not found."); return;
    }
    try {
      const body = await readFile(path.join(root, file));
      res.writeHead(200, { ...headers, "Content-Type": contentType });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      res.writeHead(500, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : "Runtime host error.");
    }
  });
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  let parentOrigin;
  try { parentOrigin = parseParentOrigin(process.env.APPBLOX_PARENT_ORIGIN ?? ""); }
  catch (error) { process.stderr.write(error.message + "\n"); process.exit(1); }
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) { process.stderr.write("Invalid PORT.\n"); process.exit(1); }
  createRuntimeServer(parentOrigin).listen(port, "0.0.0.0", () => process.stdout.write("AppBlox isolated runtime listening on " + port + ".\n"));
}
