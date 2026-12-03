/* ------------------------------------------------------------------
   Store: static JSON file (data/progress.json) + localStorage overlay
   + optional GitHub commit sync. Each day carries a timestamp (ts),
   so merges always keep the newest version of every day.
   ------------------------------------------------------------------ */
(function () {
  const C = window.PF_CONFIG;
  const LS_DATA = "pf.progress.v1";
  const LS_GH = "pf.github.v1";
  const LS_PREFS = "pf.prefs.v1";

  const state = { days: {}, settings: {}, dirty: false, lastSync: null, source: "empty" };
  const listeners = new Set();

  /* ---------- dates (always local, never UTC) ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const todayISO = () => iso(new Date());
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

  let _all = null;
  function allDates() {
    if (_all) return _all;
    _all = [];
    for (let s = C.startDate; s <= C.endDate; s = addDays(s, 1)) _all.push(s);
    return _all;
  }

  /* ---------- targets & rules ---------- */
  function targetsFor(date) {
    const dow = parse(date).getDay();
    const isSun = dow === 0, isThu = dow === 4;
    return {
      dow, isSun, isThu,
      rest: C.restDays.includes(dow),
      calories: isSun ? C.calories.sunday : isThu ? C.calories.thursday : C.calories.normal,
      calTol: C.calorieTolerance,
      steps: isSun ? C.steps.sunday : C.steps.normal,
      water: C.water,
      dopamineAllowed: C.dopamineAllowedDays.includes(dow),
      kind: isSun ? "sunday" : isThu ? "thursday" : "training"
    };
  }

  function suggestedSplit(date) {
    let idx = 0;
    for (let s = C.startDate; s < date; s = addDays(s, 1)) if (!targetsFor(s).rest) idx++;
    return C.split[idx % C.split.length];
  }

  const has = (v) => v !== null && v !== undefined && v !== "";

  function isLogged(e) {
    return !!e && ["calories", "steps", "water", "workoutDone", "dopamine"].some((k) => has(e[k]));
  }

  function evaluate(date, e) {
    e = e || {};
    const t = targetsFor(date);
    const res = {
      calories: has(e.calories) ? Math.abs(e.calories - t.calories) <= t.calTol : null,
      workout: t.rest ? true : has(e.workoutDone) ? !!e.workoutDone : null,
      steps: has(e.steps) ? e.steps >= t.steps[0] : null,
      water: has(e.water) ? e.water >= t.water[0] : null,
      dopamine: t.dopamineAllowed ? true : has(e.dopamine) ? e.dopamine === false : null
    };
    const logged = isLogged(e);
    const hits = Object.values(res).filter((v) => v === true).length;
    return {
      t, res, logged, hits,
      score: logged ? hits / 5 : null,
      perfect: logged && hits === 5
    };
  }

  /* ---------- persistence ---------- */
  function merge(a = {}, b = {}) {
    const out = { ...a };
    for (const [d, e] of Object.entries(b)) {
      const cur = out[d];
      if (!cur) { out[d] = e; continue; }
      const win = (e.ts || 0) >= (cur.ts || 0) ? e : cur, lose = win === e ? cur : e;
      // journal entries may be left out of the shared file: never let that erase a local one
      out[d] = !win.journal && lose.journal ? { ...win, journal: lose.journal } : win;
    }
    return out;
  }

  // settings (unit, goal weight): newest whole object wins
  const mergeSettings = (a = {}, b = {}) => ((b.ts || 0) >= (a.ts || 0) ? { ...b } : { ...a });

  function readLocal() {
    try { return JSON.parse(localStorage.getItem(LS_DATA)) || null; } catch { return null; }
  }
  function saveLocal() {
    try {
      localStorage.setItem(LS_DATA, JSON.stringify({ days: state.days, settings: state.settings, dirty: state.dirty, lastSync: state.lastSync }));
    } catch { /* private mode: keep in memory */ }
  }

  async function load() {
    let seed = { days: {} };
    try {
      const r = await fetch(`${C.dataPath}?v=${Date.now()}`, { cache: "no-store" });
      if (r.ok) { seed = await r.json(); state.source = "file"; }
    } catch { /* opened from file:// or offline */ }
    const local = readLocal();
    state.days = merge(seed.days || {}, local?.days || {});
    state.settings = mergeSettings(seed.settings || {}, local?.settings || {});
    state.dirty = !!local?.dirty;
    state.lastSync = local?.lastSync || null;
    saveLocal();
    emit();
  }

  function get(date) { return state.days[date] || null; }

  function setEntry(date, patch) {
    const cur = state.days[date] || {};
    const next = { ...cur, ...patch, ts: Date.now() };
    for (const k of Object.keys(next)) if (next[k] === null || next[k] === undefined) delete next[k];
    state.days[date] = next;
    state.dirty = true;
    saveLocal();
    emit();
    maybeAutoSync();
  }

  function setSetting(key, value) {
    const next = { ...state.settings, [key]: value, ts: Date.now() };
    if (value === null || value === undefined) delete next[key];
    state.settings = next;
    state.dirty = true;
    saveLocal();
    emit();
    maybeAutoSync();
  }

  function exportObj(opts = {}) {
    const withJournal = opts.journal ?? prefs().includeJournal === true;
    const days = {};
    Object.keys(state.days).sort().forEach((k) => {
      const e = state.days[k];
      if (withJournal || !e.journal) { days[k] = e; return; }
      const { journal, ...rest } = e;
      days[k] = rest;
    });
    return { version: 1, startDate: C.startDate, endDate: C.endDate, updatedAt: new Date().toISOString(), settings: state.settings, days };
  }

  function importObj(obj) {
    if (!obj || typeof obj.days !== "object") throw new Error("That file has no \"days\" object.");
    state.days = merge(state.days, obj.days);
    state.settings = mergeSettings(state.settings, obj.settings || {});
    state.dirty = true;
    saveLocal();
    emit();
  }

  /* ---------- prefs ---------- */
  function prefs() { try { return JSON.parse(localStorage.getItem(LS_PREFS)) || {}; } catch { return {}; } }
  function setPrefs(p) { try { localStorage.setItem(LS_PREFS, JSON.stringify({ ...prefs(), ...p })); } catch {} }

  /* ---------- GitHub sync (Contents API) ---------- */
  function ghGuess() {
    const host = location.hostname;
    if (!host.endsWith("github.io")) return {};
    const owner = host.split(".")[0];
    const seg = location.pathname.split("/").filter(Boolean)[0];
    return { owner, repo: seg && !seg.includes(".") ? seg : host };
  }
  function ghCfg() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LS_GH)) || {}; } catch {}
    return { branch: "main", path: C.dataPath, autoSync: true, ...ghGuess(), ...saved };
  }
  function setGhCfg(c) { try { localStorage.setItem(LS_GH, JSON.stringify(c)); } catch {} }
  const ghReady = () => { const c = ghCfg(); return !!(c.owner && c.repo && c.token); };

  const b64encode = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin);
  };
  const b64decode = (b64) => {
    const bin = atob(b64.replace(/\s/g, ""));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  };

  let syncing = false;
  async function sync() {
    const c = ghCfg();
    if (!ghReady()) throw new Error("Connect GitHub first.");
    if (syncing) return;
    syncing = true; emit("sync-start");
    try {
      const url = `https://api.github.com/repos/${c.owner}/${c.repo}/contents/${c.path}`;
      const headers = { Authorization: `Bearer ${c.token}`, Accept: "application/vnd.github+json" };
      const g = await fetch(`${url}?ref=${encodeURIComponent(c.branch)}&t=${Date.now()}`, { headers, cache: "no-store" });
      let sha;
      if (g.ok) {
        const j = await g.json();
        sha = j.sha;
        try {
          const remote = JSON.parse(b64decode(j.content));
          state.days = merge(remote.days || {}, state.days);
          state.settings = mergeSettings(remote.settings || {}, state.settings);
        } catch {}
      } else if (g.status !== 404) {
        throw new Error(g.status === 401 ? "GitHub rejected the token." : `GitHub said ${g.status} while reading the file.`);
      }
      const body = {
        message: `progress: update ${todayISO()}`,
        content: b64encode(JSON.stringify(exportObj(), null, 2) + "\n"),
        branch: c.branch
      };
      if (sha) body.sha = sha;
      const p = await fetch(url, { method: "PUT", headers, body: JSON.stringify(body) });
      if (!p.ok) {
        if (p.status === 409) throw new Error("The file changed on GitHub at the same time. Try again.");
        throw new Error(p.status === 403 || p.status === 404
          ? "The token can't write to this repo. Give it Contents: read & write."
          : `GitHub said ${p.status} while saving.`);
      }
      state.dirty = false;
      state.lastSync = Date.now();
      saveLocal();
      emit("sync-ok");
    } catch (err) {
      emit("sync-fail", err);
      throw err;
    } finally {
      syncing = false;
    }
  }

  let autoTimer = null;
  function maybeAutoSync() {
    const c = ghCfg();
    if (!ghReady() || !c.autoSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => sync().catch(() => {}), 4000);
  }

  /* ---------- events ---------- */
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function emit(type = "change", payload) { listeners.forEach((fn) => fn(type, payload)); }

  window.PF_STORE = {
    state, load, get, setEntry, setSetting, exportObj, importObj, evaluate, targetsFor, suggestedSplit, isLogged,
    allDates, addDays, parse, iso, todayISO, diffDays,
    prefs, setPrefs, ghCfg, setGhCfg, ghReady, sync, on,
    get syncing() { return syncing; }
  };
})();
