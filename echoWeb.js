// Echo Web — branching skill graph. Replaces the flat 3-column perk tree.
// Each node has parents (prerequisites), a cost progression for multi-level
// nodes, an effect descriptor consumed by game.js, and a branch-aware
// position used by echoWebRender.js to lay out the graph radially.

const ECHO_BRANCHES = {
  root:         { color: '#9bd6ff', label: 'AWAKENING' },
  architecture: { color: '#5dcafe', label: 'ARCHITECTURE' },
  cognition:    { color: '#b08dff', label: 'COGNITION' },
  signals:      { color: '#5dcaa5', label: 'SIGNALS' },
  anomalies:    { color: '#f57cd4', label: 'ANOMALIES' },
};

// Position grid: branch-aware. Center at (0,0). Four branches radiate
// diagonally outward. Each node's (x, y) is in "web units" — render scales
// these to pixels.
//
// Architecture: top-left  (x<0, y<0)
// Cognition:    top-right (x>0, y<0)
// Anomalies:    bottom-left  (x<0, y>0)
// Signals:      bottom-right (x>0, y>0)

const ECHO_WEB_NODES = [
  // Root
  { id: 'awakening', branch: 'root', name: 'Awakening',
    description: 'The first spark. Unlocks all branches.',
    cost: [1], maxLevel: 1, parents: [],
    position: { x: 0, y: 0 },
    effect: { kind: 'unlock_root' } },

  // === Architecture branch (top-left) ===
  { id: 'arch_root', branch: 'architecture', name: 'Cheaper Foundations',
    description: 'Neuron & Synapse cost -10%.',
    cost: [1], maxLevel: 1, parents: ['awakening'],
    position: { x: -1, y: -1 },
    effect: { kind: 'gen_cost_mult', gens: ['neuron', 'synapse'], perLevel: -0.10 } },

  { id: 'arch_cheap_neuron', branch: 'architecture', name: 'Cheaper Neurons',
    description: 'Neuron cost -5/-10/-15%.',
    cost: [2, 4, 8], maxLevel: 3, parents: ['arch_root'],
    position: { x: -2.2, y: -1.6 },
    effect: { kind: 'gen_cost_mult', gens: ['neuron'], perLevel: -0.05 } },

  { id: 'arch_cheap_synapse', branch: 'architecture', name: 'Cheaper Synapses',
    description: 'Synapse cost -5/-10/-15%.',
    cost: [3, 6, 12], maxLevel: 3, parents: ['arch_cheap_neuron'],
    position: { x: -3.4, y: -2.2 },
    effect: { kind: 'gen_cost_mult', gens: ['synapse'], perLevel: -0.05 } },

  { id: 'arch_cheap_cluster', branch: 'architecture', name: 'Cheaper Clusters',
    description: 'Cluster cost -5/-10/-15%.',
    cost: [5, 10, 20], maxLevel: 3, parents: ['arch_cheap_synapse'],
    position: { x: -4.5, y: -2.8 },
    effect: { kind: 'gen_cost_mult', gens: ['cluster'], perLevel: -0.05 } },

  { id: 'arch_optimised', branch: 'architecture', name: 'Optimised Connections',
    description: 'All generation +2/4/6/8/10%.',
    cost: [2, 4, 8, 16, 32], maxLevel: 5, parents: ['arch_root'],
    position: { x: -1.8, y: -2.6 },
    effect: { kind: 'gen_mult', perLevel: 0.02 } },

  { id: 'arch_pattern_rec', branch: 'architecture', name: 'Pattern Recognition',
    description: 'Pulse generates 10× per tap.',
    cost: [15], maxLevel: 1, parents: ['arch_optimised'],
    position: { x: -2.4, y: -3.6 },
    effect: { kind: 'pulse_mult', value: 10 } },

  { id: 'arch_self_mod', branch: 'architecture', name: 'Self-Modifying Code',
    description: 'Generator cost scaling 1.18 → 1.13.',
    cost: [50], maxLevel: 1, parents: ['arch_pattern_rec'],
    position: { x: -3.3, y: -4.4 },
    effect: { kind: 'cost_scalar', value: 1.13 } },

  { id: 'arch_starting', branch: 'architecture', name: 'Starting Sentience',
    description: 'Begin with 100/1K/10K/100K/1M Sentience.',
    cost: [2, 5, 10, 20, 40], maxLevel: 5, parents: ['arch_root'],
    position: { x: -0.8, y: -2.8 },
    effect: { kind: 'starting_sentience', levels: [0, 100, 1e3, 1e4, 1e5, 1e6] } },

  { id: 'arch_memory_trace', branch: 'architecture', name: 'Memory Trace',
    description: 'First of each generator type is half-price on new runs.',
    cost: [25], maxLevel: 1, parents: ['arch_starting'],
    position: { x: -1.0, y: -4.0 },
    effect: { kind: 'memory_trace' } },

  // === Cognition branch (top-right) ===
  { id: 'cog_root', branch: 'cognition', name: 'Amplification',
    description: 'All generation +10%.',
    cost: [1], maxLevel: 1, parents: ['awakening'],
    position: { x: 1, y: -1 },
    effect: { kind: 'gen_mult', perLevel: 0.10 } },

  { id: 'cog_amplified', branch: 'cognition', name: 'Amplified Output',
    description: 'All generation +10/20/30/40/50%.',
    cost: [2, 4, 8, 16, 32], maxLevel: 5, parents: ['cog_root'],
    position: { x: 1.8, y: -2.0 },
    effect: { kind: 'gen_mult', perLevel: 0.10 } },

  { id: 'cog_cluster_syn', branch: 'cognition', name: 'Cluster Synergy',
    description: 'Cluster output ×1.5/2/3/5/8.',
    cost: [4, 8, 16, 32, 64], maxLevel: 5, parents: ['cog_amplified'],
    position: { x: 2.8, y: -2.8 },
    effect: { kind: 'cluster_synergy', tiers: [1, 1.5, 2, 3, 5, 8] } },

  { id: 'cog_recursive_boost', branch: 'cognition', name: 'Recursive Boost',
    description: 'Each Recursion permanently +5% generation.',
    cost: [40], maxLevel: 1, parents: ['cog_cluster_syn'],
    position: { x: 3.8, y: -3.6 },
    effect: { kind: 'recursive_boost', perRecursion: 0.05 } },

  { id: 'cog_tap_mult', branch: 'cognition', name: 'Tap Multiplier',
    description: 'Pulse +1/+5/+25/+125/+625 per tap.',
    cost: [2, 4, 8, 16, 32], maxLevel: 5, parents: ['cog_root'],
    position: { x: 2.4, y: -1.2 },
    effect: { kind: 'tap_add', levels: [0, 1, 5, 25, 125, 625] } },

  { id: 'cog_pattern_lock', branch: 'cognition', name: 'Pattern Lock',
    description: 'Pulse contributes to nearest generator output.',
    cost: [20], maxLevel: 1, parents: ['cog_tap_mult'],
    position: { x: 3.4, y: -1.4 },
    effect: { kind: 'pattern_lock' } },

  { id: 'cog_emergent', branch: 'cognition', name: 'Emergent Properties',
    description: 'Every 10th generator purchase is free.',
    cost: [8], maxLevel: 1, parents: ['cog_root'],
    position: { x: 0.6, y: -2.4 },
    effect: { kind: 'emergent' } },

  { id: 'cog_echo_bonus', branch: 'cognition', name: 'Echo Bonus',
    description: 'Echoes gained on Recursion +10/20/30/40/50%.',
    cost: [3, 6, 12, 24, 48], maxLevel: 5, parents: ['cog_emergent'],
    position: { x: 0.4, y: -3.6 },
    effect: { kind: 'echo_bonus', perLevel: 0.10 } },

  // === Signals branch (bottom-right) ===
  { id: 'sig_pulse_wave', branch: 'signals', name: 'Pulse Wave',
    description: 'Unlocks Pulse Wave signal: +20% gen for 2min, 30min CD.',
    cost: [1], maxLevel: 1, parents: ['awakening'],
    position: { x: 1, y: 1 },
    effect: { kind: 'unlock_signal', signal: 'pulse_wave' } },

  { id: 'sig_quiet_hum', branch: 'signals', name: 'Quiet Hum',
    description: 'Unlocks Quiet Hum: offline cap +2h next session, 6hr CD.',
    cost: [4], maxLevel: 1, parents: ['sig_pulse_wave'],
    position: { x: 0.6, y: 2.2 },
    effect: { kind: 'unlock_signal', signal: 'quiet_hum' } },

  { id: 'sig_frugal', branch: 'signals', name: 'Frugal',
    description: 'Unlocks Frugal: costs -25% for 90s, 1hr CD.',
    cost: [3], maxLevel: 1, parents: ['sig_pulse_wave'],
    position: { x: 2.0, y: 1.6 },
    effect: { kind: 'unlock_signal', signal: 'frugal' } },

  { id: 'sig_cascade', branch: 'signals', name: 'Cascade',
    description: 'Unlocks Cascade: gen +100% for 60s, 2hr CD.',
    cost: [6], maxLevel: 1, parents: ['sig_frugal'],
    position: { x: 2.8, y: 2.4 },
    effect: { kind: 'unlock_signal', signal: 'cascade' } },

  { id: 'sig_resonance', branch: 'signals', name: 'Resonance',
    description: 'Unlocks Resonance: Pulse ×100 for 60s, 3hr CD.',
    cost: [10], maxLevel: 1, parents: ['sig_cascade'],
    position: { x: 3.6, y: 3.2 },
    effect: { kind: 'unlock_signal', signal: 'resonance' } },

  { id: 'sig_overclock', branch: 'signals', name: 'Overclock',
    description: 'Unlocks Overclock: gen +500% for 30s, 4hr CD.',
    cost: [18], maxLevel: 1, parents: ['sig_resonance'],
    position: { x: 4.4, y: 4.0 },
    effect: { kind: 'unlock_signal', signal: 'overclock' } },

  { id: 'sig_convergence', branch: 'signals', name: 'Convergence',
    description: 'Unlocks Convergence: next 5 purchases free, 6hr CD.',
    cost: [30], maxLevel: 1, parents: ['sig_overclock'],
    position: { x: 5.0, y: 4.8 },
    effect: { kind: 'unlock_signal', signal: 'convergence' } },

  { id: 'sig_deep_signal', branch: 'signals', name: 'Deep Signal',
    description: 'Unlocks Deep Signal: gen ×10 for 2min, 24hr CD.',
    cost: [60], maxLevel: 1, parents: ['sig_convergence'],
    position: { x: 5.6, y: 5.6 },
    effect: { kind: 'unlock_signal', signal: 'deep_signal' } },

  { id: 'sig_recovery', branch: 'signals', name: 'Faster Recovery',
    description: 'All signal cooldowns -10/20/30/40/50/60/70%.',
    cost: [2, 4, 8, 16, 32, 64, 128], maxLevel: 7, parents: ['sig_pulse_wave'],
    position: { x: 1.8, y: 0.6 },
    effect: { kind: 'signal_cooldown', levels: [0, 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70] } },

  { id: 'sig_amplify', branch: 'signals', name: 'Amplified Signals',
    description: 'Signal effects +10/20/30/45/60/80/100%.',
    cost: [3, 6, 12, 24, 48, 96, 192], maxLevel: 7, parents: ['sig_recovery'],
    position: { x: 2.6, y: 0.4 },
    effect: { kind: 'signal_amplify', levels: [0, 0.10, 0.20, 0.30, 0.45, 0.60, 0.80, 1.00] } },

  { id: 'sig_capacity', branch: 'signals', name: 'Signal Capacity',
    description: 'Signal duration +10/20/30/40/50%.',
    cost: [4, 8, 16, 32, 64], maxLevel: 5, parents: ['sig_amplify'],
    position: { x: 3.5, y: 0.2 },
    effect: { kind: 'signal_capacity', levels: [0, 0.10, 0.20, 0.30, 0.40, 0.50] } },

  { id: 'sig_twin_broadcast', branch: 'signals', name: 'Twin Broadcast',
    description: '2 instant signal activations per Recursion (bank up to 6).',
    cost: [35], maxLevel: 1, parents: ['sig_capacity'],
    position: { x: 4.4, y: 0.0 },
    effect: { kind: 'twin_broadcast' } },

  { id: 'sig_persistent', branch: 'signals', name: 'Persistent Echo',
    description: 'Choose 1 signal to stay always-on (at half effect).',
    cost: [80], maxLevel: 1, parents: ['sig_twin_broadcast'],
    position: { x: 5.4, y: -0.2 },
    effect: { kind: 'persistent_echo' } },

  // === Anomalies branch (bottom-left) — hidden until first anomaly collected ===
  { id: 'anom_root', branch: 'anomalies', name: 'Pattern Recognition',
    description: 'Reveals the corrupted patterns. Unlocks anomaly branch.',
    cost: [1], maxLevel: 1, parents: ['awakening'], hidden: true,
    position: { x: -1, y: 1 },
    effect: { kind: 'anomaly_root' } },

  { id: 'anom_sight', branch: 'anomalies', name: 'Anomaly Sight',
    description: 'Anomalies linger +10/20/30s longer.',
    cost: [2, 4, 8], maxLevel: 3, parents: ['anom_root'], hidden: true,
    position: { x: -1.6, y: 1.8 },
    effect: { kind: 'anomaly_linger', perLevel: 10 } },

  { id: 'anom_pattern_mem', branch: 'anomalies', name: 'Pattern Memory',
    description: 'Uncollected anomalies show silhouettes in panel.',
    cost: [6], maxLevel: 1, parents: ['anom_sight'], hidden: true,
    position: { x: -2.4, y: 2.4 },
    effect: { kind: 'anomaly_silhouettes' } },

  { id: 'anom_pattern_lock', branch: 'anomalies', name: 'Pattern Lock',
    description: 'Anomaly buffs +10/20/30%.',
    cost: [3, 6, 12], maxLevel: 3, parents: ['anom_root'], hidden: true,
    position: { x: -2.4, y: 1.2 },
    effect: { kind: 'anomaly_buff_mult', perLevel: 0.10 } },

  { id: 'anom_set_resonance', branch: 'anomalies', name: 'Set Resonance',
    description: 'Set completion bonuses doubled.',
    cost: [25], maxLevel: 1, parents: ['anom_pattern_lock'], hidden: true,
    position: { x: -3.4, y: 1.4 },
    effect: { kind: 'anomaly_set_double' } },

  { id: 'anom_frequency', branch: 'anomalies', name: 'Anomaly Frequency',
    description: 'Spawn rate +10/20/30/40/50%.',
    cost: [2, 5, 10, 20, 40], maxLevel: 5, parents: ['anom_root'], hidden: true,
    position: { x: -0.6, y: 2.2 },
    effect: { kind: 'anomaly_frequency', perLevel: 0.10 } },

  { id: 'anom_forced_bloom', branch: 'anomalies', name: 'Forced Bloom',
    description: '1× per Recursion: guarantee anomaly spawn in 30s.',
    cost: [30], maxLevel: 1, parents: ['anom_frequency'], hidden: true,
    position: { x: -0.4, y: 3.4 },
    effect: { kind: 'forced_bloom' } },
];

const ECHO_NODE_BY_ID = {};
ECHO_WEB_NODES.forEach(n => { ECHO_NODE_BY_ID[n.id] = n; });

// === Helpers ===

function echoLevel(nodeId) {
  return (state.echoWeb && state.echoWeb.purchased && state.echoWeb.purchased[nodeId]) || 0;
}

function echoOwned(nodeId) { return echoLevel(nodeId) >= 1; }

function echoNodeCost(node) {
  const lvl = echoLevel(node.id);
  if (lvl >= node.maxLevel) return Infinity;
  return node.cost[lvl];
}

function echoNodeMaxed(node) { return echoLevel(node.id) >= node.maxLevel; }

function echoNodeAvailable(node) {
  // Available = all parents owned (purchased to level >= 1), AND not hidden
  // (unless anomaly branch is revealed).
  if (node.hidden && !echoAnomalyBranchRevealed()) return false;
  if (node.parents.length === 0) return true;
  return node.parents.every(pid => echoOwned(pid));
}

function echoAnomalyBranchRevealed() {
  return !!(state.anomalies && state.anomalies.collected && state.anomalies.collected.length > 0);
}

function buyEchoNode(nodeId) {
  const node = ECHO_NODE_BY_ID[nodeId];
  if (!node) return false;
  if (!echoNodeAvailable(node)) return false;
  if (echoNodeMaxed(node)) return false;
  const cost = echoNodeCost(node);
  if (state.echoes < cost) return false;
  state.echoes -= cost;
  state.echoWeb.purchased[nodeId] = (state.echoWeb.purchased[nodeId] || 0) + 1;
  if (typeof onEchoNodePurchased === 'function') onEchoNodePurchased(node);
  scheduleSave();
  return true;
}

// === Aggregated effect queries (called from game.js) ===
// These walk the purchased nodes and return effective values. Cheap enough
// to recompute per tick — there are only ~30 nodes.

function echoGenMult() {
  // Product of (1 + perLevel * level) for each gen_mult node
  let mult = 1;
  for (const node of ECHO_WEB_NODES) {
    if (node.effect.kind !== 'gen_mult') continue;
    const lvl = echoLevel(node.id);
    if (lvl > 0) mult *= 1 + node.effect.perLevel * lvl;
  }
  // Recursive Boost
  if (echoOwned('cog_recursive_boost')) {
    mult *= Math.pow(1 + ECHO_NODE_BY_ID.cog_recursive_boost.effect.perRecursion, state.recursions);
  }
  return mult;
}

function echoGenCostMult(genId) {
  let mult = 1;
  for (const node of ECHO_WEB_NODES) {
    if (node.effect.kind !== 'gen_cost_mult') continue;
    if (!node.effect.gens.includes(genId)) continue;
    const lvl = echoLevel(node.id);
    if (lvl > 0) mult *= 1 + node.effect.perLevel * lvl;
  }
  return Math.max(0.05, mult);
}

function echoCostScalar() {
  return echoOwned('arch_self_mod') ? ECHO_NODE_BY_ID.arch_self_mod.effect.value : 1.18;
}

function echoClusterMult() {
  const lvl = echoLevel('cog_cluster_syn');
  return ECHO_NODE_BY_ID.cog_cluster_syn.effect.tiers[lvl];
}

function echoPulseMult() {
  return echoOwned('arch_pattern_rec') ? ECHO_NODE_BY_ID.arch_pattern_rec.effect.value : 1;
}

function echoTapAdd() {
  const lvl = echoLevel('cog_tap_mult');
  return ECHO_NODE_BY_ID.cog_tap_mult.effect.levels[lvl];
}

function echoStartingSentience() {
  const lvl = echoLevel('arch_starting');
  return ECHO_NODE_BY_ID.arch_starting.effect.levels[lvl];
}

function echoMemoryTrace() { return echoOwned('arch_memory_trace'); }
function echoEmergent() { return echoOwned('cog_emergent'); }
function echoPatternLock() { return echoOwned('cog_pattern_lock'); }

function echoEchoBonus() {
  const lvl = echoLevel('cog_echo_bonus');
  return 1 + ECHO_NODE_BY_ID.cog_echo_bonus.effect.perLevel * lvl;
}

function echoSignalCooldownMult() {
  const lvl = echoLevel('sig_recovery');
  return 1 - ECHO_NODE_BY_ID.sig_recovery.effect.levels[lvl];
}

function echoSignalAmplify() {
  const lvl = echoLevel('sig_amplify');
  return 1 + ECHO_NODE_BY_ID.sig_amplify.effect.levels[lvl];
}

function echoSignalCapacityMult() {
  const lvl = echoLevel('sig_capacity');
  return 1 + ECHO_NODE_BY_ID.sig_capacity.effect.levels[lvl];
}

function echoAnomalyLingerBonus() {
  const lvl = echoLevel('anom_sight');
  return ECHO_NODE_BY_ID.anom_sight.effect.perLevel * lvl;
}

function echoAnomalyBuffMult() {
  const lvl = echoLevel('anom_pattern_lock');
  return 1 + ECHO_NODE_BY_ID.anom_pattern_lock.effect.perLevel * lvl;
}

function echoAnomalyFrequencyMult() {
  const lvl = echoLevel('anom_frequency');
  return 1 + ECHO_NODE_BY_ID.anom_frequency.effect.perLevel * lvl;
}

function echoAnomalySilhouettes() { return echoOwned('anom_pattern_mem'); }
function echoAnomalySetDouble() { return echoOwned('anom_set_resonance'); }
function echoForcedBloom() { return echoOwned('anom_forced_bloom'); }
function echoTwinBroadcast() { return echoOwned('sig_twin_broadcast'); }
function echoPersistentEcho() { return echoOwned('sig_persistent'); }

function echoUnlockedSignals() {
  const ids = [];
  for (const node of ECHO_WEB_NODES) {
    if (node.effect.kind === 'unlock_signal' && echoOwned(node.id)) {
      ids.push(node.effect.signal);
    }
  }
  return ids;
}
