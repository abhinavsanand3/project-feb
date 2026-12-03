/* ------------------------------------------------------------------
   Project Feb · app
   ------------------------------------------------------------------ */
(async function () {
  const C = window.PF_CONFIG, S = window.PF_STORE, FX = window.PF_FX, CH = window.PFCharts;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const nf = new Intl.NumberFormat();
  const fmtL = (v) => (Math.round(v * 100) / 100).toString();
  const fmtDate = (d, o) => S.parse(d).toLocaleDateString(undefined, o);

  const METRICS = [
    { key: "calories", name: "Calories", icon: "🔥", color: "#F76707" },
    { key: "workout", name: "Workout", icon: "🏋️", color: "#7048E8" },
    { key: "steps", name: "Steps", icon: "👟", color: "#0CA678" },
    { key: "water", name: "Water", icon: "💧", color: "#1C7ED6" },
    { key: "dopamine", name: "No cheap dopamine", icon: "📵", color: "#D6336C" }
  ];
  const SPLIT = { push: "💪 Push day", pull: "🧗 Pull day", legs: "🦵 Legs day" };

  const DATES = S.allDates();
  const TOTAL = DATES.length;
  const clampD = (d) => (d < C.startDate ? C.startDate : d > C.endDate ? C.endDate : d);
  const today = () => clampD(S.todayISO());
  const isFuture = (d) => d > S.todayISO();

  /* ---------- weight helpers (stored in kg, shown in the chosen unit) ---------- */
  const KG_PER_LB = 0.45359237;
  const unit = () => S.state.settings.weightUnit || (C.weight && C.weight.unit) || "kg";
  const toU = (kg) => (unit() === "lb" ? kg / KG_PER_LB : kg);
  const toKg = (v) => (unit() === "lb" ? v * KG_PER_LB : v);
  const fmtW = (kg) => (kg == null ? "—" : toU(kg).toFixed(1));
  const signed = (dKg) => { const v = toU(dKg), a = Math.abs(v).toFixed(1); return v >= 0.05 ? "+" + a : v <= -0.05 ? "−" + a : "±0.0"; };
  const wGoal = () => S.state.settings.weightGoalKg ?? null;
  function weighIns(upTo = S.todayISO()) {
    return DATES.filter((d) => d <= upTo && (S.get(d) || {}).weight != null).map((d) => ({ d, kg: S.get(d).weight }));
  }
  function lastWeightBefore(date) {
    for (let i = DATES.indexOf(date) - 1; i >= 0; i--) {
      const w = (S.get(DATES[i]) || {}).weight;
      if (w != null) return { d: DATES[i], kg: w };
    }
    return null;
  }
  // -1 = cutting (lower is better), +1 = goal above start weight
  const weightDir = (startKg) => { const g = wGoal(); return g != null && startKg != null && g > startKg ? 1 : -1; };
  const reachedGoal = (kg, dir) => { const g = wGoal(); return g != null && (dir < 0 ? kg <= g + 1e-6 : kg >= g - 1e-6); };
  function weightTrend(list) {
    const out = {}; let t = null, last = null;
    list.forEach((x) => {
      if (t == null) t = x.kg;
      else t += (1 - Math.pow(0.75, Math.max(1, S.diffDays(last, x.d)))) * (x.kg - t);
      out[x.d] = t; last = x.d;
    });
    return out;
  }

  /* ---------- savings helpers ---------- */
  const SV = C.savings;
  const money = (v, d = 0) => (v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  const money2 = (v) => money(v, Math.round(Math.abs(v) * 100) % 100 ? 2 : 0);
  const tierOf = (v) => (v == null ? null : v >= SV.daily ? "green" : v >= SV.partialMin ? "yellow" : "red");
  const TIER = {
    green: { color: "#2F9E44", icon: "🟢", label: "Goal hit" },
    yellow: { color: "#F59F00", icon: "🟡", label: "Partial win" },
    red: { color: "#E03131", icon: "🔴", label: `Under ${money(SV.partialMin)}` }
  };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const startBalance = () => sum(SV.startParts);
  const periodTarget = () => sum(SV.targetParts);
  const totalTarget = () => startBalance() + periodTarget();
  const planPerDay = () => periodTarget() / TOTAL;
  const planThrough = (date) => (date < C.startDate ? 0 : (periodTarget() * (DATES.indexOf(date) + 1)) / TOTAL);
  function savedThrough(date) {
    let t = 0;
    for (const d of DATES) { if (d > date) break; t += (S.get(d) || {}).saved || 0; }
    return Math.round(t * 100) / 100;
  }

  /* ---------- journal helpers ---------- */
  const MOODS = { 1: "😫", 2: "😕", 3: "😐", 4: "🙂", 5: "🤩" };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const jHas = (j) => !!j && !!(j.mood || (j.day || "").trim() || (j.wrong || "").trim() || (j.better || "").trim());
  const jWords = (j) => (!j ? 0 : [j.day, j.wrong, j.better].map((x) => (x || "").trim()).join(" ").split(/\s+/).filter(Boolean).length);

  let sel = today();
  let range = "30";
  let chartsAnimated = false;

  /* =============================================================
     Helpers
     ============================================================= */
  function setVal(q, v) {
    const el = $(q);
    if (document.activeElement !== el) el.value = v ?? "";
  }
  function animateNum(el, to, dec = 0) {
    const from = parseFloat(el.dataset.v || "0");
    el.dataset.v = to;
    if (FX.reduce || from === to) { el.textContent = dec ? fmtL(to) : nf.format(Math.round(to)); return; }
    const t0 = performance.now(), dur = 700;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      const v = from + (to - from) * e;
      el.textContent = dec ? fmtL(Math.round(v * 100) / 100) : nf.format(Math.round(v));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function floatText(el, txt, color) {
    const r = el.getBoundingClientRect();
    const s = document.createElement("span");
    s.className = "float-txt"; s.textContent = txt; s.style.color = color;
    s.style.left = r.left + r.width / 2 + "px"; s.style.top = r.top + "px";
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1000);
  }
  function retrigger(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function ago(ts) {
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  }

  /* =============================================================
     Stats & badges
     ============================================================= */
  function computeStats() {
    const tdy = S.todayISO();
    const past = DATES.filter((d) => d <= tdy);
    const ev = {};
    past.forEach((d) => (ev[d] = S.evaluate(d, S.get(d))));
    let perfect = 0, logged = 0, hitsSum = 0, steps = 0, water = 0, workouts = 0, thuHits = 0, sunHits = 0;
    past.forEach((d) => {
      const e = S.get(d) || {}, v = ev[d];
      if (v.logged) { logged++; hitsSum += v.hits; }
      if (v.perfect) perfect++;
      steps += e.steps || 0; water += e.water || 0;
      if (!v.t.rest && e.workoutDone) workouts++;
      if (v.t.isThu && v.res.calories) thuHits++;
      if (v.t.isSun && v.res.calories) sunHits++;
    });
    const runs = (pred, skip = () => false) => {
      let run = 0, best = 0;
      past.forEach((d) => {
        if (skip(d)) return;
        if (pred(d)) { run++; best = Math.max(best, run); }
        else if (d !== tdy) run = 0;
      });
      return { best, current: run };
    };
    const perfRun = runs((d) => ev[d].perfect);
    const waterRun = runs((d) => ev[d].res.water === true);
    const calRun = runs((d) => ev[d].res.calories === true);
    const monkRun = runs((d) => (S.get(d) || {}).dopamine === false, (d) => ev[d].t.dopamineAllowed);

    // iron weeks: every training day of a Mon–Sun week done
    const weeks = {};
    DATES.forEach((d) => {
      const dt = S.parse(d), mon = S.addDays(d, -((dt.getDay() + 6) % 7));
      (weeks[mon] = weeks[mon] || []).push(d);
    });
    let ironWeeks = 0;
    Object.values(weeks).forEach((ds) => {
      const tr = ds.filter((d) => !S.targetsFor(d).rest);
      if (tr.length >= 3 && tr.every((d) => d <= tdy && (S.get(d) || {}).workoutDone === true)) ironWeeks++;
    });

    const dayNum = tdy < C.startDate ? 0 : DATES.indexOf(today()) + 1;
    let svGreen = 0, svLogged = 0;
    past.forEach((d) => { const v = (S.get(d) || {}).saved; if (v != null) { svLogged++; if (tierOf(v) === "green") svGreen++; } });
    const greenRun = runs((d) => tierOf((S.get(d) || {}).saved) === "green");
    const svPeriod = savedThrough(tdy);
    const jRun = runs((d) => jHas((S.get(d) || {}).journal));
    const jCount = past.filter((d) => jHas((S.get(d) || {}).journal)).length;
    const wl = weighIns(tdy);
    const wStart = wl.length ? wl[0].kg : null, wCur = wl.length ? wl[wl.length - 1].kg : null;
    const wDir = weightDir(wStart);
    return {
      weighInCount: wl.length, wStart, wCur,
      svGreen, svLogged, svPeriod, svGreenBest: greenRun.best, jCount, jBest: jRun.best,
      lostKg: wl.length ? Math.max(0, wStart - wCur) : 0,
      goalHit: wl.some((x) => reachedGoal(x.kg, wDir)) ? 1 : 0,
      ev, perfect, logged, steps, water, workouts, thuHits, sunHits, ironWeeks, dayNum,
      avgHits: logged ? hitsSum / logged : 0,
      streak: perfRun.current, best: perfRun.best,
      calCur: calRun.current, waterCur: waterRun.current,
      waterBest: waterRun.best, calBest: calRun.best, monkBest: monkRun.best, monkCurrent: monkRun.current
    };
  }

  const BADGES = [
    { id: "first", icon: "🌱", name: "First log", desc: "Log your first day", v: (s) => s.logged, goal: 1, color: "#8CE99A" },
    { id: "perfect1", icon: "⭐", name: "Perfect day", desc: "Hit all five goals in one day", v: (s) => s.perfect, goal: 1, color: "#FFD43B" },
    { id: "streak3", icon: "🔥", name: "Heating up", desc: "3 perfect days in a row", v: (s) => s.best, goal: 3, color: "#FF922B" },
    { id: "streak7", icon: "🚀", name: "Perfect week", desc: "7 perfect days in a row", v: (s) => s.best, goal: 7, color: "#FF6B6B" },
    { id: "streak14", icon: "🦾", name: "Unstoppable", desc: "14 perfect days in a row", v: (s) => s.best, goal: 14, color: "#CC5DE8" },
    { id: "perfect10", icon: "🏅", name: "Ten stars", desc: "10 perfect days in total", v: (s) => s.perfect, goal: 10, color: "#FCC419" },
    { id: "perfect30", icon: "👑", name: "Thirty stars", desc: "30 perfect days in total", v: (s) => s.perfect, goal: 30, color: "#FAB005" },
    { id: "hydro7", icon: "🐳", name: "Hydro homie", desc: "Water goal 7 days in a row", v: (s) => s.waterBest, goal: 7, color: "#74C0FC" },
    { id: "sniper5", icon: "🎯", name: "Calorie sniper", desc: "On calorie target 5 days in a row", v: (s) => s.calBest, goal: 5, color: "#FFA94D" },
    { id: "monk7", icon: "🧘", name: "Monk mode", desc: "7 clean days in a row (Sundays don't count)", v: (s) => s.monkBest, goal: 7, color: "#F783AC" },
    { id: "steps100k", icon: "👟", name: "100k club", desc: "Walk 100,000 steps in total", v: (s) => s.steps, goal: 100000, color: "#63E6BE" },
    { id: "steps500k", icon: "🌍", name: "Half a million", desc: "Walk 500,000 steps in total", v: (s) => s.steps, goal: 500000, color: "#38D9A9" },
    { id: "iron", icon: "🏋️", name: "Iron week", desc: "Every training day done in one Mon–Sun week", v: (s) => s.ironWeeks, goal: 1, color: "#9775FA" },
    { id: "work25", icon: "💪", name: "25 sessions", desc: "Finish 25 workouts", v: (s) => s.workouts, goal: 25, color: "#B197FC" },
    { id: "thursday", icon: "🥗", name: "Light Thursday", desc: "Hit the 1,050 kcal Thursday target", v: (s) => s.thuHits, goal: 1, color: "#A9E34B" },
    { id: "sunday", icon: "🍕", name: "Refeed royalty", desc: "Hit the 3,050 kcal Sunday target", v: (s) => s.sunHits, goal: 1, color: "#FF8787" },
    { id: "weigh1", icon: "⚖️", name: "Stepped on", desc: "Log your first weigh-in", v: (s) => s.weighInCount, goal: 1, color: "#66D9E8" },
    { id: "weigh10", icon: "📏", name: "Data nerd", desc: "Log 10 weigh-ins", v: (s) => s.weighInCount, goal: 10, color: "#3BC9DB" },
    { id: "lost2", icon: "📉", name: "Lighter already", desc: () => `Lose ${+toU(2).toFixed(1)} ${unit()} from your first weigh-in`, v: (s) => s.lostKg, goal: 2, fmt: (v) => (+toU(v).toFixed(1)).toString(), color: "#99E9F2" },
    { id: "lost5", icon: "🪶", name: "Feather mode", desc: () => `Lose ${+toU(5).toFixed(1)} ${unit()} from your first weigh-in`, v: (s) => s.lostKg, goal: 5, fmt: (v) => (+toU(v).toFixed(1)).toString(), color: "#22B8CF" },
    { id: "goalw", icon: "🎯", name: "Goal weight", desc: "Reach the goal weight you set", v: (s) => s.goalHit, goal: 1, color: "#63E6BE" },
    { id: "piggy1", icon: "🐷", name: "First deposit", desc: "Log your first day of savings", v: (s) => s.svLogged, goal: 1, color: "#FFA8C5" },
    { id: "money7", icon: "💵", name: "Money week", desc: `Save ${money(SV.daily)}+ seven days in a row`, v: (s) => s.svGreenBest, goal: 7, color: "#8CE99A" },
    { id: "money20", icon: "🤑", name: "Money machine", desc: `Save ${money(SV.daily)}+ on 20 days`, v: (s) => s.svGreen, goal: 20, color: "#51CF66" },
    { id: "savehalf", icon: "🏦", name: "Halfway saver", desc: `Save ${money(periodTarget() / 2)} since ${fmtDate(C.startDate, { day: "numeric", month: "short" })}`, v: (s) => s.svPeriod, goal: periodTarget() / 2, fmt: (v) => money(v), color: "#FFE066" },
    { id: "savefull", icon: "💎", name: "Target smashed", desc: `Reach ${money(totalTarget())} in total savings`, v: (s) => s.svPeriod, goal: periodTarget(), fmt: (v) => money(startBalance() + v), color: "#74C0FC" },
    { id: "diary1", icon: "📓", name: "Dear diary", desc: "Write your first journal entry", v: (s) => s.jCount, goal: 1, color: "#E599F7" },
    { id: "diary7", icon: "🪞", name: "Reflective week", desc: "Journal 7 days in a row", v: (s) => s.jBest, goal: 7, color: "#CC5DE8" },
    { id: "halfway", icon: "⛳", name: "Halfway there", desc: `Reach day ${Math.ceil(TOTAL / 2)}`, v: (s) => s.dayNum, goal: Math.ceil(TOTAL / 2), color: "#69DB7C" },
    { id: "finish", icon: "🏁", name: "Finish line", desc: "Make it to 19 February", v: (s) => s.dayNum, goal: TOTAL, color: "#FFD43B" }
  ];
  const evalBadges = (st) => BADGES.map((b) => {
    const val = b.v(st);
    return { ...b, desc: typeof b.desc === "function" ? b.desc() : b.desc, val, unlocked: val >= b.goal - 1e-9, progress: Math.min(1, val / b.goal) };
  });

  /* =============================================================
     Hero: countdown, journey track, mascot
     ============================================================= */
  const finish = S.parse(C.endDate);
  const startMs = S.parse(C.startDate).getTime();
  const endMs = S.parse(S.addDays(C.endDate, 1)).getTime();
  $("#heroSub").textContent = "left until " + finish.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const cdEls = Object.fromEntries($$(".cd-num").map((el) => [el.dataset.u, el]));
  function tickCountdown() {
    let ms = Math.max(0, finish - Date.now());
    const parts = { d: Math.floor(ms / 864e5), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60, s: Math.floor(ms / 1e3) % 60 };
    for (const [u, v] of Object.entries(parts)) {
      const txt = String(v).padStart(2, "0");
      if (cdEls[u].textContent !== txt) { cdEls[u].textContent = txt; retrigger(cdEls[u], "tick"); }
    }
    if (ms === 0) $("#heroSub").textContent = "It's finish day! 🏁";
  }

  function renderTrack(st) {
    const frac = Math.max(0, Math.min(1, (Date.now() - startMs) / (endMs - startMs)));
    $("#trackFill").style.width = frac * 100 + "%";
    $("#runner").style.left = `calc(${frac * 100}% )`;
    $("#journeyDay").textContent = `Day ${Math.max(1, st.dayNum)} of ${TOTAL}`;
    $("#journeyPct").textContent = `${Math.round(frac * 100)}% of the way`;
    const pos = (d) => ((S.parse(d).getTime() + 432e5 - startMs) / (endMs - startMs)) * 100;
    const marks = [];
    const y0 = C.startDate.slice(0, 4);
    [[`${y0}-12-25`, "🎄", "Christmas"], [`${+y0 + 1}-01-01`, "🎆", "New Year"], [DATES[Math.ceil(TOTAL / 2) - 1], "⛳", "Halfway"]]
      .forEach(([d, e, l]) => { if (d >= C.startDate && d <= C.endDate) marks.push(`<span style="left:${pos(d)}%" data-tip="${l}">${e}</span>`); });
    DATES.forEach((d) => { if (st.ev[d] && st.ev[d].perfect) marks.push(`<span style="left:${pos(d)}%;font-size:13px;top:18%">⭐</span>`); });
    $("#trackMarks").innerHTML = marks.join("");
  }

  const MOUTHS = {
    sad: "M84 140q16-12 32 0",
    meh: "M86 136h28",
    happy: "M84 132q16 14 32 0",
    party: "M80 128q20 28 40 0z"
  };
  const LINES = {
    hello: ["Fresh day. Start with a big glass of water 💧", "Nothing logged yet. Tap a card to begin.", "New day, new medal up for grabs ⭐"],
    sad: ["Rough start. One small win changes the day.", "Log a glass of water. Momentum starts small.", "Not over yet. Pick one goal and nail it."],
    meh: ["Good start! Keep stacking wins.", "A couple down. Which one's next?", "Halfway mood. Let's push."],
    happy: ["So close to a perfect day!", "Look at you go 🔥", "One or two more and the medal is yours."],
    party: ["PERFECT DAY! 🏆", "All five. You're unstoppable!", "That's what discipline looks like 💪"]
  };
  let lastMood = null;
  function setMascot(ev, force) {
    const mood = !ev.logged ? "hello" : ev.hits === 5 ? "party" : ev.hits >= 3 ? "happy" : ev.hits >= 1 ? "meh" : "sad";
    const mouth = $("#mouth");
    mouth.setAttribute("d", MOUTHS[mood === "hello" ? "happy" : mood]);
    mouth.setAttribute("fill", mood === "party" ? "#182039" : "none");
    if (mood !== lastMood || force) {
      lastMood = mood;
      const list = LINES[mood];
      $("#bubble").textContent = list[(Math.random() * list.length) | 0];
      retrigger($("#bubble"), "pop");
    }
  }

  /* =============================================================
     KPIs
     ============================================================= */
  function renderKPIs(st) {
    const tiles = [
      ["⭐", st.perfect, "perfect days"],
      ["🔥", st.streak, `day streak (best ${st.best})`],
      ["📊", st.avgHits.toFixed(1), "goals hit per logged day"],
      ["👟", st.steps >= 1e5 ? (st.steps / 1000).toFixed(0) + "k" : nf.format(st.steps), "steps walked"],
      ["💧", Math.round(st.water) + " L", "water drunk"],
      ["🏋️", st.workouts, "workouts done"],
      ["💰", money(startBalance() + st.svPeriod), `saved of ${money(totalTarget())}`],
      ["⚖️", st.wCur == null ? "—" : signed(st.wCur - st.wStart), st.wCur == null ? "no weigh-ins yet" : `${unit()} since first weigh-in`]
    ];
    $("#kpis").innerHTML = tiles.map(([i, v, l]) => `<div class="kpi"><span class="k-ico">${i}</span><strong>${v}</strong><span>${l}</span></div>`).join("");
    renderAspectStats(st);
  }

  /* =============================================================
     Per-tab stat tiles (journey so far)
     ============================================================= */
  function renderAspectStats(st) {
    const tdy = S.todayISO();
    const past = DATES.filter((d) => d <= tdy);
    const E = (d) => S.get(d) || {};
    const put = (key, tiles) => {
      const el = $(`[data-astats="${key}"]`);
      if (el) el.innerHTML = tiles.map(([i, v, l]) => `<div class="kpi"><span class="k-ico">${i}</span><strong>${v}</strong><span>${l}</span></div>`).join("");
    };
    const ratio = (a, b) => (b ? `${a}/${b}` : "—");

    const calL = past.filter((d) => E(d).calories != null);
    const calDiff = calL.length ? Math.round(sum(calL.map((d) => E(d).calories - st.ev[d].t.calories)) / calL.length) : null;
    put("calories", [
      ["🎯", ratio(calL.filter((d) => st.ev[d].res.calories).length, calL.length), "days on target"],
      ["📊", calDiff == null ? "—" : (calDiff > 0 ? "+" : calDiff < 0 ? "−" : "") + nf.format(Math.abs(calDiff)), "avg kcal vs target"],
      ["🔥", st.calCur, "day streak"],
      ["🏆", st.calBest, "best streak"]
    ]);

    const tr = past.filter((d) => !st.ev[d].t.rest);
    const done = tr.filter((d) => E(d).workoutDone === true).length;
    put("workout", [
      ["💪", ratio(done, tr.length), "sessions done"],
      ["📈", tr.length ? Math.round((done / tr.length) * 100) + "%" : "—", "completion"],
      ["❌", tr.filter((d) => E(d).workoutDone === false).length, "skipped"],
      ["🗓️", st.ironWeeks, "iron weeks"]
    ]);

    const stL = past.filter((d) => E(d).steps != null);
    const stV = stL.map((d) => E(d).steps);
    put("steps", [
      ["🎯", ratio(stL.filter((d) => st.ev[d].res.steps).length, stL.length), "goal days"],
      ["📊", stL.length ? nf.format(Math.round(sum(stV) / stL.length)) : "—", "daily average"],
      ["🏔️", stL.length ? nf.format(Math.max(...stV)) : "—", "best day"],
      ["🚀", stL.filter((d) => E(d).steps >= st.ev[d].t.steps[1]).length, "stretch-goal days"]
    ]);

    const wL = past.filter((d) => E(d).water != null);
    put("water", [
      ["🎯", ratio(wL.filter((d) => st.ev[d].res.water).length, wL.length), "goal days"],
      ["📊", wL.length ? fmtL(Math.round((sum(wL.map((d) => E(d).water)) / wL.length) * 100) / 100) + " L" : "—", "daily average"],
      ["🔥", st.waterCur, "day streak"],
      ["🐳", st.waterBest, "best streak"]
    ]);

    const dL = past.filter((d) => !st.ev[d].t.dopamineAllowed && E(d).dopamine != null);
    put("dopamine", [
      ["🧘", dL.filter((d) => E(d).dopamine === false).length, "clean days"],
      ["📱", dL.filter((d) => E(d).dopamine === true).length, "slips"],
      ["🔥", st.monkCurrent, "clean streak"],
      ["🏆", st.monkBest, "best streak"]
    ]);
  }

  /* =============================================================
     Today cards
     ============================================================= */
  function renderDay() {
    const e = S.get(sel) || {};
    const ev = S.evaluate(sel, e), t = ev.t;
    const isToday = sel === S.todayISO();
    const idx = DATES.indexOf(sel) + 1;
    const kindTxt = t.kind === "sunday" ? "🎉 Refeed Sunday, rest day" : t.kind === "thursday" ? "🧘 Light Thursday, rest day" : "💪 Training day";
    $("#dayTitle").textContent = isToday ? "Today" : fmtDate(sel, { weekday: "long" });
    $("#daySub").textContent = `${fmtDate(sel, { day: "numeric", month: "long" })}, day ${idx} of ${TOTAL}. ${kindTxt}`;
    $("#prevDay").disabled = sel <= C.startDate;
    $("#nextDay").disabled = sel >= today();
    $("#jumpToday").hidden = sel === today();
    const locked = isFuture(sel);
    $$(".card[data-metric]").forEach((c) => {
      c.classList.toggle("locked", locked);
      const m = c.dataset.metric;
      c.classList.toggle("hit", ev.logged && ev.res[m] === true);
    });

    /* calories */
    const cal = e.calories, tol = t.calTol;
    $("#calGoal").textContent = `Goal ${nf.format(t.calories)}`;
    setVal("#calInput", cal);
    animateNum($("#calVal"), cal || 0);
    $("#calRing").style.strokeDasharray = `${Math.min((cal || 0) / t.calories, 1) * 100} 100`;
    const z0 = ((t.calories - tol) / t.calories) * 100;
    $("#calZone").style.strokeDasharray = `0 ${z0} ${100 - z0} 100`;
    $(".gauge").classList.toggle("over", cal > t.calories + tol);
    const lo = t.calories - tol, hi = t.calories + tol;
    $("#calStatus").innerHTML = cal == null ? `Log what you've eaten. Target range is ${nf.format(lo)} to ${nf.format(hi)} kcal.`
      : ev.res.calories ? `<span class="ok">✓ On target</span> (${cal - t.calories >= 0 ? "+" : ""}${nf.format(cal - t.calories)} kcal)`
      : cal < lo ? `🍽️ ${nf.format(lo - cal)} kcal to reach the target range`
      : `<span class="no">✗ ${nf.format(cal - hi)} kcal over the range</span>`;

    /* workout */
    const wc = $('.card[data-metric="workout"]');
    wc.classList.toggle("rest", t.rest);
    if (t.rest) {
      $("#woGoal").textContent = "Rest day";
      $("#woStatus").innerHTML = t.isSun ? "😴 Sunday rest. Refuel and recover." : "😴 Thursday rest. Recovery counts as a win.";
    } else {
      const type = e.workoutType || S.suggestedSplit(sel);
      $("#woType").value = type;
      $("#woGoal").textContent = SPLIT[type].replace(/^\S+\s/, "");
      $$("[data-wo]").forEach((b) => b.setAttribute("aria-pressed", String(e.workoutDone === (b.dataset.wo === "1"))));
      $("#woStatus").innerHTML = e.workoutDone === true ? `<span class="ok">✓ ${SPLIT[type].replace(/^\S+\s/, "")} done.</span> Gains logged.`
        : e.workoutDone === false ? `<span class="no">✗ Skipped.</span> Tomorrow's session matters.`
        : `Suggested split today: ${SPLIT[S.suggestedSplit(sel)]}`;
    }

    /* steps */
    const st = e.steps, [slo, shi] = t.steps, smax = shi * 1.15;
    $("#stepsGoal").textContent = `${slo / 1000}k–${shi / 1000}k`;
    setVal("#stepsInput", st);
    animateNum($("#stepsVal"), st || 0);
    $("#stBand").style.left = (slo / smax) * 100 + "%";
    $("#stBand").style.width = ((shi - slo) / smax) * 100 + "%";
    const sp = Math.min((st || 0) / smax, 1) * 100;
    $("#stFill").style.width = sp + "%";
    $("#stShoe").style.left = sp + "%";
    $("#stMin").style.left = (slo / smax) * 100 + "%"; $("#stMin").textContent = slo / 1000 + "k";
    $("#stMax").style.left = (shi / smax) * 100 + "%"; $("#stMax").textContent = shi / 1000 + "k";
    $("#stepsStatus").innerHTML = st == null ? "Copy today's count from your phone or watch."
      : st < slo ? `🚶 ${nf.format(slo - st)} more steps to the goal`
      : st >= shi ? `<span class="ok">🚀 Stretch goal smashed!</span>`
      : `<span class="ok">✓ Goal hit.</span> ${nf.format(shi - st)} more for the stretch goal.`;

    /* water */
    const w = e.water, [wlo, whi] = t.water;
    setVal("#waterInput", w);
    animateNum($("#waterVal"), w || 0, 2);
    $("#waterLevel").style.transform = `translateY(${154 - Math.min((w || 0) / whi, 1) * 146}px)`;
    $("#waterStatus").innerHTML = w == null ? "Tap a glass each time you drink."
      : w < wlo ? `💧 ${fmtL(wlo - w)} L to go`
      : w >= whi ? `<span class="ok">🐳 Fully hydrated!</span>`
      : `<span class="ok">✓ Goal hit.</span> ${fmtL(whi - w)} L more for the top of the range.`;

    /* dopamine */
    const dc = $('.card[data-metric="dopamine"]');
    dc.dataset.dope = t.dopamineAllowed ? "free" : e.dopamine === false ? "clean" : e.dopamine === true ? "slip" : "";
    $("#dopeGoal").textContent = t.dopamineAllowed ? "Allowed today" : "Avoid today";
    $$("[data-dope]").forEach((b) => b.setAttribute("aria-pressed", String(e.dopamine === (b.dataset.dope === "1"))));
    $("#dopeStatus").innerHTML = t.dopamineAllowed ? "🎉 Sunday is your free day. It counts as a win either way."
      : e.dopamine === false ? `<span class="ok">✓ Clean day.</span> Your brain thanks you.`
      : e.dopamine === true ? `<span class="no">✗ Gave in today.</span> Reset tomorrow.`
      : "Answer this at the end of the day.";

    /* score */
    const hits = ev.logged ? ev.hits : 0;
    $("#scoreNum").textContent = `${hits}/5`;
    $("#scoreRing").style.strokeDasharray = `${hits * 20} 100`;
    $("#scoreRing").style.stroke = hits === 5 ? "#F59F00" : hits >= 3 ? "#0CA678" : hits >= 1 ? "#1C7ED6" : "#ADB5BD";
    $("#pips").innerHTML = METRICS.map((m) => `<span class="pip ${ev.logged && ev.res[m.key] ? "on" : ""}" style="--pc:${m.color}" title="${m.name}">${m.icon}</span>`).join("");

    renderDayBadge(ev);
    setMascot(ev);
    renderWeigh();
    renderSavings();
    renderJournal();
    renderGlance(ev);
  }

  /* =============================================================
     Journal
     ============================================================= */
  let jMood = null, jTimer = null, jDate = null;
  const J_FIELDS = [["#jDay", "day"], ["#jWrong", "wrong"], ["#jBetter", "better"]];

  function renderJournal() {
    const e = S.get(sel) || {}, j = e.journal || {};
    const future = isFuture(sel);
    $("#jTitle").textContent = sel === S.todayISO() ? "Today's entry" : `Entry for ${fmtDate(sel, { weekday: "long", day: "numeric", month: "short" })}`;
    J_FIELDS.forEach(([q, k]) => { const el = $(q); el.disabled = future; if (document.activeElement !== el) el.value = j[k] || ""; });
    jMood = j.mood || null;
    $$("[data-mood]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.mood === jMood)));
    const w = jWords(j);
    $("#jWords").textContent = `${w} word${w === 1 ? "" : "s"}`;
    $("#journalCard").classList.toggle("hit", jHas(j));
    const saved = $("#jSaved");
    saved.classList.remove("busy");
    saved.textContent = jHas(j) ? "✓ Saved" : "";

    const ev = S.evaluate(sel, e);
    const chips = METRICS.map((m) => {
      const r = ev.res[m.key], cls = !ev.logged || r == null ? "na" : r ? "ok" : "no";
      return `<span class="j-chip ${cls}">${m.icon} ${m.name}${cls === "ok" ? " ✓" : cls === "no" ? " ✗" : ""}</span>`;
    });
    const t = tierOf(e.saved ?? null);
    chips.push(`<span class="j-chip ${t === "green" ? "ok" : t === "yellow" ? "mid" : t === "red" ? "no" : "na"}">💰 ${e.saved != null ? money2(e.saved) + " saved" : "Savings"}</span>`);
    $("#jMissed").innerHTML = chips.join("");
    renderJournalList();
  }

  function renderJournalList() {
    const q = $("#jSearch").value.trim().toLowerCase();
    const all = DATES.filter((d) => jHas((S.get(d) || {}).journal)).reverse();
    const list = q ? all.filter((d) => { const j = S.get(d).journal; return [j.day, j.wrong, j.better].join(" ").toLowerCase().includes(q); }) : all;
    $("#jCount").textContent = `${all.length} entr${all.length === 1 ? "y" : "ies"}`;
    $("#jList").innerHTML = list.length ? list.map((d) => {
      const j = S.get(d).journal, ev = S.evaluate(d, S.get(d));
      const bits = [];
      if ((j.wrong || "").trim()) bits.push(`<b>Went wrong:</b> ${esc(j.wrong.trim())}`);
      if ((j.day || "").trim()) bits.push(esc(j.day.trim()));
      if ((j.better || "").trim()) bits.push(`<b>Tomorrow:</b> ${esc(j.better.trim())}`);
      return `<button type="button" class="j-item ${d === sel ? "sel" : ""}" data-date="${d}">
        <div class="j-top"><span class="j-mood">${MOODS[j.mood] || "📝"}</span><span>${fmtDate(d, { weekday: "short", day: "numeric", month: "short" })}</span><span class="j-score">${ev.logged ? ev.hits + "/5 goals" : "no habits logged"}</span></div>
        <p>${bits.join("<br>") || "<i>Mood only</i>"}</p></button>`;
    }).join("") : `<div class="j-empty">${q ? "No entries match that search." : "No entries yet. Your first one will show up here."}</div>`;
  }

  function saveJournal(immediate) {
    clearTimeout(jTimer);
    const date = jDate || sel;
    const run = () => {
      jDate = null;
      if (isFuture(date)) return;
      const cur = (S.get(date) || {}).journal || {};
      const had = jHas(cur);
      const next = { ...cur };
      if (date === sel) J_FIELDS.forEach(([q, k]) => { const v = $(q).value; if (v.trim()) next[k] = v; else delete next[k]; });
      if (date === sel) { if (jMood) next.mood = jMood; else delete next.mood; }
      const changed = JSON.stringify(next) !== JSON.stringify(cur);
      $(".pencil").classList.remove("writing");
      if (!changed) { renderJournal(); return; }
      S.setEntry(date, { journal: jHas(next) ? next : null });
      renderJournal();
      retrigger($("#jSaved"), "on");
      renderGlance(S.evaluate(sel, S.get(sel)));
      if (!had && jHas(next)) {
        const card = $("#journalCard");
        retrigger(card, "bump");
        FX.fromEl(card, { colors: ["#AE3EC9", "#E599F7", "#FFD43B", "#FFFFFF"], emoji: ["✍️", "📓", "✨"], count: 70, power: 10 });
        FX.sound("goal");
        FX.toast("Journal entry saved", "Writing it down is how you learn from the day.", "📓");
        scheduleRender();
        setTimeout(() => checkBadges(true), 900);
      }
    };
    if (immediate) run(); else jTimer = setTimeout(run, 700);
  }

  J_FIELDS.forEach(([q]) => {
    const el = $(q);
    el.addEventListener("input", () => {
      jDate = sel;
      $(".pencil").classList.add("writing");
      const saved = $("#jSaved"); saved.textContent = "Saving…"; saved.classList.add("busy");
      const draft = {}; J_FIELDS.forEach(([qq, k]) => (draft[k] = $(qq).value));
      const w = jWords(draft);
      $("#jWords").textContent = `${w} word${w === 1 ? "" : "s"}`;
      saveJournal(false);
    });
    el.addEventListener("blur", () => { if (jTimer) saveJournal(true); });
  });
  $$("[data-mood]").forEach((b) => b.addEventListener("click", () => {
    if (isFuture(sel)) return;
    const m = +b.dataset.mood;
    jMood = jMood === m ? null : m;
    $$("[data-mood]").forEach((x) => x.setAttribute("aria-pressed", String(+x.dataset.mood === jMood)));
    if (jMood) { retrigger(b, "pick"); FX.fromEl(b, { count: 18, power: 6, emoji: [b.textContent], colors: ["#AE3EC9", "#FFD43B"] }); }
    FX.sound("click");
    jDate = sel;
    saveJournal(true);
  }));
  $("#jSearch").addEventListener("input", renderJournalList);
  $("#jList").addEventListener("click", (e) => {
    const it = e.target.closest("[data-date]");
    if (!it) return;
    sel = it.dataset.date;
    renderDay();
    renderHeatmap(false);
    $("#journalCard").scrollIntoView({ behavior: FX.reduce ? "auto" : "smooth", block: "start" });
  });

  /* =============================================================
     Dashboard: today-at-a-glance tiles + tab status dots
     ============================================================= */
  const GLANCE = [
    { tab: "calories", icon: "🔥", name: "Calories", c: "#F76707", t: "#FFF0E3" },
    { tab: "workout", icon: "🏋️", name: "Workout", c: "#7048E8", t: "#F0EBFF" },
    { tab: "steps", icon: "👟", name: "Steps", c: "#0CA678", t: "#E3FAF1" },
    { tab: "water", icon: "💧", name: "Water", c: "#1C7ED6", t: "#E5F2FF" },
    { tab: "dopamine", icon: "📵", name: "Cheap dopamine", c: "#D6336C", t: "#FFE8EF" },
    { tab: "weight", icon: "⚖️", name: "Weight", c: "#0B7285", t: "#E3FAFC" },
    { tab: "savings", icon: "💰", name: "Savings", c: "#2F9E44", t: "#EBFBEE" },
    { tab: "journal", icon: "📓", name: "Journal", c: "#AE3EC9", t: "#F8F0FC" }
  ];
  function tileInfo(tab, d) {
    const e = S.get(d) || {}, ev = S.evaluate(d, e), t = ev.t, live = d === S.todayISO();
    if (tab === "calories") {
      const v = e.calories, lo = t.calories - t.calTol;
      if (v == null) return { state: "none", chip: "Not logged", val: "—", unit: `/ ${nf.format(t.calories)} kcal`, pct: 0 };
      if (ev.res.calories) return { state: "hit", chip: "✓ On target", val: nf.format(v), unit: `/ ${nf.format(t.calories)} kcal`, pct: v / t.calories };
      if (v < lo) return { state: live ? "none" : "miss", chip: live ? `${nf.format(lo - v)} to go` : "✗ Under", val: nf.format(v), unit: `/ ${nf.format(t.calories)} kcal`, pct: v / t.calories };
      return { state: "miss", chip: "✗ Over", val: nf.format(v), unit: `/ ${nf.format(t.calories)} kcal`, pct: 1 };
    }
    if (tab === "workout") {
      if (t.rest) return { state: "rest", chip: "😴 Rest day", val: "Rest", unit: t.isSun ? "Sunday" : "Thursday", pct: 1 };
      const name = SPLIT[e.workoutType || S.suggestedSplit(d)].replace(/^\S+\s/, "");
      if (e.workoutDone === true) return { state: "hit", chip: "✓ Done", val: name, unit: "", pct: 1 };
      if (e.workoutDone === false) return { state: "miss", chip: "✗ Skipped", val: name, unit: "", pct: 0 };
      return { state: "none", chip: "To do", val: name, unit: "", pct: 0 };
    }
    if (tab === "steps") {
      const v = e.steps, [lo, hi] = t.steps, unit = `/ ${lo / 1000}k`;
      if (v == null) return { state: "none", chip: "Not logged", val: "—", unit, pct: 0 };
      if (v >= lo) return { state: "hit", chip: v >= hi ? "🚀 Stretch" : "✓ Goal", val: nf.format(v), unit, pct: 1 };
      return { state: live ? "none" : "miss", chip: live ? `${nf.format(lo - v)} to go` : "✗ Short", val: nf.format(v), unit, pct: v / lo };
    }
    if (tab === "water") {
      const v = e.water, lo = t.water[0], unit = `/ ${lo} L`;
      if (v == null) return { state: "none", chip: "Not logged", val: "—", unit, pct: 0 };
      if (v >= lo) return { state: "hit", chip: v >= t.water[1] ? "🐳 Full" : "✓ Goal", val: fmtL(v), unit, pct: 1 };
      return { state: live ? "none" : "miss", chip: live ? `${fmtL(Math.round((lo - v) * 100) / 100)} L to go` : "✗ Short", val: fmtL(v), unit, pct: v / lo };
    }
    if (tab === "dopamine") {
      if (t.dopamineAllowed) return { state: "rest", chip: "🎉 Free day", val: "Free", unit: "Sunday", pct: 1 };
      if (e.dopamine === false) return { state: "hit", chip: "✓ Clean", val: "Clean", unit: "", pct: 1 };
      if (e.dopamine === true) return { state: "miss", chip: "✗ Slipped", val: "Slipped", unit: "", pct: 0 };
      return { state: "none", chip: "Unanswered", val: "?", unit: "", pct: 0 };
    }
    if (tab === "weight") {
      const kg = e.weight ?? null;
      if (kg == null) return { state: "none", chip: "Optional", val: "None", unit: "today", pct: 0, dot: "" };
      const prev = lastWeightBefore(d), all = weighIns();
      const dir = weightDir(all.length ? all[0].kg : null);
      const prior = all.filter((x) => x.d < d).map((x) => x.kg);
      const record = prior.length && (dir < 0 ? kg < Math.min(...prior) : kg > Math.max(...prior));
      const g = wGoal(), start = all.length ? all[0].kg : kg;
      const pct = g != null && Math.abs(g - start) > 1e-6 ? Math.max(0, Math.min(1, (kg - start) / (g - start))) : 1;
      return { state: record ? "hit" : "logged", chip: record ? (dir < 0 ? "📉 New low" : "📈 New high") : prev ? `${signed(kg - prev.kg)} ${unit()}` : "📍 Start", val: fmtW(kg), unit: unit(), pct, dot: "n" };
    }
    if (tab === "journal") {
      const j = e.journal;
      if (!jHas(j)) return { state: "none", chip: "Not yet", val: "✏️", unit: "write a few lines", pct: 0 };
      const w = jWords(j);
      return { state: "hit", chip: "✓ Written", val: MOODS[j.mood] || "📝", unit: `${w} word${w === 1 ? "" : "s"}`, pct: 1 };
    }
    if (tab === "savings") {
      const v = e.saved ?? null, tier = tierOf(v), unit = `/ ${money(SV.daily)}`;
      if (v == null) return { state: "none", chip: "Not logged", val: "—", unit, pct: 0 };
      return { state: tier === "green" ? "hit" : tier === "yellow" ? "partial" : "miss", chip: `${TIER[tier].icon} ${tier === "green" ? "Goal hit" : tier === "yellow" ? "Partial" : TIER.red.label}`, val: money2(v), unit, pct: Math.min(1, v / SV.daily) };
    }
  }
  const DOT = { hit: "h", partial: "p", miss: "m", rest: "n" };
  let glanceIntro = true;
  function renderGlance(ev) {
    const days = [];
    for (let i = 6; i >= 0; i--) { const d = S.addDays(sel, -i); if (d >= C.startDate) days.push(d); }
    const box = $("#glance");
    box.innerHTML = GLANCE.map((g, k) => {
      const info = tileInfo(g.tab, sel);
      const week = days.map((d) => { const x = tileInfo(g.tab, d); return x.dot !== undefined ? x.dot : DOT[x.state] || ""; });
      const hits = week.filter((c) => c === "h").length;
      return `<button type="button" class="gl-tile" data-go="${g.tab}" data-state="${info.state}" style="--c:${g.c};--tint:${g.t};${glanceIntro ? `animation-delay:${k * 70}ms` : "animation:none"}">
        <div class="gl-top"><span class="gl-ico">${g.icon}</span><span>${g.name}</span><span class="gl-chip">${info.chip}</span></div>
        <div class="gl-val"><b>${info.val}</b> <span>${info.unit}</span></div>
        <div class="gl-bar"><i data-w="${Math.max(0, Math.min(1, info.pct)) * 100}"></i></div>
        <div class="gl-week">${week.map((c) => `<i class="${c}"></i>`).join("")}</div>
        <div class="gl-foot"><span>Last ${days.length} days</span><span>${g.tab === "weight" ? `${week.filter((c) => c).length} weigh-ins` : g.tab === "journal" ? `${hits} written` : `${hits} hit`}</span></div>
      </button>`;
    }).join("");
    glanceIntro = false;
    requestAnimationFrame(() => requestAnimationFrame(() => $$("#glance [data-w]").forEach((el) => (el.style.width = el.dataset.w + "%"))));
    GLANCE.forEach((g) => { const tab = $(`.tab[data-tab="${g.tab}"]`); if (tab) tab.dataset.state = tileInfo(g.tab, sel).state; });
    $('.tab[data-tab="dashboard"]').dataset.state = ev.perfect ? "hit" : "";
  }
  $("#glance").addEventListener("click", (e) => {
    const t = e.target.closest("[data-go]");
    if (t) { FX.sound("click"); location.hash = t.dataset.go; }
  });

  /* =============================================================
     Tabs
     ============================================================= */
  const TABS = $$(".tab").map((t) => t.dataset.tab);
  let curTab = null;
  function showTab(name, initial) {
    if (!TABS.includes(name)) name = "dashboard";
    const panel = $(`.panel[data-tab="${name}"]`);
    $$(".panel").forEach((p) => (p.hidden = p !== panel));
    const db = panel.querySelector('[data-slot="daybar"]');
    if (db) db.appendChild($("#daybar"));
    const rs = panel.querySelector('[data-slot="range"]');
    if (rs) rs.appendChild($("#rangeTabs"));
    $$(".tab").forEach((t) => t.setAttribute("aria-current", t.dataset.tab === name ? "page" : "false"));
    const active = $(`.tab[data-tab="${name}"]`), bar = $("#tabbar");
    bar.scrollTo({ left: active.offsetLeft - bar.clientWidth / 2 + active.offsetWidth / 2, behavior: initial ? "auto" : "smooth" });
    if (curTab !== name) {
      retrigger(panel, "enter");
      if (!initial) window.scrollTo({ top: 0, behavior: "auto" });
      if (!initial) FX.sound("click");
    }
    curTab = name;
    document.title = (name === "dashboard" ? "Project Feb" : `${active.textContent.trim()} · Project Feb`);
    renderDay();
    renderCharts(false);
    panel.querySelectorAll(".chart").forEach((c) => { c.classList.remove("in"); io.observe(c); });
  }
  addEventListener("hashchange", () => showTab(location.hash.slice(1)));

  /* =============================================================
     Savings card
     ============================================================= */
  $("#svGoal").textContent = `Goal ${money(SV.daily)}/day`;
  $("#svSetGoal").textContent = `🎯 ${money(SV.daily)}`;
  const scaleMax = Math.max(100, Math.ceil((SV.daily * 1.5) / 10) * 10);
  $("#zR").style.width = (SV.partialMin / scaleMax) * 100 + "%";
  $("#zY").style.width = ((SV.daily - SV.partialMin) / scaleMax) * 100 + "%";
  $("#zG").style.width = ((scaleMax - SV.daily) / scaleMax) * 100 + "%";
  $("#tsL1").style.left = (SV.partialMin / scaleMax) * 100 + "%"; $("#tsL1").textContent = money(SV.partialMin);
  $("#tsL2").style.left = (SV.daily / scaleMax) * 100 + "%"; $("#tsL2").textContent = money(SV.daily);

  function renderSavings() {
    const card = $("#saveCard");
    const v = (S.get(sel) || {}).saved ?? null;
    const tier = tierOf(v);
    card.dataset.tier = tier || "";
    card.classList.toggle("hit", tier === "green" || tier === "yellow");
    $("#svStamp").textContent = tier === "yellow" ? "Partial win" : "Goal hit!";
    animateNum($("#svVal"), v || 0, 1);
    setVal("#saveInput", v);
    const pin = $("#tsPin");
    pin.hidden = v == null;
    pin.style.left = (Math.min(v || 0, scaleMax) / scaleMax) * 100 + "%";
    pin.textContent = tier === "red" ? "😟" : "🐷";
    $("#svStatus").innerHTML = v == null ? `Log what you put away. ${money(SV.daily)} is the goal, ${money(SV.partialMin)}+ still counts.`
      : tier === "green" ? `<span class="ok">🟢 Goal hit!</span> ${v > SV.daily ? money2(v - SV.daily) + " extra in the bank." : "Right on target."}`
      : tier === "yellow" ? `🟡 Partial win. ${money2(SV.daily - v)} short of ${money(SV.daily)}.`
      : `<span class="no">🔴 Under ${money(SV.partialMin)}.</span> ${money2(SV.partialMin - v)} more makes it a partial win.`;

    // totals as of today
    const tdy = S.todayISO(), td = clampD(tdy);
    const period = savedThrough(tdy);
    const balance = startBalance() + period;
    const planDate = (S.get(td) || {}).saved != null ? td : S.addDays(td, -1);
    const plan = planThrough(planDate);
    const diff = period - plan;
    const T = totalTarget();
    animateNum($("#svTotal"), balance);
    $("#svOf").textContent = `of ${money(T)}`;
    $("#svPct").textContent = Math.min(100, Math.floor((balance / T) * 100)) + "%";
    const a = (startBalance() / T) * 100;
    $("#jbStart").style.width = a + "%";
    $("#jbNew").style.left = a + "%";
    $("#jbNew").style.width = (Math.max(0, Math.min(period, periodTarget())) / T) * 100 + "%";
    $("#jbPace").style.left = ((startBalance() + plan) / T) * 100 + "%";
    $("#svStart").textContent = money(startBalance());
    $("#svPeriod").textContent = `${money2(period)} of ${money(periodTarget())}`;
    $("#svPace").innerHTML = planDate < C.startDate ? "The plan starts today."
      : Math.abs(diff) < 0.5 ? "➖ Right on plan."
      : diff > 0 ? `<span class="good">▲ ${money(diff)} ahead of plan</span>` : `<span class="bad">▼ ${money(-diff)} behind plan</span>`;
    const left = Math.max(0, periodTarget() - period);
    const daysLeft = TOTAL - (DATES.indexOf(planDate) + 1);
    $("#svLeft").textContent = left <= 0 ? "🎉 Savings target reached."
      : daysLeft > 0 ? `${money(left)} left to save: ${money2(Math.ceil((left / daysLeft) * 100) / 100)} a day for the ${daysLeft} days remaining.`
      : `${money(left)} left to save.`;
    let g = 0, y = 0, r = 0;
    DATES.forEach((d) => { if (d > tdy) return; const t = tierOf((S.get(d) || {}).saved); if (t === "green") g++; else if (t === "yellow") y++; else if (t === "red") r++; });
    $("#tcG").textContent = g; $("#tcY").textContent = y; $("#tcR").textContent = r;
  }

  function onSaved(oldV, newV, balBefore) {
    if (newV == null) return;
    const piggy = $("#piggySvg"), card = $("#saveCard");
    if (newV > (oldV || 0)) retrigger(piggy, "drop");
    const t0 = tierOf(oldV), t1 = tierOf(newV);
    setTimeout(() => {
      if (t1 !== t0) {
        if (t1 === "green") {
          retrigger(card, "bump");
          FX.fromEl(piggy, { colors: ["#2F9E44", "#8CE99A", "#FFD43B", "#FFFFFF"], emoji: ["💰", "💵", "🪙", "🐷"], count: 110 });
          FX.sound("goal");
          FX.toast(`Saved ${money2(newV)}! Goal hit`, newV > SV.daily ? `${money2(newV - SV.daily)} extra in the bank` : "Right on target for today", "💰");
          sayMascot("Cha-ching! Piggy is happy 🐷💰");
        } else if (t1 === "yellow") {
          retrigger(card, "bump");
          FX.fromEl(piggy, { colors: ["#F59F00", "#FFD43B", "#FFFFFF"], emoji: ["🪙"], count: 55, power: 9 });
          FX.sound("goal");
          FX.toast(`Partial win: ${money2(newV)}`, `${money2(SV.daily - newV)} more hits the full ${money(SV.daily)}`, "🟡");
        } else {
          retrigger(piggy, "sad");
          FX.toast(`${money2(newV)} saved`, `Under ${money(SV.partialMin)} today. ${money2(SV.partialMin - newV)} more makes it a partial win.`, "🔴");
        }
      }
      const balAfter = startBalance() + savedThrough(S.todayISO());
      if (balBefore < totalTarget() && balAfter >= totalTarget()) { celebrateSavingsTarget(balAfter); return; }
      const stp = 1000;
      if (balAfter > balBefore && Math.floor(balAfter / stp) > Math.floor(balBefore / stp)) {
        setTimeout(() => {
          FX.rain(["💵", "💰", "🪙"], 45);
          FX.sound("badge");
          FX.toast(`${money(Math.floor(balAfter / stp) * stp)} saved in total!`, `${money(Math.max(0, totalTarget() - balAfter))} to go`, "🏦");
        }, 700);
      }
    }, 900);
  }

  function celebrateSavingsTarget(bal) {
    $("#medalBig").innerHTML = FX.medal({ icon: "🏦", color: "#8CE99A", ribbon: ["#2F9E44", "#FFD43B"], label: "SAVED" });
    $("#celebrateTitle").textContent = "Savings target reached!";
    $("#celebrateText").textContent = `${money(bal)} saved. The ${money(totalTarget())} goal is done.`;
    const dlg = $("#celebrate");
    if (!dlg.open) dlg.showModal();
    FX.sound("perfect");
    FX.rain(["💵", "💰", "🪙", "💎", "🐷", "🎉"], 90);
    FX.burst(innerWidth / 2, innerHeight / 2.4, { count: 160, power: 15 });
  }

  /* =============================================================
     Weigh-in card
     ============================================================= */
  let dialV = null;
  function setDial(kg) {
    const disc = $("#wDisc"), svg = $("#scaleSvg");
    svg.classList.toggle("idle", kg == null);
    const v = kg == null ? (unit() === "lb" ? 160 : 72) : Math.round(toU(kg) * 10) / 10;
    if (dialV === v && disc.childElementCount) return;
    const from = dialV == null || Math.abs(dialV - v) > 40 ? v + (dialV != null && dialV > v ? 12 : -12) : dialV;
    const a = Math.min(from, v) - 8, b = Math.max(from, v) + 8;
    let html = "";
    for (let x = Math.floor(a * 2); x <= Math.ceil(b * 2); x++) {
      const val = x / 2, ang = (val * 6).toFixed(2), whole = x % 2 === 0;
      html += `<line x1="110" y1="44" x2="110" y2="${whole ? 59 : 52}" class="${whole ? "l" : ""}" transform="rotate(${ang} 110 170)"/>`;
      if (whole && val % 5 === 0) html += `<text x="110" y="78" text-anchor="middle" transform="rotate(${ang} 110 170)">${val}</text>`;
    }
    disc.innerHTML = html;
    disc.style.transition = "none";
    disc.style.transform = `rotate(${-from * 6}deg)`;
    disc.getBoundingClientRect();
    disc.style.transition = "";
    disc.style.transform = `rotate(${-v * 6}deg)`;
    dialV = v;
  }

  function tweenW(el, to) {
    el.classList.toggle("none", to == null);
    el.nextElementSibling.hidden = to == null;
    if (to == null) { el.textContent = "No weigh-in yet"; el.dataset.v = ""; return; }
    const from = el.dataset.v === "" || el.dataset.v == null ? to - 6 : parseFloat(el.dataset.v);
    el.dataset.v = to;
    if (FX.reduce || Math.abs(from - to) < 0.05) { el.textContent = to.toFixed(1); return; }
    const t0 = performance.now(), dur = 1300;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      el.textContent = (from + (to - from) * e).toFixed(1);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderWeigh() {
    const card = $("#weighCard"), u = unit();
    const kg = (S.get(sel) || {}).weight ?? null;
    const prev = lastWeightBefore(sel);
    const all = weighIns();
    const latest = all.length ? all[all.length - 1] : null;
    const start = all.length ? all[0].kg : null;
    const dir = weightDir(start);
    const ds = (d) => fmtDate(d, { day: "numeric", month: "short" });

    $$("[data-unit]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.unit === u)));
    $$(".w-unit").forEach((el) => (el.textContent = u));
    $("#wInput").placeholder = u === "lb" ? "e.g. 180.4" : "e.g. 82.3";
    const shown = kg ?? prev?.kg ?? latest?.kg ?? null;
    setDial(shown);
    tweenW($("#wVal"), kg == null ? null : toU(kg));
    if (document.activeElement !== $("#wInput")) $("#wInput").value = shown == null ? "" : toU(shown).toFixed(1);
    $("#wSave").textContent = kg == null ? "⚖️ Log weigh-in" : "⚖️ Update weigh-in";

    let delta;
    if (kg != null && prev) {
      const d = kg - prev.kg;
      delta = Math.abs(toU(d)) < 0.05 ? `➖ Same as ${ds(prev.d)}`
        : `<span class="${d * dir > 0 ? "good" : "bad"}">${d < 0 ? "▼" : "▲"} ${Math.abs(toU(d)).toFixed(1)} ${u}</span> since ${ds(prev.d)}`;
    } else if (kg != null) delta = "📍 Starting point set";
    else if (prev) delta = `Last weigh-in: ${fmtW(prev.kg)} ${u} on ${ds(prev.d)}`;
    else delta = "Step on whenever you like. Mornings give the steadiest numbers.";
    $("#wDelta").innerHTML = delta;

    $("#wsStart").textContent = fmtW(start);
    $("#wsCur").textContent = fmtW(latest ? latest.kg : null);
    const ext = all.length ? (dir < 0 ? Math.min : Math.max)(...all.map((x) => x.kg)) : null;
    $("#wsLow").textContent = fmtW(ext);
    $("#wsLowLbl").textContent = dir < 0 ? "Lowest" : "Highest";
    const chg = latest ? latest.kg - start : null;
    $("#wsChg").innerHTML = chg == null ? "—"
      : `<span class="${Math.abs(toU(chg)) < 0.05 ? "" : chg * dir > 0 ? "good" : "bad"}">${signed(chg)}</span>`;

    const g = wGoal();
    if (document.activeElement !== $("#wGoalInput")) $("#wGoalInput").value = g == null ? "" : toU(g).toFixed(1);
    let pct = 0, gt = "Set a goal to track your progress";
    if (g != null && latest) {
      const total = g - start;
      pct = Math.abs(total) < 1e-6 ? 100 : Math.max(0, Math.min(1, (latest.kg - start) / total)) * 100;
      gt = reachedGoal(latest.kg, dir) ? "🎯 Goal reached!" : `${Math.abs(toU(g - latest.kg)).toFixed(1)} ${u} to go (${Math.round(pct)}%)`;
    } else if (g != null) gt = "Log a weigh-in to start the bar";
    $("#wGoalFill").style.width = pct + "%";
    $("#wGoalTxt").textContent = gt;
    CH.spark($("#wSpark"), all.map((x) => toU(x.kg)), g == null ? null : toU(g), "#0B7285");

    const prior = all.filter((x) => x.d < sel).map((x) => x.kg);
    const record = kg != null && prior.length > 0 && (dir < 0 ? kg < Math.min(...prior) : kg > Math.max(...prior));
    card.classList.toggle("hit", record);
    $("#wStamp").textContent = dir < 0 ? "New low!" : "New high!";
  }

  function sayMascot(text) {
    $("#bubble").textContent = text;
    retrigger($("#bubble"), "pop");
    retrigger($("#mascot"), "jump");
  }

  function commitWeight(kg) {
    if (isFuture(sel)) return;
    const u = unit();
    const old = (S.get(sel) || {}).weight ?? null;
    if (kg != null) kg = Math.round(kg * 1000) / 1000;
    if (kg != null && old != null && Math.abs(old - kg) < 0.005) {
      FX.toast("Already saved", `${fmtW(kg)} ${u} is logged for this day`, "⚖️");
      return;
    }
    const others = weighIns().filter((x) => x.d !== sel);
    const before = others.filter((x) => x.d < sel);
    const prev = lastWeightBefore(sel);
    const startKg = before.length ? before[0].kg : kg ?? (others[0] ? others[0].kg : null);
    const dir = weightDir(startKg);
    const goalWasHit = others.some((x) => reachedGoal(x.kg, dir)) || (old != null && reachedGoal(old, dir));

    S.setEntry(sel, { weight: kg });
    renderDay();
    scheduleRender();
    if (kg == null) return;

    const svg = $("#scaleSvg"), card = $("#weighCard");
    retrigger(svg, "stomp");
    FX.sound("click");
    floatText($("#wSave"), `${fmtW(kg)} ${u}`, "#0B7285");
    const isRecord = before.length > 0 && (dir < 0 ? kg < Math.min(...before.map((x) => x.kg)) : kg > Math.max(...before.map((x) => x.kg)));
    const ds = (d) => fmtDate(d, { day: "numeric", month: "short" });

    setTimeout(() => {
      if (reachedGoal(kg, dir) && !goalWasHit) { celebrateGoalWeight(kg); return; }
      if (isRecord) {
        retrigger(card, "bump");
        FX.fromEl(svg, { colors: ["#0B7285", "#66D9E8", "#FFD43B", "#FFFFFF"], emoji: dir < 0 ? ["📉", "⚖️", "✨", "⭐"] : ["📈", "⚖️", "💪", "⭐"], count: 100 });
        FX.sound("badge");
        FX.toast(dir < 0 ? "New low weight!" : "New high weight!", `${fmtW(kg)} ${u}, the ${dir < 0 ? "lightest" : "heaviest"} you've logged`, dir < 0 ? "📉" : "📈");
        sayMascot(dir < 0 ? "New low! The scale is moving 📉" : "New high! Gains incoming 📈");
      } else if (prev) {
        const d = kg - prev.kg, a = Math.abs(toU(d)).toFixed(1);
        if (Math.abs(toU(d)) < 0.05) FX.toast("Holding steady", `Same as ${ds(prev.d)}`, "➖");
        else if (d * dir > 0) {
          FX.toast(`${d < 0 ? "Down" : "Up"} ${a} ${u}`, `since ${ds(prev.d)}. Nice work.`, d < 0 ? "📉" : "📈");
          FX.sound("goal");
          FX.fromEl(svg, { colors: ["#0B7285", "#66D9E8", "#FFD43B"], emoji: ["✨"], count: 45, power: 8 });
        } else {
          FX.toast(`${d < 0 ? "Down" : "Up"} ${a} ${u}`, "Daily weight swings with water and salt. Watch the trend line.", "🌊");
        }
      } else {
        FX.toast("Starting weight logged", "Weigh in any day and your trend line fills in.", "📍");
        FX.sound("goal");
        FX.fromEl(svg, { colors: ["#0B7285", "#66D9E8", "#FFD43B"], emoji: ["⚖️", "✨"], count: 55, power: 9 });
      }
    }, 1000);
    setTimeout(() => checkBadges(true), 2200);
  }

  function celebrateGoalWeight(kg) {
    $("#medalBig").innerHTML = FX.medal({ icon: "🎯", color: "#66D9E8", ribbon: ["#0B7285", "#FFD43B"], label: "GOAL" });
    $("#celebrateTitle").textContent = "Goal weight reached!";
    $("#celebrateText").textContent = `${fmtW(kg)} ${unit()}. You set the target and you hit it.`;
    const dlg = $("#celebrate");
    if (!dlg.open) dlg.showModal();
    FX.sound("perfect");
    FX.rain(["🎯", "⚖️", "🏆", "🎉", "💪", "📉"], 80);
    FX.burst(innerWidth / 2, innerHeight / 2.4, { count: 160, power: 15 });
  }

  function perfectIndex(date) {
    let n = 0;
    for (const d of DATES) { if (d > date) break; if (S.evaluate(d, S.get(d)).perfect) n++; }
    return n;
  }

  function renderDayBadge(ev) {
    const t = ev.t, box = $("#dayBadge");
    const wasPerfect = box.classList.contains("perfect");
    box.classList.toggle("perfect", ev.perfect);
    if (ev.perfect) {
      if (wasPerfect && box.dataset.d === sel) return;
      const n = perfectIndex(sel);
      box.innerHTML = `${FX.medal({ icon: "🏆", color: "#FFD43B", label: "DAY " + (DATES.indexOf(sel) + 1) })}
        <h3>Perfect day!</h3><p class="muted">Medal ${n} of the journey. All five goals done.</p>`;
    } else {
      const todo = {
        calories: `Eat ${nf.format(t.calories)} kcal (±${t.calTol})`,
        workout: t.rest ? "Rest and recover" : `Finish ${(SPLIT[(S.get(sel) || {}).workoutType || S.suggestedSplit(sel)]).replace(/^\S+\s/, "").toLowerCase()}`,
        steps: `Walk ${nf.format(t.steps[0])}+ steps`,
        water: `Drink ${t.water[0]}+ L of water`,
        dopamine: t.dopamineAllowed ? "Free day for cheap dopamine" : "Skip cheap dopamine"
      };
      box.innerHTML = `<h3>${ev.logged ? ev.hits : 0} of 5 goals</h3>
        <p class="muted">Finish all five to earn today's medal.</p>
        <ul class="todo-list">${METRICS.map((m) => {
          const done = ev.logged && ev.res[m.key] === true;
          return `<li class="${done ? "done" : ""}"><span>${done ? "✅" : m.icon}</span>${todo[m.key]}</li>`;
        }).join("")}</ul>`;
    }
    box.dataset.d = sel;
  }

  /* =============================================================
     Commit + celebrations
     ============================================================= */
  function commit(patch) {
    if (isFuture(sel)) return;
    const before = S.evaluate(sel, S.get(sel));
    const savedBefore = (S.get(sel) || {}).saved ?? null;
    const balBefore = startBalance() + savedThrough(S.todayISO());
    S.setEntry(sel, patch);
    const after = S.evaluate(sel, S.get(sel));
    renderDay();
    scheduleRender();
    let delay = 0;
    METRICS.forEach((m) => {
      if (after.res[m.key] === true && before.res[m.key] !== true) {
        setTimeout(() => celebrateMetric(m), delay); delay += 350;
      }
    });
    if ("saved" in patch) onSaved(savedBefore, (S.get(sel) || {}).saved ?? null, balBefore);
    if (after.perfect && !before.perfect) setTimeout(celebratePerfect, delay + 500);
    setTimeout(() => checkBadges(true), delay + 900);
  }

  const HIT_LINES = {
    calories: ["Fuel dialled in.", "Right on the money.", "Macros who? You nailed it."],
    workout: ["Gains secured.", "Another session in the bank.", "Strong work today."],
    steps: ["Legs of steel.", "Step goal crushed.", "Walking legend."],
    water: ["Hydration station.", "Basically a fish now.", "Water goal complete."],
    dopamine: ["Brain = protected.", "Monk mode engaged.", "Discipline beats dopamine."]
  };
  function celebrateMetric(m) {
    const card = $(`.card[data-metric="${m.key}"]`);
    retrigger(card, "bump");
    FX.fromEl(card, { colors: [m.color, "#FFD43B", "#FFFFFF", "#182039"], emoji: [m.icon, "⭐", "✨"], count: 70 });
    FX.sound("goal");
    const l = HIT_LINES[m.key];
    FX.toast(`${m.name} goal hit!`, l[(Math.random() * l.length) | 0], m.icon);
    retrigger($("#mascot"), "jump");
  }
  function celebratePerfect() {
    const n = perfectIndex(sel);
    $("#medalBig").innerHTML = FX.medal({ icon: "🏆", color: "#FFD43B", label: "DAY " + (DATES.indexOf(sel) + 1) });
    $("#celebrateTitle").textContent = "Perfect day!";
    $("#celebrateText").textContent = n === 1 ? "Your first medal of the journey. All five goals done." : `Medal number ${n}. All five goals done.`;
    const dlg = $("#celebrate");
    if (!dlg.open) dlg.showModal();
    FX.sound("perfect");
    FX.rain(["⭐", "🏆", "🔥", "💪", "🎉", "🥇"], 70);
    FX.burst(innerWidth / 2, innerHeight / 2.4, { count: 160, power: 15 });
    setMascot(S.evaluate(sel, S.get(sel)), true);
  }

  function checkBadges(announce) {
    const st = computeStats();
    const list = evalBadges(st);
    const prefs = S.prefs();
    let seen = prefs.seenBadges;
    const unlocked = list.filter((b) => b.unlocked).map((b) => b.id);
    if (!Array.isArray(seen)) { S.setPrefs({ seenBadges: unlocked }); renderBadges(list, []); return; }
    const fresh = unlocked.filter((id) => !seen.includes(id));
    if (fresh.length) S.setPrefs({ seenBadges: [...new Set([...seen, ...fresh])] });
    renderBadges(list, announce ? fresh : []);
    if (announce) fresh.forEach((id, i) => {
      const b = list.find((x) => x.id === id);
      setTimeout(() => {
        FX.toast(`Badge unlocked: ${b.name}`, b.desc, b.icon);
        FX.sound("badge");
        FX.burst(innerWidth - 160, innerHeight - 80, { colors: [b.color, "#FFD43B", "#fff"], count: 50, power: 9, emoji: [b.icon] });
      }, i * 900);
    });
  }

  function renderBadges(list, fresh = []) {
    $("#badgeCount").textContent = `${list.filter((b) => b.unlocked).length} of ${list.length} unlocked`;
    $("#badgeGrid").innerHTML = list.map((b) => {
      const ribbon = [b.color, "#182039"];
      const progTxt = b.fmt ? `${b.fmt(Math.min(b.val, b.goal))} / ${b.fmt(b.goal)}` : b.goal >= 1000 ? `${nf.format(Math.min(b.val, b.goal))} / ${nf.format(b.goal)}` : `${Math.min(b.val, b.goal)} / ${b.goal}`;
      return `<div class="badge ${b.unlocked ? "unlocked" : "locked"} ${fresh.includes(b.id) ? "new" : ""}" title="${b.desc}">
        ${FX.medal({ icon: b.icon, color: b.color, ribbon })}
        <h4>${b.name}</h4><p>${b.desc}</p>
        ${b.unlocked ? `<p><b>Unlocked ✓</b></p>` : `<div class="prog"><div style="width:${b.progress * 100}%"></div></div><p>${progTxt}</p>`}
      </div>`;
    }).join("");
  }

  /* =============================================================
     Charts
     ============================================================= */
  function rangeDates() {
    if (range === "all") return DATES;
    const n = +range;
    const endIdx = DATES.indexOf(today());
    const start = Math.max(0, Math.min(endIdx - n + 1, TOTAL - n));
    return DATES.slice(start, start + n);
  }
  const shortLbl = (d) => fmtDate(d, { day: "numeric", month: "short" });
  const tipHead = (d) => `<b>${fmtDate(d, { weekday: "short", day: "numeric", month: "short" })}</b>`;
  const row = (a, b) => `<div class="tt-row"><span>${a}</span><span>${b}</span></div>`;

  function legend(key) {
    const c = { calories: "#F76707", steps: "#0CA678", water: "#1C7ED6" }[key];
    if (key === "savings") return `<span><i style="background:#2F9E44"></i>${money(SV.daily)}+ goal hit</span><span><i style="background:#F59F00"></i>${money(SV.partialMin)}–${money(SV.daily - 1)} partial</span><span><i style="background:#E03131"></i>Under ${money(SV.partialMin)}</span><span><i class="sw-line"></i>${money(SV.daily)} goal</span><span><i class="sw-trend"></i>7-day average</span>`;
    if (key === "savecum") return `<span><i class="sw-trend" style="border-color:#2F9E44"></i>Saved since ${fmtDate(C.startDate, { day: "numeric", month: "short" })}</span><span><i class="sw-line"></i>Plan (${money2(Math.round(planPerDay() * 100) / 100)}/day)</span><span><i class="sw-line" style="border-color:#F59F00"></i>Today</span>`;
    if (key === "weight") return `<span><i class="sw-dot"></i>Weigh-in</span><span><i class="sw-trend" style="border-color:#0B7285"></i>Smoothed trend</span><span><i class="sw-line" style="border-color:#2B8A3E"></i>Goal weight</span><span><i class="sw-line" style="border-color:#F59F00"></i>Today</span>`;
    if (key === "score") return `<span>📈 Goals hit per day (0–5)</span><span>⭐ Perfect day</span><span><i class="sw-line" style="border-color:#F59F00"></i>Today</span>`;
    const bandTxt = key === "calories" ? "Target range (±100)" : "Goal to stretch goal";
    const lineTxt = key === "calories" ? "Target" : "Minimum goal";
    return `<span><i style="background:${c}"></i>Goal hit</span>
      <span><i class="sw-miss" style="border-color:${c};background:${c}22"></i>Missed</span>
      <span><i class="sw-band" style="background:${c}"></i>${bandTxt}</span>
      <span><i class="sw-line"></i>${lineTxt}</span>
      <span><i class="sw-trend"></i>7-day average</span>`;
  }
  ["calories", "steps", "water", "score", "weight", "savings", "savecum"].forEach((k) => ($(`[data-legend="${k}"]`).innerHTML = legend(k)));

  function renderCharts(quiet) {
    const ds = rangeDates();
    const tdy = S.todayISO();
    const todayIndex = ds.indexOf(tdy);
    const evs = ds.map((d) => S.evaluate(d, S.get(d)));
    const past = ds.map((d, i) => ({ d, ev: evs[i], e: S.get(d) || {} })).filter((x) => x.d <= tdy);

    /* calories */
    const calRows = ds.map((d, i) => {
      const t = evs[i].t, e = S.get(d) || {};
      return { date: d, short: shortLbl(d), actual: e.calories ?? null, target: t.calories, lo: t.calories - t.calTol, hi: t.calories + t.calTol, ok: evs[i].res.calories };
    });
    CH.metric($("#chCal"), calRows, {
      name: "Calories", color: "#F76707", todayIndex, quiet, height: 260,
      tip: (r, ma) => tipHead(r.date) + row("Eaten", r.actual == null ? "—" : nf.format(r.actual) + " kcal") + row("Target", nf.format(r.target) + " kcal") + row("7-day avg", ma == null ? "—" : nf.format(Math.round(ma))) + (r.actual == null ? "" : r.ok ? `<div class="tt-ok">✓ On target</div>` : `<div class="tt-no">✗ Off target</div>`)
    });
    const calLogged = past.filter((x) => x.e.calories != null);
    $("#calSum").textContent = calLogged.length
      ? `On target ${calLogged.filter((x) => x.ev.res.calories).length} of ${calLogged.length} logged days, averaging ${nf.format(Math.round(calLogged.reduce((a, x) => a + x.e.calories, 0) / calLogged.length))} kcal`
      : "Targets: 1,850 most days, 1,050 on Thursday, 3,050 on Sunday";

    /* steps */
    const stepRows = ds.map((d, i) => {
      const t = evs[i].t, e = S.get(d) || {};
      return { date: d, short: shortLbl(d), actual: e.steps ?? null, target: t.steps[0], lo: t.steps[0], hi: t.steps[1], ok: evs[i].res.steps };
    });
    CH.metric($("#chSteps"), stepRows, {
      name: "Steps", color: "#0CA678", todayIndex, quiet,
      tip: (r, ma) => tipHead(r.date) + row("Walked", r.actual == null ? "—" : nf.format(r.actual)) + row("Goal", `${nf.format(r.lo)}–${nf.format(r.hi)}`) + row("7-day avg", ma == null ? "—" : nf.format(Math.round(ma))) + (r.actual == null ? "" : r.ok ? `<div class="tt-ok">✓ Goal hit</div>` : `<div class="tt-no">✗ Missed</div>`)
    });
    const stLogged = past.filter((x) => x.e.steps != null);
    $("#stepsSum").textContent = stLogged.length
      ? `Goal hit ${stLogged.filter((x) => x.ev.res.steps).length} of ${stLogged.length} days, ${nf.format(Math.round(stLogged.reduce((a, x) => a + x.e.steps, 0) / stLogged.length))} a day on average`
      : "12k–15k a day, 7k–10k on Sunday";

    /* water */
    const waterRows = ds.map((d, i) => {
      const t = evs[i].t, e = S.get(d) || {};
      return { date: d, short: shortLbl(d), actual: e.water ?? null, target: t.water[0], lo: t.water[0], hi: t.water[1], ok: evs[i].res.water };
    });
    CH.metric($("#chWater"), waterRows, {
      name: "Water", color: "#1C7ED6", todayIndex, quiet, unitShort: " L",
      tip: (r, ma) => tipHead(r.date) + row("Drank", r.actual == null ? "—" : fmtL(r.actual) + " L") + row("Goal", "4–5 L") + row("7-day avg", ma == null ? "—" : fmtL(Math.round(ma * 100) / 100) + " L") + (r.actual == null ? "" : r.ok ? `<div class="tt-ok">✓ Goal hit</div>` : `<div class="tt-no">✗ Missed</div>`)
    });
    const wLogged = past.filter((x) => x.e.water != null);
    $("#waterSum").textContent = wLogged.length
      ? `Goal hit ${wLogged.filter((x) => x.ev.res.water).length} of ${wLogged.length} days, ${fmtL(Math.round((wLogged.reduce((a, x) => a + x.e.water, 0) / wLogged.length) * 100) / 100)} L a day on average`
      : "4–5 litres every day";

    /* score */
    const scoreRows = ds.map((d, i) => ({ date: d, short: shortLbl(d), score: d <= tdy ? evs[i].score : null, perfect: evs[i].perfect, ev: evs[i] }));
    CH.score($("#chScore"), scoreRows, {
      todayIndex, quiet, height: 300,
      tip: (r) => tipHead(r.date) + (r.score == null ? row("Score", isFuture(r.date) ? "upcoming" : "not logged")
        : row("Goals hit", `${r.ev.hits} / 5`) + METRICS.map((m) => row(`${m.icon} ${m.name}`, r.ev.res[m.key] === true ? "✓" : r.ev.res[m.key] === false ? "✗" : "—")).join("") + (r.perfect ? `<div class="tt-ok">⭐ Perfect day</div>` : ""))
    });
    const logged = past.filter((x) => x.ev.logged);
    $("#scoreSum").textContent = logged.length
      ? `${logged.filter((x) => x.ev.perfect).length} perfect days out of ${logged.length} logged in this range`
      : "Each logged day scores 0 to 5";

    /* workouts */
    const trainPast = past.filter((x) => !x.ev.t.rest);
    const done = trainPast.filter((x) => x.e.workoutDone === true);
    const counts = { push: 0, pull: 0, legs: 0 };
    done.forEach((x) => { counts[x.e.workoutType || S.suggestedSplit(x.d)]++; });
    const maxC = Math.max(1, ...Object.values(counts));
    $("#chWo").innerHTML = `<div class="hbars">${Object.entries(counts).map(([k, v]) => `
        <div class="hbar"><span>${SPLIT[k]}</span><div class="track2"><div class="fill2" data-w="${(v / maxC) * 100}"></div></div><b>${v}</b></div>`).join("")}</div>
      <div class="wo-progress"><div class="lbl"><span>Sessions done</span><span>${done.length} of ${trainPast.length} training days</span></div>
      <div class="bar2"><div data-w="${trainPast.length ? (done.length / trainPast.length) * 100 : 0}"></div></div></div>`;
    requestAnimationFrame(() => $$("#chWo [data-w]").forEach((el) => (el.style.width = el.dataset.w + "%")));
    $("#woSum").textContent = "Done sessions by split; Thursday and Sunday are rest";

    /* dopamine */
    const stripState = (d, ev, e) => isFuture(d) ? "future" : ev.t.dopamineAllowed ? "free" : e.dopamine === false ? "clean" : e.dopamine === true ? "slip" : "none";
    const sIcon = { future: "", free: "🎉", clean: "✓", slip: "📱", none: "" };
    const sTxt = { future: "Upcoming", free: "Sunday, allowed", clean: "Stayed clean", slip: "Gave in", none: "Not answered" };
    $("#chDope").innerHTML = `<div class="strip">${ds.map((d, i) => {
      const s = stripState(d, evs[i], S.get(d) || {});
      return `<button type="button" class="s ${s}" data-date="${d}" data-tt="${sTxt[s]}" aria-label="${shortLbl(d)}: ${sTxt[s]}">${sIcon[s]}</button>`;
    }).join("")}</div>`;

    $$("#chDope .s").forEach((b) => {
      b.addEventListener("pointerenter", (ev) => CH.tip.show(tipHead(b.dataset.date) + `<div>${b.dataset.tt}</div>`, ev));
      b.addEventListener("pointerleave", () => CH.tip.hide());
      if (!b.classList.contains("future")) b.addEventListener("click", () => pickDay(b.dataset.date));
    });
    $("#dopeSum").textContent = "Each square is a day; Sundays are free";

    /* radar */
    const rate = (list, key) => { const l = list.filter((x) => x.ev.res[key] !== null); return l.length ? l.filter((x) => x.ev.res[key]).length / l.length : null; };
    const lg = past.filter((x) => x.ev.logged);
    CH.radar($("#chRadar"), [
      { label: "Calories", icon: "🔥", color: "#F76707", value: rate(lg, "calories") },
      { label: "Workout", icon: "🏋️", color: "#7048E8", value: rate(lg.filter((x) => !x.ev.t.rest), "workout") },
      { label: "Steps", icon: "👟", color: "#0CA678", value: rate(lg, "steps") },
      { label: "Water", icon: "💧", color: "#1C7ED6", value: rate(lg, "water") },
      { label: "Clean", icon: "📵", color: "#D6336C", value: rate(lg.filter((x) => !x.ev.t.dopamineAllowed), "dopamine") }
    ], { quiet });

    /* savings */
    const svRows = ds.map((d) => {
      const v = d <= tdy ? (S.get(d) || {}).saved ?? null : null;
      return { date: d, short: shortLbl(d), actual: v, target: SV.daily, lo: SV.partialMin, hi: SV.daily, ok: true, tier: tierOf(v) };
    });
    CH.metric($("#chSave"), svRows, {
      name: "Savings", color: "#F59F00", prefix: "$", barColor: (r) => TIER[r.tier].color, todayIndex, quiet,
      tip: (r, ma) => tipHead(r.date) + row("Saved", r.actual == null ? "—" : money2(r.actual)) + row("Goal", money(SV.daily))
        + row("7-day avg", ma == null ? "—" : money2(Math.round(ma * 100) / 100))
        + (r.tier ? `<div class="${r.tier === "red" ? "tt-no" : "tt-ok"}">${TIER[r.tier].icon} ${TIER[r.tier].label}</div>` : "")
    });
    const svIn = svRows.filter((r) => r.actual != null);
    $("#saveSum").textContent = svIn.length
      ? `${svIn.filter((r) => r.tier === "green").length} goal days, ${svIn.filter((r) => r.tier === "yellow").length} partial, ${svIn.filter((r) => r.tier === "red").length} under ${money(SV.partialMin)}, ${money2(Math.round((sum(svIn.map((r) => r.actual)) / svIn.length) * 100) / 100)} a day on average`
      : `${money(SV.daily)} a day is the goal; ${money(SV.partialMin)}+ is a partial win`;

    let cum = 0;
    const cumMap = {};
    for (const d of DATES) { if (d > tdy) break; cum += (S.get(d) || {}).saved || 0; cumMap[d] = Math.round(cum * 100) / 100; }
    const anySaved = DATES.some((d) => d <= tdy && (S.get(d) || {}).saved != null);
    const cumRows = ds.map((d) => ({ date: d, short: shortLbl(d), cum: cumMap[d] ?? null, plan: planThrough(d), v: d <= tdy ? (S.get(d) || {}).saved ?? null : null }));
    CH.progress($("#chSaveCum"), cumRows, {
      name: "Savings vs plan", color: "#2F9E44", prefix: "$", any: anySaved, todayIndex, quiet,
      emptyText: "Log your first savings on the Today card",
      tip: (r) => tipHead(r.date) + row("Saved that day", r.v == null ? "—" : money2(r.v))
        + row("Since Dec 1", r.cum == null ? "upcoming" : money2(r.cum)) + row("Plan", money(r.plan))
        + (r.cum == null ? "" : r.cum >= r.plan ? `<div class="tt-ok">▲ ${money(r.cum - r.plan)} ahead</div>` : `<div class="tt-no">▼ ${money(r.plan - r.cum)} behind</div>`)
    });
    const per = savedThrough(tdy);
    $("#saveCumSum").textContent = `${money(startBalance() + per)} in total. ${money2(per)} of ${money(periodTarget())} saved since ${fmtDate(C.startDate, { day: "numeric", month: "short" })}`;

    /* weight */
    const u = unit(), gKg = wGoal();
    const allW = weighIns(tdy);
    const trend = weightTrend(allW);
    const prevOf = {};
    allW.forEach((x, i) => (prevOf[x.d] = i ? allW[i - 1] : null));
    const wDir = weightDir(allW.length ? allW[0].kg : null);
    const wRows = ds.map((d) => {
      const kg = d <= tdy ? (S.get(d) || {}).weight : null;
      return { date: d, short: shortLbl(d), kg: kg ?? null, w: kg != null ? toU(kg) : null, trend: trend[d] != null ? toU(trend[d]) : null };
    });
    CH.weight($("#chWeight"), wRows, {
      color: "#0B7285", goal: gKg == null ? null : toU(gKg), unit: u, dir: wDir, todayIndex, quiet,
      emptyText: "No weigh-ins in this range. Log one on the Today card.",
      tip: (r) => {
        if (r.kg == null) return tipHead(r.date) + row("Weigh-in", isFuture(r.date) ? "upcoming" : "none");
        const p = prevOf[r.date];
        return tipHead(r.date) + row("Weigh-in", `${r.w.toFixed(1)} ${u}`) + row("Trend", `${r.trend.toFixed(1)} ${u}`)
          + (p ? row("Since last", `${signed(r.kg - p.kg)} ${u}`) : `<div>📍 First weigh-in</div>`);
      }
    });
    if (allW.length) {
      const first = allW[0], last = allW[allW.length - 1];
      $("#weightSum").textContent = `${allW.length} weigh-in${allW.length === 1 ? "" : "s"}, ${signed(last.kg - first.kg)} ${u} since ${shortLbl(first.d)}`
        + (gKg != null ? (reachedGoal(last.kg, wDir) ? ". Goal reached 🎯" : `, ${Math.abs(toU(gKg - last.kg)).toFixed(1)} ${u} to goal`) : "");
    } else $("#weightSum").textContent = "Weigh in any day; the smoothed trend line filters out daily water swings";

    renderHeatmap(!quiet && !chartsAnimated);
  }

  function renderHeatmap(animate) {
    const tdy = S.todayISO();
    const cells = DATES.map((d) => {
      const ev = S.evaluate(d, S.get(d));
      const kg = (S.get(d) || {}).weight ?? null;
      const saved = d <= tdy ? (S.get(d) || {}).saved ?? null : null;
      return { date: d, dateObj: S.parse(d), future: d > tdy, hits: ev.logged ? ev.hits : null, perfect: ev.perfect, today: d === tdy, selected: d === sel, ev, kg, saved, weighed: kg != null && d <= tdy, journal: (S.get(d) || {}).journal };
    });
    CH.heatmap($("#heatmap"), cells, {
      animate,
      label: (c) => `${shortLbl(c.date)}: ${c.future ? "upcoming" : c.hits == null ? "not logged" : c.hits + " of 5 goals"}`,
      tip: (c) => tipHead(c.date) + (c.future ? `<div>Upcoming</div>` : c.hits == null ? `<div>Not logged</div>`
        : row("Goals hit", `${c.hits} / 5`) + `<div>${METRICS.map((m) => (c.ev.res[m.key] ? m.icon : "▫️")).join(" ")}</div>` + (c.perfect ? `<div class="tt-ok">⭐ Perfect day</div>` : ""))
        + (c.weighed ? row("⚖️ Weigh-in", `${fmtW(c.kg)} ${unit()}`) : "")
        + (c.saved != null ? row("💰 Saved", `${money2(c.saved)} ${TIER[tierOf(c.saved)].icon}`) : "")
        + (jHas(c.journal) ? row("📓 Journal", MOODS[c.journal.mood] || "written") : ""),
      onPick: pickDay
    });
  }

  function pickDay(d) {
    sel = clampD(d);
    renderDay();
    renderHeatmap(false);
    $("#daybar").scrollIntoView({ behavior: FX.reduce ? "auto" : "smooth", block: "start" });
  }

  /* =============================================================
     Sync UI
     ============================================================= */
  function renderSync(state) {
    const pill = $("#syncPill"), txt = $("#syncPill .txt");
    const c = S.ghCfg(), ready = S.ghReady();
    let s = "local", label = "Saved on this device";
    if (state === "busy" || S.syncing) { s = "busy"; label = "Syncing…"; }
    else if (state === "fail") { s = "fail"; label = "Sync failed"; }
    else if (ready && S.state.dirty) { s = "dirty"; label = "Unsynced changes"; }
    else if (ready && S.state.lastSync) { s = "ok"; label = `Synced ${ago(S.state.lastSync)}`; }
    pill.dataset.s = s; txt.textContent = label;
    $("#ghState").innerHTML = ready
      ? `Connected to <b>${c.owner}/${c.repo}</b> on <b>${c.branch}</b>. ${c.autoSync ? "Changes sync automatically." : "Press Sync now to push changes."}${S.state.lastSync ? ` Last sync ${ago(S.state.lastSync)}.` : ""}`
      : "Not connected yet. Connect once per browser to save your entries into the repo.";
    $("#syncBtn").disabled = !ready || S.syncing;
    $("#ghBtn").textContent = ready ? "Edit connection" : "Connect GitHub";
    const n = Object.keys(S.state.days).length;
    $("#dataStats").textContent = `${n} day${n === 1 ? "" : "s"} stored. ${S.state.source === "file" ? "Loaded from data/progress.json plus this browser." : "Running from this browser only (data file not reachable)."}`;
  }

  S.on((type, payload) => {
    if (type === "sync-start") renderSync("busy");
    else if (type === "sync-ok") { renderSync(); FX.toast("Synced to GitHub", "data/progress.json is up to date", "🐙"); }
    else if (type === "sync-fail") { renderSync("fail"); FX.toast("Sync failed", payload?.message || "Unknown error", "⚠️"); }
    else renderSync();
  });

  /* =============================================================
     Rendering orchestration
     ============================================================= */
  let rTimer = null;
  function scheduleRender() {
    clearTimeout(rTimer);
    rTimer = setTimeout(() => {
      const st = computeStats();
      renderKPIs(st); renderTrack(st); renderCharts(true);
    }, 200);
  }
  function renderAll() {
    const st = computeStats();
    renderKPIs(st); renderTrack(st); renderDay(); renderCharts(!chartsAnimated ? false : true); checkBadges(false); renderSync();
  }

  /* =============================================================
     Events
     ============================================================= */
  $$("[data-add]").forEach((b) => b.addEventListener("click", () => {
    const [key, d] = b.dataset.add.split(":");
    const delta = parseFloat(d);
    const cur = (S.get(sel) || {})[key] || 0;
    const next = Math.max(0, key === "water" || key === "saved" ? Math.round((cur + delta) * 100) / 100 : Math.round(cur + delta));
    FX.sound("click");
    const a = Math.abs(delta);
    const label = key === "saved" ? `$${a}` : key === "water" ? (a < 1 ? `${a * 1000} ml` : `${a} L`) : a >= 1000 ? `${a / 1000}k` : `${a}`;
    floatText(b, `${delta > 0 ? "+" : "−"}${label}`, getComputedStyle(b.closest(".card")).getPropertyValue("--c"));
    commit({ [key]: next });
  }));

  const inputMap = { "#calInput": ["calories", (v) => Math.round(v)], "#stepsInput": ["steps", (v) => Math.round(v)], "#waterInput": ["water", (v) => Math.round(v * 100) / 100], "#saveInput": ["saved", (v) => Math.round(v * 100) / 100] };
  Object.entries(inputMap).forEach(([q, [key, norm]]) => {
    const el = $(q);
    let t = null;
    const apply = () => {
      clearTimeout(t);
      const raw = el.value.trim();
      const val = raw === "" ? null : Math.max(0, norm(parseFloat(raw)));
      if (raw !== "" && isNaN(val)) return;
      if ((S.get(sel) || {})[key] === val || ((S.get(sel) || {})[key] == null && val == null)) return;
      commit({ [key]: val });
    };
    el.addEventListener("input", () => { clearTimeout(t); t = setTimeout(apply, 900); });
    el.addEventListener("change", apply);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") { apply(); el.blur(); } });
  });

  $$("[data-clear]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.clear;
    commit(k === "workout" ? { workoutDone: null, workoutType: null } : { [k]: null });
  }));

  $$("[data-set]").forEach((b) => b.addEventListener("click", () => {
    const [k, raw] = b.dataset.set.split(":");
    const v = raw === "goal" ? SV.daily : parseFloat(raw);
    FX.sound("click");
    floatText(b, money(v), "#2F9E44");
    commit({ [k]: v });
  }));

  const wIn = $("#wInput");
  $$("[data-wadd]").forEach((b) => b.addEventListener("click", () => {
    const base = parseFloat(wIn.value);
    const cur = isNaN(base) ? (unit() === "lb" ? 160 : 72) : base;
    const next = Math.max(0, Math.round((cur + parseFloat(b.dataset.wadd)) * 10) / 10);
    wIn.value = next.toFixed(1);
    setDial(toKg(next));
    FX.sound("click");
  }));
  let wTimer = null;
  wIn.addEventListener("input", () => {
    clearTimeout(wTimer);
    wTimer = setTimeout(() => { const v = parseFloat(wIn.value); if (v > 0) setDial(toKg(v)); }, 250);
  });
  const saveWeight = () => {
    const kg = toKg(parseFloat(wIn.value));
    if (!(kg >= 25 && kg <= 350)) {
      FX.toast("Check that number", `Enter your weight in ${unit()}, like ${unit() === "lb" ? "180.4" : "82.3"}`, "⚠️");
      retrigger($("#weighCard"), "shake");
      return;
    }
    commitWeight(kg);
  };
  $("#wSave").addEventListener("click", saveWeight);
  wIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveWeight(); } });
  $$("[data-unit]").forEach((b) => b.addEventListener("click", () => {
    if (unit() === b.dataset.unit) return;
    S.setSetting("weightUnit", b.dataset.unit);
    FX.sound("click");
    renderAll();
  }));
  $("#wGoalInput").addEventListener("change", (e) => {
    const v = parseFloat(e.target.value);
    const kg = isNaN(v) || v <= 0 ? null : toKg(v);
    if (kg != null && (kg < 25 || kg > 350)) { FX.toast("Check that number", `Goal weight should be in ${unit()}`, "⚠️"); return; }
    S.setSetting("weightGoalKg", kg == null ? null : Math.round(kg * 1000) / 1000);
    renderAll();
    setTimeout(() => checkBadges(true), 600);
    FX.toast(kg == null ? "Goal weight cleared" : "Goal weight set", kg == null ? "" : `${v.toFixed(1)} ${unit()}. The bar and chart now track it.`, "🎯");
  });

  $("#woType").addEventListener("change", (e) => commit({ workoutType: e.target.value }));
  $$("[data-wo]").forEach((b) => b.addEventListener("click", () => {
    const done = b.dataset.wo === "1";
    if (!done) FX.sound("oops");
    commit({ workoutDone: done, workoutType: $("#woType").value });
  }));
  $$("[data-dope]").forEach((b) => {
    if (b.dataset.dope === "1") b.classList.add("bad");
    b.addEventListener("click", () => {
      const yes = b.dataset.dope === "1";
      if (yes && !S.targetsFor(sel).dopamineAllowed) { FX.sound("oops"); retrigger(b.closest(".card"), "shake"); }
      commit({ dopamine: yes });
    });
  });

  $("#prevDay").addEventListener("click", () => { sel = S.addDays(sel, -1); renderDay(); renderHeatmap(false); });
  $("#nextDay").addEventListener("click", () => { sel = S.addDays(sel, 1); renderDay(); renderHeatmap(false); });
  $("#jumpToday").addEventListener("click", () => { sel = today(); renderDay(); renderHeatmap(false); });

  $$("[data-range]").forEach((b) => {
    b.setAttribute("aria-selected", String(b.dataset.range === range));
    b.addEventListener("click", () => {
      range = b.dataset.range;
      $$("[data-range]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      FX.sound("click");
      renderCharts(false);
    });
  });

  $("#mascot").addEventListener("click", (ev) => {
    retrigger($("#mascot"), "jump");
    FX.burst(ev.clientX, ev.clientY, { count: 30, power: 8, emoji: ["⭐", "💪", "🔥"] });
    FX.sound("click");
    setMascot(S.evaluate(sel, S.get(sel)), true);
  });

  const soundBtn = $("#soundBtn");
  const paintSound = () => { const m = S.prefs().muted === true; soundBtn.textContent = m ? "🔇" : "🔊"; soundBtn.setAttribute("aria-pressed", String(!m)); soundBtn.title = m ? "Sound off" : "Sound on"; };
  soundBtn.addEventListener("click", () => { S.setPrefs({ muted: !(S.prefs().muted === true) }); paintSound(); FX.sound("click"); });
  paintSound();

  $("#syncPill").addEventListener("click", () => { location.hash = "data"; });
  $("#logoutBtn").addEventListener("click", () => {
    if (confirm("Log out of Project Feb on this browser? Your entries stay saved here.")) PF_AUTH.logout();
  });
  const jInc = $("#jInclude");
  jInc.checked = S.prefs().includeJournal === true;
  jInc.addEventListener("change", () => {
    S.setPrefs({ includeJournal: jInc.checked });
    FX.toast(jInc.checked ? "Journal will be included" : "Journal kept private", jInc.checked ? "Exports and GitHub sync now contain your entries" : "Exports and sync leave journal entries out", "📓");
  });

  $("#exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(S.exportObj(), null, 2) + "\n"], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "progress.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    FX.toast("Downloaded progress.json", "Commit it to data/ in your repo", "💾");
  });
  $("#importInput").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      S.importObj(JSON.parse(await f.text()));
      renderAll();
      FX.toast("Import complete", "Merged with what's already here", "📥");
    } catch (err) { FX.toast("Import failed", err.message, "⚠️"); }
    e.target.value = "";
  });

  const ghDialog = $("#ghDialog"), ghForm = $("#ghForm");
  $("#ghBtn").addEventListener("click", () => {
    const c = S.ghCfg();
    ["owner", "repo", "branch", "path", "token"].forEach((k) => (ghForm.elements[k].value = c[k] || (k === "branch" ? "main" : k === "path" ? C.dataPath : "")));
    ghForm.elements.autoSync.checked = c.autoSync !== false;
    ghDialog.showModal();
  });
  ghDialog.addEventListener("close", async () => {
    if (ghDialog.returnValue !== "save") return;
    const f = ghForm.elements;
    S.setGhCfg({ owner: f.owner.value.trim(), repo: f.repo.value.trim(), branch: f.branch.value.trim() || "main", path: f.path.value.trim() || C.dataPath, token: f.token.value.trim(), autoSync: f.autoSync.checked });
    renderSync();
    if (S.ghReady()) S.sync().catch(() => {});
  });
  $("#syncBtn").addEventListener("click", () => S.sync().catch(() => {}));

  // animate charts when they first scroll into view
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
  }, { threshold: 0.15 });
  $$(".chart").forEach((c) => io.observe(c));
  new IntersectionObserver((entries, obs) => {
    if (entries[0].isIntersecting) { chartsAnimated = true; renderHeatmap(true); obs.disconnect(); }
  }, { threshold: 0.2 }).observe($("#heatmap"));

  let rz = null;
  addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => renderCharts(true), 200); });

  // roll over at midnight
  let lastToday = S.todayISO();
  setInterval(() => {
    const t = S.todayISO();
    if (t !== lastToday) { if (sel === clampD(lastToday)) sel = today(); lastToday = t; renderAll(); }
    renderSync();
  }, 60000);

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  /* =============================================================
     Boot
     ============================================================= */
  tickCountdown();
  setInterval(tickCountdown, 1000);
  await PF_AUTH.ready;
  await S.load();
  sel = today();
  renderAll();
  showTab(location.hash.slice(1) || "dashboard", true);
  document.body.classList.add("ready");
})();
