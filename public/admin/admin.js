/* God in World · Admin panel — accounts console (real API) */
(() => {
  "use strict"

  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC_MAP[c])
  const ic = (name, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`
  const root = $("#admin-root")

  const ROLE_LABEL = { admin: "Administrador", user: "Usuário" }
  const PLAN_LABEL = { free: "Gratuito", pro: "Pro", team: "Equipe" }
  const STATUS_LABEL = { active: "Ativa", suspended: "Suspensa" }

  const ACTION_META = {
    "account.register": { label: "Nova conta criada", icon: "user-plus", tone: "green", cat: "access" },
    "account.login": { label: "Login realizado", icon: "shield", tone: "accent", cat: "access" },
    "account.logout": { label: "Logout", icon: "logout", tone: "", cat: "access" },
    "account.profile_update": { label: "Perfil atualizado", icon: "edit", tone: "amber", cat: "access" },
    "account.password_change": { label: "Senha alterada", icon: "key", tone: "amber", cat: "access" },
    "admin.user.create": { label: "Usuário criado pelo admin", icon: "user-plus", tone: "green", cat: "admin" },
    "admin.user.update": { label: "Usuário atualizado", icon: "edit", tone: "amber", cat: "admin" },
    "admin.user.delete": { label: "Usuário excluído", icon: "trash", tone: "red", cat: "admin" },
    "admin.user.revoke_sessions": { label: "Sessões revogadas", icon: "logout", tone: "red", cat: "admin" },
    "system.seed_admin": { label: "Administrador inicial criado", icon: "spark", tone: "violet", cat: "system" },
  }
  const actionMeta = (a) => ACTION_META[a] || { label: a || "Evento", icon: "activity", tone: "", cat: "system" }

  const state = {
    me: null,
    tab: "overview",
    stats: null,
    audit: [],
    users: [],
    total: 0,
    filters: { q: "", role: "", status: "", plan: "" },
    auditFilters: { q: "", cat: "all" },
  }

  /* ------------------------------ utils ------------------------------ */
  function fmtNum(n) {
    const v = Number(n || 0)
    try { return v.toLocaleString("pt-BR") } catch { return String(v) }
  }
  function fmtDate(ts) {
    if (!ts) return "—"
    try { return new Date(Number(ts)).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) } catch { return "—" }
  }
  function fmtShortDate(ts) {
    if (!ts) return "—"
    try { return new Date(Number(ts)).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) } catch { return "—" }
  }
  function fmtDateTime(ts) {
    if (!ts) return "—"
    try { return new Date(Number(ts)).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) } catch { return "—" }
  }
  function fmtTime(ts) {
    if (!ts) return "—"
    try { return new Date(Number(ts)).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) } catch { return "—" }
  }
  function fmtDayLong(ts) {
    try { return new Date(Number(ts)).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }) } catch { return "—" }
  }
  function dayKey(ts) {
    const d = new Date(Number(ts))
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }
  function dayLabel(ts) {
    const d = new Date(Number(ts))
    const today = new Date(); const yest = new Date(Date.now() - 864e5)
    if (d.toDateString() === today.toDateString()) return "Hoje"
    if (d.toDateString() === yest.toDateString()) return "Ontem"
    return fmtDayLong(ts)
  }
  function relTime(ts) {
    if (!ts) return "—"
    const d = Date.now() - Number(ts)
    if (d < 60e3) return "agora"
    if (d < 3600e3) return `${Math.floor(d / 60e3)} min atrás`
    if (d < 86400e3) return `${Math.floor(d / 3600e3)} h atrás`
    if (d < 7 * 86400e3) return `${Math.floor(d / 86400e3)} d atrás`
    return fmtShortDate(ts)
  }
  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/).filter(Boolean)
    if (!parts.length) return "?"
    return ((parts[0][0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || ""))).toUpperCase()
  }
  function avatarColor(seed) {
    const palette = ["#5b6ef5", "#7c8cf8", "#2f9e85", "#c98a3e", "#a76bdb", "#c95d7a", "#3f8fbf", "#5b9a63"]
    let h = 0
    for (const c of String(seed || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return palette[h % palette.length]
  }
  function avatarHtml(user, size = "") {
    return `<span class="avatar ${size}" style="background:${avatarColor(user.email || user.id || user.name)}" aria-hidden="true">${esc(initials(user.name))}</span>`
  }

  let toastHost = $("#toasts")
  function toast(msg, kind = "ok") {
    if (!toastHost) toastHost = $("#toasts")
    const el = document.createElement("div")
    el.className = `toast ${kind === "err" ? "err" : "ok"}`
    el.innerHTML = `<span class="t-ic">${ic(kind === "err" ? "alert" : "check")}</span><span>${esc(msg)}</span>`
    toastHost.appendChild(el)
    setTimeout(() => {
      el.classList.add("out")
      setTimeout(() => el.remove(), 180)
    }, 3600)
  }

  async function api(method, path, body) {
    const r = await fetch(path, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    let data = null
    try { data = await r.json() } catch {}
    if (!r.ok) {
      const e = new Error(data?.error || `HTTP ${r.status}`)
      e.status = r.status
      throw e
    }
    return data
  }

  function bindReveal(btn, input) {
    if (!btn || !input) return
    btn.addEventListener("click", () => {
      const show = input.type === "password"
      input.type = show ? "text" : "password"
      btn.innerHTML = ic(show ? "eye-off" : "eye", "sm")
      btn.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha")
      btn.setAttribute("aria-pressed", String(show))
      input.focus({ preventScroll: true })
    })
  }

  /* ------------------------------ motion & pointer effects ------------------------------ */
  const REDUCE_MOTION = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  let revealObserver = null
  function enhancePage() {
    const host = $("#admin-main")
    if (!host) return
    const els = $$("[data-reveal]:not(.in)", host)
    if (!els.length) return
    if (REDUCE_MOTION() || !("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("in")); return }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (en.isIntersecting) { en.target.classList.add("in"); revealObserver.unobserve(en.target) }
        }
      }, { threshold: 0.06, rootMargin: "0px 0px -5% 0px" })
    }
    els.forEach((e) => revealObserver.observe(e))
  }
  function countUp(host) {
    if (!host) return
    host.querySelectorAll("[data-count]").forEach((el) => {
      const to = Number(el.dataset.count) || 0
      const suffix = el.dataset.suffix || ""
      if (REDUCE_MOTION() || to <= 0 || to > 100000) { el.textContent = fmtNum(to) + suffix; return }
      const t0 = performance.now(), dur = 720
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / dur)
        const eased = 1 - Math.pow(1 - p, 3)
        el.textContent = fmtNum(Math.round(to * eased)) + (p < 1 ? "" : suffix)
        if (p < 1) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }
  document.addEventListener("pointerdown", (e) => {
    if (REDUCE_MOTION() || e.button !== 0) return
    const t = e.target.closest(".btn, .icon-btn, .act-btn, .chip, .nav-item, .recent-item, .u-name-btn, .link-btn, .iw-trail, .sb-clear, .side-link")
    if (!t || t.disabled) return
    const r = t.getBoundingClientRect()
    const size = Math.max(r.width, r.height) * 2
    if (!size) return
    const s = document.createElement("span")
    s.className = "ripple"
    s.style.width = s.style.height = `${size}px`
    s.style.left = `${e.clientX - r.left - size / 2}px`
    s.style.top = `${e.clientY - r.top - size / 2}px`
    t.appendChild(s)
    setTimeout(() => s.remove(), 620)
  })
  document.addEventListener("pointermove", (e) => {
    const c = e.target.closest(".kpi, .card")
    if (!c) return
    const r = c.getBoundingClientRect()
    c.style.setProperty("--mx", `${e.clientX - r.left}px`)
    c.style.setProperty("--my", `${e.clientY - r.top}px`)
  }, { passive: true })

  /* ------------------------------ auth screens ------------------------------ */
  function renderBoot() {
    root.innerHTML = `<div class="boot-screen"><div class="boot-inner"><div class="spinner"></div><span>Verificando acesso…</span></div></div>`
  }

  function renderLogin(message = "") {
    document.title = "Entrar · God in World"
    root.innerHTML = `<div class="auth-wrap">
      <div class="login-shell">
        <aside class="login-brand" aria-hidden="true">
          <img class="lb-bg" src="./admin-art-login.svg" alt="">
          <svg class="lb-ornament" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-spark"/></svg>
          <div class="lb-top"><span class="brand-mark">${ic("spark")}</span><span>God in World</span></div>
          <h1>Painel de contas</h1>
          <p class="lb-sub">Administre quem entra no app, o plano de cada conta e o histórico de acessos em um só lugar.</p>
          <ul class="lb-list">
            <li><span class="lb-ic">${ic("users")}</span><span>Contas, papéis, planos e status</span></li>
            <li><span class="lb-ic">${ic("monitor")}</span><span>Sessões ativas e últimos acessos</span></li>
            <li><span class="lb-ic">${ic("activity")}</span><span>Auditoria de cada ação administrativa</span></li>
          </ul>
          <div class="lb-foot">${ic("shield")}<span>Acesso restrito a administradores</span></div>
        </aside>
        <section class="login-pane">
          <div class="lp-mobile-brand"><span class="brand-mark">${ic("spark")}</span><span>God in World</span></div>
          <h2>Entrar no painel</h2>
          <p class="lp-sub">Use uma conta de administrador para continuar.</p>
          <form id="admin-login-form" autocomplete="on" novalidate>
            <div class="form-error${message ? "" : " hidden"}" id="login-error" role="alert">${esc(message)}</div>
            <div class="field">
              <label for="lg-email">E-mail</label>
              <div class="input-wrap">
                ${ic("mail", "iw-ic sm")}
                <input id="lg-email" name="email" type="email" autocomplete="username" placeholder="admin@infinite.local" required>
              </div>
            </div>
            <div class="field">
              <label for="lg-pass">Senha</label>
              <div class="input-wrap">
                ${ic("lock", "iw-ic sm")}
                <input id="lg-pass" name="password" type="password" autocomplete="current-password" placeholder="Sua senha" required>
                <button type="button" class="iw-trail" id="lg-eye" aria-label="Mostrar senha" aria-pressed="false">${ic("eye", "sm")}</button>
              </div>
            </div>
            <button class="btn primary block" type="submit" id="lg-submit">Entrar no painel</button>
            <div class="login-foot">
              <a href="/">${ic("back", "xs")} Voltar ao app</a>
              <span>Acesso restrito</span>
            </div>
          </form>
        </section>
      </div>
    </div>`
    const form = $("#admin-login-form")
    bindReveal($("#lg-eye"), $("#lg-pass"))
    form.addEventListener("submit", async (e) => {
      e.preventDefault()
      const btn = $("#lg-submit"), err = $("#login-error")
      const email = $("#lg-email").value.trim(), password = $("#lg-pass").value
      err.classList.add("hidden")
      if (!email || !password) {
        err.textContent = "Informe e-mail e senha para entrar."
        err.classList.remove("hidden")
        return
      }
      btn.disabled = true; btn.textContent = "Entrando…"
      try {
        const r = await api("POST", "/api/auth/login", { email, password })
        if (r.data.role !== "admin") {
          await api("POST", "/api/auth/logout").catch(() => {})
          throw new Error("Esta conta não tem acesso de administrador.")
        }
        state.me = r.data
        state.stats = null
        await renderShell()
      } catch (ex) {
        err.textContent = ex.message || "Falha ao entrar."
        err.classList.remove("hidden")
        btn.disabled = false; btn.textContent = "Entrar no painel"
      }
    })
    const first = $("#lg-email")
    if (first) setTimeout(() => first.focus(), 60)
  }

  function renderForbidden(me) {
    document.title = "Acesso restrito · God in World"
    root.innerHTML = `<div class="auth-wrap"><div class="forbid-card">
      <div class="forbid-ic">${ic("shield")}</div>
      <h1>Acesso restrito</h1>
      <p>A conta <strong>${esc(me.email)}</strong> está autenticada, mas não tem permissão de administrador para abrir este painel.</p>
      <button class="btn primary block" id="fb-logout">Sair e entrar com outra conta</button>
      <div class="forbid-foot"><a class="link-btn" href="/">${ic("back", "xs")} Voltar ao app</a><span>${esc(me.email)}</span></div>
    </div></div>`
    const btn = $("#fb-logout")
    btn.addEventListener("click", async () => {
      btn.disabled = true; btn.textContent = "Saindo…"
      await api("POST", "/api/auth/logout").catch(() => {})
      state.me = null
      renderLogin()
    })
  }

  /* ------------------------------ shell ------------------------------ */
  function updateNavCount() {
    const el = $("#nav-users-count")
    if (!el) return
    if (state.stats && typeof state.stats.users === "number") {
      el.textContent = fmtNum(state.stats.users)
      el.classList.remove("hidden")
    }
  }
  async function refreshNavCount() {
    try {
      const r = await api("GET", "/api/admin/stats")
      state.stats = r.data
      updateNavCount()
    } catch (e) {
      if (e.status === 401 || e.status === 403) { /* handled by page flow */ }
    }
  }

  async function renderShell() {
    const me = state.me
    root.innerHTML = `<div class="shell">
      <aside class="side">
        <div class="side-brand">
          <span class="brand-mark">${ic("spark")}</span>
          <div class="sb-meta"><div class="sb-name">God in World</div><div class="sb-tag">Painel de contas</div></div>
        </div>
        <div class="side-label">Painel</div>
        <nav class="side-nav" id="side-nav" aria-label="Navegação do painel">
          <button class="nav-item${state.tab === "overview" ? " active" : ""}" data-tab="overview">${ic("grid")}<span class="nav-label">Visão geral</span></button>
          <button class="nav-item${state.tab === "users" ? " active" : ""}" data-tab="users">${ic("users")}<span class="nav-label">Contas</span><span class="nav-count hidden" id="nav-users-count"></span></button>
          <button class="nav-item${state.tab === "audit" ? " active" : ""}" data-tab="audit">${ic("activity")}<span class="nav-label">Auditoria</span></button>
        </nav>
        <div class="side-foot">
          <div class="side-user">
            ${avatarHtml(me)}
            <div class="su-meta"><span class="su-name">${esc(me.name)}</span><span class="su-role" title="${esc(me.email)}">${esc(me.email)}</span></div>
          </div>
          <div class="side-actions">
            <a class="side-link open" href="/" title="Abrir o app">${ic("external")}<span>Abrir o app</span></a>
            <button class="side-link side-logout" id="btn-logout" title="Sair do painel" aria-label="Sair do painel">${ic("logout")}</button>
          </div>
        </div>
      </aside>
      <main class="main" id="admin-main"></main>
    </div>`
    $("#side-nav").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tab]")
      if (!b) return
      const tab = b.dataset.tab
      if (tab === state.tab && main().querySelector(".page")) return
      switchTab(tab)
    })
    $("#btn-logout").addEventListener("click", async () => {
      await api("POST", "/api/auth/logout").catch(() => {})
      state.me = null
      state.stats = null
      renderLogin("Você saiu do painel.")
    })
    updateNavCount()
    await Promise.all([renderTab(), refreshNavCount()])
  }

  function main() { return $("#admin-main") }

  function switchTab(tab) {
    state.tab = tab
    $$(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.tab === tab))
    renderTab()
  }

  async function renderTab() {
    if (state.tab === "overview") return renderOverview()
    if (state.tab === "users") return renderUsers()
    return renderAudit()
  }

  function handleAuthLoss(e) {
    if (e.status === 401) { state.me = null; state.stats = null; renderLogin("Sua sessão expirou. Entre novamente.") }
    else if (e.status === 403) { state.me = null; state.stats = null; renderLogin("Acesso restrito a administradores.") }
  }

  /* ------------------------------ shared fragments ------------------------------ */
  function pageHead(title, sub, actions = "") {
    return `<div class="page-head" data-reveal style="--d:0">
      <div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>
      <div class="head-actions">${actions}</div>
    </div>`
  }
  function refreshBtn(id) {
    return `<button class="icon-btn" id="${id}" type="button" title="Atualizar" aria-label="Atualizar">${ic("refresh")}</button>`
  }
  function newUserBtn(id = "new-user-btn") {
    return `<button class="btn primary" type="button" id="${id}">${ic("user-plus", "sm")} Nova conta</button>`
  }
  function emptyBox(icon, title, text, actionHtml = "") {
    return `<div class="empty-box"><div class="em-ic">${ic(icon)}</div><div class="em-title">${esc(title)}</div><p>${esc(text)}</p>${actionHtml}</div>`
  }
  function badge(text, cls = "", dot = false) {
    return `<span class="badge ${cls}">${dot ? `<span class="dot"></span>` : ""}${esc(text)}</span>`
  }
  function roleBadge(u, small = false) {
    return `<span class="badge ${u.role === "admin" ? "violet" : ""}${small ? " sm" : ""}">${esc(ROLE_LABEL[u.role] || u.role)}</span>`
  }
  function planBadge(u, small = false) {
    const cls = u.plan === "pro" ? "blue" : u.plan === "team" ? "violet" : ""
    return `<span class="badge ${cls}${small ? " sm" : ""}">${esc(PLAN_LABEL[u.plan] || u.plan)}</span>`
  }
  function statusBadge(u, small = false) {
    const off = u.status === "suspended"
    return `<span class="badge ${off ? "red" : "green"}${small ? " sm" : ""}">${small ? "" : `<span class="dot"></span>`}${esc(STATUS_LABEL[u.status] || u.status)}</span>`
  }

  /* ------------------------------ overview ------------------------------ */
  function overviewSkeleton() {
    const kpi = `<div class="kpi"><div class="kpi-top"><span class="sk sk-line" style="width:84px"></span><span class="sk" style="width:28px;height:28px;border-radius:9px"></span></div><div class="sk" style="width:64px;height:26px;margin-top:12px"></div><div class="sk sk-line" style="width:120px;margin-top:9px"></div></div>`
    const rows = Array.from({ length: 5 }, () => `<div class="recent-item"><span class="sk sk-avatar"></span><div class="ri-meta"><div class="sk sk-line" style="width:44%"></div><div class="sk sk-line" style="width:62%;margin-top:7px"></div></div></div>`).join("")
    return `<div class="page">
      ${pageHead("Visão geral", "Resumo das contas do God in World em tempo real.", `${refreshBtn("ov-refresh")}${newUserBtn()}`)}
      <div class="kpi-grid">${kpi}${kpi}${kpi}${kpi}</div>
      <div class="ov-grid">
        <div class="ov-col"><div class="card"><div class="card-head"><h2>Contas recentes</h2></div><div class="recent-list">${rows}</div></div></div>
        <div class="ov-col"><div class="card"><div class="card-head"><h2>Distribuição de planos</h2></div><div class="card-body"><div class="sk sk-line" style="width:100%;height:34px"></div><div class="sk sk-line" style="width:100%;height:34px;margin-top:8px"></div><div class="sk sk-line" style="width:100%;height:34px;margin-top:8px"></div></div></div></div>
      </div>
    </div>`
  }

  async function renderOverview() {
    document.title = "Visão geral · God in World"
    const host = main()
    host.innerHTML = overviewSkeleton()
    $("#ov-refresh").addEventListener("click", () => renderOverview())
    host.querySelector("[data-new-user], #new-user-btn")?.addEventListener("click", () => openUserModal(null))
    enhancePage()
    try {
      const [st, au] = await Promise.all([api("GET", "/api/admin/stats"), api("GET", "/api/admin/audit?limit=7")])
      state.stats = st.data
      state.audit = au.data
      paintOverview()
    } catch (e) {
      if (e.status === 401 || e.status === 403) return handleAuthLoss(e)
      host.innerHTML = `<div class="page">${pageHead("Visão geral", "Resumo das contas do God in World em tempo real.")}<div class="form-error">${esc(e.message)}</div><button class="btn ghost" onclick="location.reload()">Recarregar painel</button></div>`
    }
  }

  function paintOverview() {
    const s = state.stats
    if (!s) return
    const host = main()
    updateNavCount()
    const plans = { free: 0, pro: 0, team: 0 }
    for (const p of s.plans || []) plans[p.plan] = p.n
    const maxPlan = Math.max(1, ...Object.values(plans))
    const planRow = (id, label, d) => `<div class="plan-row">
      <span class="pl-name">${esc(label)}</span>
      <span class="pl-track"><span class="pl-fill ${id}" style="width:${plans[id] ? Math.max(4, Math.round(plans[id] / maxPlan * 100)) : 0}%;--d:${d}"></span></span>
      <span class="pl-num">${fmtNum(plans[id])}</span>
    </div>`
    const kpi = (label, val, sub, cls, icon, i) => `<div class="kpi ${cls}" data-reveal style="--d:${i}">
      <div class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-ic">${ic(icon)}</span></div>
      <div class="kpi-val" data-count="${Number(val) || 0}">0</div>
      <div class="kpi-sub">${esc(sub)}</div>
    </div>`
    const recentList = (s.recent || []).map((u, i) => `<button type="button" class="recent-item" data-recent-edit="${esc(u.id)}" title="Abrir conta de ${esc(u.name)}" style="--i:${i}">
        ${avatarHtml(u)}
        <span class="ri-meta">
          <span class="ri-name"><span>${esc(u.name)}</span>${u.role === "admin" ? `<span class="badge violet sm">Admin</span>` : ""}${u.status === "suspended" ? `<span class="badge red sm">Suspensa</span>` : ""}</span>
          <span class="ri-mail">${esc(u.email)}</span>
        </span>
        <span class="ri-time" title="${esc(fmtDateTime(u.createdAt))}">${esc(relTime(u.createdAt))}</span>
      </button>`).join("")
    const recentHtml = (s.recent || []).length
      ? `<div class="recent-list">${recentList}</div>`
      : emptyBox("users", "Nenhuma conta ainda", "Crie a primeira conta para começar a organizar o acesso ao app.", `<button type="button" class="btn primary sm" data-new-user>${ic("user-plus", "sm")} Nova conta</button>`)
    const auditHtml = state.audit.length
      ? `<div class="audit-list">${state.audit.map((a, i) => auditItemHtml(a, true, i)).join("")}</div>`
      : emptyBox("activity", "Sem atividade recente", "As ações administrativas e os acessos aparecem aqui conforme acontecem.")
    const activePct = s.users ? Math.round((s.active / s.users) * 100) : 0
    const new7Text = s.new7 ? `+${fmtNum(s.new7)} nos últimos 7 dias` : "nenhuma nova em 7 dias"
    const sessionsText = `${fmtNum(s.sessions)} ${Number(s.sessions) === 1 ? "sessão aberta" : "sessões abertas"}`
    host.innerHTML = `<div class="page ov-page">
      <img class="page-art" src="./admin-art-glow.svg" alt="" aria-hidden="true">
      ${pageHead("Visão geral", "Resumo das contas do God in World em tempo real.", `${refreshBtn("ov-refresh")}${newUserBtn()}`)}
      <div class="kpi-grid">
        ${kpi("Total de contas", s.users, new7Text, "accent", "users", 1)}
        ${kpi("Online agora", s.online, sessionsText, "green", "monitor", 2)}
        ${kpi("Contas ativas", s.active, `${activePct}% do total de contas`, "green", "shield", 3)}
        ${kpi("Contas pagas", s.pro, "planos Pro e Equipe", "amber", "spark", 4)}
      </div>
      <div class="ov-grid">
        <div class="ov-col">
          <section class="card" aria-labelledby="ov-recent-title" data-reveal style="--d:5">
            <div class="card-head"><h2 id="ov-recent-title">Contas recentes</h2><button type="button" class="link-btn" data-goto-users>Ver todas ${ic("arrow-right", "xs")}</button></div>
            ${recentHtml}
          </section>
          <section class="card" aria-labelledby="ov-activity-title" data-reveal style="--d:7">
            <div class="card-head"><h2 id="ov-activity-title">Atividade recente</h2><button type="button" class="link-btn" data-goto-audit>Ver auditoria ${ic("arrow-right", "xs")}</button></div>
            ${auditHtml}
          </section>
        </div>
        <div class="ov-col">
          <section class="card" aria-labelledby="ov-plans-title" data-reveal style="--d:6">
            <div class="card-head"><h2 id="ov-plans-title">Distribuição de planos</h2><span class="ch-sub">${fmtNum(s.users)} ${Number(s.users) === 1 ? "conta" : "contas"}</span></div>
            <div class="card-body">
              <div class="plan-list">${planRow("free", "Gratuito", 0)}${planRow("pro", "Pro", 1)}${planRow("team", "Equipe", 2)}</div>
              <div class="plan-foot"><span><strong>${fmtNum(plans.free)}</strong> no gratuito</span><span><strong>${fmtNum(s.pro)}</strong> em planos pagos</span></div>
            </div>
          </section>
          <section class="card" aria-labelledby="ov-access-title" data-reveal style="--d:8">
            <div class="card-head"><h2 id="ov-access-title">Resumo de acesso</h2></div>
            <div class="card-body" style="padding-top:2px;padding-bottom:4px">
              <div class="kv-list">
                <div class="kv-row"><span class="kv-ic violet">${ic("key")}</span><span class="kv-label">Administradores</span><span class="kv-val" data-count="${Number(s.admins) || 0}">0</span></div>
                <div class="kv-row"><span class="kv-ic red">${ic("ban")}</span><span class="kv-label">Contas suspensas</span><span class="kv-val" data-count="${Number(s.suspended) || 0}">0</span></div>
                <div class="kv-row"><span class="kv-ic accent" style="background:var(--accent-soft);color:var(--accent-2)">${ic("monitor")}</span><span class="kv-label">Sessões abertas</span><span class="kv-val" data-count="${Number(s.sessions) || 0}">0</span></div>
                <div class="kv-row"><span class="kv-ic green">${ic("user-plus")}</span><span class="kv-label">Novas nos últimos 7 dias</span><span class="kv-val" data-count="${Number(s.new7) || 0}">0</span></div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>`
    const recentById = new Map((s.recent || []).map((u) => [u.id, u]))
    host.querySelector("#ov-refresh")?.addEventListener("click", (e) => {
      const b = e.currentTarget; b.classList.add("spinning"); renderOverview()
    })
    host.querySelectorAll("[data-new-user]").forEach((b) => b.addEventListener("click", () => openUserModal(null)))
    host.querySelector("[data-goto-users]")?.addEventListener("click", () => switchTab("users"))
    host.querySelector("[data-goto-audit]")?.addEventListener("click", () => switchTab("audit"))
    host.querySelectorAll("[data-recent-edit]").forEach((b) => b.addEventListener("click", () => {
      const u = recentById.get(b.dataset.recentEdit)
      if (u) openUserModal(u)
    }))
    enhancePage()
    countUp(host)
  }

  /* ------------------------------ audit ------------------------------ */
  function auditItemHtml(a, compact = false, i = 0) {
    const meta = actionMeta(a.action)
    return `<div class="audit-item" style="--i:${Math.min(i, 8)}">
      <span class="audit-ic ${meta.tone}">${ic(meta.icon, "sm")}</span>
      <div class="audit-main">
        <div class="audit-top"><span class="audit-action">${esc(meta.label)}</span><code class="audit-code">${esc(a.action)}</code></div>
        ${a.detail ? `<div class="audit-detail">${esc(a.detail)}</div>` : ""}
        <div class="audit-who">por ${esc(a.actorEmail || "sistema")}</div>
      </div>
      <span class="audit-time" title="${esc(fmtDateTime(a.createdAt))}">${esc(compact ? relTime(a.createdAt) : fmtTime(a.createdAt))}</span>
    </div>`
  }

  function auditFiltered() {
    const { q, cat } = state.auditFilters
    const qs = q.trim().toLowerCase()
    return state.audit.filter((a) => {
      const meta = actionMeta(a.action)
      if (cat !== "all" && meta.cat !== cat) return false
      if (!qs) return true
      return `${meta.label} ${a.action} ${a.detail || ""} ${a.actorEmail || ""}`.toLowerCase().includes(qs)
    })
  }

  function paintAudit() {
    const all = state.audit
    const counts = { all: all.length, access: 0, admin: 0, system: 0 }
    for (const a of all) { const c = actionMeta(a.action).cat; counts[c] = (counts[c] || 0) + 1 }
    const chipsHost = $("#au-chips")
    if (chipsHost) {
      const chip = (id, label, n) => `<button type="button" class="chip${state.auditFilters.cat === id ? " on" : ""}" data-au-cat="${id}">${esc(label)}<span class="n">${fmtNum(n)}</span></button>`
      chipsHost.innerHTML = [
        chip("all", "Tudo", counts.all),
        chip("access", "Acessos", counts.access),
        chip("admin", "Administração", counts.admin),
        chip("system", "Sistema", counts.system),
      ].join("")
    }
    const clearBtn = $("#au-q-clear")
    if (clearBtn) clearBtn.classList.toggle("hidden", !state.auditFilters.q)
    const filtered = auditFiltered()
    const countEl = $("#au-count")
    if (countEl) countEl.textContent = `${fmtNum(filtered.length)} de ${fmtNum(all.length)} ${all.length === 1 ? "evento" : "eventos"}`
    const wrap = $("#au-list-wrap")
    if (!wrap) return
    if (!filtered.length) {
      const hasFilter = state.auditFilters.q.trim() || state.auditFilters.cat !== "all"
      wrap.innerHTML = emptyBox("inbox", all.length ? "Nenhum evento com esses filtros" : "Nenhum evento registrado",
        all.length ? "Tente outro termo de busca ou remova os filtros de categoria." : "Logins, alterações de conta e ações administrativas aparecem aqui.",
        hasFilter ? `<button type="button" class="btn ghost sm" data-au-clear>Limpar filtros</button>` : "")
      return
    }
    const groups = []
    let cur = null
    for (const a of filtered) {
      const k = dayKey(a.createdAt)
      if (!cur || cur.k !== k) { cur = { k, ts: a.createdAt, items: [] }; groups.push(cur) }
      cur.items.push(a)
    }
    wrap.innerHTML = groups.map((g) => `<div class="audit-day">
      <div class="day-head"><span>${esc(dayLabel(g.ts))}</span><span>${fmtNum(g.items.length)} ${g.items.length === 1 ? "evento" : "eventos"}</span></div>
      <div class="audit-list">${g.items.map((a, idx) => auditItemHtml(a, false, idx)).join("")}</div>
    </div>`).join("")
    enhancePage()
  }

  async function renderAudit() {
    document.title = "Auditoria · God in World"
    const host = main()
    const f = state.auditFilters
    host.innerHTML = `<div class="page">
      ${pageHead("Auditoria", "Histórico de acessos e ações administrativas do painel.", refreshBtn("au-refresh"))}
      <div class="toolbar">
        <label class="search-box">${ic("search", "sm")}<input id="au-q" placeholder="Buscar por ação, pessoa ou detalhe…" value="${esc(f.q)}" spellcheck="false" autocomplete="off" aria-label="Buscar na auditoria"><button type="button" class="sb-clear${f.q ? "" : " hidden"}" id="au-q-clear" aria-label="Limpar busca">${ic("x")}</button></label>
        <div class="chips" id="au-chips" role="group" aria-label="Filtrar por categoria"></div>
        <span class="count-pill" id="au-count"></span>
      </div>
      <div class="card" id="au-list-wrap">
        <div class="audit-list">
          ${Array.from({ length: 5 }, () => `<div class="audit-item"><span class="sk" style="width:30px;height:30px;border-radius:9px"></span><div class="audit-main"><div class="sk sk-line" style="width:32%"></div><div class="sk sk-line" style="width:68%;margin-top:8px"></div></div></div>`).join("")}
        </div>
      </div>
    </div>`
    enhancePage()
    $("#au-refresh").addEventListener("click", (e) => { e.currentTarget.classList.add("spinning"); renderAudit() })
    const q = $("#au-q")
    let debounce
    q.addEventListener("input", () => {
      state.auditFilters.q = q.value
      clearTimeout(debounce); debounce = setTimeout(paintAudit, 120)
    })
    $("#au-q-clear").addEventListener("click", () => {
      state.auditFilters.q = ""; q.value = ""; paintAudit(); q.focus()
    })
    const wrap = $("#au-list-wrap")
    wrap.addEventListener("click", (e) => {
      if (e.target.closest("[data-au-clear]")) {
        state.auditFilters = { q: "", cat: "all" }
        q.value = ""
        paintAudit()
      }
    })
    $("#au-chips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-au-cat]")
      if (!b) return
      state.auditFilters.cat = b.dataset.auCat
      paintAudit()
    })
    try {
      const r = await api("GET", "/api/admin/audit?limit=300")
      state.audit = r.data
      paintAudit()
    } catch (e) {
      if (e.status === 401 || e.status === 403) return handleAuthLoss(e)
      wrap.innerHTML = `<div class="card-body"><div class="form-error" style="margin:14px 0 4px">${esc(e.message)}</div></div>`
    }
  }

  /* ------------------------------ users ------------------------------ */
  function skeletonRows(n = 5) {
    return Array.from({ length: n }, () => `<tr>
      <td><div class="u-cell"><span class="sk sk-avatar"></span><div class="u-meta"><div class="sk sk-line" style="width:130px"></div><div class="sk sk-line" style="width:170px;margin-top:7px"></div></div></div></td>
      <td><span class="sk sk-line" style="width:74px"></span></td>
      <td><span class="sk sk-line" style="width:52px"></span></td>
      <td><span class="sk sk-line" style="width:56px"></span></td>
      <td><span class="sk sk-line" style="width:24px"></span></td>
      <td><span class="sk sk-line" style="width:64px"></span></td>
      <td><span class="sk sk-line" style="width:56px"></span></td>
      <td><span class="sk sk-line" style="width:96px;margin-left:auto"></span></td>
    </tr>`).join("")
  }

  function userRowHtml(u, i = 0) {
    const isSelf = state.me && u.id === state.me.id
    return `<tr data-user-id="${esc(u.id)}" style="--i:${Math.min(i, 8)}">
      <td><div class="u-cell">${avatarHtml(u)}
        <div class="u-meta">
          <button type="button" class="u-name-btn" data-open-user="${esc(u.id)}" title="Editar conta de ${esc(u.name)}">
            <span>${esc(u.name)}</span>
            ${u.online ? `<span class="online-dot" title="Online agora"></span>` : ""}
            ${isSelf ? `<span class="badge sm">você</span>` : ""}
          </button>
          <div class="u-mail">${esc(u.email)}</div>
        </div></div></td>
      <td>${roleBadge(u)}</td>
      <td>${planBadge(u)}</td>
      <td>${statusBadge(u)}</td>
      <td><span class="cell-dim" title="${u.activeSessions || 0} sessão(ões) ativa(s)">${ic("monitor", "xs")}${fmtNum(u.activeSessions || 0)}</span></td>
      <td><span class="muted" title="Criada em ${esc(fmtDateTime(u.createdAt))}">${esc(fmtShortDate(u.createdAt))}</span></td>
      <td>${u.online
        ? `<span class="cell-dim" title="Último acesso ${esc(fmtDateTime(u.lastLoginAt))}"><span class="online-dot"></span>online</span>`
        : `<span class="muted" title="${esc(u.lastLoginAt ? "Último acesso " + fmtDateTime(u.lastLoginAt) : "Nunca acessou")}">${esc(u.lastLoginAt ? relTime(u.lastLoginAt) : "nunca")}</span>`}</td>
      <td><div class="row-actions">
        <button type="button" class="act-btn" data-act="edit" title="Editar conta" aria-label="Editar conta de ${esc(u.name)}">${ic("edit")}</button>
        <button type="button" class="act-btn" data-act="toggle" title="${u.status === "suspended" ? "Reativar conta" : "Suspender conta"}" aria-label="${u.status === "suspended" ? "Reativar" : "Suspender"} conta de ${esc(u.name)}" ${isSelf ? "disabled" : ""}>${ic(u.status === "suspended" ? "shield" : "ban")}</button>
        <button type="button" class="act-btn" data-act="revoke" title="Revogar todas as sessões" aria-label="Revogar sessões de ${esc(u.name)}">${ic("logout")}</button>
        <button type="button" class="act-btn danger" data-act="delete" title="Excluir conta" aria-label="Excluir conta de ${esc(u.name)}" ${isSelf ? "disabled" : ""}>${ic("trash")}</button>
      </div></td>
    </tr>`
  }

  function hasActiveFilters() {
    const f = state.filters
    return !!(f.q.trim() || f.role || f.status || f.plan)
  }
  function syncFilterUI() {
    const f = state.filters
    const q = $("#f-q"), clearQ = $("#f-q-clear"), clearAll = $("#f-clear-all")
    if (q && q.value !== f.q) q.value = f.q
    if (clearQ) clearQ.classList.toggle("hidden", !f.q)
    if (clearAll) clearAll.classList.toggle("hidden", !hasActiveFilters())
    for (const [id, key] of [["#f-role", "role"], ["#f-status", "status"], ["#f-plan", "plan"]]) {
      const el = $(id)
      if (!el) continue
      if (el.value !== f[key]) el.value = f[key]
      el.closest(".sel-field")?.classList.toggle("on", !!el.value)
    }
  }
  function resetFilters() {
    state.filters = { q: "", role: "", status: "", plan: "" }
    syncFilterUI()
    loadUsers()
  }

  function paintUsersTable() {
    const tbody = $("#users-tbody")
    if (!tbody) return
    if (!state.users.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">${emptyBox("inbox", "Nenhuma conta encontrada", hasActiveFilters() ? "Ajuste a busca ou os filtros para encontrar outras contas." : "Crie uma nova conta para começar.", hasActiveFilters() ? `<button type="button" class="btn ghost sm" data-clear-filters>${ic("x", "xs")} Limpar filtros</button>` : "")}</td></tr>`
    } else {
      tbody.innerHTML = state.users.map((u, i) => userRowHtml(u, i)).join("")
    }
    const count = $("#users-count")
    if (count) {
      const all = state.stats?.users
      const filtered = hasActiveFilters() && typeof all === "number"
      count.textContent = filtered ? `${fmtNum(state.total)} de ${fmtNum(all)} ${all === 1 ? "conta" : "contas"}` : `${fmtNum(state.total)} ${state.total === 1 ? "conta" : "contas"}`
    }
    syncFilterUI()
    enhancePage()
  }

  async function loadUsers() {
    const tbody = $("#users-tbody")
    if (tbody) tbody.innerHTML = skeletonRows(5)
    const params = new URLSearchParams()
    for (const k of ["q", "role", "status", "plan"]) if (state.filters[k]) params.set(k, state.filters[k])
    try {
      const r = await api("GET", "/api/admin/users" + (params.toString() ? "?" + params.toString() : ""))
      state.users = r.data
      state.total = r.total
      paintUsersTable()
    } catch (e) {
      if (e.status === 401 || e.status === 403) return handleAuthLoss(e)
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">${emptyBox("alert", "Não foi possível carregar as contas", e.message || "Tente novamente em instantes.", `<button type="button" class="btn ghost sm" data-retry-users>${ic("refresh", "xs")} Tentar novamente</button>`)}</td></tr>`
      tbody?.addEventListener("click", (ev) => { if (ev.target.closest("[data-retry-users]")) loadUsers() }, { once: true })
    }
  }

  function exportCsv() {
    if (!state.users.length) { toast("Nenhuma conta na lista atual para exportar", "err"); return }
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`
    const header = ["Nome", "E-mail", "Papel", "Plano", "Status", "Sessões ativas", "Criada em", "Último acesso", "ID"]
    const lines = state.users.map((u) => [
      u.name, u.email, ROLE_LABEL[u.role] || u.role, PLAN_LABEL[u.plan] || u.plan, STATUS_LABEL[u.status] || u.status,
      u.activeSessions || 0,
      u.createdAt ? new Date(Number(u.createdAt)).toISOString() : "",
      u.lastLoginAt ? new Date(Number(u.lastLoginAt)).toISOString() : "",
      u.id,
    ].map(cell).join(","))
    const csv = "\uFEFF" + [header.map(cell).join(","), ...lines].join("\r\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `god-in-world-contas-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    toast(`CSV exportado com ${state.users.length} ${state.users.length === 1 ? "conta" : "contas"}`)
  }

  async function renderUsers() {
    document.title = "Contas · God in World"
    const f = state.filters
    const sel = (id, key, label, opts) => `<span class="sel-field"><select id="${id}" aria-label="${esc(label)}" class="${f[key] ? "on" : ""}">
      <option value="">${esc(label)}</option>${opts.map(([v, t]) => `<option value="${v}"${f[key] === v ? " selected" : ""}>${esc(t)}</option>`).join("")}
    </select>${ic("chev-down")}</span>`
    main().innerHTML = `<div class="page">
      ${pageHead("Contas", "Crie, edite, suspenda ou remova contas do God in World.", `<button type="button" class="btn ghost" id="us-export" title="Baixar a lista filtrada em CSV">${ic("download", "sm")} Exportar CSV</button>${refreshBtn("us-refresh")}${newUserBtn("us-new")}`)}
      <div class="toolbar" role="search">
        <label class="search-box">${ic("search", "sm")}<input id="f-q" placeholder="Buscar por nome, e-mail ou ID…" value="${esc(f.q)}" spellcheck="false" autocomplete="off" aria-label="Buscar contas"><button type="button" class="sb-clear${f.q ? "" : " hidden"}" id="f-q-clear" aria-label="Limpar busca">${ic("x")}</button></label>
        ${sel("f-role", "role", "Todos os papéis", [["admin", "Administrador"], ["user", "Usuário"]])}
        ${sel("f-status", "status", "Todos os status", [["active", "Ativas"], ["suspended", "Suspensas"]])}
        ${sel("f-plan", "plan", "Todos os planos", [["free", "Gratuito"], ["pro", "Pro"], ["team", "Equipe"]])}
        <button type="button" class="btn-clear-filters${hasActiveFilters() ? "" : " hidden"}" id="f-clear-all">${ic("x")} Limpar filtros</button>
        <span class="count-pill" id="users-count"></span>
      </div>
      <div class="card"><div class="table-wrap"><table class="tbl" aria-label="Contas">
        <thead><tr><th>Conta</th><th>Papel</th><th>Plano</th><th>Status</th><th>Sessões</th><th>Criada em</th><th>Último acesso</th><th style="text-align:right">Ações</th></tr></thead>
        <tbody id="users-tbody"></tbody>
      </table></div></div>
    </div>`

    enhancePage()
    $("#us-refresh").addEventListener("click", (e) => { e.currentTarget.classList.add("spinning"); loadUsers().then(() => toast("Lista atualizada")) })
    $("#us-new").addEventListener("click", () => openUserModal(null))
    $("#us-export").addEventListener("click", exportCsv)
    let debounce
    $("#f-q").addEventListener("input", (e) => {
      state.filters.q = e.target.value
      $("#f-q-clear")?.classList.toggle("hidden", !state.filters.q)
      $("#f-clear-all")?.classList.toggle("hidden", !hasActiveFilters())
      clearTimeout(debounce); debounce = setTimeout(loadUsers, 220)
    })
    $("#f-q-clear").addEventListener("click", () => {
      state.filters.q = ""
      $("#f-q").value = ""
      syncFilterUI(); loadUsers(); $("#f-q").focus()
    })
    $("#f-clear-all").addEventListener("click", resetFilters)
    const bindSel = (id, key) => $(id).addEventListener("change", (e) => {
      state.filters[key] = e.target.value
      e.target.classList.toggle("on", !!e.target.value)
      $("#f-clear-all")?.classList.toggle("hidden", !hasActiveFilters())
      loadUsers()
    })
    bindSel("#f-role", "role"); bindSel("#f-status", "status"); bindSel("#f-plan", "plan")

    const tbody = $("#users-tbody")
    tbody.addEventListener("click", async (e) => {
      if (e.target.closest("[data-clear-filters]")) return resetFilters()
      const openBtn = e.target.closest("[data-open-user]")
      if (openBtn) {
        const user = state.users.find((u) => u.id === openBtn.dataset.openUser)
        if (user) openUserModal(user)
        return
      }
      const btn = e.target.closest("[data-act]")
      if (!btn) return
      const tr = btn.closest("[data-user-id]")
      const user = state.users.find((u) => u.id === tr?.dataset.userId)
      if (!user) return
      const act = btn.dataset.act
      if (act === "edit") return openUserModal(user)
      if (act === "toggle") return quickToggle(user)
      if (act === "revoke") return quickRevoke(user)
      if (act === "delete") return confirmDelete(user)
    })
    await loadUsers()
  }

  async function quickToggle(user) {
    const next = user.status === "suspended" ? "active" : "suspended"
    try {
      await api("PATCH", `/api/admin/users?id=${encodeURIComponent(user.id)}`, { status: next })
      toast(next === "suspended" ? `${user.name} foi suspenso` : `${user.name} foi reativado`)
      await Promise.all([loadUsers(), refreshNavCount()])
    } catch (e) {
      if (e.status === 401 || e.status === 403) return handleAuthLoss(e)
      toast(e.message, "err")
    }
  }
  async function quickRevoke(user) {
    try {
      await api("POST", `/api/admin/users?id=${encodeURIComponent(user.id)}&revoke=1`)
      toast(`Sessões de ${user.name} revogadas`)
      await loadUsers()
    } catch (e) {
      if (e.status === 401 || e.status === 403) return handleAuthLoss(e)
      toast(e.message, "err")
    }
  }

  /* ------------------------------ modals ------------------------------ */
  let lastFocus = null
  function openModal(html) {
    lastFocus = document.activeElement
    const back = document.createElement("div")
    back.className = "modal-back"
    back.innerHTML = html
    document.body.appendChild(back)
    document.body.style.overflow = "hidden"
    back.addEventListener("mousedown", (e) => { if (e.target === back) closeModal(back) })
    back.querySelectorAll("[data-x]").forEach((b) => b.addEventListener("click", () => closeModal(back)))
    setTimeout(() => {
      const f = back.querySelector("[data-autofocus]") || back.querySelector("input:not([type=radio]), select, textarea, button")
      if (f) f.focus({ preventScroll: true })
    }, 40)
    return back
  }
  function closeModal(back) {
    if (!back || back.classList.contains("closing")) return
    back.classList.add("closing")
    setTimeout(() => {
      back.remove()
      if (!document.querySelector(".modal-back")) document.body.style.overflow = ""
      if (lastFocus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }) } catch {} }
    }, 130)
  }
  function closeAllModals() {
    const all = $$(".modal-back")
    if (!all.length) return false
    closeModal(all[all.length - 1])
    return true
  }

  function confirmDelete(user) {
    const back = openModal(`<div class="modal small" role="dialog" aria-modal="true" aria-label="Excluir conta">
      <div class="modal-head">
        <div><h3>Excluir conta</h3><div class="modal-sub">Essa ação é permanente.</div></div>
        <button type="button" class="icon-btn sm" data-x aria-label="Fechar">${ic("x", "sm")}</button>
      </div>
      <div class="confirm-body">
        <div class="confirm-ic">${ic("trash")}</div>
        <p class="confirm-msg">A conta será removida junto com todas as sessões abertas. A pessoa perderá o acesso ao app imediatamente.</p>
        <div class="confirm-user">${avatarHtml(user, "sm")}<div style="min-width:0"><div class="cu-name">${esc(user.name)}</div><div class="cu-mail">${esc(user.email)}</div></div></div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn ghost" data-x>Cancelar</button>
        <button type="button" class="btn danger" id="cf-del">${ic("trash", "sm")} Excluir conta</button>
      </div>
    </div>`)
    const btn = $("#cf-del", back)
    btn.addEventListener("click", async () => {
      btn.disabled = true
      const old = btn.innerHTML
      btn.textContent = "Excluindo…"
      try {
        await api("DELETE", `/api/admin/users?id=${encodeURIComponent(user.id)}`)
        closeModal(back)
        toast(`A conta ${user.name} foi excluída`)
        await refreshNavCount()
        if (state.tab === "users") await loadUsers()
        else if (state.tab === "overview") await renderOverview()
      } catch (e) {
        if (e.status === 401 || e.status === 403) return handleAuthLoss(e)
        toast(e.message, "err")
        btn.disabled = false; btn.innerHTML = old
      }
    })
  }

  function openUserModal(user) {
    const editing = !!user
    const segRole = `<div class="seg" role="radiogroup" aria-label="Papel">
      <label><input type="radio" name="um-role" value="user"${((user?.role || "user") === "user") ? " checked" : ""}><span>${ic("user")}Usuário</span></label>
      <label><input type="radio" name="um-role" value="admin"${(user?.role === "admin") ? " checked" : ""}><span>${ic("shield")}Administrador</span></label>
    </div>`
    const segPlan = `<div class="seg" role="radiogroup" aria-label="Plano">
      <label><input type="radio" name="um-plan" value="free"${((user?.plan || "free") === "free") ? " checked" : ""}><span>Gratuito</span></label>
      <label><input type="radio" name="um-plan" value="pro"${(user?.plan === "pro") ? " checked" : ""}><span>Pro</span></label>
      <label><input type="radio" name="um-plan" value="team"${(user?.plan === "team") ? " checked" : ""}><span>Equipe</span></label>
    </div>`
    const segStatus = `<div class="seg${user?.status === "suspended" ? " seg-danger" : ""}" id="um-status-seg" role="radiogroup" aria-label="Status">
      <label><input type="radio" name="um-status" value="active"${((user?.status || "active") === "active") ? " checked" : ""}><span>${ic("check")}Ativa</span></label>
      <label><input type="radio" name="um-status" value="suspended"${(user?.status === "suspended") ? " checked" : ""}><span>${ic("ban")}Suspensa</span></label>
    </div>`
    const identity = editing ? `<div class="id-strip">
        ${avatarHtml(user, "lg")}
        <div class="id-meta"><div class="id-name">${esc(user.name)}</div><div class="id-mail">${esc(user.email)}</div></div>
        <div class="id-badges">${roleBadge(user, true)}${statusBadge(user, true)}</div>
      </div>
      <div class="id-facts">
        <span>${ic("calendar")}Criada em ${esc(fmtDate(user.createdAt))}</span>
        <span>${ic("clock")}Último acesso ${esc(user.lastLoginAt ? relTime(user.lastLoginAt) : "nunca")}</span>
        <span>${ic("monitor")}${fmtNum(user.activeSessions || 0)} sessões ativas</span>
        <span><code>${esc(user.id)}</code></span>
      </div>` : ""

    const back = openModal(`<div class="modal" role="dialog" aria-modal="true" aria-label="${editing ? "Editar conta" : "Nova conta"}">
      <div class="modal-head">
        <div><h3>${editing ? "Editar conta" : "Nova conta"}</h3><div class="modal-sub">${editing ? "Atualize os dados de acesso e as informações desta conta." : "Defina os dados, o plano e o nível de acesso da nova conta."}</div></div>
        <button type="button" class="icon-btn sm" data-x aria-label="Fechar">${ic("x", "sm")}</button>
      </div>
      <form id="um-form" autocomplete="off" novalidate>
        <div class="modal-body">
          <div class="form-error hidden" id="um-error" role="alert"></div>
          ${identity}
          <div class="section-label">Dados da conta</div>
          <div class="form-grid">
            <div class="field span2"><label for="um-name">Nome</label><input id="um-name" data-autofocus value="${esc(user?.name || "")}" placeholder="Nome completo" maxlength="80" required></div>
            <div class="field span2"><label for="um-email">E-mail</label><input id="um-email" type="email" value="${esc(user?.email || "")}" placeholder="pessoa@exemplo.com" autocomplete="off" required></div>
          </div>
          <div class="section-label">Acesso</div>
          <div class="form-grid">
            <div class="field span2"><label>Papel</label>${segRole}</div>
            <div class="field span2"><label>Plano</label>${segPlan}</div>
            <div class="field span2"><label>Status</label>${segStatus}</div>
            <div class="field span2">
              <label for="um-pass">${editing ? "Nova senha" : "Senha"}</label>
              <div class="input-wrap">
                ${ic("lock", "iw-ic sm")}
                <input id="um-pass" type="password" placeholder="${editing ? "Deixe em branco para manter a atual" : "Mínimo de 8 caracteres"}" autocomplete="new-password"${editing ? "" : " required"}>
                <button type="button" class="iw-trail" id="um-eye" aria-label="Mostrar senha" aria-pressed="false">${ic("eye", "sm")}</button>
              </div>
              <span class="hint">${editing ? "Se você definir uma nova senha, as sessões abertas desta conta serão encerradas." : "Mínimo de 8 caracteres. A pessoa usará esta senha para entrar no app."}</span>
            </div>
          </div>
          <div class="section-label">Notas internas</div>
          <div class="field">
            <label for="um-notes" class="hidden">Notas internas</label>
            <textarea id="um-notes" placeholder="Anotações visíveis apenas para administradores" maxlength="500">${esc(user?.notes || "")}</textarea>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" data-x>Cancelar</button>
          <button type="submit" class="btn primary" id="um-submit">${editing ? "Salvar alterações" : "Criar conta"}</button>
        </div>
      </form>
    </div>`)

    bindReveal($("#um-eye", back), $("#um-pass", back))
    const statusSeg = $("#um-status-seg", back)
    back.querySelectorAll('input[name="um-status"]').forEach((r) => r.addEventListener("change", () => {
      statusSeg.classList.toggle("seg-danger", r.checked && r.value === "suspended")
    }))
    const err = $("#um-error", back)
    const showErr = (msg) => { err.textContent = msg; err.classList.remove("hidden"); err.scrollIntoView({ block: "nearest", behavior: "smooth" }) }

    $("#um-form", back).addEventListener("submit", async (e) => {
      e.preventDefault()
      err.classList.add("hidden")
      const btn = $("#um-submit", back)
      const name = $("#um-name", back).value.trim()
      const email = $("#um-email", back).value.trim()
      const pw = $("#um-pass", back).value
      const role = back.querySelector('input[name="um-role"]:checked')?.value || "user"
      const plan = back.querySelector('input[name="um-plan"]:checked')?.value || "free"
      const status = back.querySelector('input[name="um-status"]:checked')?.value || "active"
      const notes = $("#um-notes", back).value
      if (!name) return showErr("Informe o nome da conta.")
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr("Informe um e-mail válido.")
      if (!editing && pw.length < 8) return showErr("A senha precisa ter pelo menos 8 caracteres.")
      if (editing && pw && pw.length < 8) return showErr("A nova senha precisa ter pelo menos 8 caracteres.")
      const payload = { name, email, role, plan, status, notes }
      if (pw) payload.password = pw
      btn.disabled = true
      const old = btn.textContent
      btn.textContent = editing ? "Salvando…" : "Criando…"
      try {
        if (editing) await api("PATCH", `/api/admin/users?id=${encodeURIComponent(user.id)}`, payload)
        else await api("POST", "/api/admin/users", payload)
        closeModal(back)
        toast(editing ? "Alterações salvas" : `Conta de ${name} criada`)
        const editedSelf = editing && state.me && user.id === state.me.id
        if (editedSelf) {
          try { const me = await api("GET", "/api/auth/me"); state.me = me.data } catch {}
        }
        await refreshNavCount()
        if (editedSelf) return renderShell()
        if (state.tab === "users") await loadUsers()
        else if (state.tab === "overview") await renderOverview()
        else await renderTab()
      } catch (ex) {
        if (ex.status === 401 || ex.status === 403) return handleAuthLoss(ex)
        showErr(ex.message || "Falha ao salvar a conta.")
        btn.disabled = false; btn.textContent = old
      }
    })
  }

  /* ------------------------------ keyboard ------------------------------ */
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (closeAllModals()) e.preventDefault()
      return
    }
    if (e.key === "Tab") {
      const back = $$(".modal-back").pop()
      if (!back) return
      const focusables = $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]', back).filter((el) => el.offsetParent !== null || el.type === "radio")
      if (!focusables.length) return
      const first = focusables[0], last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      return
    }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable
    if (document.querySelector(".modal-back")) return
    if ((e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) && !typing) {
      const target = $("#f-q") || $("#au-q")
      if (target) { e.preventDefault(); target.focus(); target.select?.() }
    }
  })

  /* ------------------------------ boot ------------------------------ */
  async function boot() {
    renderBoot()
    try {
      const r = await api("GET", "/api/auth/me")
      state.me = r.data
      if (state.me.role !== "admin") return renderForbidden(state.me)
      await renderShell()
    } catch (e) {
      state.me = null
      renderLogin()
    }
  }

  window.addEventListener("unhandledrejection", (e) => {
    // surface unexpected API failures in the console without breaking the panel
    console.error("admin:", e.reason)
  })
  boot()
})()
