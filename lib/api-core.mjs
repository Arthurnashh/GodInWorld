// God in World - serverless API (Vercel Functions + Supabase PostgREST)
// Implements the same contract used by the landing page, web chat and admin panel:
//   /__auth/*   -> /api/auth/*
//   /__admin/*  -> /api/admin/*
//   /__site/*   -> /api/site/*
// Rewrites live in vercel.json.

import { randomBytes, scryptSync, timingSafeEqual, createHash, randomUUID } from "node:crypto"

const COOKIE = "inf_session"
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const ROLES = ["admin", "user"]
const PLANS = ["free", "pro", "team"]
const STATUSES = ["active", "suspended"]
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SITE_MODEL_NAME = process.env.GIWWEB_MODEL_NAME || "GodCoded 6.1"
const AI_ENDPOINT = process.env.GIWWEB_AI_ENDPOINT || "https://text.pollinations.ai/openai"
const AI_MODEL = process.env.GIWWEB_AI_MODEL || "openai"
const MEMORY_HINTS = [
  /\b(lembr[ae]|memoriz[ae]|guarde?|anote?|n[aã]o esque[cç]a)\b/i,
  /\b(meu nome [ée]|me chamo|eu me chamo|pode me chamar|eu sou (o|a|um|uma)|eu tenho \d+ anos|meu anivers[aá]rio|eu moro|eu trabalho|eu estudo|minha profiss[aã]o|eu gosto de|eu odeio|eu prefiro|minha esposa|meu marido|meu namorado|minha namorada|meu filho|minha filha|meu cachorro|meu gato)\b/i,
]

const now = () => Date.now()
const hashToken = (t) => createHash("sha256").update(String(t)).digest("hex")

function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(String(password), salt, 64).toString("hex")
  return { salt, hash }
}
function verifyPassword(password, salt, hash) {
  try {
    const a = Buffer.from(scryptSync(String(password), String(salt), 64).toString("hex"), "hex")
    const b = Buffer.from(String(hash), "hex")
    return a.length === b.length && timingSafeEqual(a, b)
  } catch { return false }
}

/* ------------------------------ Supabase REST ------------------------------ */
function sbUrl() { return String(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "") }
function sbKey() { return String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "") }

function assertEnv() {
  if (!sbUrl() || !sbKey()) {
    throw Object.assign(new Error("Banco de dados nao configurado no servidor (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)."), { status: 500 })
  }
}

async function pg(path, { method = "GET", body, prefer } = {}) {
  assertEnv()
  const headers = {
    apikey: sbKey(),
    authorization: `Bearer ${sbKey()}`,
    "content-type": "application/json",
    accept: "application/json",
  }
  if (prefer) headers.prefer = prefer
  let r
  try {
    r = await fetch(`${sbUrl()}/rest/v1/${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
    })
  } catch (e) {
    throw Object.assign(new Error("Sem conexao com o Supabase: " + (e?.message || e)), { status: 502 })
  }
  const text = await r.text()
  let data = null
  if (text) { try { data = JSON.parse(text) } catch { data = text } }
  if (!r.ok) {
    const msg = (data && (data.message || data.error || data.hint)) || `Supabase HTTP ${r.status}`
    const err = new Error(String(msg))
    err.status = r.status === 409 ? 409 : 500
    throw err
  }
  return { data, headers: r.headers }
}

const enc = (v) => encodeURIComponent(String(v))
async function select(table, query = "") {
  const { data } = await pg(query ? `${table}?${query}` : table)
  return Array.isArray(data) ? data : []
}
async function selectOne(table, query) {
  const rows = await select(table, `${query}&limit=1`)
  return rows[0] || null
}
async function insertOne(table, row) {
  const { data } = await pg(table, { method: "POST", body: row, prefer: "return=representation" })
  return Array.isArray(data) ? data[0] : data
}
async function updateRows(table, filter, patch) {
  const { data } = await pg(`${table}?${filter}`, { method: "PATCH", body: patch, prefer: "return=representation" })
  return Array.isArray(data) ? data : []
}
async function deleteRows(table, filter) {
  await pg(`${table}?${filter}`, { method: "DELETE", prefer: "return=minimal" })
}

/* ------------------------------ HTTP helpers ------------------------------ */
function sendJson(res, status, payload) {
  if (res.headersSent) { try { res.end() } catch {} ; return }
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  })
  res.end(body)
}
function fail(res, status, message) { sendJson(res, status, { error: message }) }
function failStatus(status, message) { return Object.assign(new Error(message), { status }) }
function parseCookies(req) {
  const out = {}
  const raw = req.headers?.cookie || ""
  for (const part of raw.split(";")) {
    const i = part.indexOf("=")
    if (i < 0) continue
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()) } catch {}
  }
  return out
}
async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body)
    if (!raw.trim()) return {}
    try { return JSON.parse(raw) } catch { throw failStatus(400, "JSON invalido.") }
  }
  return await new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on("data", (c) => {
      size += c.length
      if (size > 13 * 1024 * 1024) { reject(failStatus(413, "Payload muito grande.")); try { req.destroy() } catch {} ; return }
      chunks.push(c)
    })
    req.on("end", () => {
      if (!chunks.length) return resolve({})
      try {
        const txt = Buffer.concat(chunks).toString("utf8")
        resolve(txt.trim() ? JSON.parse(txt) : {})
      } catch { reject(failStatus(400, "JSON invalido.")) }
    })
    req.on("error", reject)
  })
}

/* ------------------------------ validation ------------------------------ */
function validateName(name) {
  const n = String(name || "").trim()
  if (n.length < 2) throw failStatus(400, "Informe seu nome (minimo 2 caracteres).")
  if (n.length > 80) throw failStatus(400, "Nome muito longo (maximo 80 caracteres).")
  return n
}
function validateEmail(email) {
  const e = String(email || "").trim().toLowerCase()
  if (e.length > 160 || !EMAIL_RE.test(e)) throw failStatus(400, "E-mail invalido.")
  return e
}
function validatePassword(pw) {
  const p = String(pw || "")
  if (p.length < 8) throw failStatus(400, "A senha precisa ter pelo menos 8 caracteres.")
  if (p.length > 200) throw failStatus(400, "Senha muito longa.")
  return p
}

/* ------------------------------ serializers ------------------------------ */
function publicUser(row, extra = {}) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    plan: row.plan,
    status: row.status,
    notes: row.notes || "",
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastLoginAt: row.last_login_at ? Number(row.last_login_at) : null,
    ...(row.active_sessions !== undefined ? { activeSessions: Number(row.active_sessions) } : {}),
    ...extra,
  }
}
function publicChat(row) {
  return {
    id: row.id,
    sessionID: row.id,
    title: row.title || "Novo chat",
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}
function publicMemory(row) {
  return { id: row.id, content: row.content, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) }
}
function publicMessage(row) {
  let sources = []
  try { sources = typeof row.sources === "string" ? JSON.parse(row.sources || "[]") : (row.sources || []) } catch { sources = [] }
  return {
    id: row.id,
    role: row.role,
    text: row.content || "",
    reasoning: row.reasoning || "",
    sources,
    error: row.error || "",
    createdAt: Number(row.created_at),
  }
}

/* ------------------------------ sessions ------------------------------ */
function cookieHeader(req, token, maxAgeSec) {
  const proto = req.headers["x-forwarded-proto"] || ""
  const secure = proto === "https" ? "; Secure" : ""
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`
}
async function currentSession(req) {
  const token = parseCookies(req)[COOKIE]
  if (!token) return null
  const th = hashToken(token)
  const row = await selectOne("sessions", `token_hash=eq.${enc(th)}`)
  if (!row) return null
  const t = now()
  if (Number(row.expires_at) < t) { await deleteRows("sessions", `token_hash=eq.${enc(th)}`); return null }
  const user = await selectOne("users", `id=eq.${enc(row.user_id)}`)
  if (!user) { await deleteRows("sessions", `token_hash=eq.${enc(th)}`); return null }
  if (t - Number(row.last_seen_at) > 60_000) {
    await updateRows("sessions", `token_hash=eq.${enc(th)}`, { last_seen_at: t }).catch(() => {})
  }
  return { tokenHash: th, row, user }
}
function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim().slice(0, 80)
}
async function createSession(req, user) {
  await deleteRows("sessions", `expires_at=lt.${now()}`).catch(() => {})
  const token = randomBytes(32).toString("base64url")
  const th = hashToken(token)
  const t = now()
  await insertOne("sessions", {
    token_hash: th,
    user_id: user.id,
    created_at: t,
    expires_at: t + SESSION_TTL_MS,
    last_seen_at: t,
    user_agent: String(req.headers["user-agent"] || "").slice(0, 240),
    ip: clientIp(req),
  })
  return { token, cookie: cookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)) }
}
async function audit(actor, action, targetId = null, detail = "") {
  try {
    await insertOne("audit", {
      actor_id: actor?.id || null,
      actor_email: actor?.email || "system",
      action,
      target_id: targetId,
      detail: String(detail || "").slice(0, 500),
      created_at: now(),
    })
  } catch {}
}

/* ------------------------------ auth routes ------------------------------ */
async function handleAuth(req, res, path, method) {
  if (path === "/__auth/me" && method === "GET") {
    const sess = await currentSession(req)
    if (!sess) return fail(res, 401, "Nao autenticado.")
    return sendJson(res, 200, { data: publicUser(sess.user) })
  }

  if (path === "/__auth/register" && method === "POST") {
    const b = await readBody(req)
    const name = validateName(b.name)
    const email = validateEmail(b.email)
    const password = validatePassword(b.password)
    const existing = await selectOne("users", `email=eq.${enc(email)}`)
    if (existing) return fail(res, 409, "Ja existe uma conta com este e-mail.")
    const { salt, hash } = hashPassword(password)
    const t = now()
    const id = "usr_" + randomBytes(8).toString("hex")
    const wantedPlan = String(b.plan || "free").trim().toLowerCase()
    const plan = PLANS.includes(wantedPlan) ? wantedPlan : "free"
    const user = await insertOne("users", {
      id, name, email, password_hash: hash, salt, role: "user", plan,
      status: "active", notes: "", created_at: t, updated_at: t,
    })
    const { cookie } = await createSession(req, user)
    await audit(user, "account.register", id, `Conta criada - ${email}`)
    res.setHeader("set-cookie", cookie)
    return sendJson(res, 201, { data: publicUser(user) })
  }

  if (path === "/__auth/login" && method === "POST") {
    const b = await readBody(req)
    const email = String(b.email || "").trim().toLowerCase()
    const password = String(b.password || "")
    if (!email || !password) return fail(res, 400, "Informe e-mail e senha.")
    const user = await selectOne("users", `email=eq.${enc(email)}`)
    if (!user || !verifyPassword(password, user.salt, user.password_hash)) {
      return fail(res, 401, "E-mail ou senha incorretos.")
    }
    if (user.status === "suspended") return fail(res, 403, "Conta suspensa. Fale com o administrador.")
    const t = now()
    await updateRows("users", `id=eq.${enc(user.id)}`, { last_login_at: t, updated_at: t })
    const freshUser = await selectOne("users", `id=eq.${enc(user.id)}`)
    const { cookie } = await createSession(req, freshUser)
    const ua = String(req.headers["user-agent"] || "").slice(0, 70)
    await audit(freshUser, "account.login", freshUser.id, `E-mail ${freshUser.email} - IP ${clientIp(req) || "local"}${ua ? " - " + ua : ""}`)
    res.setHeader("set-cookie", cookie)
    return sendJson(res, 200, { data: publicUser(freshUser) })
  }

  if (path === "/__auth/logout" && method === "POST") {
    const sess = await currentSession(req)
    if (sess) {
      await deleteRows("sessions", `token_hash=eq.${enc(sess.tokenHash)}`)
      await audit(sess.user, "account.logout", sess.user.id, `Sessao encerrada - ${sess.user.email}`)
    }
    res.setHeader("set-cookie", cookieHeader(req, "", 0))
    return sendJson(res, 200, { ok: true })
  }

  if (path === "/__auth/me" && method === "PATCH") {
    const sess = await currentSession(req)
    if (!sess) return fail(res, 401, "Nao autenticado.")
    const b = await readBody(req)
    const user = sess.user
    let name = user.name
    let { salt, hash } = user
    if (b.name !== undefined) name = validateName(b.name)
    let passwordChanged = false
    if (b.newPassword !== undefined && String(b.newPassword).length > 0) {
      if (!verifyPassword(String(b.currentPassword || ""), user.salt, user.password_hash)) {
        return fail(res, 400, "Senha atual incorreta.")
      }
      const pw = validatePassword(b.newPassword)
      const r = hashPassword(pw)
      salt = r.salt; hash = r.hash; passwordChanged = true
    }
    const updated = await updateRows("users", `id=eq.${enc(user.id)}`, {
      name, password_hash: hash, salt, updated_at: now(),
    })
    await audit(user, passwordChanged ? "account.password_change" : "account.profile_update", user.id, passwordChanged ? "Senha alterada" : "Perfil atualizado")
    return sendJson(res, 200, { data: publicUser(updated[0] || { ...user, name }) })
  }

  return fail(res, 404, "Rota nao encontrada.")
}

/* ------------------------------ admin routes ------------------------------ */
async function handleAdmin(req, res, path, method, url) {
  const sess = await currentSession(req)
  if (!sess) return fail(res, 401, "Nao autenticado.")
  if (sess.user.role !== "admin" || sess.user.status !== "active") return fail(res, 403, "Acesso restrito a administradores.")
  const admin = sess.user
  const t = now()

  if (path === "/__admin/stats" && method === "GET") {
    const users = await select("users", "select=id,name,email,role,plan,status,created_at&order=created_at.desc")
    const sessions = await select("sessions", "select=user_id,expires_at,last_seen_at")
    const activeSessions = sessions.filter((s) => Number(s.expires_at) > t)
    const planMap = new Map()
    const roleMap = new Map()
    for (const u of users) {
      planMap.set(u.plan, (planMap.get(u.plan) || 0) + 1)
      roleMap.set(u.role, (roleMap.get(u.role) || 0) + 1)
    }
    const plans = [...planMap.entries()].map(([plan, n]) => ({ plan, n }))
    const roles = [...roleMap.entries()].map(([role, n]) => ({ role, n }))
    const recent = users.slice(0, 6).map((u) => ({
      id: u.id, name: u.name, email: u.email, role: u.role, plan: u.plan, status: u.status, createdAt: Number(u.created_at),
    }))
    return sendJson(res, 200, {
      data: {
        users: users.length,
        active: users.filter((u) => u.status === "active").length,
        suspended: users.filter((u) => u.status === "suspended").length,
        admins: users.filter((u) => u.role === "admin").length,
        pro: users.filter((u) => u.plan === "pro" || u.plan === "team").length,
        new7: users.filter((u) => Number(u.created_at) > t - 7 * 864e5).length,
        sessions: activeSessions.length,
        online: activeSessions.filter((s) => Number(s.last_seen_at) > t - 5 * 60 * 1000).length,
        plans, roles, recent,
      },
    })
  }

  if (path === "/__admin/users" && method === "GET") {
    const qs = String(url.searchParams.get("q") || "").trim().toLowerCase()
    const role = url.searchParams.get("role") || ""
    const status = url.searchParams.get("status") || ""
    const plan = url.searchParams.get("plan") || ""
    const users = await select("users", "select=*&order=created_at.desc")
    const sessions = await select("sessions", "select=user_id,expires_at,last_seen_at")
    const activeByUser = new Map()
    const onlineSet = new Set()
    for (const s of sessions) {
      if (Number(s.expires_at) <= t) continue
      activeByUser.set(s.user_id, (activeByUser.get(s.user_id) || 0) + 1)
      if (Number(s.last_seen_at) > t - 5 * 60 * 1000) onlineSet.add(s.user_id)
    }
    let rows = users
    if (qs) rows = rows.filter((u) => (u.name || "").toLowerCase().includes(qs) || (u.email || "").toLowerCase().includes(qs) || String(u.id).toLowerCase().includes(qs))
    if (role) rows = rows.filter((u) => u.role === role)
    if (status) rows = rows.filter((u) => u.status === status)
    if (plan) rows = rows.filter((u) => u.plan === plan)
    return sendJson(res, 200, {
      data: rows.map((u) => publicUser(u, { activeSessions: activeByUser.get(u.id) || 0, online: onlineSet.has(u.id) })),
      total: rows.length,
    })
  }

  if (path === "/__admin/users" && method === "POST") {
    if (url.searchParams.get("revoke") === "1" && url.searchParams.get("id")) {
      const target = await selectOne("users", `id=eq.${enc(url.searchParams.get("id"))}`)
      if (!target) return fail(res, 404, "Usuario nao encontrado.")
      await deleteRows("sessions", `user_id=eq.${enc(target.id)}`)
      if (target.id === admin.id) {
        const fresh = await createSession(req, target)
        res.setHeader("set-cookie", fresh.cookie)
      }
      await audit(admin, "admin.user.revoke_sessions", target.id, target.email)
      return sendJson(res, 200, { ok: true })
    }
    const b = await readBody(req)
    const name = validateName(b.name)
    const email = validateEmail(b.email)
    const password = validatePassword(b.password ?? "infinite1234")
    const role = ROLES.includes(b.role) ? b.role : "user"
    const plan = PLANS.includes(b.plan) ? b.plan : "free"
    const status = STATUSES.includes(b.status) ? b.status : "active"
    const existing = await selectOne("users", `email=eq.${enc(email)}`)
    if (existing) return fail(res, 409, "Ja existe uma conta com este e-mail.")
    const { salt, hash } = hashPassword(password)
    const id = "usr_" + randomBytes(8).toString("hex")
    const user = await insertOne("users", {
      id, name, email, password_hash: hash, salt, role, plan, status,
      notes: String(b.notes || "").slice(0, 500), created_at: t, updated_at: t,
    })
    await audit(admin, "admin.user.create", id, `${email} - ${role}/${plan}/${status}`)
    return sendJson(res, 201, { data: publicUser(user) })
  }

  const userMatch = path.match(/^\/__admin\/users\/([^/]+)$/) || (path === "/__admin/users" && url.searchParams.get("id") ? [null, url.searchParams.get("id")] : null)
  if (userMatch && method === "PATCH") {
    const id = decodeURIComponent(userMatch[1])
    const target = await selectOne("users", `id=eq.${enc(id)}`)
    if (!target) return fail(res, 404, "Usuario nao encontrado.")
    const b = await readBody(req)
    const next = {
      name: b.name !== undefined ? validateName(b.name) : target.name,
      email: b.email !== undefined ? validateEmail(b.email) : target.email,
      role: b.role !== undefined ? (ROLES.includes(b.role) ? b.role : target.role) : target.role,
      plan: b.plan !== undefined ? (PLANS.includes(b.plan) ? b.plan : target.plan) : target.plan,
      status: b.status !== undefined ? (STATUSES.includes(b.status) ? b.status : target.status) : target.status,
      notes: b.notes !== undefined ? String(b.notes).slice(0, 500) : (target.notes || ""),
      password_hash: target.password_hash,
      salt: target.salt,
    }
    if (next.email !== target.email) {
      const clash = await selectOne("users", `email=eq.${enc(next.email)}`)
      if (clash) return fail(res, 409, "Ja existe uma conta com este e-mail.")
    }
    if (target.id === admin.id) {
      if (next.status !== "active") return fail(res, 400, "Voce nao pode suspender a propria conta.")
      if (next.role !== "admin") return fail(res, 400, "Voce nao pode remover seu proprio acesso de administrador.")
    }
    if (target.role === "admin" && target.status === "active" && (next.role !== "admin" || next.status !== "active")) {
      const admins = await select("users", "select=id&role=eq.admin&status=eq.active")
      if (admins.length <= 1) return fail(res, 400, "E preciso manter pelo menos um administrador ativo.")
    }
    let passwordChanged = false
    if (b.password !== undefined && String(b.password).length > 0) {
      const pw = validatePassword(b.password)
      const r = hashPassword(pw)
      next.password_hash = r.hash; next.salt = r.salt
      passwordChanged = true
    }
    const updated = await updateRows("users", `id=eq.${enc(target.id)}`, {
      name: next.name, email: next.email, role: next.role, plan: next.plan, status: next.status,
      notes: next.notes, password_hash: next.password_hash, salt: next.salt, updated_at: t,
    })
    if (next.status === "suspended" || passwordChanged) {
      await deleteRows("sessions", `user_id=eq.${enc(target.id)}`).catch(() => {})
    }
    const detail = []
    for (const k of ["name", "email", "role", "plan", "status"]) if (String(target[k] ?? "") !== String(next[k] ?? "")) detail.push(`${k}: ${target[k]} -> ${next[k]}`)
    if (next.notes !== (target.notes || "")) detail.push("notas atualizadas")
    if (passwordChanged) detail.push("senha redefinida")
    await audit(admin, "admin.user.update", target.id, detail.join("; ") || "sem alteracoes")
    return sendJson(res, 200, { data: publicUser(updated[0] || { ...target, ...next }) })
  }

  if (userMatch && method === "DELETE") {
    const id = decodeURIComponent(userMatch[1])
    const target = await selectOne("users", `id=eq.${enc(id)}`)
    if (!target) return fail(res, 404, "Usuario nao encontrado.")
    if (target.id === admin.id) return fail(res, 400, "Voce nao pode excluir a propria conta.")
    if (target.role === "admin" && target.status === "active") {
      const admins = await select("users", "select=id&role=eq.admin&status=eq.active")
      if (admins.length <= 1) return fail(res, 400, "E preciso manter pelo menos um administrador ativo.")
    }
    await deleteRows("users", `id=eq.${enc(target.id)}`)
    await audit(admin, "admin.user.delete", target.id, target.email)
    return sendJson(res, 200, { ok: true })
  }

  const revokeMatch = path.match(/^\/__admin\/users\/([^/]+)\/revoke-sessions$/)
  if (revokeMatch && method === "POST") {
    const id = decodeURIComponent(revokeMatch[1])
    const target = await selectOne("users", `id=eq.${enc(id)}`)
    if (!target) return fail(res, 404, "Usuario nao encontrado.")
    await deleteRows("sessions", `user_id=eq.${enc(target.id)}`)
    if (target.id === admin.id) {
      const fresh = await createSession(req, target)
      res.setHeader("set-cookie", fresh.cookie)
    }
    await audit(admin, "admin.user.revoke_sessions", target.id, target.email)
    return sendJson(res, 200, { ok: true })
  }

  if (path === "/__admin/audit" && method === "GET") {
    const limit = Math.max(1, Math.min(300, Number(url.searchParams.get("limit") || 80)))
    const rows = await select("audit", `select=*&order=id.desc&limit=${limit}`)
    return sendJson(res, 200, {
      data: rows.map((r) => ({
        id: r.id, actorId: r.actor_id, actorEmail: r.actor_email, action: r.action,
        targetId: r.target_id, detail: r.detail, createdAt: Number(r.created_at),
      })),
    })
  }

  return fail(res, 404, "Rota nao encontrada.")
}

/* ------------------------------ site/chat routes ------------------------------ */
function cleanInline(text, max) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, max)
}
async function maybeRemember(user, text) {
  let t = cleanInline(text, 320)
  if (!t || t.length < 8) return null
  if (/\?\s*$/.test(t)) return null
  if (/^(qual|quem|onde|quando|como|por que|porque|o que|voc[eê] (lembra|sabe|conhece)|lembra|voc[eê] se lembra|me diga|repita)/i.test(t)) return null
  if (!MEMORY_HINTS.some((re) => re.test(t))) return null
  t = t.replace(/\s*(lembre[- ]se disso|lembre disso|memorize isso|guarde isso|anote isso)[.!]?\s*$/i, "").trim()
  const clean = t.replace(/^(por favor[,:\s]*|lembre[- ]se( de)?( que)?[:,]?\s*|memorize[:,]?\s*|guarde[:,]?\s*|anote[:,]?\s*)/i, "").trim()
  if (clean.length < 4) return null
  const content = clean.slice(0, 280)
  const rows = await select("memories", `select=*&user_id=eq.${enc(user.id)}&content=ilike.${enc(content)}&limit=1`)
  const existing = rows.find((r) => r.content.toLowerCase() === content.toLowerCase())
  if (existing) {
    const updated = await updateRows("memories", `id=eq.${enc(existing.id)}`, { updated_at: now() })
    return publicMemory(updated[0] || { ...existing, updated_at: now() })
  }
  const countRows = await select("memories", `select=id&user_id=eq.${enc(user.id)}&limit=120`)
  if (countRows.length >= 120) return null
  const id = "mem_" + randomBytes(8).toString("hex")
  const t0 = now()
  const row = await insertOne("memories", { id, user_id: user.id, content, created_at: t0, updated_at: t0 })
  return publicMemory(row)
}

function sseStart(res) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    "connection": "keep-alive",
    "x-accel-buffering": "no",
  })
  res.write(": ok\n\n")
}
function sseSend(res, type, payload) {
  if (res.writableEnded) return
  try { res.write("data: " + JSON.stringify({ type, ...payload }) + "\n\n") } catch {}
}

async function callAI(messages) {
  const r = await fetch(AI_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: AI_MODEL, messages, stream: false, private: true }),
    signal: AbortSignal.timeout(55000),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`Provedor de IA HTTP ${r.status}: ${text.slice(0, 200)}`)
  let j
  try { j = JSON.parse(text) } catch { return text.trim() }
  const content = j?.choices?.[0]?.message?.content
  if (typeof content === "string") return content
  if (Array.isArray(content)) return content.map((p) => p?.text || "").join("")
  if (typeof j === "string") return j
  throw new Error("Resposta invalida do provedor de IA.")
}

async function handleGuestChat(req, res) {
  const cookie = String(req.headers.cookie || "")
  if (/(?:^|;\s*)giw_guest_used=1/.test(cookie)) {
    return fail(res, 429, "Crie uma conta grátis para continuar conversando.")
  }
  const b = await readBody(req)
  const text = String(b.text || "").trim().slice(0, 4000)
  const files = Array.isArray(b.files) ? b.files.filter((f) => f && typeof f.uri === "string" && f.uri.startsWith("data:image/")).slice(0, 3) : []
  if (!text && !files.length) return fail(res, 400, "Mensagem vazia.")

  const displayText = text || "Analise a imagem enviada."
  const system = "Voce e o GodCoded, a IA do God in World. Responda em portugues do Brasil, de forma direta, prestativa e natural. Use markdown quando ajudar (codigo, listas, titulos). Nunca invente fatos que voce nao sabe."
    + (files.length ? "\n\nO usuario anexou uma imagem, mas este canal web ainda nao processa imagens; peca com gentileza que descreva em texto ou use o app desktop." : "")
  const aiMessages = [{ role: "system", content: system }, { role: "user", content: files.length ? displayText + "\n[Imagem anexada - nao visivel no canal web]" : displayText }]

  res.setHeader("set-cookie", "giw_guest_used=1; Max-Age=86400; Path=/; HttpOnly; SameSite=Lax" + (req.headers.host && !/localhost|127\.0\.0\.1/.test(req.headers.host) ? "; Secure" : ""))
  sseStart(res)
  sseSend(res, "meta", { chatID: null, guest: true, model: SITE_MODEL_NAME })
  try {
    const answer = String(await callAI(aiMessages) || "").trim()
    const chunkSize = 90
    for (let i = 0; i < answer.length; i += chunkSize) {
      sseSend(res, "delta", { text: answer.slice(i, i + chunkSize) })
      if (i + chunkSize < answer.length) await new Promise((r) => setTimeout(r, 12))
    }
    const saved = { id: "guest_" + randomBytes(8).toString("hex"), role: "assistant", text: answer, reasoning: "", sources: [], error: "", createdAt: now() }
    sseSend(res, "done", { message: saved, guest: true })
    try { res.end() } catch {}
  } catch (e) {
    const errMsg = String(e?.name === "TimeoutError" ? "A resposta demorou demais e foi interrompida." : (e?.message || "Falha ao gerar resposta.")).slice(0, 400)
    sseSend(res, "error", { message: errMsg })
    try { res.end() } catch {}
  }
}

async function handleSite(req, res, path, method, url) {
  if (path === "/__site/model" && method === "GET") {
    return sendJson(res, 200, { data: { name: SITE_MODEL_NAME, web: true } })
  }
  if ((path === "/__site/guest-chat" || path === "/__site/guest-chat/") && method === "POST") {
    return await handleGuestChat(req, res)
  }
  const sess = await currentSession(req)
  if (!sess) return fail(res, 401, "Nao autenticado.")
  const user = sess.user
  const t = now()

  /* memories */
  const memQueryId = url.searchParams.get("id")
  if (path === "/__site/memories" && method === "GET" && !memQueryId) {
    const rows = await select("memories", `select=*&user_id=eq.${enc(user.id)}&order=updated_at.desc&limit=120`)
    return sendJson(res, 200, { data: rows.map(publicMemory) })
  }
  if (path === "/__site/memories" && method === "POST" && !memQueryId) {
    const b = await readBody(req)
    const content = cleanInline(b.content, 280)
    if (content.length < 3) return fail(res, 400, "Escreva o que devo lembrar.")
    const rows = await select("memories", `select=*&user_id=eq.${enc(user.id)}&content=ilike.${enc(content)}&limit=1`)
    const existing = rows.find((r) => r.content.toLowerCase() === content.toLowerCase())
    if (existing) {
      const updated = await updateRows("memories", `id=eq.${enc(existing.id)}`, { updated_at: t })
      return sendJson(res, 200, { data: publicMemory(updated[0] || { ...existing, updated_at: t }) })
    }
    const all = await select("memories", `select=id&user_id=eq.${enc(user.id)}&limit=120`)
    if (all.length >= 120) return fail(res, 400, "Limite de 120 memorias atingido. Apague algumas.")
    const id = "mem_" + randomBytes(8).toString("hex")
    const row = await insertOne("memories", { id, user_id: user.id, content, created_at: t, updated_at: t })
    return sendJson(res, 201, { data: publicMemory(row) })
  }
  const memMatch = path.match(/^\/__site\/memories\/([^/]+)$/) || (path === "/__site/memories" && memQueryId ? [null, memQueryId] : null)
  if (memMatch && method === "DELETE") {
    const mid = decodeURIComponent(memMatch[1])
    const row = await selectOne("memories", `id=eq.${enc(mid)}&user_id=eq.${enc(user.id)}`)
    if (!row) return fail(res, 404, "Memoria nao encontrada.")
    await deleteRows("memories", `id=eq.${enc(mid)}&user_id=eq.${enc(user.id)}`)
    return sendJson(res, 200, { ok: true })
  }

  /* chats */
  const chatQueryId = url.searchParams.get("id")
  if (path === "/__site/chats" && method === "GET" && !chatQueryId) {
    const rows = await select("chats", `select=*&user_id=eq.${enc(user.id)}&order=updated_at.desc&limit=80`)
    return sendJson(res, 200, { data: rows.map(publicChat) })
  }
  if (path === "/__site/chats" && method === "POST" && !chatQueryId) {
    const b = await readBody(req)
    const title = cleanInline(b.title || "Novo chat", 80) || "Novo chat"
    const id = "chat_" + randomBytes(8).toString("hex")
    const row = await insertOne("chats", { id, user_id: user.id, title, created_at: t, updated_at: t })
    return sendJson(res, 201, { data: publicChat(row) })
  }

  const msgMatch = path.match(/^\/__site\/chats\/([^/]+)\/messages$/) || (path === "/__site/chats" && chatQueryId && url.searchParams.get("messages") === "1" ? [null, chatQueryId] : null)
  const stopMatch = path.match(/^\/__site\/chats\/([^/]+)\/stop$/) || (path === "/__site/chats" && chatQueryId && url.searchParams.get("stop") === "1" ? [null, chatQueryId] : null)
  const chatMatch = path.match(/^\/__site\/chats\/([^/]+)$/) || (path === "/__site/chats" && chatQueryId && !url.searchParams.has("messages") && !url.searchParams.has("stop") ? [null, chatQueryId] : null)

  if (stopMatch && method === "POST") {
    const cid = decodeURIComponent(stopMatch[1])
    const row = await selectOne("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`)
    if (!row) return fail(res, 404, "Conversa nao encontrada.")
    return sendJson(res, 200, { ok: true })
  }

  if (msgMatch && method === "GET") {
    const cid = decodeURIComponent(msgMatch[1])
    const row = await selectOne("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`)
    if (!row) return fail(res, 404, "Conversa nao encontrada.")
    const rows = await select("messages", `select=*&chat_id=eq.${enc(cid)}&order=created_at.asc&limit=300`)
    return sendJson(res, 200, { data: rows.map(publicMessage) })
  }

  if (msgMatch && method === "POST") {
    const cid = decodeURIComponent(msgMatch[1])
    const row = await selectOne("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`)
    if (!row) return fail(res, 404, "Conversa nao encontrada.")
    const b = await readBody(req)
    const text = String(b.text || "").trim()
    const files = Array.isArray(b.files) ? b.files.filter((f) => f && typeof f.uri === "string" && f.uri.startsWith("data:image/")).slice(0, 3) : []
    if (!text && !files.length) return fail(res, 400, "Mensagem vazia.")

    const displayText = text || "Analise a imagem enviada."
    const userMsgId = "msg_" + randomBytes(8).toString("hex")
    const tMsg = now()
    await insertOne("messages", { id: userMsgId, chat_id: cid, role: "user", content: displayText, reasoning: "", sources: "[]", error: "", created_at: tMsg })

    const history = await select("messages", `select=*&chat_id=eq.${enc(cid)}&order=created_at.asc&limit=60`)
    const autoMem = await maybeRemember(user, displayText).catch(() => null)

    const titlePatch = {}
    if (history.length <= 1 || !row.title || row.title === "Novo chat") {
      const autoTitle = cleanInline(displayText, 60)
      if (autoTitle) titlePatch.title = autoTitle
    }
    titlePatch.updated_at = now()
    await updateRows("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`, titlePatch).catch(() => {})

    sseStart(res)
    sseSend(res, "meta", { chatID: cid, model: SITE_MODEL_NAME })
    if (autoMem) sseSend(res, "memory", { memory: autoMem })

    try {
      const memories = await select("memories", `select=content&user_id=eq.${enc(user.id)}&order=updated_at.desc&limit=40`)
      let system = "Voce e o GodCoded, a IA do God in World. Responda em portugues do Brasil, de forma direta, prestativa e natural. Use markdown quando ajudar (codigo, listas, titulos). Nunca invente fatos que voce nao sabe."
      if (memories.length) system += "\n\nMemorias do usuario (fatos que voce deve lembrar sempre):\n" + memories.map((m) => "- " + m.content).join("\n")
      if (files.length) system += "\n\nO usuario anexou uma imagem, mas este canal web ainda nao processa imagens; avise com gentileza que descreva em texto ou use o app desktop."
      const aiMessages = [{ role: "system", content: system }]
      for (const m of history) {
        if (m.role === "user" || m.role === "assistant") aiMessages.push({ role: m.role, content: String(m.content || "") })
      }
      if (files.length) aiMessages.push({ role: "user", content: displayText + "\n[Imagem anexada - nao visivel no canal web]" })
      const answer = String(await callAI(aiMessages) || "").trim()
      const asstId = "msg_" + randomBytes(8).toString("hex")
      const createdAt = now()
      const chunkSize = 90
      for (let i = 0; i < answer.length; i += chunkSize) {
        sseSend(res, "delta", { text: answer.slice(i, i + chunkSize) })
        if (i + chunkSize < answer.length) await new Promise((r) => setTimeout(r, 12))
      }
      const saved = { id: asstId, role: "assistant", text: answer, reasoning: "", sources: [], error: "", createdAt }
      await insertOne("messages", { id: asstId, chat_id: cid, role: "assistant", content: answer, reasoning: "", sources: "[]", error: "", created_at: createdAt })
      await updateRows("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`, { updated_at: now() }).catch(() => {})
      sseSend(res, "done", { message: saved })
      try { res.end() } catch {}
    } catch (e) {
      const errMsg = String(e?.name === "TimeoutError" ? "A resposta demorou demais e foi interrompida." : (e?.message || "Falha ao gerar resposta.")).slice(0, 400)
      try {
        const asstId = "msg_" + randomBytes(8).toString("hex")
        await insertOne("messages", { id: asstId, chat_id: cid, role: "assistant", content: "", reasoning: "", sources: "[]", error: errMsg, created_at: now() })
      } catch {}
      sseSend(res, "error", { message: errMsg })
      try { res.end() } catch {}
    }
    return
  }

  if (chatMatch) {
    const cid = decodeURIComponent(chatMatch[1])
    const row = await selectOne("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`)
    if (!row) return fail(res, 404, "Conversa nao encontrada.")
    if (method === "PATCH") {
      const b = await readBody(req)
      const title = cleanInline(b.title || "", 80)
      if (!title) return fail(res, 400, "Informe um titulo.")
      const updated = await updateRows("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`, { title, updated_at: now() })
      return sendJson(res, 200, { data: publicChat(updated[0] || { ...row, title }) })
    }
    if (method === "DELETE") {
      await deleteRows("chats", `id=eq.${enc(cid)}&user_id=eq.${enc(user.id)}`)
      return sendJson(res, 200, { ok: true })
    }
    return fail(res, 405, "Metodo nao permitido.")
  }

  return fail(res, 404, "Rota nao encontrada.")
}

/* ------------------------------ router ------------------------------ */
function routeFromPathname(pathname) {
  if (pathname === "/health" || pathname === "/api/health" || pathname === "/api/health/") return "/health"
  let p = pathname
  if (p.startsWith("/api/__auth/")) p = "/__auth/" + p.slice("/api/__auth/".length)
  else if (p.startsWith("/api/__admin/")) p = "/__admin/" + p.slice("/api/__admin/".length)
  else if (p.startsWith("/api/__site/")) p = "/__site/" + p.slice("/api/__site/".length)
  else if (p.startsWith("/api/auth/")) p = "/__auth/" + p.slice("/api/auth/".length)
  else if (p.startsWith("/api/admin/")) p = "/__admin/" + p.slice("/api/admin/".length)
  else if (p.startsWith("/api/site/")) p = "/__site/" + p.slice("/api/site/".length)
  return p.replace(/\/+$/, "") || "/"
}

export async function handleWithPath(req, res, path) {
  const url = new URL(req.url || "/", `https://${req.headers.host || "localhost"}`)
  const method = (req.method || "GET").toUpperCase()
  try {
    if (method === "OPTIONS") { res.writeHead(204); res.end(); return }
    if (path === "/health" && method === "GET") {
      let db = false, error = ""
      try {
        assertEnv()
        await pg("users?select=id&limit=1")
        db = true
      } catch (e) { error = e.message }
      return sendJson(res, db ? 200 : 503, { ok: db, service: "god-in-world-web", database: "supabase", db, model: SITE_MODEL_NAME, error: error || undefined })
    }
    if (!path.startsWith("/__auth/") && !path.startsWith("/__admin/") && !path.startsWith("/__site/")) {
      return fail(res, 404, "Rota nao encontrada.")
    }
    if (path.startsWith("/__auth/")) return await handleAuth(req, res, path, method)
    if (path.startsWith("/__admin/")) return await handleAdmin(req, res, path, method, url)
    return await handleSite(req, res, path, method, url)
  } catch (e) {
    const status = e?.status || 500
    if (res.headersSent) { try { res.end() } catch {} ; return }
    return fail(res, status, e?.message || "Erro interno.")
  }
}

export async function handle(req, res) {
  const url = new URL(req.url || "/", `https://${req.headers.host || "localhost"}`)
  return handleWithPath(req, res, routeFromPathname(url.pathname))
}

export default handle
