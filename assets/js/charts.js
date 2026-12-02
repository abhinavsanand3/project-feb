/* ------------------------------------------------------------------
   Tiny dependency-free SVG charts with animation + hover tooltips.
   ------------------------------------------------------------------ */
(function () {
  const NS = "http://www.w3.org/2000/svg";

  const tip = {
    el: null,
    show(html, ev) { this.el = this.el || document.getElementById("tooltip"); this.el.innerHTML = html; this.el.classList.add("show"); this.move(ev); },
    move(ev) {
      const t = this.el; if (!t) return;
      const pad = 16, r = t.getBoundingClientRect();
      let x = ev.clientX + pad, y = ev.clientY + pad;
      if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
      if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
      t.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
    },
    hide() { this.el && this.el.classList.remove("show"); }
  };

  function h(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    return steps.find((x) => n <= x) * p;
  }
  const fmtShort = (v) => (v >= 1000 ? (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1) + "k" : String(Math.round(v * 100) / 100));
  function root(el, W, H, label, quiet) {
    el.innerHTML = "";
    const s = h("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": label });
    if (quiet) s.classList.add("quiet");
    el.appendChild(s);
    return s;
  }
  function roundTop(x, y, w, hgt, r) {
    r = Math.min(r, hgt, w / 2);
    return `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z`;
  }
  function movingAvg(arr, k) {
    let last = -1; arr.forEach((v, i) => { if (v != null) last = i; });
    return arr.map((_, i) => {
      if (i > last) return null;
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - k + 1); j <= i; j++) if (arr[j] != null) { sum += arr[j]; n++; }
      return n ? sum / n : null;
    });
  }
  function columnHover(s, m, iw, ih, step, n, onIdx) {
    const hl = h("rect", { class: "hover-col", y: m.t, height: ih, width: step, x: -9999 }, s);
    const hit = h("rect", { x: m.l, y: m.t, width: iw, height: ih, fill: "transparent", style: "cursor:crosshair" }, s);
    const fn = (ev) => {
      const x = ev.clientX - s.getBoundingClientRect().left;
      const i = Math.max(0, Math.min(n - 1, Math.floor((x - m.l) / step)));
      hl.setAttribute("x", m.l + i * step);
      onIdx(i, ev);
    };
    hit.addEventListener("pointermove", fn);
    hit.addEventListener("pointerdown", fn);
    hit.addEventListener("pointerleave", () => { hl.setAttribute("x", -9999); tip.hide(); });
    return hit;
  }

  /* ---------- actual vs target bars + target band + 7-day trend ---------- */
  function metric(el, rows, o) {
    const W = Math.max(300, el.clientWidth || 600), H = o.height || 250;
    const m = { t: 14, r: 10, b: 30, l: 44 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = rows.length;
    const vals = [1];
    rows.forEach((r) => { [r.actual, r.hi, r.target].forEach((v) => v != null && vals.push(v)); });
    const max = niceMax(Math.max(...vals) * 1.06);
    const step = iw / n, bw = Math.max(3, Math.min(26, step * 0.64));
    const X = (i) => m.l + (i + 0.5) * step, Y = (v) => m.t + ih - (v / max) * ih;
    const s = root(el, W, H, `${o.name}: actual vs target`, o.quiet);

    const g = h("g", { class: "grid" }, s);
    for (let k = 0; k <= 4; k++) {
      const v = (max * k) / 4, y = Y(v);
      h("line", { x1: m.l, x2: W - m.r, y1: y, y2: y }, g);
      h("text", { x: m.l - 8, y: y + 4, "text-anchor": "end", class: "axis" }, g).textContent = (o.prefix || "") + fmtShort(v) + (k === 4 && o.unitShort ? o.unitShort : "");
    }
    // target band (lo..hi)
    let band = "";
    rows.forEach((r, i) => {
      if (r.lo == null) return;
      const x0 = m.l + i * step, x1 = x0 + step;
      band += `M${x0},${Y(r.hi)}H${x1}V${Y(r.lo)}H${x0}Z`;
    });
    if (band) h("path", { d: band, class: "band", fill: o.color }, s);
    // target step line
    let td = "", pen = false;
    rows.forEach((r, i) => {
      if (r.target == null) { pen = false; return; }
      const x0 = m.l + i * step, x1 = x0 + step, y = Y(r.target);
      td += (pen ? `L${x0},${y}` : `M${x0},${y}`) + `L${x1},${y}`; pen = true;
    });
    if (td) h("path", { d: td, class: "target" }, s);
    if (o.todayIndex != null && o.todayIndex >= 0 && o.todayIndex < n) {
      const x = X(o.todayIndex);
      h("line", { x1: x, x2: x, y1: m.t - 4, y2: m.t + ih, class: "today-line" }, s);
    }
    // bars
    const bars = h("g", {}, s);
    let any = false;
    rows.forEach((r, i) => {
      if (r.actual == null) return;
      any = true;
      const y = Y(Math.min(r.actual, max)), hg = Math.max(2, m.t + ih - y);
      h("path", {
        d: roundTop(X(i) - bw / 2, y, bw, hg, 4),
        class: "bar " + (r.ok ? "ok" : "miss"), fill: o.barColor ? o.barColor(r) : o.color, stroke: o.barColor ? o.barColor(r) : o.color,
        style: `animation-delay:${Math.min(i * 16, 700)}ms`
      }, bars);
    });
    // trend
    const ma = movingAvg(rows.map((r) => r.actual), 7);
    let pd = "", on = false;
    ma.forEach((v, i) => { if (v == null) { on = false; return; } pd += (on ? "L" : "M") + X(i).toFixed(1) + "," + Y(v).toFixed(1); on = true; });
    if (pd) h("path", { d: pd, class: "trend", pathLength: 1 }, s);
    // x labels
    const every = Math.ceil(n / (W < 520 ? 5 : 9));
    rows.forEach((r, i) => {
      if (i % every) return;
      h("text", { x: X(i), y: H - 8, "text-anchor": "middle", class: "axis" }, s).textContent = r.short;
    });
    if (!any) {
      h("text", { x: m.l + iw / 2, y: m.t + ih / 2, "text-anchor": "middle", class: "empty" }, s).textContent = "No entries in this range yet. Log today above.";
    }
    columnHover(s, m, iw, ih, step, n, (i, ev) => tip.show(o.tip(rows[i], ma[i]), ev));
  }

  /* ---------- daily score line ---------- */
  function score(el, rows, o = {}) {
    const W = Math.max(300, el.clientWidth || 600), H = o.height || 220;
    const m = { t: 22, r: 10, b: 30, l: 44 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = rows.length;
    const step = iw / n, X = (i) => m.l + (i + 0.5) * step, Y = (v) => m.t + ih - v * ih;
    const s = root(el, W, H, "Daily score", o.quiet);
    const defs = h("defs", {}, s);
    const lg = h("linearGradient", { id: "scoreGrad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    h("stop", { offset: 0, "stop-color": "#40C057", "stop-opacity": 0.45 }, lg);
    h("stop", { offset: 1, "stop-color": "#40C057", "stop-opacity": 0.02 }, lg);
    const g = h("g", { class: "grid" }, s);
    [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((v) => {
      h("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }, g);
      h("text", { x: m.l - 8, y: Y(v) + 4, "text-anchor": "end", class: "axis" }, g).textContent = Math.round(v * 5);
    });
    const segs = []; let cur = [];
    rows.forEach((r, i) => { if (r.score == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(i); });
    if (cur.length) segs.push(cur);
    segs.forEach((seg) => {
      const pts = seg.map((i) => [X(i), Y(rows[i].score)]);
      const line = pts.map((p, k) => (k ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
      const area = line + `L${pts[pts.length - 1][0]},${Y(0)}L${pts[0][0]},${Y(0)}Z`;
      h("path", { d: area, fill: "url(#scoreGrad)", class: "area" }, s);
      h("path", { d: line, class: "score-line trend", pathLength: 1 }, s);
    });
    rows.forEach((r, i) => {
      if (r.score == null) return;
      if (r.perfect) {
        h("text", { x: X(i), y: Y(1) - 4, "text-anchor": "middle", class: "star" }, s).textContent = "⭐";
      } else {
        h("circle", { cx: X(i), cy: Y(r.score), r: n > 40 ? 3 : 5, fill: "#fff", stroke: "#182039", "stroke-width": 2 }, s);
      }
    });
    if (o.todayIndex != null && o.todayIndex >= 0 && o.todayIndex < n) {
      const x = X(o.todayIndex);
      h("line", { x1: x, x2: x, y1: m.t - 6, y2: m.t + ih, class: "today-line" }, s);
    }
    const every = Math.ceil(n / (W < 520 ? 5 : 9));
    rows.forEach((r, i) => { if (!(i % every)) h("text", { x: X(i), y: H - 8, "text-anchor": "middle", class: "axis" }, s).textContent = r.short; });
    if (!segs.length) h("text", { x: m.l + iw / 2, y: m.t + ih / 2, "text-anchor": "middle", class: "empty" }, s).textContent = "Your score line starts with your first logged day.";
    columnHover(s, m, iw, ih, step, n, (i, ev) => tip.show(o.tip(rows[i]), ev));
  }

  /* ---------- radar ---------- */
  function radar(el, axes, o = {}) {
    const W = Math.max(280, el.clientWidth || 360), H = Math.min(330, W * 0.9);
    const cx = W / 2, cy = H / 2 + 4, R = Math.min(W, H) * 0.3, n = axes.length;
    const s = root(el, W, H, "Hit rate by habit", o.quiet);
    const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, v) => [cx + Math.cos(ang(i)) * R * v, cy + Math.sin(ang(i)) * R * v];
    [0.25, 0.5, 0.75, 1].forEach((v) => {
      h("polygon", { points: axes.map((_, i) => pt(i, v).join(",")).join(" "), class: "ring" }, s);
    });
    axes.forEach((a, i) => {
      const [x, y] = pt(i, 1);
      h("line", { x1: cx, y1: cy, x2: x, y2: y, class: "spoke" }, s);
      const [lx, ly] = pt(i, 1.32);
      const anchor = Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end";
      h("text", { x: lx, y: ly, "text-anchor": anchor, class: "r-lbl" }, s).textContent = `${a.icon} ${a.label}`;
      h("text", { x: lx, y: ly + 16, "text-anchor": anchor, class: "r-val" }, s).textContent = a.value == null ? "no data" : Math.round(a.value * 100) + "%";
    });
    const poly = axes.map((a, i) => pt(i, a.value || 0).join(",")).join(" ");
    const g = h("g", { class: "radar-shape" }, s);
    h("polygon", { points: poly, fill: "#40C057", "fill-opacity": 0.25, stroke: "#182039", "stroke-width": 2.5, "stroke-linejoin": "round" }, g);
    axes.forEach((a, i) => {
      const [x, y] = pt(i, a.value || 0);
      h("circle", { cx: x, cy: y, r: 7, fill: a.color, stroke: "#fff", "stroke-width": 2 }, g);
    });
  }

  /* ---------- weight: weigh-in dots + smoothed trend + goal line ---------- */
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw);
  }
  function weight(el, rows, o) {
    const W = Math.max(300, el.clientWidth || 600), H = o.height || 270;
    const m = { t: 18, r: 70, b: 30, l: 48 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = rows.length;
    const s = root(el, W, H, "Weight over time", o.quiet);
    const step = iw / n, X = (i) => m.l + (i + 0.5) * step;
    const vals = [];
    rows.forEach((r) => { if (r.w != null) vals.push(r.w); if (r.trend != null) vals.push(r.trend); });
    if (!vals.length) {
      h("text", { x: m.l + iw / 2, y: m.t + ih / 2, "text-anchor": "middle", class: "empty" }, s).textContent = o.emptyText;
      return;
    }
    if (o.goal != null) vals.push(o.goal);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max(0.6, (hi - lo) * 0.12); lo -= pad; hi += pad;
    const st = niceStep((hi - lo) / 4); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
    const Y = (v) => m.t + ih - ((v - lo) / (hi - lo)) * ih;
    const dec = st < 1 ? 1 : 0;

    const g = h("g", { class: "grid" }, s);
    for (let v = lo; v <= hi + 1e-9; v += st) {
      h("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }, g);
      h("text", { x: m.l - 8, y: Y(v) + 4, "text-anchor": "end", class: "axis" }, g).textContent = v.toFixed(dec) + (v + st > hi + 1e-9 ? " " + o.unit : "");
    }
    const gid = "wg" + Math.random().toString(36).slice(2, 7);
    const lg = h("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, h("defs", {}, s));
    h("stop", { offset: 0, "stop-color": o.color, "stop-opacity": 0.28 }, lg);
    h("stop", { offset: 1, "stop-color": o.color, "stop-opacity": 0.02 }, lg);

    const tp = rows.map((r, i) => (r.trend != null ? [X(i), Y(r.trend)] : null)).filter(Boolean);
    if (tp.length >= 2) {
      const line = tp.map((p, k) => (k ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
      h("path", { d: line + `L${tp[tp.length - 1][0]},${Y(lo)}L${tp[0][0]},${Y(lo)}Z`, fill: `url(#${gid})`, class: "area" }, s);
      h("path", { d: line, class: "trend", pathLength: 1, style: `stroke:${o.color};stroke-width:3.5` }, s);
    }
    const wp = rows.map((r, i) => (r.w != null ? [X(i), Y(r.w), i] : null)).filter(Boolean);
    if (wp.length >= 2) {
      h("path", { d: wp.map((p, k) => (k ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(""), fill: "none", stroke: o.color, "stroke-width": 1.5, opacity: 0.35 }, s);
    }
    if (o.goal != null) {
      h("line", { x1: m.l, x2: W - m.r, y1: Y(o.goal), y2: Y(o.goal), stroke: "#2B8A3E", "stroke-width": 2, "stroke-dasharray": "6 5" }, s);
      h("text", { x: W - m.r + 6, y: Y(o.goal) + 4, class: "goal-lbl" }, s).textContent = "🎯 " + o.goal.toFixed(1);
    }
    if (o.todayIndex != null && o.todayIndex >= 0 && o.todayIndex < n) {
      const x = X(o.todayIndex);
      h("line", { x1: x, x2: x, y1: m.t - 4, y2: m.t + ih, class: "today-line" }, s);
    }
    let ext = null;
    if (wp.length >= 2) wp.forEach((p) => { const v = rows[p[2]].w; if (ext == null || (o.dir < 0 ? v < rows[ext].w : v > rows[ext].w)) ext = p[2]; });
    wp.forEach((p, k) => {
      const isExt = p[2] === ext;
      h("circle", {
        cx: p[0], cy: p[1], r: n > 40 ? 4.5 : 6, class: "w-dot",
        fill: isExt ? o.color : "#fff", stroke: o.color, "stroke-width": 2.5,
        style: `animation-delay:${Math.min(300 + k * 40, 1200)}ms`
      }, s);
      if (isExt) h("text", { x: p[0], y: o.dir < 0 ? p[1] + 20 : p[1] - 12, "text-anchor": "middle", class: "w-low" }, s).textContent = o.dir < 0 ? "lowest" : "highest";
    });
    const every = Math.ceil(n / (W < 520 ? 5 : 9));
    rows.forEach((r, i) => { if (!(i % every)) h("text", { x: X(i), y: H - 8, "text-anchor": "middle", class: "axis" }, s).textContent = r.short; });
    columnHover(s, m, iw, ih, step, n, (i, ev) => tip.show(o.tip(rows[i]), ev));
  }

  /* ---------- cumulative actual vs straight-line plan ---------- */
  function progress(el, rows, o) {
    const W = Math.max(300, el.clientWidth || 600), H = o.height || 250;
    const m = { t: 18, r: 14, b: 30, l: 50 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = rows.length;
    const s = root(el, W, H, o.name || "Progress vs plan", o.quiet);
    const step = iw / n, X = (i) => m.l + (i + 0.5) * step;
    const vals = [1];
    rows.forEach((r) => { vals.push(r.plan); if (r.cum != null) vals.push(r.cum); });
    const max = niceMax(Math.max(...vals) * 1.06), Y = (v) => m.t + ih - (v / max) * ih;
    const g = h("g", { class: "grid" }, s);
    for (let k = 0; k <= 4; k++) {
      const v = (max * k) / 4;
      h("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }, g);
      h("text", { x: m.l - 8, y: Y(v) + 4, "text-anchor": "end", class: "axis" }, g).textContent = (o.prefix || "") + fmtShort(v);
    }
    h("path", { d: rows.map((r, i) => (i ? "L" : "M") + X(i).toFixed(1) + "," + Y(r.plan).toFixed(1)).join(""), class: "target" }, s);
    const pts = rows.map((r, i) => (r.cum != null ? [X(i), Y(r.cum)] : null)).filter(Boolean);
    if (o.any && pts.length) {
      const gid = "pg" + Math.random().toString(36).slice(2, 7);
      const lg = h("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, h("defs", {}, s));
      h("stop", { offset: 0, "stop-color": o.color, "stop-opacity": 0.32 }, lg);
      h("stop", { offset: 1, "stop-color": o.color, "stop-opacity": 0.03 }, lg);
      const line = pts.map((p, k) => (k ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
      if (pts.length > 1) h("path", { d: line + `L${pts[pts.length - 1][0]},${Y(0)}L${pts[0][0]},${Y(0)}Z`, fill: `url(#${gid})`, class: "area" }, s);
      h("path", { d: line, class: "trend", pathLength: 1, style: `stroke:${o.color};stroke-width:3.5` }, s);
      const last = pts[pts.length - 1];
      h("circle", { cx: last[0], cy: last[1], r: 10, fill: o.color, opacity: 0.25, class: "spark-pulse" }, s);
      h("circle", { cx: last[0], cy: last[1], r: 5.5, fill: o.color, stroke: "#fff", "stroke-width": 2 }, s);
    } else {
      h("text", { x: m.l + iw / 2, y: m.t + ih / 2, "text-anchor": "middle", class: "empty" }, s).textContent = o.emptyText || "Nothing logged yet";
    }
    if (o.todayIndex != null && o.todayIndex >= 0 && o.todayIndex < n) {
      const x = X(o.todayIndex);
      h("line", { x1: x, x2: x, y1: m.t - 4, y2: m.t + ih, class: "today-line" }, s);
    }
    const every = Math.ceil(n / (W < 520 ? 4 : 7));
    rows.forEach((r, i) => { if (!(i % every)) h("text", { x: X(i), y: H - 8, "text-anchor": "middle", class: "axis" }, s).textContent = r.short; });
    columnHover(s, m, iw, ih, step, n, (i, ev) => tip.show(o.tip(rows[i]), ev));
  }

  function spark(el, vals, goal, color) {
    const W = Math.max(160, el.clientWidth || 300), H = 70, p = 10;
    const s = root(el, W, H, "Weight sparkline", true);
    if (vals.length < 2) {
      h("text", { x: W / 2, y: H / 2 + 5, "text-anchor": "middle", class: "empty" }, s).textContent =
        vals.length ? "One more weigh-in draws your line" : "Your weight line will appear here";
      return;
    }
    const all = goal == null ? vals : vals.concat(goal);
    let lo = Math.min(...all), hi = Math.max(...all);
    if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
    const X = (i) => p + (i * (W - 2 * p)) / (vals.length - 1), Y = (v) => p + (1 - (v - lo) / (hi - lo)) * (H - 2 * p);
    if (goal != null) h("line", { x1: p, x2: W - p, y1: Y(goal), y2: Y(goal), stroke: "#2B8A3E", "stroke-width": 2, "stroke-dasharray": "5 4" }, s);
    const d = vals.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + "," + Y(v).toFixed(1)).join("");
    h("path", { d: d + `L${X(vals.length - 1)},${H}L${X(0)},${H}Z`, fill: color, "fill-opacity": 0.12 }, s);
    h("path", { d, fill: "none", stroke: color, "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" }, s);
    const lx = X(vals.length - 1), ly = Y(vals[vals.length - 1]);
    h("circle", { cx: lx, cy: ly, r: 9, fill: color, opacity: 0.25, class: "spark-pulse" }, s);
    h("circle", { cx: lx, cy: ly, r: 5, fill: color, stroke: "#fff", "stroke-width": 2 }, s);
  }

  /* ---------- calendar heatmap ---------- */
  function heatmap(el, cells, o) {
    el.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "hm";
    const first = cells[0].dateObj;
    const offset = (first.getDay() + 6) % 7; // Monday-first rows
    const weeks = Math.ceil((offset + cells.length) / 7);

    const months = document.createElement("div");
    months.className = "hm-months";
    months.style.gridTemplateColumns = `repeat(${weeks}, var(--cell))`;
    let lastMonth = -1;
    cells.forEach((c, i) => {
      const mo = c.dateObj.getMonth();
      if (mo !== lastMonth) {
        lastMonth = mo;
        const w = Math.floor((offset + i) / 7);
        const sp = document.createElement("span");
        sp.style.gridColumn = `${w + 1} / span 3`;
        sp.textContent = c.dateObj.toLocaleDateString(undefined, { month: "short" }) + (mo === 0 ? " ’" + String(c.dateObj.getFullYear()).slice(2) : "");
        months.appendChild(sp);
      }
    });
    const days = document.createElement("div");
    days.className = "hm-days";
    ["Mon", "", "Wed", "", "Fri", "", "Sun"].forEach((d) => { const s = document.createElement("span"); s.textContent = d; days.appendChild(s); });

    const grid = document.createElement("div");
    grid.className = "hm-grid";
    for (let i = 0; i < offset; i++) grid.appendChild(document.createElement("span"));
    cells.forEach((c, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "hm-cell";
      if (c.future) b.classList.add("future");
      else b.classList.add("lvl-" + (c.hits == null ? 0 : c.hits));
      if (c.today) b.classList.add("today");
      if (c.weighed) b.classList.add("has-w");
      if (c.selected) b.classList.add("sel");
      if (o.animate) { b.classList.add("in"); b.style.animationDelay = Math.min(i * 12, 900) + "ms"; }
      b.innerHTML = c.perfect ? "⭐" : `<span class="d">${c.dateObj.getDate()}</span>`;
      b.setAttribute("aria-label", o.label(c));
      b.addEventListener("pointerenter", (ev) => tip.show(o.tip(c), ev));
      b.addEventListener("pointermove", (ev) => tip.move(ev));
      b.addEventListener("pointerleave", () => tip.hide());
      if (!c.future) b.addEventListener("click", () => o.onPick(c.date));
      grid.appendChild(b);
    });
    wrap.append(document.createElement("span"), months, days, grid);
    el.appendChild(wrap);
  }

  window.PFCharts = { metric, score, radar, heatmap, weight, spark, progress, tip, fmtShort };
})();
