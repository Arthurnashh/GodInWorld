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
  let settingsPane = "security"
  let settingsUsageTab = "overview"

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
  function applyDictation(on) { document.body.classList.toggle("dictation-off", !on) }
  function applyPrefs() {
    applyAccent(readPref("giw_accent", DEFAULT_ACCENT))
    applyFont(readPref("giw_font", "md"))
    applySuggests(readPref("giw_suggests", "1") !== "0")
    applyDictation(readPref("giw_dictation", "1") !== "0")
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
    const svName = $("#sv-name"), svAvatar = $("#sv-avatar")
    if (svName) svName.textContent = name
    if (svAvatar) svAvatar.textContent = inits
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

  /* ------------------------------ upgrade modal ------------------------------ */
  const UP_PRICES = {
    business: {
      annual: { standard: "R$ 100 / mês", premium: "R$ 500 / mês" },
      monthly: { standard: "R$ 120 / mês", premium: "R$ 600 / mês" }
    }
  }
  let upgradeTab = "personal"
  let upgradeCycle = "annual"

  function markUpgradeState() {
    document.querySelectorAll("#upgrade-modal [data-up-tab]").forEach((b) => {
      const on = b.dataset.upTab === upgradeTab
      b.classList.toggle("active", on)
      b.setAttribute("aria-selected", on ? "true" : "false")
    })
    document.querySelectorAll("#upgrade-modal [data-up-right]").forEach((c) => {
      c.hidden = c.dataset.upRight !== upgradeTab
    })
    document.querySelectorAll("#upgrade-modal [data-cycle]").forEach((b) => {
      const on = b.dataset.cycle === upgradeCycle
      b.classList.toggle("active", on)
      b.setAttribute("aria-pressed", on ? "true" : "false")
    })
    const p = UP_PRICES.business[upgradeCycle]
    const ps = $("#up-price-standard"), pp = $("#up-price-premium")
    if (ps) ps.textContent = p.standard
    if (pp) pp.textContent = p.premium
  }

  function openUpgradeModal(tab) {
    if (guest || !me) return
    closeUmModals()
    closeSettingsView()
    toggleUserMenu(false)
    if (tab === "business" || tab === "personal") upgradeTab = tab
    markUpgradeState()
    const m = $("#upgrade-modal")
    if (m) { m.hidden = false; m.scrollTop = 0 }
  }

  function closeUpgradeModal() {
    const m = $("#upgrade-modal")
    if (m) m.hidden = true
  }

  const CK_PLANS = {
    pro: {
      name: "God in World Plus",
      features: [
        "Inteligência avançada para tarefas complexas",
        "Dots, seus agentes sempre ativos",
        "Criação de imagens de maior qualidade",
        "Memória ampliada e 20 GB de armazenamento",
        "Sem anúncios"
      ]
    },
    business: {
      name: "God in World Business",
      features: [
        "Dots, seu assistente proativo",
        "Skydive para controlar seu computador (apenas Premium)",
        "God in World Space para organizar projetos e arquivos",
        "Workspace seguro com SAML, SSO e MFA",
        "Faturamento e administração centralizados"
      ]
    }
  }
  const CK_FEATURE_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 4.5 12 9l4.5 1.5L12 12l-1.5 4.5L9 12l-4.5-1.5L9 9Z"/><path d="M18.5 3.5v3M17 5h3M18 15.5v3M16.5 17h3"/></svg>`
  let planLoadTimer = null
  let checkoutPlan = null
  let payMethod = "card"

  function renderCheckout() {
    const plan = checkoutPlan
    if (!plan) return
    const isBiz = plan === "business"
    const base = isBiz ? CK_PLANS.business : CK_PLANS.pro
    let amount = "R$ 99,90"
    let cycleLabel = "Assinatura Mensal"
    let legal = "A assinatura é renovada mensalmente até ser cancelada. A cobrança será de R$ 99,90/mês. Cancele a qualquer momento em Configurações. Ao assinar, você concorda com os Termos de Uso e a Política de Privacidade do God in World."
    if (isBiz) {
      const annual = upgradeCycle === "annual"
      amount = annual ? "R$ 100,00" : "R$ 120,00"
      cycleLabel = annual ? "Assinatura Anual (vaga Padrão)" : "Assinatura Mensal (vaga Padrão)"
      legal = `A assinatura é renovada ${annual ? "anualmente" : "mensalmente"} até ser cancelada. A cobrança será de ${amount}${annual ? "/mês, cobrado anualmente" : "/mês"}. Cancele a qualquer momento em Configurações. Ao assinar, você concorda com os Termos de Uso e a Política de Privacidade do God in World.`
    }
    const nameEl = $("#ck-plan-name"), featsEl = $("#ck-features")
    if (nameEl) nameEl.textContent = base.name
    if (featsEl) featsEl.innerHTML = base.features.map((f) => `<li>${CK_FEATURE_ICON}<span>${esc(f)}</span></li>`).join("")
    const cl = $("#ck-cycle-label"), cp = $("#ck-cycle-price"), ct = $("#ck-total"), lg = $("#ck-legal")
    if (cl) cl.textContent = cycleLabel
    if (cp) cp.textContent = amount
    if (ct) ct.textContent = amount
    if (lg) lg.textContent = legal
    hideErr($("#ck-err"))
    const res = $("#ck-result")
    if (res) res.hidden = true
    const btn = $("#ck-subscribe")
    if (btn) { btn.disabled = false; btn.textContent = "Assinar" }
    ;["#ck-number", "#ck-exp", "#ck-cvv"].forEach((sel) => { const i = $(sel); if (i) i.value = "" })
  }

  function setPayMethod(method) {
    payMethod = method === "pix" ? "pix" : "card"
    document.querySelectorAll("#checkout-view [data-pay-method]").forEach((b) => {
      const on = b.dataset.payMethod === payMethod
      b.classList.toggle("active", on)
      b.setAttribute("aria-pressed", on ? "true" : "false")
    })
    const cf = $("#ck-card-fields"), pb = $("#ck-pix-box")
    if (cf) cf.hidden = payMethod !== "card"
    if (pb) pb.hidden = payMethod !== "pix"
  }

  function openCheckout(plan) {
    if (guest || !me) return
    if (plan !== "pro" && plan !== "business") return
    closeUmModals()
    checkoutPlan = plan
    const ld = $("#plan-loading")
    if (ld) ld.hidden = false
    if (planLoadTimer) clearTimeout(planLoadTimer)
    planLoadTimer = setTimeout(() => {
      planLoadTimer = null
      if (ld) ld.hidden = true
      closeUpgradeModal()
      renderCheckout()
      setPayMethod("card")
      const ck = $("#checkout-view")
      if (ck) { ck.hidden = false; ck.scrollTop = 0 }
    }, 1600)
  }

  function closeCheckoutView() {
    const ck = $("#checkout-view")
    if (ck) ck.hidden = true
    const ld = $("#plan-loading")
    if (ld) ld.hidden = true
    if (planLoadTimer) { clearTimeout(planLoadTimer); planLoadTimer = null }
    checkoutPlan = null
  }

  function backToUpgrade() {
    const ck = $("#checkout-view")
    if (ck) ck.hidden = true
    openUpgradeModal(upgradeTab)
  }

  function submitCheckout() {
    const err = $("#ck-err"), res = $("#ck-result"), btn = $("#ck-subscribe")
    hideErr(err)
    if (res) res.hidden = true
    if (payMethod === "card") {
      const num = ($("#ck-number")?.value || "").replace(/\D/g, "")
      const exp = ($("#ck-exp")?.value || "").trim()
      const cvv = ($("#ck-cvv")?.value || "").replace(/\D/g, "")
      if (num.length < 13) return showErr(err, "Informe um número de cartão válido.")
      const em = /^(\d{2})\/(\d{2})$/.exec(exp)
      if (!em || Number(em[1]) < 1 || Number(em[1]) > 12) return showErr(err, "Informe a validade no formato MM/AA.")
      if (cvv.length < 3) return showErr(err, "Informe o código de segurança.")
    }
    if (!btn) return
    btn.disabled = true
    btn.textContent = "Processando…"
    setTimeout(() => {
      btn.disabled = false
      btn.textContent = "Assinar"
      if (res) res.hidden = false
    }, 1100)
  }

  /* ------------------------------ settings view ------------------------------ */
  const SV_CHEV = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`
  const SV_EDIT = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`

  function prefToggle(key, label, def = "0") {
    const on = readPref(key, def) !== "0"
    return `<label class="um-toggle sv-switch" title="${esc(label)}"><input type="checkbox" data-pref-key="${key}" aria-label="${esc(label)}"${on ? " checked" : ""}><i></i></label>`
  }
  function prefSelect(key, options, def, label) {
    const cur = readPref(key, def)
    return `<select class="sv-select" data-pref-key="${key}" aria-label="${esc(label)}">${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`
  }
  function planNameOf(plan) {
    return plan === "pro" ? "God in World Pro" : plan === "team" ? "God in World Time" : "God in World Free"
  }
  function planLabelShort(plan) {
    return plan === "pro" ? "Pro" : plan === "team" ? "Time" : "Gratuito"
  }
  function planPrice(plan) {
    return plan === "pro" ? "R$ 39,90 / mês" : plan === "team" ? "R$ 99,90 / mês" : "R$ 0 / mês"
  }
  function handleOf(user) {
    const email = String(user?.email || "")
    const local = email.split("@")[0] || ""
    const base = local || String(user?.name || "usuario").toLowerCase().replace(/[^a-z0-9]+/g, "")
    return "@" + base
  }
  function usageTabs(active) {
    return `<div class="sv-tabs" role="tablist">
      <button type="button" role="tab" class="${active === "overview" ? "active" : ""}" data-sv-tab="overview">Visão geral</button>
      <button type="button" role="tab" class="${active === "analytics" ? "active" : ""}" data-sv-tab="analytics">Análises</button>
    </div>`
  }

  function renderSettingsPane(pane) {
    const user = me || {}
    const name = String(user.name || "Conta")
    const email = String(user.email || "")
    const plan = user.plan || "free"
    const planLabel = planLabelShort(plan)
    const chev = SV_CHEV

    if (pane === "usage") {
      const tab = settingsUsageTab === "analytics" ? "analytics" : "overview"
      const days = Math.max(0, 30 - new Date().getDate())
      const analytics = `<div class="sv-stats">
          <div class="sv-stat"><span>Conversas recentes</span><b>${recents.length}</b></div>
          <div class="sv-stat"><span>Plano atual</span><b>${esc(planLabel)}</b></div>
          <div class="sv-stat"><span>Mensagens nesta conversa</span><b>${rendered.length}</b></div>
        </div>
        <div class="sv-empty">As estatísticas consideram as conversas carregadas neste dispositivo.</div>`
      const overview = `<section class="sv-section">
          <h2>Seu plano</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">${esc(planNameOf(plan))}</div><div class="sv-row-sub">${esc(planPrice(plan))}</div></div>
              <a class="sv-btn" href="/#planos">Ver planos</a>
            </div>
          </div>
        </section>
        <section class="sv-section">
          <h2>Limites do plano</h2>
          <p class="sv-desc">Seu plano inclui acesso ao God in World neste chat. Para usar mais recursos, <a class="sv-inline-link" href="/#planos">faça upgrade do seu plano</a>.</p>
          <div class="sv-metric-card">
            <div class="sv-metric-head">
              <div class="sv-row-main"><div class="sv-row-title">Limite de uso mensal</div><div class="sv-row-sub">Reinicia em ${days} dias e 0 h</div></div>
              <span class="sv-muted">100% restante</span>
            </div>
            <div class="sv-progress"><i></i></div>
          </div>
        </section>
        <section class="sv-section">
          <h2>Redefinições do limite de uso</h2>
          <p class="sv-desc">Use uma redefinição para restaurar seu limite de 5 horas, seu limite semanal ou ambos</p>
          <div class="sv-reset-head"><span><b>Disponível</b> 0</span><span><b>Histórico</b></span><span class="sv-muted">Últimos 30 dias</span></div>
          <div class="sv-empty">Nenhuma atividade de redefinições acumuladas nos últimos 30 dias</div>
        </section>`
      return `<div class="sv-pane"><h1>Uso</h1><p class="sv-lead">Acompanhe seu uso e confira seus limites</p>${usageTabs(tab)}${tab === "analytics" ? analytics : overview}</div>`
    }

    if (pane === "billing") {
      const paid = plan !== "free"
      return `<div class="sv-pane">
        <h1>Faturamento</h1>
        <p class="sv-lead">Confira os detalhes da sua assinatura e pagamento</p>
        <section class="sv-section">
          <div class="sv-card-row">
            <div class="sv-row-main"><div class="sv-row-title">${paid ? esc(planNameOf(plan)) : "God in World Gratuito"}</div><div class="sv-row-sub">${paid ? "Sua assinatura está ativa." : "Inteligência para tarefas do dia a dia"}</div></div>
            <a class="sv-btn" href="/#planos">✦ ${paid ? "Gerenciar plano" : "Fazer upgrade"}</a>
          </div>
        </section>
        <section class="sv-section">
          <h2>Histórico de transações</h2>
          <div class="sv-empty">Nenhuma transação registrada.</div>
        </section>
        <section class="sv-section">
          <h2>Informações de faturamento</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">E-mail de faturamento</div><div class="sv-row-sub">${esc(email || "Não informado")}</div></div>
              <button type="button" class="sv-btn" data-action="billing-edit">Editar</button>
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Nome</div><div class="sv-row-sub">${esc(name)}</div></div>
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Endereço de faturamento</div><div class="sv-row-sub">Não informado</div></div>
            </div>
          </div>
        </section>
        <section class="sv-section">
          <div class="sv-card-row">
            <div class="sv-row-main"><div class="sv-row-title">Formas de pagamento</div><div class="sv-row-sub">Nenhuma forma de pagamento salva</div></div>
            <a class="sv-btn" href="/#planos">Adicionar novo</a>
          </div>
        </section>
        <section class="sv-section">
          <h2>Cancelar plano</h2>
          <p class="sv-desc">Se você cancelar, manterá acesso total aos recursos do plano até o fim do período de faturamento.</p>
          <button type="button" class="sv-btn danger" data-action="cancel-plan"${paid ? "" : " disabled"}>${paid ? "Cancelar plano" : "Plano gratuito"}</button>
        </section>
      </div>`
    }

    if (pane === "voice") {
      return `<div class="sv-pane">
        <h1>Voz</h1>
        <p class="sv-lead">Configure o chat por voz e o ditado</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Voz</div><div class="sv-row-sub">Escolha a voz usada no chat por voz e na leitura em voz alta</div></div>
              ${prefSelect("giw_voice", [["default", "Padrão"], ["suave", "Suave"], ["natural", "Natural"], ["grave", "Grave"]], "default", "Voz")}
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Idioma</div><div class="sv-row-sub">Escolha o idioma que você fala ou deixe o God in World detectá-lo</div></div>
              ${prefSelect("giw_voice_lang", [["auto", "Detectar automaticamente"], ["pt-BR", "Português (Brasil)"], ["en-US", "English (US)"], ["es-ES", "Español"]], "auto", "Idioma")}
            </div>
          </div>
        </section>
        <section class="sv-section">
          <h2>Ditado</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Ativar ditado</div><div class="sv-row-sub">Use o ditado no campo de mensagem do chat.</div></div>
              ${prefToggle("giw_dictation", "Ativar ditado", "1")}
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Ditar no God in World</div><div class="sv-row-sub">Escolha quando o ditado fica disponível no chat</div></div>
              ${prefSelect("giw_dict_mode", [["auto", "Automático"], ["on", "Ativado"], ["off", "Desativado"]], "auto", "Ditar no God in World")}
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Sempre mostrar a transcrição em tempo real</div><div class="sv-row-sub">Mostrar a transcrição desde o início do ditado</div></div>
              ${prefToggle("giw_dict_live", "Transcrição em tempo real", "0")}
            </div>
          </div>
        </section>
        <section class="sv-section">
          <h2>Gravações recentes</h2>
          <div class="sv-empty">Ainda não há gravações</div>
        </section>
        <section class="sv-section">
          <div class="sv-row sv-row-plain">
            <div class="sv-row-main"><div class="sv-row-title">Dicionário de voz</div><div class="sv-row-sub">Palavras ou frases que o ditado deve reconhecer</div></div>
            <button type="button" class="sv-btn" data-action="voice-dict">Gerenciar</button>
          </div>
        </section>
        <section class="sv-section">
          <h2>Leitura em voz alta</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Modelo</div><div class="sv-row-sub">Escolha como o God in World lê as respostas escritas em voz alta</div></div>
              ${prefSelect("giw_tts_model", [["latest", "Mais recente"], ["fast", "Rápido"], ["natural", "Natural"]], "latest", "Modelo de leitura")}
            </div>
          </div>
        </section>
      </div>`
    }

    if (pane === "account") {
      const sideValue = (value, action, actionLabel, edit = true) => `<div class="sv-row-side"><span>${esc(value)}</span>${edit ? `<button type="button" class="sv-icon-btn" data-action="${action}" aria-label="${esc(actionLabel)}" title="${esc(actionLabel)}">${SV_EDIT}</button>` : ""}</div>`
      return `<div class="sv-pane">
        <h1>Conta</h1>
        <p class="sv-lead">Confira os detalhes da sua conta</p>
        <section class="sv-section">
          <h2>Detalhes</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Nome</div><div class="sv-row-sub">O nome associado à sua conta</div></div>
              ${sideValue(name, "edit-profile", "Editar nome")}
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Nome de usuário</div><div class="sv-row-sub">Seu nome de usuário exclusivo no God in World</div></div>
              ${sideValue(handleOf(user), "edit-handle", "Nome de usuário")}
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">E-mail</div><div class="sv-row-sub">O endereço de e-mail vinculado à sua conta</div></div>
              ${sideValue(email || "Não informado", "edit-email", "Editar e-mail")}
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Plano</div><div class="sv-row-sub">O plano do seu espaço de trabalho atual</div></div>
              <div class="sv-row-side"><span>${esc(planLabel)}</span></div>
            </div>
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Idade</div><div class="sv-row-sub">A faixa etária usada para aplicar proteções à conta</div></div>
              <div class="sv-row-side"><span>18 anos ou mais</span></div>
            </div>
          </div>
        </section>
        <section class="sv-section">
          <h2>Perfil do criador</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Perfil do criador</div><div class="sv-row-sub">O nome de exibição no seu perfil público</div></div>
              ${sideValue(name, "edit-profile", "Editar perfil")}
            </div>
          </div>
        </section>
        <section class="sv-section">
          <h2>Excluir conta</h2>
          <div class="sv-list">
            <div class="sv-row">
              <div class="sv-row-main"><div class="sv-row-title">Exclusão permanente</div><div class="sv-row-sub">Exclua permanentemente sua conta e seus dados</div></div>
              <button type="button" class="sv-btn danger" data-action="delete-account">Excluir</button>
            </div>
          </div>
        </section>
      </div>`
    }

    if (pane === "general") {
      return `<div class="sv-pane">
        <h1>Geral</h1>
        <p class="sv-lead">Configure as preferências gerais do God in World</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Idioma</div><div class="sv-row-sub">Idioma da interface do chat</div></div>${prefSelect("giw_lang", [["pt-BR", "Português (Brasil)"], ["en-US", "English (US)"], ["es-ES", "Español"]], "pt-BR", "Idioma")}</div>
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Tema</div><div class="sv-row-sub">Aparência da interface</div></div>${prefSelect("giw_theme", [["dark", "Escuro"], ["system", "Seguir o sistema"]], "dark", "Tema")}</div>
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Abrir links externos em nova aba</div><div class="sv-row-sub">Links de sites externos nas respostas</div></div>${prefToggle("giw_external", "Abrir links externos", "1")}</div>
          </div>
        </section>
      </div>`
    }

    if (pane === "appearance") {
      return `<div class="sv-pane">
        <h1>Aparência</h1>
        <p class="sv-lead">Ajuste o visual do chat</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Tema</div><div class="sv-row-sub">O chat usa o tema escuro.</div></div><span class="sv-pill">Escuro</span></div>
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Cor de destaque e tamanho do texto</div><div class="sv-row-sub">Personalize as cores e a leitura das mensagens</div></div><button type="button" class="sv-btn" data-action="open-custom">Abrir personalização</button></div>
          </div>
        </section>
      </div>`
    }

    if (pane === "notifications") {
      return `<div class="sv-pane">
        <h1>Notificações</h1>
        <p class="sv-lead">Escolha quais avisos você quer receber</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Avisos de respostas</div><div class="sv-row-sub">Receba um aviso quando uma resposta longa terminar</div></div>${prefToggle("giw_notif_replies", "Avisos de respostas", "1")}</div>
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Novidades e atualizações</div><div class="sv-row-sub">Fique por dentro de novos recursos do God in World</div></div>${prefToggle("giw_notif_news", "Novidades e atualizações", "0")}</div>
          </div>
        </section>
      </div>`
    }

    if (pane === "personalization") {
      return `<div class="sv-pane">
        <h1>Personalização</h1>
        <p class="sv-lead">Deixe o chat com a sua cara</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Personalização</div><div class="sv-row-sub">Escolha a cor de destaque, o tamanho do texto e as sugestões de mensagem</div></div><button type="button" class="sv-btn" data-action="open-custom">Personalizar</button></div>
          </div>
        </section>
      </div>`
    }

    if (pane === "mascots") {
      return `<div class="sv-pane">
        <h1>Mascotes</h1>
        <p class="sv-lead">Escolha como os mascotes aparecem</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Exibir mascotes</div><div class="sv-row-sub">Mostra o mascote do God in World no aplicativo desktop</div></div>${prefToggle("giw_mascot", "Exibir mascotes", "1")}</div>
          </div>
        </section>
      </div>`
    }

    if (pane === "keyboard") {
      return `<div class="sv-pane">
        <h1>Teclado</h1>
        <p class="sv-lead">Atalhos de teclado do chat</p>
        <section class="sv-section">
          <div class="sv-list">
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Enviar mensagem</div></div><span class="sv-keys">Enter</span></div>
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Quebrar linha</div></div><span class="sv-keys">Shift + Enter</span></div>
            <div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Fechar menus e janelas</div></div><span class="sv-keys">Esc</span></div>
          </div>
        </section>
      </div>`
    }

    if (pane === "parental") {
      return `<div class="sv-pane"><h1>Controles parentais</h1><p class="sv-lead">Gerencie a experiência de contas supervisionadas</p><section class="sv-section"><div class="sv-empty">Nenhuma conta supervisionada vinculada.</div></section></div>`
    }

    if (pane === "trusted") {
      return `<div class="sv-pane"><h1>Contato de confiança</h1><p class="sv-lead">Escolha alguém de confiança para ser contatado se necessário</p><section class="sv-section"><div class="sv-list"><div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">E-mail do contato</div><div class="sv-row-sub">O contato só será usado em situações de segurança da conta</div></div><input class="sv-input" type="email" data-pref-key="giw_trusted_email" value="${esc(readPref("giw_trusted_email", ""))}" placeholder="email@exemplo.com" aria-label="E-mail do contato de confiança"></div></div></section></div>`
    }

    if (pane === "wellbeing") {
      return `<div class="sv-pane"><h1>Segurança e bem-estar</h1><p class="sv-lead">Recursos para usar o God in World com equilíbrio</p><section class="sv-section"><div class="sv-list"><div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Lembretes de pausa</div><div class="sv-row-sub">Faça pausas regularmente durante o uso.</div></div><span class="sv-pill">Em breve</span></div></div></section></div>`
    }

    if (pane === "archived") {
      return `<div class="sv-pane"><h1>Chats arquivados</h1><p class="sv-lead">Conversas arquivadas ficam guardadas aqui</p><section class="sv-section"><div class="sv-empty">Nenhum chat arquivado.</div></section></div>`
    }

    if (pane === "storage") {
      return `<div class="sv-pane"><h1>Armazenamento do God in World</h1><p class="sv-lead">Veja como seus dados são armazenados</p><section class="sv-section"><div class="sv-list"><div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Conversas e conta</div><div class="sv-row-sub">Salvas na nuvem com segurança na sua conta</div></div></div><div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Preferências</div><div class="sv-row-sub">Salvas neste navegador</div></div></div></div></section></div>`
    }

    if (pane === "data") {
      return `<div class="sv-pane"><h1>Controles de dados</h1><p class="sv-lead">Escolha como seus dados são usados</p><section class="sv-section"><div class="sv-list"><div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Melhorar os modelos</div><div class="sv-row-sub">Permitir o uso de conversas para melhorar os modelos</div></div>${prefToggle("giw_data_improve", "Melhorar os modelos", "0")}</div><div class="sv-row"><div class="sv-row-main"><div class="sv-row-title">Personalização</div><div class="sv-row-sub">Usar suas preferências para personalizar respostas</div></div>${prefToggle("giw_data_personalization", "Personalização", "1")}</div></div></section></div>`
    }

    return `<div class="sv-pane">
      <h1>Segurança e login</h1>
      <p class="sv-lead">Gerencie como você entra na sua conta e quais aplicativos podem acessá-la</p>
      <section class="sv-section">
        <h2>Recomendações de segurança</h2>
        <div class="sv-card">
          <button type="button" class="sv-row sv-row-btn" data-action="add-passkey">
            <span class="sv-row-main"><span class="sv-row-title">Adicionar chave de acesso</span><span class="sv-row-sub">Entre com mais rapidez e segurança.</span></span>
            <span class="sv-row-side"><span class="sv-dot"></span>${chev}</span>
          </button>
          <button type="button" class="sv-row sv-row-btn" data-action="sessions">
            <span class="sv-row-main"><span class="sv-row-title">Confira onde você está conectado</span><span class="sv-row-sub">Saia de qualquer dispositivo que você não reconheça.</span></span>
            <span class="sv-row-side"><span class="sv-dot"></span>${chev}</span>
          </button>
        </div>
      </section>
      <section class="sv-section">
        <h2>Formas de entrar</h2>
        <div class="sv-list">
          <div class="sv-row">
            <div class="sv-row-main"><div class="sv-row-title">Chaves de acesso e de segurança</div><div class="sv-row-sub">Use uma alternativa para as senhas resistente a phishing</div></div>
            <button type="button" class="sv-link" data-action="add-passkey">Adicionar ${chev}</button>
          </div>
          <div class="sv-row">
            <div class="sv-row-main"><div class="sv-row-title">Senha</div><div class="sv-row-sub">Gerencie a senha que você usa para entrar</div></div>
            <button type="button" class="sv-link" data-action="change-password">Alterar ${chev}</button>
          </div>
        </div>
      </section>
      <section class="sv-section">
        <div class="sv-list">
          <div class="sv-row">
            <div class="sv-row-main"><div class="sv-row-title">PIN da conta</div><div class="sv-row-sub">Controle como você acessa seus chats bloqueados.</div></div>
            <button type="button" class="sv-icon-link" data-action="pin" aria-label="PIN da conta">${chev}</button>
          </div>
        </div>
      </section>
      <section class="sv-section">
        <h2>Autenticação multifator (MFA)</h2>
        <div class="sv-list">
          <div class="sv-row">
            <div class="sv-row-main"><div class="sv-row-title">Aplicativo autenticador</div><div class="sv-row-sub">Use códigos de uso único de um aplicativo autenticador</div></div>
            ${prefToggle("giw_mfa_app", "Aplicativo autenticador")}
          </div>
          <div class="sv-row">
            <div class="sv-row-main"><div class="sv-row-title">Mensagem de texto</div><div class="sv-row-sub">Receba códigos de verificação de 6 dígitos por SMS ou WhatsApp, conforme o código do seu país</div></div>
            ${prefToggle("giw_mfa_sms", "Mensagem de texto")}
          </div>
        </div>
      </section>
      <section class="sv-section">
        <h2>Sessões</h2>
        <div class="sv-list">
          <div class="sv-row">
            <div class="sv-row-main"><div class="sv-row-title">Este navegador</div><div class="sv-row-sub">Sessão atual · conectado agora</div></div>
            <span class="sv-pill">Ativa</span>
          </div>
        </div>
      </section>
    </div>`
  }

  function openSettingsPane(pane) {
    const nav = $("#sv-nav")
    if (!nav) return
    const items = Array.from(nav.querySelectorAll("[data-pane]"))
    let target = String(pane || "security")
    if (!items.some((b) => b.dataset.pane === target)) target = "security"
    items.forEach((b) => b.classList.toggle("active", b.dataset.pane === target))
    settingsPane = target
    const main = $("#sv-main")
    if (main) { main.innerHTML = renderSettingsPane(target); main.scrollTop = 0 }
  }

  function openSettingsView(pane = "security") {
    const shell = $("#settings-view")
    if (!shell) return
    closeUmModals()
    toggleUserMenu(false)
    const svName = $("#sv-name"), svAvatar = $("#sv-avatar")
    if (svName) svName.textContent = me?.name || "Conta"
    if (svAvatar) svAvatar.textContent = initialsOf(me?.name || "Conta")
    const search = $("#sv-search")
    if (search) search.value = ""
    document.querySelectorAll("#sv-nav .sv-group").forEach((g) => { g.hidden = false })
    document.querySelectorAll("#sv-nav .sv-nav-item").forEach((b) => { b.hidden = false })
    shell.hidden = false
    settingsPane = pane
    openSettingsPane(pane)
  }

  function closeSettingsView() {
    const shell = $("#settings-view")
    if (shell) shell.hidden = true
  }

  function afterPrefChange(key, val) {
    if (key === "giw_accent") applyAccent(val)
    else if (key === "giw_font") applyFont(val)
    else if (key === "giw_suggests") applySuggests(val === "1")
    else if (key === "giw_dictation") applyDictation(val === "1")
  }

  function handleSettingsAction(action) {
    if (action === "change-password") return openSettingsModal()
    if (action === "open-custom") return openCustomModal()
    if (action === "edit-profile") return openProfileModal()
    if (action === "edit-email") return toast("O e-mail vinculado à conta não pode ser alterado por aqui.")
    if (action === "edit-handle") return toast("Seu nome de usuário é gerado a partir do e-mail da conta.")
    if (action === "add-passkey") return toast("As chaves de acesso estarão disponíveis em breve.")
    if (action === "sessions") return toast("Você está conectado apenas neste navegador no momento.")
    if (action === "pin") return toast("O PIN da conta fica disponível no aplicativo God in World para desktop.")
    if (action === "billing-edit") return toast("Para alterar dados de faturamento, fale com o suporte: arthurnash443@gmail.com.")
    if (action === "cancel-plan") {
      if (me && me.plan && me.plan !== "free") return toast("Para cancelar seu plano, fale com o suporte: arthurnash443@gmail.com.")
      return toast("Você já está no plano gratuito.")
    }
    if (action === "voice-dict") return toast("Nenhuma palavra personalizada no dicionário de voz.")
    if (action === "delete-account") return toast("Para excluir sua conta, fale com o suporte: arthurnash443@gmail.com.")
  }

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
      else if (action === "settings") openSettingsView("security")
      else if (action === "help") openHelpModal()
      else if (action === "upgrade") openUpgradeModal("personal")
    })
    document.addEventListener("click", (e) => {
      if (!userMenu.hidden && !e.target.closest("#user-menu") && !e.target.closest("#user-btn") && !e.target.closest('[data-nav="more"]')) toggleUserMenu(false)
    })
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const ck = $("#checkout-view")
        if (ck && !ck.hidden) { backToUpgrade(); return }
        const ld = $("#plan-loading")
        if (ld && !ld.hidden) { closeCheckoutView(); return }
        const um = document.querySelector(".um-modal:not([hidden])")
        if (um) { um.hidden = true; return }
        const up = $("#upgrade-modal")
        if (up && !up.hidden) { closeUpgradeModal(); return }
        const sv = $("#settings-view")
        if (sv && !sv.hidden) { closeSettingsView(); return }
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

    const svBack = $("#sv-back")
    if (svBack) svBack.addEventListener("click", closeSettingsView)
    const svUserrow = $("#sv-userrow")
    if (svUserrow) svUserrow.addEventListener("click", () => openSettingsPane("account"))
    const svNav = $("#sv-nav")
    if (svNav) {
      svNav.addEventListener("click", (e) => {
        const b = e.target.closest("[data-pane]")
        if (!b) return
        openSettingsPane(b.dataset.pane)
      })
    }
    const svSearch = $("#sv-search")
    if (svSearch) {
      svSearch.addEventListener("input", () => {
        const q = svSearch.value.trim().toLowerCase()
        document.querySelectorAll("#sv-nav .sv-group").forEach((g) => {
          let any = false
          g.querySelectorAll(".sv-nav-item").forEach((item) => {
            const match = !q || (item.textContent || "").toLowerCase().includes(q)
            item.hidden = !match
            if (match) any = true
          })
          g.hidden = !any
        })
      })
    }
    const svMain = $("#sv-main")
    if (svMain) {
      svMain.addEventListener("click", (e) => {
        const tab = e.target.closest("[data-sv-tab]")
        if (tab) { settingsUsageTab = tab.dataset.svTab; openSettingsPane("usage"); return }
        const btn = e.target.closest("[data-action]")
        if (btn) handleSettingsAction(btn.dataset.action)
      })
      svMain.addEventListener("change", (e) => {
        const t = e.target
        if (!t || !t.dataset || !t.dataset.prefKey) return
        const val = t.type === "checkbox" ? (t.checked ? "1" : "0") : t.value
        writePref(t.dataset.prefKey, val)
        afterPrefChange(t.dataset.prefKey, val)
      })
    }

    const upModal = $("#upgrade-modal")
    if (upModal) {
      upModal.addEventListener("click", (e) => {
        const tab = e.target.closest("[data-up-tab]")
        if (tab) { upgradeTab = tab.dataset.upTab; markUpgradeState(); return }
        const cyc = e.target.closest("[data-cycle]")
        if (cyc) { upgradeCycle = cyc.dataset.cycle; markUpgradeState(); return }
        const buy = e.target.closest("[data-buy]")
        if (buy) { openCheckout(buy.dataset.buy); return }
        if (e.target === upModal) closeUpgradeModal()
      })
      const upClose = $("#upgrade-close")
      if (upClose) upClose.addEventListener("click", closeUpgradeModal)
      const upHelp = $("#up-billing-help")
      if (upHelp) upHelp.addEventListener("click", () => { closeUpgradeModal(); openHelpModal() })
    }
    const ckView = $("#checkout-view")
    if (ckView) {
      ckView.addEventListener("click", (e) => {
        if (e.target.closest("#ck-back")) { backToUpgrade(); return }
        if (e.target.closest("#ck-close")) { closeCheckoutView(); return }
        const wallet = e.target.closest("[data-wallet]")
        if (wallet) { toast((wallet.dataset.wallet === "apple" ? "Apple Pay" : "Google Pay") + " estará disponível em breve."); return }
        const method = e.target.closest("[data-pay-method]")
        if (method) { setPayMethod(method.dataset.payMethod); return }
        if (e.target.closest("#ck-subscribe")) submitCheckout()
      })
    }
    const ckNum = $("#ck-number")
    if (ckNum) ckNum.addEventListener("input", () => {
      const digits = ckNum.value.replace(/\D/g, "").slice(0, 19)
      ckNum.value = digits.replace(/(.{4})/g, "$1 ").trim()
    })
    const ckExp = $("#ck-exp")
    if (ckExp) ckExp.addEventListener("input", () => {
      const d = ckExp.value.replace(/\D/g, "").slice(0, 4)
      ckExp.value = d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d
    })
    const ckCvv = $("#ck-cvv")
    if (ckCvv) ckCvv.addEventListener("input", () => { ckCvv.value = ckCvv.value.replace(/\D/g, "").slice(0, 4) })

    const upgradeLinks = ["#upgrade-btn", "#upgrade-top"]
    upgradeLinks.forEach((sel) => {
      const el = $(sel)
      if (!el) return
      el.addEventListener("click", (e) => {
        if (guest || !me) return
        e.preventDefault()
        openUpgradeModal("personal")
      })
    })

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
          const svOpen = $("#settings-view")
          if (svOpen && !svOpen.hidden) openSettingsPane(settingsPane)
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
