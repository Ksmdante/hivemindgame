// Core state, tick loop, save/load. Depends on generators.js, echoWeb.js,
// signals.js, anomalies.js.

const SAVE_KEY = 'hivemind.save.v1';
const TICK_MS = 100;
const SAVE_EVERY_MS = 5000;

const state = {
  sentience: 0,
  totalSentienceEverEarned: 0,
  runSentienceEarned: 0,        // resets on Recursion — drives anomaly spawning
  echoes: 0,
  recursions: 0,
  owned: {},
  fusionsApplied: {},
  lastSaveTs: Date.now(),
  totalPurchases: 0,
  buyMode: 1,
  drawerOpen: false,

  // Echo Web — replaces flat perk tree
  echoWeb: { purchased: {} },

  // Signals
  signals: {
    unlocked: [],
    cooldowns: {},
    active: [],
    charges: 0,
    convergencePurchasesRemaining: 0,
    persistentSignal: null,
    pendingOfflineBonus: 0,
  },

  // Anomalies
  anomalies: {
    collected: [],
    unlockedGens: [],        // gens ever-owned (persists across Recursion) — gates anomaly spawn pool + codex visibility
    runFirstSpawned: false,
    nextSpawnAt: 10_000_000,
    activeOnCanvas: [],
    forcedBloomUsedThisRun: false,
    forcedBloomPendingAt: null,
  },
};

GENERATORS.forEach(g => {
  state.owned[g.id] = 0;
  state.fusionsApplied[g.id] = { small: 0, large: 0 };
});

// === Number formatting ===
const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
function fmtNum(n) {
  if (n === Infinity) return '∞';
  if (n < 0) return '-' + fmtNum(-n);
  if (n < 1000) {
    if (n === 0) return '0';
    if (n < 1) return n.toFixed(2);
    if (n < 10) return n.toFixed(2);
    if (n < 100) return n.toFixed(1);
    return Math.floor(n).toString();
  }
  let tier = Math.floor(Math.log10(n) / 3);
  if (tier >= SUFFIXES.length) return n.toExponential(2).replace('e+', 'e');
  const scaled = n / Math.pow(1000, tier);
  return (scaled < 10 ? scaled.toFixed(2) : scaled < 100 ? scaled.toFixed(1) : Math.floor(scaled).toString()) + SUFFIXES[tier];
}
window.__fmt = fmtNum;

function fmtTime(sec) {
  if (sec < 60) return `${Math.floor(sec)}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${Math.floor(sec % 60)}s`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}

function fmtCountdown(ms) {
  if (ms <= 0) return '0s';
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

// === Cost / output calculations ===
function costScalar() { return echoCostScalar(); }

function genCost(gen, ownedOverride) {
  if (gen.manual) return Infinity;
  const owned = ownedOverride !== undefined ? ownedOverride : state.owned[gen.id];
  const mult = echoGenCostMult(gen.id) * activeCostMultiplier();
  let cost = gen.baseCost * Math.pow(costScalar(), owned) * mult;
  if (owned === 0 && echoMemoryTrace()) cost *= 0.5;
  return cost;
}

function bulkCost(gen, qty) {
  let total = 0;
  const cur = state.owned[gen.id];
  for (let i = 0; i < qty; i++) total += genCost(gen, cur + i);
  return total;
}

function maxAffordable(gen) {
  if (gen.manual) return 0;
  const mult = echoGenCostMult(gen.id) * activeCostMultiplier();
  const k = costScalar();
  const startCost = gen.baseCost * Math.pow(k, state.owned[gen.id]) * mult;
  const s = state.sentience;
  if (startCost <= 0) return 0;
  if (startCost > s && !(state.owned[gen.id] === 0 && echoMemoryTrace())) return 0;
  const ratio = (s * (k - 1)) / startCost + 1;
  if (ratio <= 1) return 0;
  let n = Math.floor(Math.log(ratio) / Math.log(k));
  while (n > 0 && bulkCost(gen, n) > s) n--;
  while (bulkCost(gen, n + 1) <= s) n++;
  return Math.max(0, n);
}

function genOutput(gen) {
  if (gen.manual) return 0;
  const owned = state.owned[gen.id];
  if (owned === 0) return 0;
  let mult = echoGenMult();
  if (gen.id === 'cluster') mult *= echoClusterMult();
  // Anomaly per-gen buff
  mult *= 1 + anomalyGenBuff(gen.id);
  // Anomaly generic-group bonus (applies to all generators)
  mult *= 1 + anomalyGenericBuff();
  // Anomaly global set bonus
  mult *= 1 + anomalySetBonus();
  // Active signal generation multipliers (cascade, overclock, etc.)
  mult *= activeGenerationMultiplier();
  let out = gen.baseOutput * owned * mult;
  // T3 flavour: Pulse contributes 1% to this generator's output
  if (anomalyGenBuffTier(gen.id) >= 3) {
    out += pulseValue() * 0.01;
  }
  // Pattern Lock: Pulse contributes to nearest generator's output. Without
  // canvas distance we apply a small flat boost to the *first owned* generator.
  if (echoPatternLock() && gen.id === _firstOwnedGenId()) {
    out += pulseValue() * 0.5;
  }
  return out;
}

let _firstOwnedCache = null;
function _firstOwnedGenId() {
  // memoised per tick; invalidated on purchase
  if (_firstOwnedCache) return _firstOwnedCache;
  for (const g of GENERATORS) {
    if (!g.manual && state.owned[g.id] > 0) { _firstOwnedCache = g.id; return g.id; }
  }
  return null;
}

function totalOutput() {
  _firstOwnedCache = null;
  let total = 0;
  for (const g of GENERATORS) total += genOutput(g);
  return total;
}

function pulseValue() {
  let v = 1;
  v *= echoPulseMult();
  v += echoTapAdd();
  // Pulse-generator anomaly buff treats its "output" as pulse value
  v *= 1 + anomalyGenBuff('pulse');
  v *= activePulseMultiplier();
  return v;
}

function unlockedFor(gen) { return state.recursions >= gen.unlockRecursion; }

// === Buy logic ===
function buyGenerator(gen, requestedQty) {
  if (gen.manual) return 0;
  if (!unlockedFor(gen)) return 0;

  let qty = requestedQty;
  if (qty === 'max') qty = Math.max(1, maxAffordable(gen));

  let bought = 0;
  for (let i = 0; i < qty; i++) {
    const c = genCost(gen);
    const fromEmergent = echoEmergent() && ((state.totalPurchases + 1) % 10 === 0);
    const fromConvergence = (!fromEmergent) && consumeConvergenceFreePurchase();
    const free = fromEmergent || fromConvergence;
    if (!free && state.sentience < c) break;
    if (!free) state.sentience -= c;
    state.owned[gen.id]++;
    state.totalPurchases++;
    bought++;
    // Permanent anomaly-unlock the first time a gen is owned.
    if (state.owned[gen.id] === 1 && !state.anomalies.unlockedGens.includes(gen.id)) {
      state.anomalies.unlockedGens.push(gen.id);
    }
    _firstOwnedCache = null;
    if (typeof onGeneratorPurchased === 'function') onGeneratorPurchased(gen);
  }
  if (bought > 0) scheduleSave();
  return bought;
}

// === Recursion ===
function recursionThreshold() {
  return 1e9 * Math.pow(10, state.recursions);
}

function echoesGain() {
  const base = Math.sqrt(state.totalSentienceEverEarned / 1e7);
  return Math.max(0, Math.floor(base * echoEchoBonus()));
}

function canRecurse() { return state.totalSentienceEverEarned >= recursionThreshold(); }

function doRecursion() {
  const gain = echoesGain();
  if (gain <= 0) return false;
  state.echoes += gain;
  state.recursions++;
  state.totalSentienceEverEarned = 0;
  state.runSentienceEarned = 0;
  state.sentience = echoStartingSentience();
  state.totalPurchases = 0;
  for (const g of GENERATORS) {
    state.owned[g.id] = 0;
    state.fusionsApplied[g.id] = { small: 0, large: 0 };
  }
  // Anomalies: collected persist; run-state resets
  state.anomalies.runFirstSpawned = false;
  state.anomalies.activeOnCanvas = [];
  state.anomalies.forcedBloomUsedThisRun = false;
  state.anomalies.forcedBloomPendingAt = null;
  state.anomalies.nextSpawnAt = 10_000_000;
  // Signals: unlocks persist, cooldowns continue counting in real time.
  // Twin Broadcast: +2 charges per Recursion (cap 6)
  if (echoTwinBroadcast()) {
    state.signals.charges = Math.min(6, (state.signals.charges || 0) + 2);
  }
  if (typeof onRecursion === 'function') onRecursion(gain);
  scheduleSave();
  return true;
}

// === Echo Web purchase hook ===
function onEchoNodePurchased(node) {
  if (node.effect.kind === 'unlock_signal') {
    const sid = node.effect.signal;
    if (!state.signals.unlocked.includes(sid)) state.signals.unlocked.push(sid);
  }
  if (typeof onEchoUiRefresh === 'function') onEchoUiRefresh();
}

// === Manual pulse ===
function doPulse() {
  const v = pulseValue();
  state.sentience += v;
  state.totalSentienceEverEarned += v;
  state.runSentienceEarned += v;
  return v;
}

// === Tick loop ===
let lastTickTs = Date.now();
function tick() {
  const now = Date.now();
  const dt = (now - lastTickTs) / 1000;
  lastTickTs = now;
  const gain = totalOutput() * dt;
  state.sentience += gain;
  state.totalSentienceEverEarned += gain;
  state.runSentienceEarned += gain;
  tickSignals();
  tickAnomalies(gain);
  if (typeof updateDroneState === 'function') {
    updateDroneState({
      totalSentienceEarned: state.totalSentienceEverEarned,
      recursions: state.recursions,
      hasActiveSignal: state.signals.active.length > 0,
    });
  }
}

// === Save / load ===
let savePending = false;
let saveSuppressed = false;
function scheduleSave() { savePending = true; }
function saveNow() {
  if (saveSuppressed) return;
  state.lastSaveTs = Date.now();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      sentience: state.sentience,
      totalSentienceEverEarned: state.totalSentienceEverEarned,
      runSentienceEarned: state.runSentienceEarned,
      echoes: state.echoes,
      recursions: state.recursions,
      owned: state.owned,
      fusionsApplied: state.fusionsApplied,
      echoWeb: state.echoWeb,
      signals: state.signals,
      anomalies: state.anomalies,
      lastSaveTs: state.lastSaveTs,
      totalPurchases: state.totalPurchases,
      buyMode: state.buyMode,
      drawerOpen: state.drawerOpen,
      _saveVersion: 2,
    }));
  } catch (e) {}
  savePending = false;
}

// === Migration from v1 (flat perks) → v2 (echo web) ===
// v1 perk IDs and how they map to web node IDs. Multi-level perks: clamp
// level to new maxLevel and refund the excess Echoes.
const V1_PERK_MAP = {
  cheaper_neurons:  { node: 'arch_cheap_neuron', oldCosts: [5,12,25,50,100] },
  cheaper_synapses: { node: 'arch_cheap_synapse', oldCosts: [5,12,25,50,100] },
  optimised:        { node: 'arch_optimised',     oldCosts: [8,18,40,80,160] },
  pattern_recognition: { node: 'arch_pattern_rec', oldCosts: [15] },
  self_modifying:   { node: 'arch_self_mod',      oldCosts: [600] },
  amplified:        { node: 'cog_amplified',      oldCosts: [6,14,30,60,120] },
  tap_multiplier:   { node: 'cog_tap_mult',       oldCosts: [4,10,20,40,80] },
  cluster_synergy:  { node: 'cog_cluster_syn',    oldCosts: [10,22,50,100,200] },
  emergent:         { node: 'cog_emergent',       oldCosts: [25] },
  recursive_boost:  { node: 'cog_recursive_boost', oldCosts: [400] },
  starting_sentience: { node: 'arch_starting',    oldCosts: [8,20,40,80,160] },
  echo_bonus:       { node: 'cog_echo_bonus',     oldCosts: [12,25,50,100,200] },
  memory_trace:     { node: 'arch_memory_trace',  oldCosts: [40] },
  // Persistence-branch perks with no analog → full refund
  extended_cap:     { node: null, oldCosts: [4,10,20,40,80] },
  persistent_awareness: { node: null, oldCosts: [300] },
};

function migrateV1Perks(oldPerks) {
  if (!oldPerks) return 0;
  // Awakening must be owned to enable anything (it's the root). Pre-grant it
  // for free if any old perks were owned, so the player isn't stuck.
  let refund = 0;
  let anyOwned = false;
  for (const pid in oldPerks) {
    const oldLvl = oldPerks[pid] || 0;
    if (oldLvl <= 0) continue;
    anyOwned = true;
    const map = V1_PERK_MAP[pid];
    if (!map) {
      // unknown perk — fallback: refund estimate (5 echoes per level)
      refund += oldLvl * 5;
      continue;
    }
    const oldSpent = map.oldCosts.slice(0, oldLvl).reduce((a, b) => a + b, 0);
    if (!map.node) {
      refund += oldSpent;
      continue;
    }
    const webNode = ECHO_NODE_BY_ID[map.node];
    if (!webNode) { refund += oldSpent; continue; }
    const newLvl = Math.min(oldLvl, webNode.maxLevel);
    state.echoWeb.purchased[map.node] = newLvl;
    const newSpent = webNode.cost.slice(0, newLvl).reduce((a, b) => a + b, 0);
    refund += Math.max(0, oldSpent - newSpent);
  }
  if (anyOwned) {
    // Grant Awakening + the two branch roots so the player can start spending
    // the refund immediately rather than facing a re-block.
    state.echoWeb.purchased.awakening = 1;
    if (state.echoWeb.purchased.arch_cheap_neuron || state.echoWeb.purchased.arch_optimised || state.echoWeb.purchased.arch_starting) {
      state.echoWeb.purchased.arch_root = 1;
    }
    if (state.echoWeb.purchased.cog_amplified || state.echoWeb.purchased.cog_tap_mult || state.echoWeb.purchased.cog_emergent) {
      state.echoWeb.purchased.cog_root = 1;
    }
  }
  return refund;
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    state.sentience = data.sentience || 0;
    state.totalSentienceEverEarned = data.totalSentienceEverEarned || 0;
    state.runSentienceEarned = data.runSentienceEarned || 0;
    state.echoes = data.echoes || 0;
    state.recursions = data.recursions || 0;
    state.totalPurchases = data.totalPurchases || 0;
    state.buyMode = data.buyMode || 1;
    state.drawerOpen = data.drawerOpen !== undefined ? !!data.drawerOpen : false;
    if (data.owned) for (const k in data.owned) if (state.owned[k] !== undefined) state.owned[k] = data.owned[k];
    for (const g of GENERATORS) {
      const incoming = data.fusionsApplied && data.fusionsApplied[g.id];
      if (incoming && typeof incoming === 'object' && 'small' in incoming) {
        state.fusionsApplied[g.id] = { small: incoming.small || 0, large: incoming.large || 0 };
      } else {
        const owned = state.owned[g.id] || 0;
        const small = Math.floor(owned / 25);
        const large = Math.floor(small / 20);
        state.fusionsApplied[g.id] = { small, large };
      }
    }
    state.lastSaveTs = data.lastSaveTs || Date.now();

    if (data.echoWeb) {
      state.echoWeb.purchased = Object.assign({}, data.echoWeb.purchased || {});
    } else if (data.perks) {
      // v1 → v2 migration
      const refunded = migrateV1Perks(data.perks);
      state.echoes += refunded;
      if (typeof window !== 'undefined') window.__migrationRefund = refunded;
    }

    if (data.signals) {
      state.signals = Object.assign(state.signals, data.signals);
      // Defensive: prune unknown signal IDs from unlocked
      state.signals.unlocked = (state.signals.unlocked || []).filter(s => SIGNALS[s]);
      // Active signals: any whose endsAt is in the past will be flushed by tickSignals
    }
    // Reconcile unlocked signals with currently-owned signal nodes (covers
    // migration case where perk was never owned anyway, plus future safety).
    for (const sid of echoUnlockedSignals()) {
      if (!state.signals.unlocked.includes(sid)) state.signals.unlocked.push(sid);
    }

    if (data.anomalies) {
      state.anomalies = Object.assign(state.anomalies, data.anomalies);
    }
    // Backfill unlockedGens for any save that predates it: any generator
    // currently owned counts as ever-owned.
    if (!Array.isArray(state.anomalies.unlockedGens)) state.anomalies.unlockedGens = [];
    for (const g of GENERATORS) {
      if (g.manual) continue;
      if (state.owned[g.id] >= 1 && !state.anomalies.unlockedGens.includes(g.id)) {
        state.anomalies.unlockedGens.push(g.id);
      }
    }

    return true;
  } catch (e) { return false; }
}

function offlineCapHours() {
  // Baseline 4h. Quiet Hum pending bonus adds time in seconds.
  return 4;
}

function applyOfflineProgress() {
  if (!state.lastSaveTs) return null;
  const elapsed = (Date.now() - state.lastSaveTs) / 1000;
  if (elapsed < 5) return null;
  let cap = offlineCapHours() * 3600;
  const bonus = state.signals.pendingOfflineBonus || 0;
  cap += bonus;
  state.signals.pendingOfflineBonus = 0;
  const eff = Math.min(elapsed, cap);
  const rate = totalOutput();
  const gained = rate * eff;
  state.sentience += gained;
  state.totalSentienceEverEarned += gained;
  state.runSentienceEarned += gained;
  return { elapsed, capped: elapsed > cap, gained, quietHumApplied: bonus > 0 };
}

// === Bootstrapping ===
function initGame() {
  const loaded = loadSave();
  const offline = loaded ? applyOfflineProgress() : null;
  lastTickTs = Date.now();
  setInterval(() => {
    tick();
    if (typeof updateUI === 'function') updateUI();
  }, TICK_MS);
  setInterval(() => { if (savePending) saveNow(); }, SAVE_EVERY_MS);
  window.addEventListener('beforeunload', () => { state.lastSaveTs = Date.now(); saveNow(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { state.lastSaveTs = Date.now(); saveNow(); }
  });
  return { loaded, offline };
}
