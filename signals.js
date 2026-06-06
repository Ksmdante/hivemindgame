// Signals — short-duration activatable buffs unlocked via the Signals branch.
// Base values are modified at runtime by Echo Web perks (recovery, amplify,
// capacity). Effect value at fire time is snapshotted into state.signals.active
// so mid-buff perk purchases don't retroactively change running buffs.

const SIGNALS = {
  pulse_wave: {
    id: 'pulse_wave',
    name: 'Pulse Wave',
    description: '+20% generation for 2 minutes.',
    baseDuration: 120,
    baseCooldown: 1800,
    effect: { type: 'generation_multiplier', baseValue: 0.20 },
  },
  frugal: {
    id: 'frugal',
    name: 'Frugal',
    description: 'Generator costs -25% for 90 seconds.',
    baseDuration: 90,
    baseCooldown: 3600,
    effect: { type: 'cost_multiplier', baseValue: -0.25 },
  },
  cascade: {
    id: 'cascade',
    name: 'Cascade',
    description: 'Generation +100% for 60 seconds.',
    baseDuration: 60,
    baseCooldown: 7200,
    effect: { type: 'generation_multiplier', baseValue: 1.0 },
  },
  resonance: {
    id: 'resonance',
    name: 'Resonance',
    description: 'Pulse ×100 for 60 seconds.',
    baseDuration: 60,
    baseCooldown: 10800,
    effect: { type: 'pulse_multiplier', baseValue: 99 },
  },
  overclock: {
    id: 'overclock',
    name: 'Overclock',
    description: 'Generation +500% for 30 seconds.',
    baseDuration: 30,
    baseCooldown: 14400,
    effect: { type: 'generation_multiplier', baseValue: 5.0 },
  },
  convergence: {
    id: 'convergence',
    name: 'Convergence',
    description: 'Next 5 generator purchases are free.',
    baseDuration: null,
    baseCharges: 5,
    baseCooldown: 21600,
    effect: { type: 'free_purchases', baseValue: 5 },
  },
  deep_signal: {
    id: 'deep_signal',
    name: 'Deep Signal',
    description: 'Generation ×10 for 2 minutes.',
    baseDuration: 120,
    baseCooldown: 86400,
    effect: { type: 'generation_multiplier', baseValue: 9.0 },
  },
  quiet_hum: {
    id: 'quiet_hum',
    name: 'Quiet Hum',
    description: 'Offline cap +2h on next session.',
    baseDuration: null,
    baseCooldown: 21600,
    effect: { type: 'offline_cap_bonus', baseValue: 7200 },
  },
};

const SIGNAL_ORDER = [
  'pulse_wave', 'frugal', 'cascade', 'resonance',
  'overclock', 'convergence', 'deep_signal', 'quiet_hum',
];

// Compute the effective signal — base values modified by echo web perks.
function getEffectiveSignal(signalId) {
  const base = SIGNALS[signalId];
  if (!base) return null;
  const cooldownMult = echoSignalCooldownMult();
  const effectMult = echoSignalAmplify();
  const durationMult = echoSignalCapacityMult();
  return {
    ...base,
    cooldown: Math.floor(base.baseCooldown * cooldownMult),
    duration: base.baseDuration != null ? Math.floor(base.baseDuration * durationMult) : null,
    effectValue: base.effect.baseValue * effectMult,
    charges: base.baseCharges != null ? Math.floor(base.baseCharges * effectMult) : null,
  };
}

function signalCooldownRemaining(signalId) {
  const until = state.signals.cooldowns[signalId] || 0;
  return Math.max(0, until - Date.now());
}

function signalReady(signalId) {
  if (state.signals.active.some(a => a.id === signalId)) return false;
  return signalCooldownRemaining(signalId) <= 0;
}

function activeSignals() {
  return state.signals.active;
}

// === Effect aggregation ===

function activeGenerationMultiplier() {
  let mult = 1;
  for (const a of state.signals.active) {
    const sig = SIGNALS[a.id];
    if (sig.effect.type === 'generation_multiplier') {
      mult *= 1 + a.effectValueAtFireTime;
    }
  }
  // Persistent Echo applies at half effect, always-on
  const pid = state.signals.persistentSignal;
  if (pid && SIGNALS[pid] && SIGNALS[pid].effect.type === 'generation_multiplier') {
    const eff = getEffectiveSignal(pid);
    mult *= 1 + eff.effectValue * 0.5;
  }
  return mult;
}

function activeCostMultiplier() {
  let mult = 1;
  for (const a of state.signals.active) {
    const sig = SIGNALS[a.id];
    if (sig.effect.type === 'cost_multiplier') {
      mult *= 1 + a.effectValueAtFireTime;
    }
  }
  const pid = state.signals.persistentSignal;
  if (pid && SIGNALS[pid] && SIGNALS[pid].effect.type === 'cost_multiplier') {
    const eff = getEffectiveSignal(pid);
    mult *= 1 + eff.effectValue * 0.5;
  }
  return Math.max(0.05, mult);
}

function activePulseMultiplier() {
  let mult = 1;
  for (const a of state.signals.active) {
    const sig = SIGNALS[a.id];
    if (sig.effect.type === 'pulse_multiplier') {
      mult *= 1 + a.effectValueAtFireTime;
    }
  }
  const pid = state.signals.persistentSignal;
  if (pid && SIGNALS[pid] && SIGNALS[pid].effect.type === 'pulse_multiplier') {
    const eff = getEffectiveSignal(pid);
    mult *= 1 + eff.effectValue * 0.5;
  }
  return mult;
}

function offlineCapBonusFromSignals() {
  // Consumed and cleared by applyOfflineProgress
  return state.signals.pendingOfflineBonus || 0;
}

// === Activation ===

function activateSignal(signalId, opts) {
  opts = opts || {};
  if (!state.signals.unlocked.includes(signalId)) return false;
  if (!opts.fromCharge && !signalReady(signalId)) return false;
  const eff = getEffectiveSignal(signalId);
  if (!eff) return false;

  if (opts.fromCharge) {
    if ((state.signals.charges || 0) <= 0) return false;
    state.signals.charges = Math.max(0, state.signals.charges - 1);
  } else {
    state.signals.cooldowns[signalId] = Date.now() + eff.cooldown * 1000;
  }

  const base = SIGNALS[signalId];
  if (base.effect.type === 'free_purchases') {
    state.signals.convergencePurchasesRemaining += eff.charges || eff.effectValue;
  } else if (base.effect.type === 'offline_cap_bonus') {
    state.signals.pendingOfflineBonus = (state.signals.pendingOfflineBonus || 0) + eff.effectValue;
  } else if (eff.duration != null) {
    state.signals.active.push({
      id: signalId,
      startedAt: Date.now(),
      endsAt: Date.now() + eff.duration * 1000,
      effectValueAtFireTime: eff.effectValue,
    });
  }

  if (typeof onSignalActivated === 'function') onSignalActivated(signalId);
  scheduleSave();
  return true;
}

function tickSignals() {
  const now = Date.now();
  const before = state.signals.active.length;
  state.signals.active = state.signals.active.filter(a => a.endsAt > now);
  if (state.signals.active.length !== before) {
    scheduleSave();
  }
}

// Convergence: consumes a free-purchase counter. Returns true if the purchase
// should be free.
function consumeConvergenceFreePurchase() {
  if ((state.signals.convergencePurchasesRemaining || 0) > 0) {
    state.signals.convergencePurchasesRemaining--;
    return true;
  }
  return false;
}

function setPersistentSignal(signalId) {
  if (signalId && !state.signals.unlocked.includes(signalId)) return false;
  state.signals.persistentSignal = signalId || null;
  scheduleSave();
  return true;
}
