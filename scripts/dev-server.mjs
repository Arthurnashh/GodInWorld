// Local dev server: simulates the Vercel rewrites + static public/ + API function.
import http from "node:http"
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const PUBLIC_DIR = join(ROOT, "public")
const ENV_FILE = join(ROOT, ".env.local")

if (existsSync(ENV_FILE)) {
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!m) continue
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "")
  }
}

const { handle } = await import("../api/[...route].js")

const PORT = Number(process.env.PORT || 8787)
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname)
  if (rel === "/") rel = "/index.html"
  if (rel === "/admin" || rel === "/admin/") rel = "/admin/index.html"
  if (rel === "/download") rel = "/download.html"
  if (rel === "/chat" || rel === "/chat/") rel = "/chat/index.html"
  const target = resolve(join(PUBLIC_DIR, normalize(rel)))
  if (!(target === PUBLIC_DIR || target.startsWith(PUBLIC_DIR + sep))) { res.writeHead(403); res.end("forbidden"); return }
  if (!existsSync(target) || !statSync(target).isFile()) { res.writeHead(404, { "content-type": "text/plain" }); res.end("not found"); return }
  const st = statSync(target)
  res.writeHead(200, { "content-type": MIME[extname(target).toLowerCase()] || "application/octet-stream", "content-length": st.size, "cache-control": "no-store" })
  if (req.method === "HEAD") { res.end(); return }
  createReadStream(target).pipe(res)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`)
  const path = url.pathname
  try {
    let apiRoute = null
    if (path === "/health") apiRoute = ["health"]
    else if (path.startsWith("/__auth/")) apiRoute = ["auth", ...path.slice("/__auth/".length).split("/")]
    else if (path.startsWith("/__admin/")) apiRoute = ["admin", ...path.slice("/__admin/".length).split("/")]
    else if (path.startsWith("/__site/")) apiRoute = ["site", ...path.slice("/__site/".length).split("/")]
    else if (path.startsWith("/api/")) apiRoute = path.slice("/api/".length).split("/")
    if (apiRoute) {
      req.query = { ...Object.fromEntries(url.searchParams), route: apiRoute.filter(Boolean) }
      req.url = url.pathname + url.search
      return await handle(req, res)
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end("method not allowed"); return }
    return serveStatic(req, res, path)
  } catch (e) {
    if (!res.headersSent) { res.writeHead(500, { "content-type": "text/plain" }); res.end("internal error") }
    else try { res.end() } catch {}
  }
})
server.listen(PORT, "127.0.0.1", () => console.log(`[giw-web] http://127.0.0.1:${PORT}/`))
