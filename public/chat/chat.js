(() => {
  "use strict"

  const $ = (sel) => document.querySelector(sel)
  const app = $("#app")
  const main = $("#main")
  const thread = $("#thread")
  const stage = $("#stage")
  const welcome = $("#welcome")
  const composer = $("#composer")
  const input = $("#input")
  const sendBtn = $("#send-btn")
  const webBtn = $("#web-btn")
  const micBtn = $("#mic-btn")
  const attachBtn = $("#attach-btn")
  const fileInput = $("#file-input")
  const attachments = $("#attachments")
  const suggests = $("#suggests")
  const recentsEl = $("#recents")
  const userBtn = $("#user-btn")
  const userMenu = $("#user-menu")
  const toastEl = $("#toast")
  const modelChip = $("#model-chip")

  const PLAN_LABEL = { free: "Grátis", pro: "Pro", team: "Time" }
  const ICON_URL = "../assets/icon-gw.png"

  let me = null
  let currentSid = null
  let running = false
  let rendered = []
  let live = { text: "", reasoning: "", sources: [] }
  let recents = []
  let pendingFiles = []
  let abortCtrl = null
  let liveTimer = null
  let toastTimer = null
  let recog = null
  let modelName = "GodCoded 6.1"
  let guest = false
  let guestUsed = false
  let guestModalTimer = null

  /* ------------------------------ helpers ------------------------------ */
  function toast(msg) {
    if (!toastEl) return
    toastEl.textContent = msg
    toastEl.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toastEl.hidden = true }, 3800)
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))
  }

  function enc(s) { return encodeURIComponent(String(s || "")) }

  function initialsOf(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean)
    if (!parts.length) return "G"
    const first = parts[0][0] || ""
    const last = parts.length > 1 ? parts[parts.length - 1][0] : ""
    return (first + last).toUpperCase()
  }

  const DEFAULT_ACCENT = "#d7ff3f"
  function readPref(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : v } catch { return fallback }
  }
  function writePref(key, value) { try { localStorage.setItem(key, value) } catch {} }
  function applyAccent(color) {
    if (color) document.documentElement.style.setProperty("--acid", color)
    else document.documentElement.style.removeProperty("--acid")
  }
  function applyFont(size) {
    document.body.classList.toggle("font-sm", size === "sm")
    document.body.classList.toggle("font-lg", size === "lg")
  }
  function applySuggests(show) { document.body.classList.toggle("hide-suggests", !show) }
  function applyPrefs() {
    applyAccent(readPref("giw_accent", DEFAULT_ACCENT))
    applyFont(readPref("giw_font", "md"))
    applySuggests(readPref("giw_suggests", "1") !== "0")
  }

  async function api(method, path, body) {
    let r
    try {
      r = await fetch(path, {
        method,
        credentials: "include",
        headers: body !== undefined ? { "content-type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new Error("Sem conexão com o servidor do God in World.")
    }
    const ct = r.headers.get("content-type") || ""
    const data = ct.includes("json") ? await r.json().catch(() => null) : await r.text().catch(() => "")
    if (!r.ok) {
      const msg = data && typeof data === "object" ? (data.message || data.error || "") : String(data || "")
      const err = new Error(String(msg || `HTTP ${r.status}`).slice(0, 400))
      err.status = r.status
      throw err
    }
    return data
  }

  /* ------------------------------ markdown ------------------------------ */
  function inlineMd(text) {
    const codes = []
    let s = String(text).replace(/`([^`\n]+)`/g, (_m, c) => {
      codes.push(`<code>${c}</code>`)
      return `\u0002${codes.length - 1}\u0002`
    })
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
      const safe = /^(https?:|mailto:)/i.test(url) ? url : "#"
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`
    })
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    s = s.replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    s = s.replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    s = s.replace(/\u0002(\d+)\u0002/g, (_m, i) => codes[Number(i)] || "")
    return s
  }

  function renderMarkdown(raw) {
    const src = String(raw ?? "").replace(/\r\n?/g, "\n")
    const blocks = []
    const text = src.replace(/```([^\n`]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
      const l = String(lang || "").trim()
      const id = blocks.length
      blocks.push(
        `<div class="codeblock"><div class="codeblock-head"><span>${esc(l || "código")}</span><button type="button" data-copy>Copiar</button></div><pre><code>${esc(code.replace(/\n$/, ""))}</code></pre></div>`
      )
      return `\n\n\u0001BLOCK${id}\u0001\n\n`
    })
    const lines = esc(text).split("\n")
    const out = []
    let para = []
    let list = null
    let quote = []
    const flushPara = () => { if (!para.length) return; out.push(`<p>${para.map(inlineMd).join("<br>")}</p>`); para = [] }
    const flushList = () => { if (!list) return; out.push(`<${list.type}>${list.items.map((it) => `<li>${inlineMd(it)}</li>`).join("")}</${list.type}>`); list = null }
    const flushQuote = () => { if (!quote.length) return; out.push(`<blockquote>${quote.map(inlineMd).join("<br>")}</blockquote>`); quote = [] }
    const flushAll = () => { flushPara(); flushList(); flushQuote() }

    for (const line of lines) {
      const blockMatch = line.match(/^\u0001BLOCK(\d+)\u0001$/)
      if (blockMatch) { flushAll(); out.push(blocks[Number(blockMatch[1])] || ""); continue }
      if (!line.trim()) { flushAll(); continue }
      const h = line.match(/^(#{1,4})\s+(.+)$/)
      if (h) { flushAll(); const lvl = h[1].length; out.push(`<h${lvl}>${inlineMd(h[2])}</h${lvl}>`); continue }
      if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) { flushAll(); out.push("<hr>"); continue }
      const qm = line.match(/^&gt;\s?(.*)$/)
      if (qm) { flushPara(); flushList(); quote.push(qm[1]); continue }
      const ul = line.match(/^\s*[-*+]\s+(.+)$/)
      const ol = line.match(/^\s*(\d+)[.)]\s+(.+)$/)
      if (ul || ol) {
        flushPara(); flushQuote()
        const type = ul ? "ul" : "ol"
        if (!list || list.type !== type) { flushList(); list = { type, items: [] } }
        list.items.push(ul ? ul[1] : ol[2])
        continue
      }
      if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += " " + line.trim(); continue }
      flushList(); flushQuote()
      para.push(line)
    }
    flushAll()
    return out.join("")
  }

  /* ------------------------------ render ------------------------------ */
  function syncSendBtn() {
    const has = input.value.trim().length > 0 || pendingFiles.length > 0
    sendBtn.classList.toggle("running", running)
    sendBtn.classList.toggle("ready", !running && has)
    sendBtn.title = running ? "Parar resposta" : "Enviar"
    sendBtn.setAttribute("aria-label", running ? "Parar resposta" : "Enviar")
  }

  function autoGrow() {
    input.style.height = "auto"
    input.style.height = Math.min(input.scrollHeight, 220) + "px"
  }

  function nearBottom() {
    return stage.scrollHeight - stage.scrollTop - stage.clientHeight < 140
  }
  function scrollBottom() { stage.scrollTop = stage.scrollHeight }

  function setChatMode(hasChat) {
    main.classList.toggle("empty", !hasChat)
    welcome.hidden = hasChat
    thread.hidden = !hasChat
    suggests.hidden = hasChat
  }

  function sourcesHtml(sources) {
    if (!Array.isArray(sources) || !sources.length) return ""
    const items = sources.slice(0, 8).map((s) => {
      let host = ""
      try { host = new URL(s.url).hostname.replace(/^www\./, "") } catch {}
      return `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc(s.title || s.url)}"><span class="src-host">${esc(host || "fonte")}</span><span class="src-title">${esc(s.title || s.url)}</span></a>`
    }).join("")
    return `<div class="sources"><div class="sources-head">Fontes da web</div><div class="sources-list">${items}</div></div>`
  }

  function userMsgHtml(m) {
    let imgs = ""
    if (Array.isArray(m.images) && m.images.length) {
      imgs = `<div class="bubble-imgs">${m.images.map((src) => `<img src="${esc(src)}" alt="Imagem enviada">`).join("")}</div>`
    }
    return `<div class="msg user"><div class="bubble">${imgs}${esc(m.text)}</div></div>`
  }

  function assistantMsgHtml(m) {
    let body = ""
    if (m.reasoning) body += `<details class="reason"><summary>Raciocínio</summary><div class="reason-text">${esc(m.reasoning)}</div></details>`
    if (m.error) body += `<div class="msg-error">${esc(m.error)}</div>`
    if (m.text) body += `<div class="md">${renderMarkdown(m.text)}</div>`
    if (m.sources && m.sources.length) body += sourcesHtml(m.sources)
    return `<div class="msg assistant"><div class="avatar-mini"><img src="${ICON_URL}" alt="God in World"></div><div class="msg-body">${body}</div></div>`
  }

  function renderThread(forceScroll = false) {
    const stick = forceScroll || nearBottom()
    const html = rendered.map((m) => (m.role === "user" ? userMsgHtml(m) : assistantMsgHtml(m))).join("")
    let liveHtml = ""
    if (running) {
      const hasLive = live.text || live.reasoning
      if (hasLive) {
        let body = ""
        if (live.reasoning) body += `<details class="reason" open><summary>Raciocínio</summary><div class="reason-text">${esc(live.reasoning)}</div></details>`
        if (live.text) body += `<div class="md">${renderMarkdown(live.text)}<span class="stream-caret"></span></div>`
        else body += `<span class="typing"><i></i><i></i><i></i></span>`
        if (live.sources && live.sources.length) body += sourcesHtml(live.sources)
        liveHtml = `<div class="msg assistant"><div class="avatar-mini"><img src="${ICON_URL}" alt="God in World"></div><div class="msg-body">${body}</div></div>`
      } else {
        liveHtml = `<div class="msg assistant"><div class="avatar-mini"><img src="${ICON_URL}" alt="God in World"></div><div class="msg-body"><span class="typing"><i></i><i></i><i></i></span></div></div>`
      }
    }
    thread.innerHTML = html + liveHtml
    if (stick) scrollBottom()
  }

  function scheduleLiveRender() {
    if (liveTimer) return
    liveTimer = setTimeout(() => {
      liveTimer = null
      if (running) renderThread(false)
    }, 36)
  }

  function renderRecents() {
    if (!recents.length) { recentsEl.innerHTML = `<div class="recents-empty">Nenhuma conversa ainda</div>`; return }
    recentsEl.innerHTML = recents.map((s) => {
      const title = s.title || "Novo chat"
      return `<button type="button" class="recent${s.id === currentSid ? " active" : ""}" data-id="${esc(s.id)}" role="listitem" title="${esc(title)}"><span>${esc(title)}</span></button>`
    }).join("")
  }

  function renderAttachments() {
    if (!pendingFiles.length) { attachments.hidden = true; attachments.innerHTML = ""; return }
    attachments.hidden = false
    attachments.innerHTML = pendingFiles.map((f, i) => `<div class="attach-chip"><img src="${esc(f.dataUrl)}" alt="${esc(f.name)}"><button type="button" data-remove-file="${i}" title="Remover imagem" aria-label="Remover imagem">×</button></div>`).join("")
  }

  /* ------------------------------ user ------------------------------ */
  function paintUser() {
    if (guest) {
      $("#user-name").textContent = "Visitante"
      $("#avatar").textContent = "V"
      $("#user-plan").textContent = "Modo visitante"
      const up = $("#upgrade-btn")
      const upTop = $("#upgrade-top")
      up.textContent = "Criar conta"
      up.href = "/?auth=signup"
      upTop.querySelector("span").textContent = "Criar conta"
      upTop.href = "/?auth=signup"
      const ga = $("#guest-actions")
      if (ga) ga.hidden = false
      return
    }
    const name = me?.name || "Conta"
    const plan = me?.plan || "free"
    const inits = initialsOf(name)
    const planLabel = PLAN_LABEL[plan] || plan
    $("#user-name").textContent = name
    $("#avatar").textContent = inits
    $("#user-plan").textContent = planLabel
    const umName = $("#um-name"), umPlan = $("#um-plan"), umAvatar = $("#um-avatar"), umUpgrade = $("#um-upgrade-label")
    if (umName) umName.textContent = name
    if (umAvatar) umAvatar.textContent = inits
    if (umPlan) umPlan.textContent = plan === "free" ? "Gratuito" : planLabel
    if (umUpgrade) umUpgrade.textContent = plan === "free" ? "Fazer upgrade do plano" : "Gerenciar plano"
    const up = $("#upgrade-btn")
    const upTop = $("#upgrade-top")
    if (plan === "free") {
      up.textContent = "Fazer upgrade"; up.classList.remove("paid")
      upTop.querySelector("span").textContent = "Fazer upgrade"; upTop.classList.remove("paid")
    } else {
      up.textContent = "Plano " + planLabel; up.classList.add("paid")
      upTop.querySelector("span").textContent = "Plano " + planLabel; upTop.classList.add("paid")
    }
  }

  function openGuestModal() {
    if (guestModalTimer) { clearTimeout(guestModalTimer); guestModalTimer = null }
    const modal = $("#guest-modal")
    if (!modal) return
    modal.hidden = false
  }

  function closeGuestModal() {
    const modal = $("#guest-modal")
    if (modal) modal.hidden = true
  }

  function onGuestAnswered() {
    guestUsed = true
    try { localStorage.setItem("giw_guest_used", "1") } catch {}
    guestModalTimer = setTimeout(() => { openGuestModal() }, 650)
  }

  /* ------------------------------ chats ------------------------------ */
  async function refreshRecents() {
    if (guest) {
      recents = []
      recentsEl.innerHTML = `<div class="recents-empty">Entre na sua conta para ver seu histórico</div>`
      return
    }
    try {
      const r = await api("GET", "/api/site/chats")
      recents = Array.isArray(r?.data) ? r.data : []
      renderRecents()
    } catch (e) {
      recentsEl.innerHTML = `<div class="recents-empty">Não foi possível carregar</div>`
    }
  }

  function normalizeMessages(list) {
    const out = []
    for (const m of (list || [])) {
      if (!m || (m.role !== "user" && m.role !== "assistant")) continue
      if (m.role === "user") {
        if (!m.text) continue
        out.push({ role: "user", text: m.text })
      } else {
        if (!m.text && !m.error) continue
        out.push({ role: "assistant", text: m.text || "", reasoning: m.reasoning || "", sources: Array.isArray(m.sources) ? m.sources : [], error: m.error || "" })
      }
    }
    return out
  }

  async function reloadCurrent() {
    const sid = currentSid
    if (!sid) { rendered = []; setChatMode(false); return }
    try {
      const r = await api("GET", `/api/site/chats?id=${enc(sid)}&messages=1`)
      if (sid !== currentSid) return
      rendered = normalizeMessages(Array.isArray(r?.data) ? r.data : [])
      live = { text: "", reasoning: "", sources: [] }
      setChatMode(rendered.length > 0)
      renderThread(true)
    } catch (e) {
      toast("Não foi possível abrir essa conversa: " + e.message)
    }
  }

  async function openSession(id) {
    if (!id) return
    if (running && id !== currentSid) { toast("Pare a resposta atual antes de trocar de conversa."); return }
    currentSid = id
    history.replaceState(null, "", "#chat=" + enc(id))
    app.classList.remove("drawer-open")
    setChatMode(true)
    thread.innerHTML = `<div class="msg assistant"><div class="avatar-mini"><img src="${ICON_URL}" alt=""></div><div class="msg-body"><span class="typing"><i></i><i></i><i></i></span></div></div>`
    await reloadCurrent()
    renderRecents()
    input.focus()
  }

  function newChat() {
    if (running) { toast("Pare a resposta atual antes de começar outro chat."); return }
    if (guest && guestUsed) { openGuestModal(); return }
    currentSid = null
    rendered = []
    live = { text: "", reasoning: "", sources: [] }
    if (location.hash) history.replaceState(null, "", location.pathname + location.search)
    setChatMode(false)
    renderThread()
    renderRecents()
    app.classList.remove("drawer-open")
    input.value = ""
    pendingFiles = []
    renderAttachments()
    autoGrow()
    syncSendBtn()
    input.focus()
  }

  async function ensureChat(firstText) {
    if (currentSid) return currentSid
    const title = String(firstText || "Novo chat").replace(/\s+/g, " ").trim().slice(0, 60) || "Novo chat"
    const r = await api("POST", "/api/site/chats", { title })
    const c = r && r.data ? r.data : r
    if (!c || !c.id) throw new Error("Não foi possível criar a conversa.")
    currentSid = c.id
    history.replaceState(null, "", "#chat=" + enc(c.id))
    refreshRecents()
    return currentSid
  }

  /* ------------------------------ send / stream ------------------------------ */
  async function stopRun() {
    if (!currentSid || !running) return
    try { await api("POST", `/api/site/chats?id=${enc(currentSid)}&stop=1`) } catch {}
    try { abortCtrl?.abort() } catch {}
  }

  function handleStreamEvent(ev) {
    if (!ev || !ev.type) return
    if (ev.type === "meta") {
      if (ev.model) { modelName = ev.model; if (modelChip) modelChip.textContent = modelName }
      return
    }
    if (ev.type === "delta") { live.text += ev.text || ""; scheduleLiveRender(); return }
    if (ev.type === "reasoning") { live.reasoning += ev.text || ""; scheduleLiveRender(); return }
    if (ev.type === "sources") { live.sources = Array.isArray(ev.sources) ? ev.sources : []; scheduleLiveRender(); return }
    if (ev.type === "memory") { if (ev.memory?.content) toast("Memória salva: " + ev.memory.content.slice(0, 90)); return }
    if (ev.type === "done") {
      const msg = ev.message || { text: live.text, reasoning: live.reasoning, sources: live.sources }
      rendered.push({ role: "assistant", text: msg.text || "", reasoning: msg.reasoning || "", sources: Array.isArray(msg.sources) ? msg.sources : [], error: msg.error || "" })
      live = { text: "", reasoning: "", sources: [] }
      running = false
      abortCtrl = null
      syncSendBtn()
      renderThread(false)
      if (nearBottom()) scrollBottom()
      refreshRecents()
      if (guest) onGuestAnswered()
      return
    }
    if (ev.type === "error") {
      const partial = live.text
      rendered.push({
        role: "assistant",
        text: partial || "",
        reasoning: live.reasoning || "",
        sources: live.sources || [],
        error: ev.message || "Falha ao gerar resposta.",
      })
      live = { text: "", reasoning: "", sources: [] }
      running = false
      abortCtrl = null
      syncSendBtn()
      renderThread(false)
      if (nearBottom()) scrollBottom()
      refreshRecents()
      if (guest) onGuestAnswered()
    }
  }

  async function sendCurrent() {
    const text = input.value.trim()
    const files = pendingFiles.slice()
    if (!text && !files.length) return
    if (running) return
    if (guest && guestUsed) { openGuestModal(); return }

    const displayText = text || "Analise a imagem enviada."
    const useWeb = webBtn?.getAttribute("aria-pressed") === "true"

    let sid = null
    if (!guest) {
      try {
        sid = await ensureChat(displayText)
      } catch (e) {
        toast("Não foi possível iniciar a conversa: " + e.message)
        return
      }
    }

    rendered.push({ role: "user", text: displayText, images: files.map((f) => f.dataUrl) })
    input.value = ""
    pendingFiles = []
    renderAttachments()
    autoGrow()
    running = true
    abortCtrl = new AbortController()
    live = { text: "", reasoning: "", sources: [] }
    syncSendBtn()
    setChatMode(true)
    renderThread(true)

    try {
      const endpoint = guest ? "/api/site/guest-chat" : `/api/site/chats?id=${enc(sid)}&messages=1`
      const resp = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: displayText, web: useWeb, files: files.map((f) => ({ uri: f.dataUrl, name: f.name })) }),
        signal: abortCtrl.signal,
      })
      if (!resp.ok) {
        const j = await resp.json().catch(() => null)
        const err = new Error(j?.error || `HTTP ${resp.status}`)
        if (guest && resp.status === 429) err.guestLimit = true
        throw err
      }
      if (!resp.body) throw new Error("Resposta sem stream.")
      const reader = resp.body.getReader()
      const dec = new TextDecoder()
      let buf = ""
      let gotTerminal = false
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let idx
        while ((idx = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, idx).trim()
          buf = buf.slice(idx + 1)
          if (!line.startsWith("data:")) continue
          let ev
          try { ev = JSON.parse(line.slice(5).trim()) } catch { continue }
          if (ev.type === "done" || ev.type === "error") gotTerminal = true
          handleStreamEvent(ev)
        }
      }
      if (!gotTerminal && running) {
        // stream fechou sem done: recarrega do servidor
        running = false
        abortCtrl = null
        syncSendBtn()
        if (guest) {
          if (live.text) rendered.push({ role: "assistant", text: live.text, reasoning: live.reasoning || "", sources: live.sources || [], error: "" })
          live = { text: "", reasoning: "", sources: [] }
          renderThread(false)
          onGuestAnswered()
        } else {
          await reloadCurrent()
        }
      }
    } catch (e) {
      if (e && e.name === "AbortError") {
        // parada manual: mostra o parcial e recarrega do servidor
        const partial = live.text
        running = false
        abortCtrl = null
        live = { text: "", reasoning: "", sources: [] }
        syncSendBtn()
        if (guest) {
          if (partial && !rendered.some((m) => m.role === "assistant" && m.text)) {
            rendered.push({ role: "assistant", text: partial, reasoning: "", sources: [], error: "Resposta interrompida." })
          }
          renderThread(false)
          onGuestAnswered()
          return
        }
        await new Promise((r) => setTimeout(r, 250))
        await reloadCurrent()
        if (partial && !rendered.some((m) => m.role === "assistant" && m.text)) {
          rendered.push({ role: "assistant", text: partial, reasoning: "", sources: [], error: "Resposta interrompida." })
          renderThread(false)
        }
        return
      }
      running = false
      abortCtrl = null
      if (e && e.guestLimit) {
        rendered.pop()
        input.value = displayText
        live = { text: "", reasoning: "", sources: [] }
        autoGrow()
        syncSendBtn()
        setChatMode(rendered.length > 0)
        renderThread(false)
        openGuestModal()
        return
      }
      rendered.push({ role: "assistant", text: live.text || "", reasoning: live.reasoning || "", sources: live.sources || [], error: String(e?.message || e) })
      live = { text: "", reasoning: "", sources: [] }
      syncSendBtn()
      renderThread(false)
      if (nearBottom()) scrollBottom()
    }
  }

  /* ------------------------------ memórias ------------------------------ */
  async function refreshMemories() {
    const list = $("#mem-list")
    if (!list) return
    list.innerHTML = `<div class="mem-empty">Carregando…</div>`
    try {
      const r = await api("GET", "/api/site/memories")
      const items = Array.isArray(r?.data) ? r.data : []
      if (!items.length) { list.innerHTML = `<div class="mem-empty">Nenhuma memória ainda. Diga "lembre que…" no chat ou adicione acima.</div>`; return }
      list.innerHTML = items.map((m) => `<div class="mem-item"><span>${esc(m.content)}</span><button type="button" data-del-mem="${esc(m.id)}" title="Apagar memória" aria-label="Apagar memória">×</button></div>`).join("")
    } catch (e) {
      list.innerHTML = `<div class="mem-empty">Não foi possível carregar as memórias.</div>`
    }
  }

  function openMemories() {
    if (guest) { openGuestModal(); return }
    const modal = $("#mem-modal")
    if (!modal) return
    modal.hidden = false
    app.classList.remove("drawer-open")
    refreshMemories()
    setTimeout(() => { try { $("#mem-input")?.focus() } catch {} }, 40)
  }

  function closeMemories() {
    const modal = $("#mem-modal")
    if (modal) modal.hidden = true
  }

  /* ------------------------------ files ------------------------------ */
  function addFiles(fileList) {
    const files = [...fileList].slice(0, 4 - pendingFiles.length)
    for (const f of files) {
      if (!f.type.startsWith("image/")) { toast("Por enquanto só dá para anexar imagens."); continue }
      if (f.size > 6 * 1024 * 1024) { toast("Imagem muito grande (máximo 6 MB)."); continue }
      const reader = new FileReader()
      reader.onload = () => {
        pendingFiles.push({ name: f.name || "imagem.png", dataUrl: String(reader.result || "") })
        renderAttachments()
        syncSendBtn()
      }
      reader.readAsDataURL(f)
    }
  }

  /* ------------------------------ voice ------------------------------ */
  function setupVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) { micBtn.hidden = true; return }
    micBtn.addEventListener("click", () => {
      if (recog) { try { recog.stop() } catch {}; recog = null; micBtn.classList.remove("rec"); return }
      try {
        recog = new SR()
        recog.lang = "pt-BR"
        recog.interimResults = false
        recog.continuous = false
        micBtn.classList.add("rec")
        recog.onresult = (e) => {
          let text = ""
          for (let i = e.resultIndex; i < e.results.length; i++) text += e.results[i][0].transcript
          if (text.trim()) {
            input.value = (input.value.trim() ? input.value.trim() + " " : "") + text.trim()
            autoGrow(); syncSendBtn(); input.focus()
          }
        }
        recog.onerror = (e) => {
          micBtn.classList.remove("rec"); recog = null
          if (e.error === "not-allowed") toast("Permita o microfone para ditar.")
          else if (e.error !== "no-speech" && e.error !== "aborted") toast("Não foi possível ouvir. Tente de novo.")
        }
        recog.onend = () => { micBtn.classList.remove("rec"); recog = null }
        recog.start()
      } catch { micBtn.classList.remove("rec"); recog = null }
    })
  }

  /* ------------------------------ wiring ------------------------------ */
  function toggleUserMenu(force) {
    const show = typeof force === "boolean" ? force : userMenu.hidden
    userMenu.hidden = !show
    userBtn.setAttribute("aria-expanded", show ? "true" : "false")
  }

  function closeUmModals() {
    document.querySelectorAll(".um-modal").forEach((m) => { m.hidden = true })
  }
  function openUmModal(id) {
    closeUmModals()
    const m = $("#" + id)
    if (!m) return
    m.hidden = false
  }
  function showErr(el, msg) {
    if (!el) return
    el.textContent = msg
    el.hidden = false
  }
  function hideErr(el) {
    if (!el) return
    el.textContent = ""
    el.hidden = true
  }

  function openProfileModal() {
    if (guest || !me) return
    const name = me.name || ""
    const plan = me.plan || "free"
    const planLabel = plan === "free" ? "Gratuito" : (PLAN_LABEL[plan] || plan)
    $("#pf-avatar").textContent = initialsOf(name)
    $("#pf-view-name").textContent = name || "Conta"
    $("#pf-view-email").textContent = me.email || ""
    $("#pf-plan-badge").textContent = "Plano " + planLabel
    $("#pf-since-badge").textContent = "Membro desde " + (me.createdAt ? new Date(me.createdAt).toLocaleDateString("pt-BR") : "—")
    $("#pf-name").value = name
    $("#pf-email").value = me.email || ""
    hideErr($("#profile-err"))
    const btn = $("#profile-save")
    if (btn) { btn.disabled = false; btn.textContent = "Salvar alterações" }
    openUmModal("profile-modal")
    setTimeout(() => { try { const i = $("#pf-name"); i.focus(); i.select() } catch {} }, 40)
  }

  function markCustomSelections() {
    const accent = readPref("giw_accent", DEFAULT_ACCENT)
    document.querySelectorAll("#accent-swatches [data-accent]").forEach((b) => {
      const on = b.dataset.accent.toLowerCase() === accent.toLowerCase()
      b.classList.toggle("selected", on)
      b.setAttribute("aria-pressed", on ? "true" : "false")
    })
    const font = readPref("giw_font", "md")
    document.querySelectorAll("#font-seg [data-font]").forEach((b) => {
      const on = b.dataset.font === font
      b.classList.toggle("selected", on)
      b.setAttribute("aria-pressed", on ? "true" : "false")
    })
    const cb = $("#pref-suggests")
    if (cb) cb.checked = readPref("giw_suggests", "1") !== "0"
  }
  function openCustomModal() {
    markCustomSelections()
    openUmModal("custom-modal")
  }
  function openSettingsModal() {
    const f = $("#settings-form")
    if (f) f.reset()
    hideErr($("#settings-err"))
    const btn = $("#settings-save")
    if (btn) { btn.disabled = false; btn.textContent = "Salvar senha" }
    openUmModal("settings-modal")
  }
  function openHelpModal() { openUmModal("help-modal") }

  function setWebToggle(on) {
    if (!webBtn) return
    webBtn.setAttribute("aria-pressed", on ? "true" : "false")
    try { localStorage.setItem("giw_web", on ? "1" : "0") } catch {}
  }

  function bind() {
    composer.addEventListener("submit", (e) => {
      e.preventDefault()
      if (running) { stopRun(); return }
      sendCurrent()
    })
    input.addEventListener("input", () => { autoGrow(); syncSendBtn() })
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault()
        if (!running) sendCurrent()
      }
    })

    if (webBtn) {
      webBtn.addEventListener("click", () => {
        const on = webBtn.getAttribute("aria-pressed") !== "true"
        setWebToggle(on)
        toast(on ? "Navegação na web ativada — vou pesquisar antes de responder." : "Navegação na web desativada.")
      })
    }
    if (modelChip) {
      modelChip.addEventListener("click", () => toast("Modelo: " + modelName + " · God in World"))
    }

    attachBtn.addEventListener("click", () => fileInput.click())
    fileInput.addEventListener("change", () => { addFiles(fileInput.files || []); fileInput.value = "" })
    attachments.addEventListener("click", (e) => {
      const b = e.target.closest("[data-remove-file]")
      if (!b) return
      pendingFiles.splice(Number(b.dataset.removeFile), 1)
      renderAttachments(); syncSendBtn()
    })

    suggests.addEventListener("click", (e) => {
      const b = e.target.closest("[data-suggest]")
      if (!b) return
      const isWeb = b.dataset.web === "1" || /pesquise/i.test(b.textContent || "")
      if (isWeb) setWebToggle(true)
      input.value = b.dataset.suggest
      autoGrow(); syncSendBtn(); input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    })

    recentsEl.addEventListener("click", (e) => {
      const b = e.target.closest(".recent")
      if (b) openSession(b.dataset.id)
    })

    const newChatBtn = $("#new-chat")
    if (newChatBtn) newChatBtn.addEventListener("click", newChat)

    $("#side-open").addEventListener("click", () => {
      if (innerWidth <= 860) app.classList.toggle("drawer-open")
      else { app.classList.remove("side-collapsed"); try { localStorage.setItem("giw_side", "1") } catch {} }
    })
    $("#scrim").addEventListener("click", () => app.classList.remove("drawer-open"))

    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nav = btn.dataset.nav
        if (nav === "images") { app.classList.remove("drawer-open"); fileInput.click(); return }
        if (nav === "library") {
          const sec = recentsEl.closest(".side-section")
          if (sec) sec.scrollIntoView({ block: "start" })
          toast("Seus chats ficam em Recentes.")
          return
        }
        if (nav === "plugins") { toast("Os plugins ficam no app God in World para desktop."); return }
        if (nav === "memories") { if (guest) { openGuestModal(); app.classList.remove("drawer-open"); return } openMemories(); return }
        if (nav === "more") { if (guest) { openGuestModal(); return } toggleUserMenu() }
      })
    })

    userBtn.addEventListener("click", (e) => {
      e.stopPropagation()
      if (guest) { openGuestModal(); return }
      toggleUserMenu()
    })
    userMenu.addEventListener("click", (e) => {
      const item = e.target.closest("[data-menu]")
      if (!item) return
      const action = item.dataset.menu
      toggleUserMenu(false)
      if (action === "profile") openProfileModal()
      else if (action === "custom") openCustomModal()
      else if (action === "settings") openSettingsModal()
      else if (action === "help") openHelpModal()
    })
    document.addEventListener("click", (e) => {
      if (!userMenu.hidden && !e.target.closest("#user-menu") && !e.target.closest("#user-btn") && !e.target.closest('[data-nav="more"]')) toggleUserMenu(false)
    })
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const um = document.querySelector(".um-modal:not([hidden])")
        if (um) { um.hidden = true; return }
        const gm = $("#guest-modal")
        if (gm && !gm.hidden) { closeGuestModal(); return }
        const mm = $("#mem-modal")
        if (mm && !mm.hidden) { closeMemories(); return }
        if (!userMenu.hidden) toggleUserMenu(false)
        app.classList.remove("drawer-open")
      }
    })

    const guestModal = $("#guest-modal")
    const guestClose = $("#guest-modal-close")
    if (guestClose) guestClose.addEventListener("click", closeGuestModal)
    if (guestModal) guestModal.addEventListener("click", (e) => { if (e.target === guestModal) closeGuestModal() })

    const memClose = $("#mem-close")
    if (memClose) memClose.addEventListener("click", closeMemories)
    const memModal = $("#mem-modal")
    if (memModal) memModal.addEventListener("click", (e) => { if (e.target === memModal) closeMemories() })
    const memForm = $("#mem-form")
    if (memForm) {
      memForm.addEventListener("submit", async (e) => {
        e.preventDefault()
        const inp = $("#mem-input")
        const content = (inp?.value || "").trim()
        if (content.length < 3) { toast("Escreva o que devo lembrar."); return }
        try {
          await api("POST", "/api/site/memories", { content })
          inp.value = ""
          refreshMemories()
          toast("Memória salva.")
        } catch (err) { toast("Não foi possível salvar: " + err.message) }
      })
    }
    const memList = $("#mem-list")
    if (memList) {
      memList.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-del-mem]")
        if (!b) return
        try { await api("DELETE", "/api/site/memories?id=" + enc(b.dataset.delMem), {}) ; refreshMemories() } catch (err) { toast("Não foi possível apagar: " + err.message) }
      })
    }

    document.querySelectorAll(".um-modal").forEach((modal) => {
      modal.addEventListener("click", (e) => {
        if (e.target === modal || e.target.closest("[data-close-modal]")) modal.hidden = true
      })
    })

    const profileForm = $("#profile-form")
    if (profileForm) {
      profileForm.addEventListener("submit", async (e) => {
        e.preventDefault()
        if (guest || !me) return
        const err = $("#profile-err"), btn = $("#profile-save")
        const name = ($("#pf-name").value || "").trim()
        if (name.length < 2) return showErr(err, "Informe seu nome (mínimo 2 caracteres).")
        if (name.length > 80) return showErr(err, "Nome muito longo (máximo 80 caracteres).")
        hideErr(err)
        btn.disabled = true
        const prev = btn.textContent
        btn.textContent = "Salvando..."
        try {
          const r = await api("PATCH", "/api/auth/me", { name })
          me = r?.data || { ...me, name }
          paintUser()
          $("#profile-modal").hidden = true
          toast("Perfil atualizado.")
        } catch (ex) {
          showErr(err, ex.message || "Não foi possível salvar.")
          btn.disabled = false
          btn.textContent = prev
        }
      })
    }

    const accentWrap = $("#accent-swatches")
    if (accentWrap) {
      accentWrap.addEventListener("click", (e) => {
        const b = e.target.closest("[data-accent]")
        if (!b) return
        const color = b.dataset.accent
        writePref("giw_accent", color)
        applyAccent(color)
        markCustomSelections()
      })
    }
    const fontSeg = $("#font-seg")
    if (fontSeg) {
      fontSeg.addEventListener("click", (e) => {
        const b = e.target.closest("[data-font]")
        if (!b) return
        writePref("giw_font", b.dataset.font)
        applyFont(b.dataset.font)
        markCustomSelections()
      })
    }
    const prefSuggests = $("#pref-suggests")
    if (prefSuggests) {
      prefSuggests.addEventListener("change", () => {
        const show = prefSuggests.checked
        writePref("giw_suggests", show ? "1" : "0")
        applySuggests(show)
      })
    }

    const settingsForm = $("#settings-form")
    if (settingsForm) {
      settingsForm.addEventListener("submit", async (e) => {
        e.preventDefault()
        if (guest || !me) return
        const err = $("#settings-err"), btn = $("#settings-save")
        const cur = $("#st-cur").value || ""
        const nw = $("#st-new").value || ""
        const cf = $("#st-conf").value || ""
        if (!cur) return showErr(err, "Informe sua senha atual.")
        if (nw.length < 8) return showErr(err, "A nova senha precisa ter pelo menos 8 caracteres.")
        if (nw !== cf) return showErr(err, "A confirmação da nova senha não confere.")
        hideErr(err)
        btn.disabled = true
        const prev = btn.textContent
        btn.textContent = "Salvando..."
        try {
          const r = await api("PATCH", "/api/auth/me", { currentPassword: cur, newPassword: nw })
          me = r?.data || me
          settingsForm.reset()
          $("#settings-modal").hidden = true
          toast("Senha alterada.")
        } catch (ex) {
          showErr(err, ex.message || "Não foi possível alterar a senha.")
          btn.disabled = false
          btn.textContent = prev
        }
      })
    }

    $("#logout-btn").addEventListener("click", async () => {
      try { await api("POST", "/api/auth/logout") } catch {}
      location.href = "/"
    })

    thread.addEventListener("click", (e) => {
      const b = e.target.closest("[data-copy]")
      if (!b) return
      const code = b.closest(".codeblock")?.querySelector("pre code")
      if (!code) return
      const done = () => { const old = b.textContent; b.textContent = "Copiado"; setTimeout(() => { b.textContent = old }, 1400) }
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code.innerText).then(done).catch(() => {})
      else {
        try {
          const r = document.createRange(); r.selectNodeContents(code)
          const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r)
          document.execCommand("copy"); sel.removeAllRanges(); done()
        } catch {}
      }
    })

    window.addEventListener("resize", () => { if (innerWidth > 860) app.classList.remove("drawer-open") })
  }

  /* ------------------------------ boot ------------------------------ */
  async function boot() {
    try {
      const r = await api("GET", "/api/auth/me")
      me = r?.data || null
      if (!me) guest = true
    } catch (e) {
      if (e && e.status !== 401) {
        // erro de rede/servidor: tenta seguir como visitante; o envio mostrará o erro
      }
      me = null
      guest = true
    }
    if (guest) {
      try { guestUsed = localStorage.getItem("giw_guest_used") === "1" } catch {}
      document.body.classList.add("is-guest")
    }
    applyPrefs()
    paintUser()

    try { if (localStorage.getItem("giw_web") === "1") setWebToggle(true) } catch {}

    bind()
    setupVoice()
    syncSendBtn()
    autoGrow()

    try {
      const mr = await api("GET", "/api/site/model")
      if (mr?.data?.name) { modelName = mr.data.name; if (modelChip) modelChip.textContent = modelName }
    } catch {}

    await refreshRecents()

    const mHash = location.hash.match(/^#chat=([^&]+)$/)
    if (mHash) {
      const id = decodeURIComponent(mHash[1])
      if (id && recents.some((x) => x.id === id)) await openSession(id)
      else if (id) history.replaceState(null, "", location.pathname + location.search)
    }
    const params = new URLSearchParams(location.search)
    let pending = params.get("q") || ""
    try {
      const stored = sessionStorage.getItem("giw_pending") || ""
      sessionStorage.removeItem("giw_pending")
      if (!pending) pending = stored
    } catch {}
    if (pending && !currentSid) {
      input.value = pending.slice(0, 4000)
      params.delete("q")
      history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params.toString() : ""))
      autoGrow()
      syncSendBtn()
      await sendCurrent()
    }
    input.focus()
  }

  boot()
})()
