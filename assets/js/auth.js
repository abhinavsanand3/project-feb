/* ------------------------------------------------------------------
   Login gate. The site is static, so this keeps casual visitors out;
   it is not real security (anyone can read the data file directly).
   Only a salted SHA-256 hash of "username:password" is stored here.
   To change the login, run in a terminal:
     printf '%s' 'project-feb:v1:NEWUSER:NEWPASS' | shasum -a 256
   and paste the result into PF_AUTH_HASH below and in index.html.
   ------------------------------------------------------------------ */
(function () {
  const KEY = "pf.auth.v1";
  const SALT = "project-feb:v1:";
  const HASH = window.PF_AUTH_HASH;

  let release;
  const ready = new Promise((r) => (release = r));

  const isAuthed = () => { try { return localStorage.getItem(KEY) === HASH; } catch { return false; } };

  async function sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function unlock(animate) {
    const root = document.documentElement;
    const gate = document.getElementById("login");
    if (animate && gate) {
      gate.classList.add("leaving");
      setTimeout(() => { root.classList.remove("locked"); gate.hidden = true; }, 650);
    } else {
      root.classList.remove("locked");
      if (gate) gate.hidden = true;
    }
    release();
  }

  function logout() {
    try { localStorage.removeItem(KEY); } catch {}
    location.reload();
  }

  function init() {
    if (isAuthed()) { unlock(false); return; }
    const gate = document.getElementById("login");
    const form = document.getElementById("loginForm");
    const err = document.getElementById("loginErr");
    gate.hidden = false;
    document.documentElement.classList.add("locked");
    setTimeout(() => form.elements.username.focus(), 300);

    document.getElementById("pwToggle").addEventListener("click", (e) => {
      const pw = form.elements.password, show = pw.type === "password";
      pw.type = show ? "text" : "password";
      e.currentTarget.textContent = show ? "🙈" : "👁️";
      e.currentTarget.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      if (!window.crypto || !crypto.subtle) {
        err.textContent = "Open the site over https (GitHub Pages) or localhost to log in.";
        return;
      }
      const user = form.elements.username.value.trim();
      const h = await sha256(SALT + user + ":" + form.elements.password.value);
      if (h === HASH) {
        try { localStorage.setItem(KEY, HASH); } catch {}
        document.getElementById("loginCard").classList.add("ok");
        unlock(true);
        setTimeout(() => window.PF_FX && PF_FX.burst(innerWidth / 2, innerHeight / 2.5, { count: 120, power: 13, emoji: ["🔓", "⭐", "💪"] }), 250);
      } else {
        err.textContent = "That username or password doesn't match. Try again.";
        const card = document.getElementById("loginCard");
        card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake");
        form.elements.password.select();
      }
    });
  }

  window.PF_AUTH = { ready, logout, isAuthed };
  document.addEventListener("DOMContentLoaded", init);
})();
