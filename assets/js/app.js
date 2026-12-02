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
    const wl = weighIns(tdy);
    const wStart = wl.length ? wl[0].kg : null, wCur = wl.length ? wl[wl.length - 1].kg : null;
    const wDir = weightDir(wStart);
    return {
      weighInCount: wl.length, wStart, wCur,
      lostKg: wl.length ? Math.max(0, wStart - wCur) : 0,
      goalHit: wl.some((x) => reachedGoal(x.kg, wDir)) ? 1 : 0,
      ev, perfect, logged, steps, water, workouts, thuHits, sunHits, ironWeeks, dayNum,
      avgHits: logged ? hitsSum / logged : 0,
      streak: perfRun.current, best: perfRun.best,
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
      ["⚖️", st.wCur == null ? "—" : signed(st.wCur - st.wStart), st.wCur == null ? "no weigh-ins yet" : `${unit()} since first weigh-in`]
    ];
    $("#kpis").innerHTML = tiles.map(([i, v, l]) => `<div class="kpi"><span class="k-ico">${i}</span><strong>${v}</strong><span>${l}</span></div>`).join("");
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
  ["calories", "steps", "water", "score", "weight"].forEach((k) => ($(`[data-legend="${k}"]`).innerHTML = legend(k)));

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
    const dPast = past.filter((x) => !x.ev.t.dopamineAllowed && x.e.dopamine != null);
    const st = computeStats();
    $("#chDope").insertAdjacentHTML("beforeend", `<div class="strip-stats">
      <div><b>${dPast.filter((x) => x.e.dopamine === false).length}</b><span>clean days</span></div>
      <div><b>${dPast.filter((x) => x.e.dopamine === true).length}</b><span>slips</span></div>
      <div><b>${st.monkCurrent}</b><span>current clean streak</span></div>
      <div><b>${st.monkBest}</b><span>best clean streak</span></div></div>`);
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
      return { date: d, dateObj: S.parse(d), future: d > tdy, hits: ev.logged ? ev.hits : null, perfect: ev.perfect, today: d === tdy, selected: d === sel, ev, kg, weighed: kg != null && d <= tdy };
    });
    CH.heatmap($("#heatmap"), cells, {
      animate,
      label: (c) => `${shortLbl(c.date)}: ${c.future ? "upcoming" : c.hits == null ? "not logged" : c.hits + " of 5 goals"}`,
      tip: (c) => tipHead(c.date) + (c.future ? `<div>Upcoming</div>` : c.hits == null ? `<div>Not logged</div>`
        : row("Goals hit", `${c.hits} / 5`) + `<div>${METRICS.map((m) => (c.ev.res[m.key] ? m.icon : "▫️")).join(" ")}</div>` + (c.perfect ? `<div class="tt-ok">⭐ Perfect day</div>` : ""))
        + (c.weighed ? row("⚖️ Weigh-in", `${fmtW(c.kg)} ${unit()}`) : ""),
      onPick: pickDay
    });
  }

  function pickDay(d) {
    sel = clampD(d);
    renderDay();
    renderHeatmap(false);
    $("#today").scrollIntoView({ behavior: FX.reduce ? "auto" : "smooth" });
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
    const next = Math.max(0, key === "water" ? Math.round((cur + delta) * 100) / 100 : Math.round(cur + delta));
    FX.sound("click");
    const a = Math.abs(delta);
    const label = key === "water" ? (a < 1 ? `${a * 1000} ml` : `${a} L`) : a >= 1000 ? `${a / 1000}k` : `${a}`;
    floatText(b, `${delta > 0 ? "+" : "−"}${label}`, getComputedStyle(b.closest(".card")).getPropertyValue("--c"));
    commit({ [key]: next });
  }));

  const inputMap = { "#calInput": ["calories", (v) => Math.round(v)], "#stepsInput": ["steps", (v) => Math.round(v)], "#waterInput": ["water", (v) => Math.round(v * 100) / 100] };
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

  $("#syncPill").addEventListener("click", () => $("#data").scrollIntoView({ behavior: "smooth" }));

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
  await S.load();
  sel = today();
  renderAll();
  document.body.classList.add("ready");
})();
