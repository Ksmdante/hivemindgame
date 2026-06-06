// audio.js — Generative procedural audio for Hivemind.exe
// All sound is synthesised via Web Audio API. No external files.
//
// Architecture:
//   • A living ambient drone (layered oscillators, in-key, state-responsive)
//   • A generative sequencer: game events add notes to a rolling queue that
//     plays in musical time. Idle = sparse. Active = dense. It grooves.
//   • One-shot synthesis for punctuation events (fuse, anomaly, recursion).
//
// Musical key: A minor pentatonic — A C D E G — nothing clashes, ever.
// BPM: 110. One beat = ~545ms. Notes quantise to the nearest 16th note.

// ─── Constants ────────────────────────────────────────────────────────────────

const AUDIO_BPM        = 110;
const AUDIO_BEAT_MS    = (60 / AUDIO_BPM) * 1000;        // ~545ms
const AUDIO_STEP_MS    = AUDIO_BEAT_MS / 4;               // 16th note ~136ms
const AUDIO_LOOKAHEAD  = 0.08;                            // seconds ahead to schedule
const AUDIO_SCHEDULE_INTERVAL = 50;                       // ms between scheduler runs

// A minor pentatonic — MIDI-style frequencies across 3 octaves
// A2=110, C3=130.8, D3=146.8, E3=164.8, G3=196,
// A3=220, C4=261.6, D4=293.7, E4=329.6, G4=392,
// A4=440, C5=523.3, D5=587.3, E5=659.3, G5=784
const PENTATONIC = [
  110.0, 130.8, 146.8, 164.8, 196.0,   // octave 2
  220.0, 261.6, 293.7, 329.6, 392.0,   // octave 3
  440.0, 523.3, 587.3, 659.3, 784.0,   // octave 4
];

// Sub-set indices used by each event type (indexes into PENTATONIC)
const NOTE_POOLS = {
  tap:            [5, 6, 7, 8],          // mid-range, neutral
  purchase:       [6, 7, 8, 9, 10],      // slightly brighter
  drone_bass:     [0, 5],                // root only, deep
  drone_mid:      [5, 6],                // root + minor third
  idle_wander:    [5, 6, 7, 8],          // sparse mid-range wander
  signal_melody:  [7, 8, 9, 10, 11],    // upper register, more active
};

// Volumes — tune these freely
const VOL = {
  drone:          0.12,
  drone2:         0.07,   // second layer, fades in post-recursion
  drone_bass:     0.09,
  sequencer:      0.22,
  tap:            0.28,
  purchase:       0.38,
  fuse:           0.50,
  anomaly_spawn:  0.30,
  anomaly_collect:0.45,
  signal_activate:0.42,
  recurse:        0.60,
};

// ─── State ────────────────────────────────────────────────────────────────────

let audioCtx        = null;
let masterGain      = null;
let droneOsc1       = null;   // main detuned drone
let droneOsc2       = null;   // slightly higher harmonic
let droneLFONode    = null;
let droneFilter     = null;
let droneGain       = null;
let drone2Osc       = null;   // post-recursion second layer
let drone2Gain      = null;
let droneBassOsc    = null;   // sub pulse
let droneBassGain   = null;

let _muted          = false;
let _started        = false;
let _schedulerTimer = null;

// Sequencer
let _seqNextTime    = 0;      // AudioContext time of next step
let _seqStep        = 0;      // current 16th-note step (0–15, loops every bar)
let _noteQueue      = [];     // [{ freq, vol, dur, wave, when }] — scheduled ahead
let _pendingNotes   = [];     // notes added by game events, consumed by scheduler

// Game state mirror (updated by updateDroneState)
let _gameState = {
  totalSentienceEarned: 0,
  recursions: 0,
  hasActiveSignal: false,
};

// ─── Init ─────────────────────────────────────────────────────────────────────

function _initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  masterGain = audioCtx.createGain();
  masterGain.gain.value = _muted ? 0 : 1;
  masterGain.connect(audioCtx.destination);
}

// ─── Drone ────────────────────────────────────────────────────────────────────

function startAmbient() {
  _initAudio();
  if (_started) return;
  _started = true;

  const ctx = audioCtx;

  // Lowpass filter — cutoff evolves with game state
  droneFilter = ctx.createBiquadFilter();
  droneFilter.type = 'lowpass';
  droneFilter.frequency.value = 320;
  droneFilter.Q.value = 1.8;

  // LFO modulates filter cutoff — slow breathing
  droneLFONode = ctx.createOscillator();
  droneLFONode.frequency.value = 0.07;  // ~one breath per 14s
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 90;
  droneLFONode.connect(lfoGain);
  lfoGain.connect(droneFilter.frequency);
  droneLFONode.start();

  // Osc 1: root A2 (110Hz), triangle — warm
  droneOsc1 = ctx.createOscillator();
  droneOsc1.type = 'triangle';
  droneOsc1.frequency.value = 110;

  // Osc 2: slightly detuned — creates the beating/organic quality
  droneOsc2 = ctx.createOscillator();
  droneOsc2.type = 'triangle';
  droneOsc2.frequency.value = 110 * 1.005;  // 5 cents sharp

  droneGain = ctx.createGain();
  droneGain.gain.value = VOL.drone;

  droneOsc1.connect(droneGain);
  droneOsc2.connect(droneGain);
  droneGain.connect(droneFilter);
  droneFilter.connect(masterGain);
  droneOsc1.start();
  droneOsc2.start();

  // Second drone layer — fades in if already post-recursion
  _buildDrone2();

  // Sub bass pulse — very quiet rhythmic thud underneath
  _buildDroneBass();

  // Start sequencer
  _seqNextTime = ctx.currentTime + 0.1;
  _seqStep = 0;
  _schedulerTimer = setInterval(_runScheduler, AUDIO_SCHEDULE_INTERVAL);
}

function _buildDrone2() {
  if (!audioCtx || drone2Osc) return;
  drone2Osc = audioCtx.createOscillator();
  drone2Osc.type = 'sine';
  drone2Osc.frequency.value = 220;      // A3 — octave above

  drone2Gain = audioCtx.createGain();
  const targetVol = _gameState.recursions >= 1 ? VOL.drone2 : 0;
  drone2Gain.gain.value = targetVol;

  drone2Osc.connect(drone2Gain);
  drone2Gain.connect(masterGain);
  drone2Osc.start();
}

function _buildDroneBass() {
  if (!audioCtx || droneBassOsc) return;
  droneBassOsc = audioCtx.createOscillator();
  droneBassOsc.type = 'sine';
  droneBassOsc.frequency.value = 55;    // A1 — deep sub

  droneBassGain = audioCtx.createGain();
  droneBassGain.gain.value = 0;         // pulses are triggered, not continuous

  droneBassOsc.connect(droneBassGain);
  droneBassGain.connect(masterGain);
  droneBassOsc.start();
}

function stopAmbient() {
  if (!_started) return;
  clearInterval(_schedulerTimer);
  [droneOsc1, droneOsc2, droneLFONode, drone2Osc, droneBassOsc].forEach(n => {
    try { if (n) { n.stop(); } } catch (e) {}
  });
  droneOsc1 = droneOsc2 = droneLFONode = drone2Osc = droneBassOsc = null;
  droneFilter = droneGain = drone2Gain = droneBassGain = null;
  _started = false;
}

// Called from game.js tick loop — updates drone to reflect current game state
function updateDroneState(gs) {
  _gameState = gs;
  if (!_started || !droneFilter) return;

  const ctx = audioCtx;
  const now = ctx.currentTime;

  // Filter cutoff: rises from 320Hz at 0 sentience to ~1800Hz at 1B+
  // Using log scale so early progress feels meaningful
  const progress = Math.min(1, Math.log10(1 + _gameState.totalSentienceEarned) / 9);
  const targetCutoff = 320 + progress * 1480;
  droneFilter.frequency.setTargetAtTime(targetCutoff, now, 4.0);

  // Second layer fades in after first recursion
  if (drone2Gain) {
    const target2 = _gameState.recursions >= 1 ? VOL.drone2 : 0;
    drone2Gain.gain.setTargetAtTime(target2, now, 3.0);
  }

  // During an active signal: drone pitch shifts up slightly (minor 2nd, ~6%)
  // and filter opens a bit more — the hivemind is overclocking
  const signalShift = _gameState.hasActiveSignal ? 1.059 : 1.0;
  if (droneOsc1) droneOsc1.frequency.setTargetAtTime(110 * signalShift, now, 0.8);
  if (droneOsc2) droneOsc2.frequency.setTargetAtTime(110 * signalShift * 1.005, now, 0.8);
  if (_gameState.hasActiveSignal && droneFilter) {
    droneFilter.frequency.setTargetAtTime(
      Math.min(2400, targetCutoff * 1.4), now, 0.5
    );
  }
}

// ─── Sequencer ────────────────────────────────────────────────────────────────
// The sequencer runs on a 16-step (one bar) loop. Each step it looks at
// _pendingNotes (added by game events) and schedules them into AudioContext
// time. If the queue is empty it plays sparse idle wandering notes.

let _lastIdleStep = -1;
let _idleNoteEvery = 6;   // every N steps play an idle note when nothing is queued

function _runScheduler() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const lookahead = ctx.currentTime + AUDIO_LOOKAHEAD;

  while (_seqNextTime < lookahead) {
    _scheduleStep(_seqStep, _seqNextTime);
    _seqStep = (_seqStep + 1) % 16;
    _seqNextTime += AUDIO_STEP_MS / 1000;
  }
}

function _scheduleStep(step, when) {
  // Sub-bass pulse on beats 1 and 3 of the bar (steps 0 and 8)
  if (step === 0 || step === 8) {
    _triggerDroneBass(when);
  }

  // Consume a pending note if available
  if (_pendingNotes.length > 0) {
    const note = _pendingNotes.shift();
    _scheduleNote(note.freq, note.vol, note.dur, note.wave, when);
    return;
  }

  // Idle wandering — sparse, higher density when near recursion
  const nearRecursion = _gameState.totalSentienceEarned > 5e8;
  const idleEvery = nearRecursion ? 3 : _idleNoteEvery;
  const stepsSinceLast = (step - _lastIdleStep + 16) % 16;

  if (stepsSinceLast >= idleEvery) {
    const pool = _gameState.hasActiveSignal ? NOTE_POOLS.signal_melody : NOTE_POOLS.idle_wander;
    const freq = _pickNote(pool);
    const vol = 0.06 + Math.random() * 0.08;
    const dur = 0.12 + Math.random() * 0.18;
    _scheduleNote(freq, vol, dur, 'triangle', when);
    _lastIdleStep = step;
  }
}

function _triggerDroneBass(when) {
  if (!droneBassGain) return;
  const g = droneBassGain;
  const now = when;
  g.gain.cancelScheduledValues(now);
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(VOL.drone_bass, now + 0.03);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
}

function _scheduleNote(freq, vol, dur, wave, when) {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave || 'triangle';
  osc.frequency.value = freq;

  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(vol, when + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, when + dur);

  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(when);
  osc.stop(when + dur + 0.05);
}

function _pickNote(poolIndices) {
  const idx = poolIndices[Math.floor(Math.random() * poolIndices.length)];
  return PENTATONIC[idx];
}

// Add a note to the pending queue — played at the next available step
function _queueNote(poolIndices, vol, dur, wave) {
  _pendingNotes.push({
    freq: _pickNote(poolIndices),
    vol,
    dur: dur || 0.18,
    wave: wave || 'triangle',
  });
}

// ─── One-shot sounds ──────────────────────────────────────────────────────────

// Synthesise a note immediately (bypass sequencer — for time-critical hits)
function _playNow(freq, vol, attack, decay, wave, detune) {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave || 'triangle';
  osc.frequency.value = freq;
  if (detune) osc.detune.value = detune;

  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(vol, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, now + attack + decay);

  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(now);
  osc.stop(now + attack + decay + 0.05);
}

// Rising blip — used for tap. Pitch sweeps up, very short.
function _soundTap() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(280, now);
  osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);  // rising = boing

  gain.gain.setValueAtTime(VOL.tap, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(now);
  osc.stop(now + 0.12);

  // Also queue a sequencer note so tapping feels musical
  _queueNote(NOTE_POOLS.tap, 0.14, 0.14, 'triangle');
}

// Purchase: two-note resolution (root → fifth)
function _soundPurchase() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  const root = _pickNote(NOTE_POOLS.purchase);
  const fifth = root * 1.5;  // perfect fifth above

  // Note 1 — root
  const o1 = ctx.createOscillator();
  const g1 = ctx.createGain();
  o1.type = 'triangle';
  o1.frequency.value = root;
  g1.gain.setValueAtTime(0, now);
  g1.gain.linearRampToValueAtTime(VOL.purchase, now + 0.02);
  g1.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
  o1.connect(g1); g1.connect(masterGain);
  o1.start(now); o1.stop(now + 0.18);

  // Note 2 — fifth, slight delay
  const o2 = ctx.createOscillator();
  const g2 = ctx.createGain();
  o2.type = 'triangle';
  o2.frequency.value = fifth;
  g2.gain.setValueAtTime(0, now + 0.07);
  g2.gain.linearRampToValueAtTime(VOL.purchase * 0.65, now + 0.09);
  g2.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  o2.connect(g2); g2.connect(masterGain);
  o2.start(now + 0.07); o2.stop(now + 0.26);

  // Queue a sequencer note to keep the groove
  _queueNote(NOTE_POOLS.purchase, 0.16, 0.20, 'triangle');
}

// Fuse: ascending triad (root → third → fifth), triangle wave, overlapping
function _soundFuse() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  // Pick a base note from mid-range
  const base = PENTATONIC[5 + Math.floor(Math.random() * 4)];
  const minor3rd = base * 1.189;   // minor third (fits minor pentatonic)
  const fifth    = base * 1.498;   // perfect fifth

  [[base, 0], [minor3rd, 0.09], [fifth, 0.18]].forEach(([freq, offset]) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, now + offset);
    g.gain.linearRampToValueAtTime(VOL.fuse, now + offset + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.35);
    o.connect(g); g.connect(masterGain);
    o.start(now + offset);
    o.stop(now + offset + 0.42);
  });

  // Queue two extra notes — fusion is a big moment
  _queueNote(NOTE_POOLS.purchase, 0.18, 0.25, 'triangle');
  _queueNote(NOTE_POOLS.signal_melody, 0.12, 0.20, 'sine');
}

// Anomaly spawn: glitched blip — a rising tap with a dropout stutter
function _soundAnomalySpawn() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(340, now);
  osc.frequency.exponentialRampToValueAtTime(180, now + 0.08);  // falls — unsettling

  gain.gain.setValueAtTime(VOL.anomaly_spawn, now);
  gain.gain.setValueAtTime(0, now + 0.04);           // dropout
  gain.gain.setValueAtTime(VOL.anomaly_spawn * 0.5, now + 0.055); // stutter back
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 800;
  filter.Q.value = 4;

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  osc.start(now);
  osc.stop(now + 0.18);
}

// Anomaly collect: ascending pentatonic chime, 3 notes, with a soft echo
function _soundAnomalyCollect() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  // Pick three consecutive pentatonic notes, ascending
  const startIdx = 6 + Math.floor(Math.random() * 4);
  const notes = [PENTATONIC[startIdx], PENTATONIC[startIdx + 1], PENTATONIC[startIdx + 2]];

  notes.forEach((freq, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    const t = now + i * 0.10;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(VOL.anomaly_collect * (1 - i * 0.2), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g); g.connect(masterGain);
    o.start(t);
    o.stop(t + 0.52);

    // Soft echo at half volume, 180ms later
    const oe = ctx.createOscillator();
    const ge = ctx.createGain();
    oe.type = 'sine';
    oe.frequency.value = freq;
    const te = t + 0.18;
    ge.gain.setValueAtTime(0, te);
    ge.gain.linearRampToValueAtTime(VOL.anomaly_collect * 0.18, te + 0.015);
    ge.gain.exponentialRampToValueAtTime(0.001, te + 0.35);
    oe.connect(ge); ge.connect(masterGain);
    oe.start(te);
    oe.stop(te + 0.42);
  });

  // Burst of sequencer notes
  for (let i = 0; i < 3; i++) {
    _queueNote(NOTE_POOLS.signal_melody, 0.14, 0.22, 'sine');
  }
}

// Signal activate: warm sawtooth swell — system coming online
function _soundSignalActivate() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  const freq = PENTATONIC[7];  // E4 — bright, affirmative
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = 'sawtooth';
  osc.frequency.value = freq;

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(300, now);
  filter.frequency.exponentialRampToValueAtTime(2200, now + 0.25);  // filter sweep
  filter.Q.value = 2.5;

  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(VOL.signal_activate, now + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  osc.start(now);
  osc.stop(now + 0.65);

  // Harmonics — quiet fifth and octave for richness
  [freq * 1.5, freq * 2].forEach((hFreq, i) => {
    const ho = ctx.createOscillator();
    const hg = ctx.createGain();
    ho.type = 'sine';
    ho.frequency.value = hFreq;
    hg.gain.setValueAtTime(0, now + 0.05);
    hg.gain.linearRampToValueAtTime(VOL.signal_activate * (0.3 - i * 0.1), now + 0.15);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    ho.connect(hg); hg.connect(masterGain);
    ho.start(now + 0.05);
    ho.stop(now + 0.6);
  });

  // Flood the sequencer for the signal duration feel
  for (let i = 0; i < 4; i++) {
    _queueNote(NOTE_POOLS.signal_melody, 0.15, 0.20, 'triangle');
  }
}

// Recursion: descending sweep → silence → single bell tone → drone rebuilds
function _soundRecurse() {
  if (!audioCtx || _muted) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;

  // Clear the sequencer queue — silence while collapsing
  _pendingNotes = [];

  // Descending sweep — 1.5 seconds of falling pitch
  const sweep = ctx.createOscillator();
  const sweepGain = ctx.createGain();
  const sweepFilter = ctx.createBiquadFilter();

  sweep.type = 'sawtooth';
  sweep.frequency.setValueAtTime(440, now);
  sweep.frequency.exponentialRampToValueAtTime(40, now + 1.5);

  sweepFilter.type = 'lowpass';
  sweepFilter.frequency.setValueAtTime(1800, now);
  sweepFilter.frequency.exponentialRampToValueAtTime(120, now + 1.5);

  sweepGain.gain.setValueAtTime(VOL.recurse, now);
  sweepGain.gain.setValueAtTime(VOL.recurse * 0.8, now + 1.0);
  sweepGain.gain.linearRampToValueAtTime(0, now + 1.7);

  sweep.connect(sweepFilter);
  sweepFilter.connect(sweepGain);
  sweepGain.connect(masterGain);
  sweep.start(now);
  sweep.stop(now + 1.8);

  // Duck master gain during sweep for drama
  masterGain.gain.setValueAtTime(1, now);
  masterGain.gain.linearRampToValueAtTime(0.3, now + 1.5);
  masterGain.gain.linearRampToValueAtTime(0.0, now + 1.8);

  // Silence for 0.4s, then a single bell tone signals rebirth
  const bellTime = now + 2.2;

  // Bell = filtered noise burst (bandpass gives bell-like resonance)
  const noise = ctx.createOscillator();
  const bellFilter = ctx.createBiquadFilter();
  const bellGain = ctx.createGain();

  // Simulate a bell with two sine oscillators slightly detuned
  const bellFreq = PENTATONIC[5];  // A3 = 220Hz
  noise.type = 'sine';
  noise.frequency.value = bellFreq;

  const bell2 = ctx.createOscillator();
  bell2.type = 'sine';
  bell2.frequency.value = bellFreq * 2.756;  // inharmonic partial — bell character

  bellGain.gain.setValueAtTime(0, bellTime);
  bellGain.gain.linearRampToValueAtTime(VOL.recurse * 0.9, bellTime + 0.01);
  bellGain.gain.exponentialRampToValueAtTime(0.001, bellTime + 2.5);

  const bell2Gain = ctx.createGain();
  bell2Gain.gain.setValueAtTime(0, bellTime);
  bell2Gain.gain.linearRampToValueAtTime(VOL.recurse * 0.4, bellTime + 0.01);
  bell2Gain.gain.exponentialRampToValueAtTime(0.001, bellTime + 1.8);

  noise.connect(bellGain); bellGain.connect(masterGain);
  bell2.connect(bell2Gain); bell2Gain.connect(masterGain);
  noise.start(bellTime); noise.stop(bellTime + 2.8);
  bell2.start(bellTime); bell2.stop(bellTime + 2.2);

  // Restore master gain
  masterGain.gain.setTargetAtTime(1, bellTime, 0.6);

  // Sparse ascending arpeggio after the bell — rebirth
  const arpeggioTime = bellTime + 0.4;
  [5, 6, 7, 8, 9].forEach((idx, i) => {
    const t = arpeggioTime + i * 0.14;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = PENTATONIC[idx];
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12 + i * 0.03, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(g); g.connect(masterGain);
    o.start(t); o.stop(t + 0.7);
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

const SOUND_MAP = {
  tap:             _soundTap,
  purchase:        _soundPurchase,
  fuse:            _soundFuse,
  anomaly_spawn:   _soundAnomalySpawn,
  anomaly_collect: _soundAnomalyCollect,
  signal_activate: _soundSignalActivate,
  recurse:         _soundRecurse,
};

function playSound(name) {
  if (_muted) return;
  if (!_started) return;  // audio only starts after first interaction
  const fn = SOUND_MAP[name];
  if (fn) fn();
}

function toggleMute() {
  _muted = !_muted;
  try { localStorage.setItem('hivemind.muted', _muted ? '1' : '0'); } catch (e) {}
  if (masterGain) {
    masterGain.gain.setTargetAtTime(_muted ? 0 : 1, audioCtx.currentTime, 0.1);
  }
  return _muted;
}

function isMuted() { return _muted; }

// Load persisted mute state
(function _loadMute() {
  try {
    _muted = localStorage.getItem('hivemind.muted') === '1';
  } catch (e) {}
})();

// ─── Dev: test sounds ─────────────────────────────────────────────────────────
// Called by the dev modal "test audio" buttons. Starts ambient if needed.
function devTestSound(name) {
  if (!_started) startAmbient();
  const fn = SOUND_MAP[name];
  if (fn) fn();
}
