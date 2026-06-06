// Anomalies — corrupted variants of generator shapes. 3 per generator × 12
// generators = 36 total. Each is a tier (1/2/3) of escalating "wrongness".
// SVG variants are generated programmatically from the base shape function
// of each generator, with tier-scaled corruption layers (broken strokes,
// inverted negative space, stray artifacts).

// 'generic' is a group not tied to any generator — generic anomalies are
// always in the spawn pool (and the very first anomaly a player ever sees
// is always a generic).
const ANOMALY_GEN_ORDER = [
  'generic',
  'pulse', 'neuron', 'synapse', 'cluster', 'cortex', 'lattice',
  'mycelial', 'loop', 'aether', 'xeno', 'choir', 'singularity',
];

const ANOMALY_NAMES = {
  generic:     ['Glitch', 'Distortion', 'Echoing Void'],
  pulse:       ['Flicker', 'Phantom', 'Silent'],
  neuron:      ['Misfire', 'Echoing', 'Hollow'],
  synapse:     ['Stutter', 'Bleeding', 'Severed'],
  cluster:     ['Fragmented', 'Decaying', 'Wrong'],
  cortex:      ['Folded', 'Inverted', 'Devouring'],
  lattice:     ['Tangled', 'Knotted', 'Strangled'],
  mycelial:    ['Fruiting', 'Spreading', 'Consuming'],
  loop:        ['Stuttering', 'Looping', 'Trapped'],
  aether:      ['Wilting', 'Rotting', 'Blackened'],
  xeno:        ['Whispering', 'Speaking', 'Screaming'],
  choir:       ['Singing', 'Listening', 'Watching'],
  singularity: ['Cracking', 'Bleeding', 'Awake'],
};

// Set-completion thresholds (across all 39 anomalies: 36 gen-tied + 3 generic)
const ANOMALY_SET_THRESHOLDS = [
  { at: 13, bonus: 0.05, label: '13 ⇒ +5% global generation' },
  { at: 26, bonus: 0.15, label: '26 ⇒ +15% global generation' },
  { at: 39, bonus: 0.50, label: '39 ⇒ +50% global generation' },
];

const ANOMALY_TOTAL = 39;
const GENERIC_GROUP_COLOR = '#e0a8ff';

// === SVG corruption ===
// Given a base inline-SVG string (centered around 0,0), apply tier-appropriate
// distortion. Output stays centered, suitable for embedding under a
// translate() group like normal nodes.

function _rand(seed) {
  // Deterministic per-anomaly seed → consistent visuals across renders.
  let x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

function _glitchRects(seedBase, count, spread, color) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = (_rand(seedBase + i * 3.1) - 0.5) * spread;
    const y = (_rand(seedBase + i * 7.7) - 0.5) * spread;
    const w = 0.6 + _rand(seedBase + i * 11.3) * 2.2;
    const h = 0.3 + _rand(seedBase + i * 13.1) * 0.8;
    out += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${color}" fill-opacity="0.75"/>`;
  }
  return out;
}

function _strayMarks(seedBase, count, spread, color) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = (_rand(seedBase + i * 17.3) - 0.5) * spread;
    const y = (_rand(seedBase + i * 19.7) - 0.5) * spread;
    const r = 0.4 + _rand(seedBase + i * 23.1) * 0.7;
    out += `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${r.toFixed(2)}" fill="${color}" fill-opacity="0.7"/>`;
  }
  return out;
}

function _strayLines(seedBase, count, spread, color) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const x1 = (_rand(seedBase + i * 29.3) - 0.5) * spread;
    const y1 = (_rand(seedBase + i * 31.1) - 0.5) * spread;
    const x2 = x1 + (_rand(seedBase + i * 37.7) - 0.5) * spread * 0.6;
    const y2 = y1 + (_rand(seedBase + i * 41.3) - 0.5) * spread * 0.6;
    out += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${color}" stroke-width="0.5" stroke-opacity="0.7"/>`;
  }
  return out;
}

// Per-generator base shape used for the anomaly art. We pick stage 1 (medium)
// so the anomaly reads at a similar visual weight regardless of run state.
function _anomalyBase(genId, color) {
  if (genId === 'generic') {
    // Abstract corruption fragment — square outline with crossed diagonals
    // and a dense centre. Reads as "something broken loose in the system".
    return `
      <rect x="-6" y="-6" width="12" height="12" fill="none" stroke="${color}" stroke-width="1.1"/>
      <line x1="-6" y1="-6" x2="6" y2="6" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>
      <line x1="6" y1="-6" x2="-6" y2="6" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>
      <rect x="-3" y="-3" width="6" height="6" fill="${color}" fill-opacity="0.4"/>
      <circle r="1.5" fill="#ffffff" fill-opacity="0.7"/>
    `;
  }
  const gen = GEN_BY_ID[genId];
  if (!gen) return '';
  if (genId === 'pulse') {
    return `
      <circle r="6" fill="${color}" fill-opacity="0.18"/>
      <circle r="3" fill="${color}" fill-opacity="0.85"/>
      <circle r="1.2" fill="#ffffff" fill-opacity="0.6"/>
    `;
  }
  return gen.shape(1, color);
}

function _desaturate(color) {
  // Quick HEX-to-desat: blend toward neutral grey.
  if (!color || color[0] !== '#') return color;
  const hex = color.length === 7 ? color.slice(1) : color;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const avg = (r + g + b) / 3;
  const mix = 0.35;
  const nr = Math.round(r + (avg - r) * mix);
  const ng = Math.round(g + (avg - g) * mix);
  const nb = Math.round(b + (avg - b) * mix);
  return '#' + [nr, ng, nb].map(v => v.toString(16).padStart(2, '0')).join('');
}

// Helper: color used for an anomaly group. Generic uses its own palette.
function anomalyGroupColor(genId) {
  if (genId === 'generic') return GENERIC_GROUP_COLOR;
  const gen = GEN_BY_ID[genId];
  return gen ? gen.color : '#cccccc';
}

function makeAnomalySVG(genId, tier) {
  const color = _desaturate(anomalyGroupColor(genId));
  const seedBase = (ANOMALY_GEN_ORDER.indexOf(genId) + 1) * 13 + tier * 100;
  const base = _anomalyBase(genId, color);

  // Tier 1: subtle — single doubled-stroke layer + 1 stray rect
  // Tier 2: moderate — doubled + offset duplicate + a few rects + stray dots
  // Tier 3: deep — doubled + offset + cutout + multiple artifacts + complement bleed
  let dx = 0, dy = 0, ghostOpacity = 0, glitchCount = 0, strayCount = 0, lineCount = 0;
  let extra = '';

  if (tier === 1) {
    dx = (_rand(seedBase) - 0.5) * 1.4;
    dy = (_rand(seedBase + 1) - 0.5) * 1.4;
    ghostOpacity = 0.3;
    glitchCount = 1;
  } else if (tier === 2) {
    dx = (_rand(seedBase) - 0.5) * 2.4;
    dy = (_rand(seedBase + 1) - 0.5) * 2.4;
    ghostOpacity = 0.5;
    glitchCount = 2;
    strayCount = 2;
    lineCount = 1;
  } else {
    dx = (_rand(seedBase) - 0.5) * 3.6;
    dy = (_rand(seedBase + 1) - 0.5) * 3.6;
    ghostOpacity = 0.7;
    glitchCount = 3;
    strayCount = 3;
    lineCount = 2;
    // Inverted negative space: a black rectangle covering a chunk of the
    // shape (the "void" of corruption)
    const cx = (_rand(seedBase + 5) - 0.5) * 6;
    const cy = (_rand(seedBase + 7) - 0.5) * 6;
    const w = 4 + _rand(seedBase + 9) * 4;
    const h = 1 + _rand(seedBase + 11) * 2;
    extra += `<rect x="${(cx - w/2).toFixed(2)}" y="${(cy - h/2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#000" fill-opacity="0.9"/>`;
  }

  const glitch = _glitchRects(seedBase + 50, glitchCount, 14, color);
  const dots = _strayMarks(seedBase + 80, strayCount, 16, color);
  const lines = _strayLines(seedBase + 110, lineCount, 14, color);

  return `
    <g class="anom-shape">
      <g opacity="${ghostOpacity}" transform="translate(${dx.toFixed(2)},${dy.toFixed(2)})">${base}</g>
      ${base}
      ${extra}
      ${glitch}
      ${dots}
      ${lines}
    </g>
  `;
}

// === Anomaly catalogue ===

const ANOMALIES = [];
const ANOMALY_BY_ID = {};

for (const genId of ANOMALY_GEN_ORDER) {
  for (let tier = 1; tier <= 3; tier++) {
    const id = `${genId}_t${tier}`;
    const def = {
      id,
      generator: genId,
      tier,
      name: ANOMALY_NAMES[genId][tier - 1],
      svg: makeAnomalySVG(genId, tier),
    };
    ANOMALIES.push(def);
    ANOMALY_BY_ID[id] = def;
  }
}

// === Buff calculation ===
// Per-generator: count collected anomalies of that gen. Apply tiered bonus.

function anomalyGenBuff(genId) {
  if (!state.anomalies || !state.anomalies.collected) return 0;
  const collected = state.anomalies.collected.filter(id => ANOMALY_BY_ID[id] && ANOMALY_BY_ID[id].generator === genId).length;
  let base = 0;
  if (collected >= 1) base = 0.10;
  if (collected >= 2) base = 0.25;
  if (collected >= 3) base = 0.75;
  return base * echoAnomalyBuffMult();
}

// Generic anomaly group: applies as a flat global generation multiplier.
function anomalyGenericBuff() {
  if (!state.anomalies || !state.anomalies.collected) return 0;
  const c = state.anomalies.collected.filter(id => ANOMALY_BY_ID[id] && ANOMALY_BY_ID[id].generator === 'generic').length;
  let base = 0;
  if (c >= 1) base = 0.05;
  if (c >= 2) base = 0.10;
  if (c >= 3) base = 0.25;
  return base * echoAnomalyBuffMult();
}

// Is this anomaly group "discovered" yet — i.e. has the player ever owned at
// least one of the underlying generator (or is it always-discovered).
function anomalyGroupUnlocked(genId) {
  if (genId === 'generic') return true;
  if (genId === 'pulse') return true;          // pulse always available
  if (!state.anomalies || !state.anomalies.unlockedGens) return false;
  return state.anomalies.unlockedGens.includes(genId);
}

function anomalySetBonus() {
  const total = (state.anomalies && state.anomalies.collected) ? state.anomalies.collected.length : 0;
  let bonus = 0;
  for (const t of ANOMALY_SET_THRESHOLDS) {
    if (total >= t.at) bonus = t.bonus;
  }
  if (echoAnomalySetDouble()) bonus *= 2;
  return bonus;
}

function anomalyT3Flavour(genId) {
  // 3/3 unlock: "Pulse contributes 1% to this generator's output" — we
  // expose a small flavour text. Mechanically simple: at T3 each generator
  // additionally gets a 0.01 * pulseValue() bonus added per tick — see
  // game.js for application.
  return anomalyGenBuffTier(genId) >= 3;
}

function anomalyGenBuffTier(genId) {
  if (!state.anomalies || !state.anomalies.collected) return 0;
  return state.anomalies.collected.filter(id => ANOMALY_BY_ID[id] && ANOMALY_BY_ID[id].generator === genId).length;
}

// === Spawn / collection ===

function anomalyExpireSeconds() {
  return 30 + echoAnomalyLingerBonus();
}

function spawnAnomaly(forceId) {
  let id = forceId;
  if (!id) {
    // First anomaly ever is always a generic — sets the tone and avoids
    // spoiling generators the player hasn't seen yet.
    const collectedCount = (state.anomalies && state.anomalies.collected) ? state.anomalies.collected.length : 0;
    if (collectedCount === 0) {
      const generics = ANOMALIES.filter(a => a.generator === 'generic');
      id = generics[Math.floor(Math.random() * generics.length)].id;
    } else {
      // Pool = generics + any group the player has unlocked.
      const pool = ANOMALIES.filter(a => anomalyGroupUnlocked(a.generator));
      if (pool.length === 0) return null;
      id = pool[Math.floor(Math.random() * pool.length)].id;
    }
  }
  const def = ANOMALY_BY_ID[id];
  if (!def) return null;

  // Position: a random existing node of that generator type, or a random
  // canvas position if none. Coordinate computation lives in render.js
  // (anomalyRender) which picks based on `nodesByGen`.
  const placement = (typeof pickAnomalySpawnPosition === 'function')
    ? pickAnomalySpawnPosition(def.generator)
    : { x: 200, y: 300 };

  const entry = {
    id,
    x: placement.x,
    y: placement.y,
    expiresAt: Date.now() + anomalyExpireSeconds() * 1000,
  };
  state.anomalies.activeOnCanvas.push(entry);
  if (typeof onAnomalySpawned === 'function') onAnomalySpawned(entry);
  scheduleSave();
  return entry;
}

function collectAnomaly(id) {
  const idx = state.anomalies.activeOnCanvas.findIndex(a => a.id === id);
  if (idx < 0) return false;
  const entry = state.anomalies.activeOnCanvas[idx];
  state.anomalies.activeOnCanvas.splice(idx, 1);

  const firstEver = state.anomalies.collected.length === 0;
  const alreadyCollected = state.anomalies.collected.includes(id);
  if (!alreadyCollected) {
    state.anomalies.collected.push(id);
  } else {
    // Re-tap: small Sentience bonus (5% of current).
    const bonus = state.sentience * 0.05;
    state.sentience += bonus;
    state.totalSentienceEverEarned += bonus;
  }
  if (typeof onAnomalyCollected === 'function') onAnomalyCollected(entry, { firstEver, alreadyCollected });
  scheduleSave();
  return true;
}

function tickAnomalies(runDeltaSentience) {
  if (!state.anomalies) return;
  const now = Date.now();

  // expire stale anomalies
  state.anomalies.activeOnCanvas = state.anomalies.activeOnCanvas.filter(a => {
    if (a.expiresAt > now) return true;
    if (typeof onAnomalyExpired === 'function') onAnomalyExpired(a);
    return false;
  });

  // First-spawn-this-run guarantee at 10M run-earned Sentience
  if (!state.anomalies.runFirstSpawned && state.runSentienceEarned >= 10_000_000) {
    spawnAnomaly();
    state.anomalies.runFirstSpawned = true;
    return;
  }

  if (state.anomalies.runFirstSpawned && state.runSentienceEarned >= state.anomalies.nextSpawnAt) {
    spawnAnomaly();
    const base = 150_000_000 + Math.random() * 350_000_000;
    const freq = echoAnomalyFrequencyMult();
    state.anomalies.nextSpawnAt = state.runSentienceEarned + base / freq;
  }

  // Forced Bloom — one-shot per run after activation
  if (state.anomalies.forcedBloomPendingAt && now >= state.anomalies.forcedBloomPendingAt) {
    state.anomalies.forcedBloomPendingAt = null;
    spawnAnomaly();
  }
}

function triggerForcedBloom() {
  if (!echoForcedBloom()) return false;
  if (state.anomalies.forcedBloomUsedThisRun) return false;
  state.anomalies.forcedBloomUsedThisRun = true;
  state.anomalies.forcedBloomPendingAt = Date.now() + 30_000;
  scheduleSave();
  return true;
}
