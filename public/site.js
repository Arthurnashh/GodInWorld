(() => {
  const gate = document.getElementById("auth-gate")
  const form = document.getElementById("auth-form")
  const errBox = document.getElementById("auth-error")
  const submitBtn = document.getElementById("auth-submit")
  const title = document.getElementById("auth-title")
  const sub = document.getElementById("auth-sub")
  const toastEl = document.getElementById("toast")
  const planSelect = document.getElementById("auth-plan")
  const planWrap = document.getElementById("auth-plan-wrap")
  const noteEl = document.querySelector(".auth-note")
  const yearEl = document.getElementById("ano")
  if (yearEl) yearEl.textContent = String(new Date().getFullYear())

  let mode = "signup"
  let toastTimer = null
  const toast = (msg) => {
    if (!toastEl) return
    toastEl.textContent = msg
    toastEl.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toastEl.hidden = true }, 4200)
  }

  const apiBase = () => {
    if (location.protocol === "file:") return ""
    return location.origin
  }

  function paintMode() {
    const signup = mode === "signup"
    gate.querySelectorAll("[data-auth-tab]").forEach((b) => {
      const on = b.dataset.authTab === mode
      b.classList.toggle("on", on)
      b.setAttribute("aria-selected", on ? "true" : "false")
    })
    gate.querySelectorAll("[data-only]").forEach((el) => {
      const show = el.dataset.only === "signup" ? signup : !signup
      el.hidden = !show
    })
    if (planWrap) planWrap.hidden = !signup
    title.textContent = signup ? "Crie sua conta no mundo." : "Bem-vindo de volta."
    sub.textContent = signup
      ? "Grátis para começar. É a mesma conta que você usa no app."
      : "Entre com o e-mail e a senha da sua conta God in World."
    submitBtn.textContent = signup ? "Criar conta grátis" : "Entrar"
    if (noteEl) noteEl.innerHTML = signup
      ? 'Já tem conta? <button type="button" class="link-btn" data-auth-switch="login">Entrar</button>. Ao entrar, você cai direto no chat no navegador.'
      : 'Ainda não tem conta? <button type="button" class="link-btn" data-auth-switch="signup">Criar conta grátis</button>. Ao entrar, você cai direto no chat.'
    const pass = document.getElementById("auth-password")
    if (pass) pass.autocomplete = signup ? "new-password" : "current-password"
    errBox.hidden = true
  }

  function openAuth(nextMode = "signup", plan = "") {
    mode = nextMode === "login" ? "login" : "signup"
    if (planSelect && plan) {
      const opt = [...planSelect.options].find((o) => o.value === plan)
      if (opt) planSelect.value = plan
    }
    form.reset()
    if (planSelect && plan) planSelect.value = plan
    paintMode()
    gate.hidden = false
    document.body.style.overflow = "hidden"
    setTimeout(() => {
      const first = mode === "signup" ? document.getElementById("auth-name") : document.getElementById("auth-email")
      first?.focus()
    }, 40)
  }

  function closeAuth() {
    gate.hidden = true
    document.body.style.overflow = ""
  }

  document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-open-auth]")
    if (opener) {
      e.preventDefault()
      openAuth(opener.dataset.openAuth, opener.dataset.plan || "")
      return
    }
    if (e.target.closest("[data-close-auth]")) { closeAuth(); return }
    const tab = e.target.closest("[data-auth-tab]")
    if (tab) { mode = tab.dataset.authTab === "login" ? "login" : "signup"; paintMode(); return }
    const sw = e.target.closest("[data-auth-switch]")
    if (sw) { mode = sw.dataset.authSwitch === "login" ? "login" : "signup"; paintMode(); return }
    const bill = e.target.closest("[data-billing]")
    if (bill) {
      const yearly = bill.dataset.billing === "yearly"
      document.querySelectorAll("[data-billing]").forEach((b) => b.classList.toggle("on", b === bill))
      document.querySelectorAll(".plan-price b").forEach((el) => {
        if (!el.dataset.priceMonthly) return
        el.textContent = yearly ? el.dataset.priceYearly : el.dataset.priceMonthly
      })
      document.querySelectorAll(".plan-price .period").forEach((el, i) => {
        if (i === 0) return
        el.textContent = yearly ? "/mês · cobrado anual" : "/mês"
      })
    }
  })

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && gate && !gate.hidden) closeAuth()
  })

  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    errBox.hidden = true
    const name = document.getElementById("auth-name").value.trim()
    const email = document.getElementById("auth-email").value.trim()
    const password = document.getElementById("auth-password").value
    const plan = planSelect ? planSelect.value : "free"
    if (mode === "signup" && !name) return showErr("Diga como você quer ser chamado.")
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr("Digite um e-mail válido.")
    if (password.length < 8) return showErr("A senha precisa de pelo menos 8 caracteres.")
    const base = apiBase()
    if (!base) return showErr("Verifique sua conexão e recarregue a página para criar a conta.")
    submitBtn.disabled = true
    const prev = submitBtn.textContent
    submitBtn.textContent = mode === "signup" ? "Criando conta…" : "Entrando…"
    try {
      const endpoint = mode === "signup" ? "/api/auth/register" : "/api/auth/login"
      const payload = mode === "signup" ? { name, email, password, plan } : { email, password }
      const r = await fetch(base + endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      let data = {}
      try { data = await r.json() } catch {}
      if (!r.ok) throw new Error(data.error || "Não foi possível concluir agora.")
      const who = data?.data?.name || name || "você"
      toast(mode === "signup" ? `Conta criada, ${who}. Abrindo o chat…` : `Bem-vindo de volta, ${who}. Abrindo o chat…`)
      closeAuth()
      setTimeout(() => { location.href = "/chat/" }, 700)
    } catch (err) {
      showErr(String(err?.message || err))
    } finally {
      submitBtn.disabled = false
      submitBtn.textContent = prev
    }
  })

  function showErr(msg) {
    errBox.textContent = msg
    errBox.hidden = false
  }

  // Abre o modal direto quando vem do chat (?auth=login) ou por âncora (#entrar / #criar)
  const params = new URLSearchParams(location.search)
  const authParam = params.get("auth")
  if (authParam === "login" || authParam === "signup") {
    setTimeout(() => openAuth(authParam), 60)
  } else if (location.hash === "#entrar" || location.hash === "#criar") {
    setTimeout(() => openAuth(location.hash === "#entrar" ? "login" : "signup"), 60)
  }

  // Smooth in-page links without changing hash-jump offset for reduced motion users
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      const id = a.getAttribute("href").slice(1)
      const target = document.getElementById(id)
      if (!target) return
      e.preventDefault()
      target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
      history.replaceState(null, "", "#" + id)
    })
  })
})()
