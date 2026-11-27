// Local server for development: serves public/ and routes /api/* to the same
// handler Vercel runs. Start it with `npm run dev`.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public");
const PORT = Number(process.env.PORT || 3000);

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm", ".onnx": "application/octet-stream",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
};

const handler = (await import("../api/index.js")).default;

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    try { return await handler(req, res); }
    catch (e) { res.statusCode = 500; return res.end(String(e)); }
  }
  let file = path.join(pub, url.pathname === "/" ? "index.html" : url.pathname);
  if (!file.startsWith(pub)) { res.statusCode = 403; return res.end("no"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; return res.end("not found"); }
    res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
    res.end(data);
  });
}).listen(PORT, () => console.log("http://localhost:" + PORT));
