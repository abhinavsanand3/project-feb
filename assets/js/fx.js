/* ------------------------------------------------------------------
   FX: canvas confetti, emoji rain, toasts, tiny synth sounds, medals.
   ------------------------------------------------------------------ */
(function () {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cv = document.getElementById("fx");
  const ctx = cv.getContext("2d");
  let parts = [], raf = null, dpr = 1;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    cv.style.width = innerWidth + "px"; cv.style.height = innerHeight + "px";
  }
  resize(); addEventListener("resize", resize);

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];

  function burst(x, y, { colors = ["#F76707", "#7048E8", "#0CA678", "#1C7ED6", "#D6336C", "#FFD43B"], count = 90, power = 11, emoji = null } = {}) {
    if (reduce) count = Math.ceil(count / 5);
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2), v = rand(power * 0.35, power);
      parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.45,
        rot: rand(0, 6), vr: rand(-0.3, 0.3), size: rand(6, 12), color: pick(colors),
        shape: emoji && Math.random() < 0.35 ? "emoji" : pick(["rect", "circle", "strip"]),
        emoji: emoji ? pick(emoji) : null, life: 0, max: rand(90, 150)
      });
    }
    loop();
  }

  function rain(emoji, count = 50) {
    if (reduce) count = 8;
    for (let i = 0; i < count; i++) {
      parts.push({
        x: rand(0, innerWidth), y: rand(-innerHeight * 0.6, -20), vx: rand(-1, 1), vy: rand(2, 6),
        rot: rand(0, 6), vr: rand(-0.08, 0.08), size: rand(22, 40), shape: "emoji", emoji: pick(emoji),
        life: 0, max: 400, rain: true
      });
    }
    loop();
  }

  function loop() {
    if (raf) return;
    const step = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts = parts.filter((p) => p.life < p.max && p.y < innerHeight + 60);
      for (const p of parts) {
        p.life++;
        if (p.rain) { p.vy += 0.03; } else { p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985; }
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        const alpha = Math.min(1, (p.max - p.life) / 30);
        ctx.save(); ctx.globalAlpha = alpha; ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        if (p.shape === "emoji") {
          ctx.font = `${p.size}px serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(p.emoji, 0, 0);
        } else {
          ctx.fillStyle = p.color;
          if (p.shape === "circle") { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 7); ctx.fill(); }
          else if (p.shape === "strip") ctx.fillRect(-p.size / 2, -2, p.size * 1.4, 4);
          else ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size / 1.5);
        }
        ctx.restore();
      }
      if (parts.length) raf = requestAnimationFrame(step);
      else { raf = null; ctx.clearRect(0, 0, innerWidth, innerHeight); }
    };
    raf = requestAnimationFrame(step);
  }

  function fromEl(el, opts) {
    const r = el.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 3, opts);
  }

  /* ---------- sound ---------- */
  let ac = null;
  const muted = () => { try { return JSON.parse(localStorage.getItem("pf.prefs.v1") || "{}").muted === true; } catch { return false; } };
  function tone(freq, t0, dur = 0.14, type = "triangle", vol = 0.12) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, ac.currentTime + t0);
    g.gain.linearRampToValueAtTime(vol, ac.currentTime + t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t0 + dur);
    o.connect(g).connect(ac.destination);
    o.start(ac.currentTime + t0); o.stop(ac.currentTime + t0 + dur + 0.05);
  }
  function sound(kind) {
    if (muted()) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === "suspended") ac.resume();
      const seqs = {
        click: [[660, 0, 0.05, "square", 0.03]],
        goal: [[523, 0], [784, 0.09, 0.22]],
        perfect: [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.3, 0.4], [1319, 0.45, 0.5]],
        badge: [[880, 0, 0.1, "sine"], [1175, 0.08, 0.1, "sine"], [1568, 0.16, 0.3, "sine"]],
        oops: [[300, 0, 0.18, "sawtooth", 0.05], [220, 0.12, 0.25, "sawtooth", 0.05]]
      };
      (seqs[kind] || seqs.click).forEach(([f, t, d, ty, v]) => tone(f, t, d, ty, v));
    } catch { /* audio unavailable */ }
  }

  /* ---------- toasts ---------- */
  function toast(title, sub = "", icon = "✨") {
    const wrap = document.getElementById("toasts");
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span class="t-ico">${icon}</span><div>${title}${sub ? `<small>${sub}</small>` : ""}</div>`;
    wrap.appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 400); }, 3800);
  }

  /* ---------- medal SVG ---------- */
  function medal({ icon = "⭐", color = "#FFD43B", ribbon = ["#1C7ED6", "#D6336C"], label = "" } = {}) {
    const id = "m" + Math.random().toString(36).slice(2, 8);
    return `<svg viewBox="0 0 120 130" class="medal" aria-hidden="true">
      <path d="M38 4h20l12 44H50z" fill="${ribbon[0]}" stroke="#182039" stroke-width="4" stroke-linejoin="round"/>
      <path d="M82 4H62L50 48h20z" fill="${ribbon[1]}" stroke="#182039" stroke-width="4" stroke-linejoin="round"/>
      <defs><radialGradient id="${id}" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".35" stop-color="${color}"/><stop offset="1" stop-color="${color}"/></radialGradient></defs>
      <path d="M60 40l9 7 11-2 4 10 10 5-2 11 7 9-7 9 2 11-10 5-4 10-11-2-9 7-9-7-11 2-4-10-10-5 2-11-7-9 7-9-2-11 10-5 4-10 11 2z"
        fill="url(#${id})" stroke="#182039" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="60" cy="81" r="25" fill="#fff" stroke="#182039" stroke-width="3" opacity=".9"/>
      <text x="60" y="${label ? 84 : 90}" text-anchor="middle" font-size="${label ? 22 : 28}" dominant-baseline="${label ? "auto" : "auto"}">${icon}</text>
      ${label ? `<text x="60" y="100" text-anchor="middle" font-size="11" font-weight="800" fill="#182039" font-family="Bricolage Grotesque, sans-serif">${label}</text>` : ""}
    </svg>`;
  }

  window.PF_FX = { burst, rain, fromEl, sound, toast, medal, reduce };
})();
