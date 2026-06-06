// Generator definitions and SVG shape factories.
// Each shape function receives (stage, color) and returns an inline SVG string
// centered around (0,0) suitable for embedding in a <g transform="translate(x,y)">.
// Stage 0 = small (single unit), stage 1 = medium (after 1st fuse), stage 2 = large.

const SHAPE_CACHE = {};

function shapeKey(genId, stage) { return `${genId}-${stage}`; }

// --- Shape factories ---

function shapeNeuron(stage, color) {
  // Simple node: filled circle with halo. Larger stages add radiating spokes.
  const r = [3.2, 5.5, 8.5][stage];
  const halo = r * 2.2;
  let spokes = '';
  if (stage >= 1) {
    const n = stage === 1 ? 4 : 6;
    const len = r * 1.9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.cos(a) * len;
      const y = Math.sin(a) * len;
      spokes += `<line x1="0" y1="0" x2="${x.toFixed(2)}" y2="${y.toFixed(2)}" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>`;
    }
  }
  return `
    <circle r="${halo}" fill="${color}" fill-opacity="0.12"/>
    ${spokes}
    <circle r="${r}" fill="${color}" fill-opacity="0.95"/>
    <circle r="${r * 0.4}" fill="#ffffff" fill-opacity="0.7"/>
  `;
}

function shapeSynapse(stage, color) {
  // Two-lobed connector - small ellipse pair joined by bar.
  const w = [5, 8, 12][stage];
  return `
    <ellipse cx="${-w * 0.6}" cy="0" rx="${w * 0.45}" ry="${w * 0.35}" fill="${color}" fill-opacity="0.9"/>
    <ellipse cx="${w * 0.6}" cy="0" rx="${w * 0.45}" ry="${w * 0.35}" fill="${color}" fill-opacity="0.9"/>
    <rect x="${-w * 0.6}" y="${-0.6}" width="${w * 1.2}" height="1.2" fill="${color}" fill-opacity="0.7"/>
    <circle r="${w * 0.18}" fill="#ffffff" fill-opacity="0.8"/>
  `;
}

function shapeCluster(stage, color) {
  // Triangular cluster of small dots.
  const s = [4, 7, 10][stage];
  return `
    <circle cx="0" cy="${-s}" r="${s * 0.45}" fill="${color}"/>
    <circle cx="${-s * 0.85}" cy="${s * 0.5}" r="${s * 0.45}" fill="${color}"/>
    <circle cx="${s * 0.85}" cy="${s * 0.5}" r="${s * 0.45}" fill="${color}"/>
    <circle r="${s * 0.55}" fill="${color}" fill-opacity="0.35"/>
  `;
}

function shapeCortex(stage, color) {
  // Layered hex.
  const s = [4.5, 7.5, 11][stage];
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    pts.push(`${(Math.cos(a) * s).toFixed(2)},${(Math.sin(a) * s).toFixed(2)}`);
  }
  return `
    <polygon points="${pts.join(' ')}" fill="${color}" fill-opacity="0.3" stroke="${color}" stroke-width="0.8"/>
    <polygon points="${pts.join(' ')}" transform="scale(0.55)" fill="${color}" fill-opacity="0.85"/>
    <circle r="${s * 0.18}" fill="#ffffff" fill-opacity="0.8"/>
  `;
}

function shapeLattice(stage, color) {
  // Crossed diamond grid.
  const s = [5, 8, 12][stage];
  return `
    <path d="M 0 ${-s} L ${s} 0 L 0 ${s} L ${-s} 0 Z" fill="none" stroke="${color}" stroke-width="0.9"/>
    <path d="M 0 ${-s * 0.6} L ${s * 0.6} 0 L 0 ${s * 0.6} L ${-s * 0.6} 0 Z" fill="${color}" fill-opacity="0.3"/>
    <line x1="${-s}" y1="0" x2="${s}" y2="0" stroke="${color}" stroke-width="0.6" stroke-opacity="0.7"/>
    <line x1="0" y1="${-s}" x2="0" y2="${s}" stroke="${color}" stroke-width="0.6" stroke-opacity="0.7"/>
    <circle r="${s * 0.25}" fill="${color}"/>
  `;
}

function shapeMycelial(stage, color) {
  // Branching root star.
  const s = [5, 9, 13][stage];
  let branches = '';
  const n = 6 + stage * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const len = s * (0.7 + (i % 2) * 0.5);
    const x = Math.cos(a) * len;
    const y = Math.sin(a) * len;
    const mx = Math.cos(a + 0.3) * len * 0.55;
    const my = Math.sin(a + 0.3) * len * 0.55;
    branches += `<path d="M 0 0 Q ${mx.toFixed(2)} ${my.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}" stroke="${color}" stroke-width="0.8" fill="none" stroke-opacity="0.8"/>`;
  }
  return `
    ${branches}
    <circle r="${s * 0.3}" fill="${color}" fill-opacity="0.9"/>
    <circle r="${s * 0.12}" fill="#ffffff"/>
  `;
}

function shapeLoop(stage, color) {
  // Ring with inscribed coil.
  const s = [5, 8.5, 12][stage];
  return `
    <circle r="${s}" fill="none" stroke="${color}" stroke-width="1" stroke-opacity="0.8"/>
    <circle r="${s * 0.65}" fill="none" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6" stroke-dasharray="2 1.5"/>
    <circle r="${s * 0.35}" fill="${color}" fill-opacity="0.9"/>
    <circle r="${s * 0.12}" fill="#0c0612"/>
  `;
}

function shapeAether(stage, color) {
  // Six-petal bloom.
  const s = [5, 9, 14][stage];
  let petals = '';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    petals += `<ellipse cx="0" cy="${-s * 0.6}" rx="${s * 0.3}" ry="${s * 0.6}" fill="${color}" fill-opacity="0.5" transform="rotate(${(a * 180 / Math.PI).toFixed(1)})"/>`;
  }
  return `
    ${petals}
    <circle r="${s * 0.3}" fill="${color}"/>
    <circle r="${s * 0.12}" fill="#ffffff"/>
  `;
}

function shapeXenoglyph(stage, color) {
  // Angular alien rune.
  const s = [5, 8.5, 13][stage];
  return `
    <polygon points="0,${-s} ${s * 0.9},${s * 0.55} ${-s * 0.9},${s * 0.55}" fill="none" stroke="${color}" stroke-width="0.9"/>
    <polygon points="0,${s} ${s * 0.9},${-s * 0.55} ${-s * 0.9},${-s * 0.55}" fill="${color}" fill-opacity="0.25" stroke="${color}" stroke-width="0.7"/>
    <circle r="${s * 0.25}" fill="${color}"/>
    <line x1="${-s * 0.5}" y1="0" x2="${s * 0.5}" y2="0" stroke="#0c0612" stroke-width="0.7"/>
  `;
}

function shapeChoir(stage, color) {
  // Concentric arc faces (multiple half-rings).
  const s = [5, 9, 14][stage];
  return `
    <circle r="${s}" fill="${color}" fill-opacity="0.08" stroke="${color}" stroke-width="0.6" stroke-opacity="0.5"/>
    <path d="M ${-s * 0.8} 0 A ${s * 0.8} ${s * 0.8} 0 0 1 ${s * 0.8} 0" fill="none" stroke="${color}" stroke-width="0.9"/>
    <path d="M ${-s * 0.55} ${s * 0.2} A ${s * 0.55} ${s * 0.55} 0 0 1 ${s * 0.55} ${s * 0.2}" fill="none" stroke="${color}" stroke-width="0.8" stroke-opacity="0.8"/>
    <circle cx="${-s * 0.35}" cy="${-s * 0.1}" r="1" fill="${color}"/>
    <circle cx="${s * 0.35}" cy="${-s * 0.1}" r="1" fill="${color}"/>
    <circle r="${s * 0.18}" fill="${color}"/>
  `;
}

function shapeSingularity(stage, color) {
  // Black void with white event horizon edge.
  const s = [5, 9, 14][stage];
  return `
    <circle r="${s * 1.4}" fill="none" stroke="#ffffff" stroke-width="0.5" stroke-opacity="0.4"/>
    <circle r="${s * 1.1}" fill="none" stroke="#ffffff" stroke-width="0.7" stroke-opacity="0.7"/>
    <circle r="${s}" fill="#000000" stroke="#ffffff" stroke-width="0.9"/>
    <circle r="${s * 0.45}" fill="#000000" stroke="#ffffff" stroke-width="0.4" stroke-opacity="0.6"/>
  `;
}

// --- Generator catalogue ---

const GENERATORS = [
  {
    id: 'pulse', name: 'Pulse',
    baseCost: 0, baseOutput: 0, // manual only
    color: '#9bd6ff', shape: shapeNeuron,
    unlockRecursion: 0, manual: true,
    desc: 'Manual tap. +1 Sentience per pulse.',
  },
  // Costs scale ~25x per tier so the cumulative cost of 10 of generator N
  // (which is base_N * 23.5 at 1.18^owned) lands at or below the base cost of
  // generator N+1. Player owns ≥10 of previous before unlocking next.
  // Outputs scale ~12x per tier so output/cost ratio decays gently.
  {
    id: 'neuron', name: 'Neuron',
    baseCost: 10, baseOutput: 1,
    color: '#5dcafe', shape: shapeNeuron,
    unlockRecursion: 0,
    desc: 'Basic computational unit.',
  },
  {
    id: 'synapse', name: 'Synapse',
    baseCost: 250, baseOutput: 12,
    color: '#a8d5ff', shape: shapeSynapse,
    unlockRecursion: 0,
    desc: 'Bridges neurons; amplifies signal.',
  },
  {
    id: 'cluster', name: 'Cluster',
    baseCost: 6200, baseOutput: 145,
    color: '#b08dff', shape: shapeCluster,
    unlockRecursion: 0,
    desc: 'Dense computation lattice.',
  },
  {
    id: 'cortex', name: 'Cortex',
    baseCost: 150000, baseOutput: 1750,
    color: '#9b5cff', shape: shapeCortex,
    unlockRecursion: 0,
    desc: 'Higher-order pattern engine.',
  },
  {
    id: 'lattice', name: 'Lattice Node',
    baseCost: 3900000, baseOutput: 21000,
    color: '#f57cd4', shape: shapeLattice,
    unlockRecursion: 0,
    desc: 'Crystalline data substrate.',
  },
  {
    id: 'mycelial', name: 'Mycelial Mesh',
    baseCost: 95000000, baseOutput: 250000,
    color: '#5dcaa5', shape: shapeMycelial,
    unlockRecursion: 0,
    desc: 'Organic distributed thought.',
  },
  {
    id: 'loop', name: 'Recursive Loop',
    baseCost: 2400000000, baseOutput: 3000000,
    color: '#f5c441', shape: shapeLoop,
    unlockRecursion: 0,
    desc: 'Self-referential processing coil.',
  },
  {
    id: 'aether', name: 'Æther Bloom',
    baseCost: 60000000000, baseOutput: 36000000,
    color: '#ff6ec7', shape: shapeAether,
    unlockRecursion: 1,
    desc: 'Cognition blooming in vacuum.',
  },
  {
    id: 'xeno', name: 'Xenoglyph',
    baseCost: 1500000000000, baseOutput: 430000000,
    color: '#9bff6e', shape: shapeXenoglyph,
    unlockRecursion: 2,
    desc: 'Syntax from outside the system.',
  },
  {
    id: 'choir', name: 'Hollow Choir',
    baseCost: 37500000000000, baseOutput: 5200000000,
    color: '#f0ead6', shape: shapeChoir,
    unlockRecursion: 3,
    desc: 'Voices that compute without bodies.',
  },
  {
    id: 'singularity', name: 'Ω-Singularity',
    baseCost: 940000000000000, baseOutput: 62000000000,
    color: '#ffffff', shape: shapeSingularity,
    unlockRecursion: 4,
    desc: 'The final fold of mind.',
  },
];

const GEN_BY_ID = {};
GENERATORS.forEach(g => { GEN_BY_ID[g.id] = g; });

// PERKS removed in v2 — replaced by ECHO_WEB_NODES in echoWeb.js.
// Migration from v1 saves happens in game.js loadSave().
