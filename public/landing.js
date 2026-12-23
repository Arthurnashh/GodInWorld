(() => {
  const composer = document.getElementById("hero-composer")
  const input = document.getElementById("hero-input")
  const burger = document.getElementById("oai-burger")
  const menu = document.getElementById("oai-menu")

  if (composer && input) {
    input.addEventListener("input", () => {
      composer.classList.toggle("has-text", input.value.trim().length > 0)
    })
    composer.addEventListener("submit", async (e) => {
      e.preventDefault()
      const q = input.value.trim()
      if (!q) { input.focus(); return }
      try { sessionStorage.setItem("giw_pending", q) } catch {}
      let authed = false
      try {
        const r = await fetch("/api/auth/me", { credentials: "include" })
        authed = r.ok
      } catch {}
      if (!authed) {
        const trigger = document.createElement("button")
        trigger.type = "button"
        trigger.dataset.openAuth = "signup"
        trigger.style.display = "none"
        document.body.appendChild(trigger)
        trigger.click()
        trigger.remove()
        return
      }
      location.href = "/chat/?q=" + encodeURIComponent(q)
    })
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); composer.requestSubmit() }
    })
  }

  if (burger && menu) {
    burger.addEventListener("click", () => {
      const open = menu.classList.toggle("open")
      burger.setAttribute("aria-expanded", open ? "true" : "false")
    })
    menu.addEventListener("click", (e) => {
      if (e.target.closest("a")) {
        menu.classList.remove("open")
        burger.setAttribute("aria-expanded", "false")
      }
    })
  }
})()
