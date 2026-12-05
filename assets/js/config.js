/* ------------------------------------------------------------------
   Project Feb — all goals live here. Change a number, refresh, done.
   ------------------------------------------------------------------ */
window.PF_CONFIG = {
  title: "Project Feb",
  startDate: "2026-12-01",          // first tracked day
  endDate:   "2027-02-19",          // finish line (countdown target)

  // Calories: target per day type. A day counts as "on target"
  // when you land within ± calorieTolerance of the target.
  calories: { normal: 1850, thursday: 1050, sunday: 3050 },
  calorieTolerance: 200,

  // Steps: [minimum goal, stretch goal]
  steps: { normal: [12000, 15000], sunday: [7000, 10000] },

  // Water in litres: [minimum goal, stretch goal]
  water: [4, 5],

  // 0 = Sunday … 6 = Saturday
  restDays: [0, 4],                 // Sunday + Thursday are rest days
  dopamineAllowedDays: [0],         // cheap dopamine allowed on Sunday

  // Weigh-ins are optional, any day. Default unit (switchable on the site).
  // Goal weight is set on the site and saved in data/progress.json.
  weight: { unit: "lb" },

  // Savings (dollars). Green at or above `daily`, yellow from `partialMin`, red below.
  // The per-day plan is the period target spread over every day to 19 Feb.
  savings: {
    daily: 64,
    partialMin: 40,
    startParts: [3500, 3500, 2700],   // already saved before Dec 1
    targetParts: [1400, 1800, 2000]   // to save between Dec 1 and 19 Feb
  },

  // Push / Pull / Legs rotation suggested on training days
  split: ["push", "pull", "legs"],

  // Where the committed data file lives in the repo
  dataPath: "data/progress.json"
};
