// SVG rendering: organic node placement, per-generator shapes, connection lines,
// visual stage fusing, travel-dot animation, recursion animation.

const VIEW_W = 400;
const VIEW_H = 600;
const SEED_X = VIEW_W / 2;
const SEED_Y = VIEW_H / 2;

const svg = document.getElementById('net');
const gLines = document.getElementById('lines');
const gNodes = document.getElementById('nodes');
const gFx = document.getElementById('fx');

// Node registry: array of node objects
// { id, genId, stage, x, y, parentId, lineEl, nodeEl, mergedFrom: [] }
const nodes = [];
let nextNodeId = 1;
const nodesByGen = {}; // genId -> array of node refs
GENERATORS.forEach(g => { nodesByGen[g.id] = []; });

const MIN_GAP = 12;
const MIN_DIST = 20;
const MAX_DIST = 40;

// === Seed ===
function createSeed() {
  // Always-present central node. Renders as a glowing pulse target.
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('transform', `translate(${SEED_X},${SEED_Y})`);
  g.setAttribute('class', 'seed-node');
  g.innerHTML = `
    <circle r="22" fill="url(#seedGlow)"/>
    <circle r="9" fill="#5dcafe" fill-opacity="0.9"/>
    <circle r="4" fill="#ffffff" fill-opacity="0.9"/>
  `;
  gNodes.appendChild(g);
  // Subtle breathing animation via CSS would be nice; for now use animateTransform
  const anim = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
  return g;
}
let seedEl = null;

// === Node placement ===
function distance(ax, ay, bx, by) {
  const dx = ax - bx; const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function collides(x, y) {
  if (distance(x, y, SEED_X, SEED_Y) < 22) return true;
  for (const n of nodes) {
    if (distance(x, y, n.x, n.y) < MIN_GAP) return true;
  }
  return false;
}

function pickParentNode(gen) {
  // Strongly prefer the most recently created same-gen node so a new wave of
  // stage-0 nodes branches off the latest anchor (a freshly fused medium)
  // rather than scattering across older anchors. Falls back to any node.
  const same = nodesByGen[gen.id];
  if (same.length > 0) {
    return same[same.length - 1];
  }
  if (nodes.length === 0) {
    return { x: SEED_X, y: SEED_Y, id: 'seed' };
  }
  return nodes[nodes.length - 1];
}

function tryPlaceNode(gen, parent) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = MIN_DIST + Math.random() * (MAX_DIST - MIN_DIST);
    const x = parent.x + Math.cos(a) * d;
    const y = parent.y + Math.sin(a) * d;
    // Keep nodes inside viewbox with a margin
    if (x < 18 || x > VIEW_W - 18 || y < 18 || y > VIEW_H - 18) continue;
    if (!collides(x, y)) return { x, y };
  }
  return null;
}

function createLineFromParent(parent, node) {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', parent.x);
  line.setAttribute('y1', parent.y);
  line.setAttribute('x2', node.x);
  line.setAttribute('y2', node.y);
  line.setAttribute('stroke', '#2a5080');
  line.setAttribute('stroke-opacity', '0.3');
  line.setAttribute('stroke-width', '0.5');
  gLines.appendChild(line);
  return line;
}

function buildNodeElement(node) {
  // Outer <g> carries the SVG translate (positioning).
  // Inner <g> carries the CSS pulse animation (transform: scale) so the two
  // transforms don't fight — SVG transform on outer, CSS transform on inner.
  const gen = GEN_BY_ID[node.genId];
  const outer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  outer.setAttribute('transform', `translate(${node.x.toFixed(2)},${node.y.toFixed(2)})`);
  const inner = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  inner.setAttribute('class', 'node-pulse');
  inner.style.animationDelay = (Math.random() * 2).toFixed(2) + 's';
  inner.innerHTML = gen.shape(node.stage, gen.color);
  outer.appendChild(inner);
  outer.classList.add('node-flash');
  gNodes.appendChild(outer);
  node.nodeEl = outer;
  node.innerEl = inner;
}

function addNode(gen) {
  let parent = pickParentNode(gen);
  let pos = tryPlaceNode(gen, parent);
  for (let i = 0; !pos && i < 5; i++) {
    parent = pickParentNode(gen);
    pos = tryPlaceNode(gen, parent);
  }
  if (!pos) {
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 40 + Math.random() * 120;
      const x = SEED_X + Math.cos(a) * d;
      const y = SEED_Y + Math.sin(a) * d;
      if (x > 18 && x < VIEW_W - 18 && y > 18 && y < VIEW_H - 18 && !collides(x, y)) {
        pos = { x, y };
        parent = { x: SEED_X, y: SEED_Y, id: 'seed' };
        break;
      }
    }
  }
  if (!pos) return null;

  const node = {
    id: nextNodeId++,
    genId: gen.id,
    stage: 0,
    x: pos.x, y: pos.y,
    parent,
  };
  node.lineEl = createLineFromParent(parent, node);
  buildNodeElement(node);
  nodes.push(node);
  nodesByGen[gen.id].push(node);
  scheduleTravelDot(node);
  return node;
}

function refreshNodeEl(node) {
  const gen = GEN_BY_ID[node.genId];
  if (!node.innerEl) return;
  node.innerEl.innerHTML = gen.shape(node.stage, gen.color);
  node.nodeEl.setAttribute('transform', `translate(${node.x.toFixed(2)},${node.y.toFixed(2)})`);
}

// === Fusing ===
// Two kinds of fusion event:
//   small→medium: every 25 owned, all current stage-0 nodes of that gen collapse
//                 into a single stage-1 node at their centroid.
//   medium→large: every 20 small-fusions (i.e. every 500 owned), all current
//                 stage-1 nodes of that gen collapse into a single stage-2.
// Events run through a serial queue so animations don't overlap.

const FUSE_SMALL_AT = 25;
const FUSE_LARGE_AT = 20; // every N small-fusions triggers a large-fusion
const FUSE_DURATION_MS = 1000;
const FUSE_GAP_MS = 150;

const fusionQueue = [];
let fusionRunning = false;

function maybeFuse(gen) {
  const owned = state.owned[gen.id];
  const expectedSmall = Math.floor(owned / FUSE_SMALL_AT);
  const fa = state.fusionsApplied[gen.id];
  while (fa.small < expectedSmall) {
    fa.small++;
    enqueueFusion(gen.id, 'small');
    // every 20th small fusion also triggers a large fusion
    if (fa.small % FUSE_LARGE_AT === 0) {
      fa.large++;
      enqueueFusion(gen.id, 'large');
    }
  }
}

function enqueueFusion(genId, kind) {
  fusionQueue.push({ genId, kind });
  if (!fusionRunning) runNextFusion();
}

function runNextFusion() {
  if (fusionQueue.length === 0) { fusionRunning = false; return; }
  fusionRunning = true;
  const job = fusionQueue.shift();
  const gen = GEN_BY_ID[job.genId];
  const victims = nodesByGen[gen.id].filter(n =>
    job.kind === 'small' ? n.stage === 0 : n.stage === 1
  );
  if (victims.length === 0) {
    // Nothing to fuse visually (e.g. save replay) — skip but stay in queue order.
    setTimeout(runNextFusion, 0);
    return;
  }
  const newStage = job.kind === 'small' ? 1 : 2;
  performFusion(gen, victims, newStage, () => {
    setTimeout(runNextFusion, FUSE_GAP_MS);
  });
}

function performFusion(gen, victims, newStage, done) {
  // Centroid of all victims — destination for both drift animation and the
  // resulting fused node.
  let cx = 0, cy = 0;
  victims.forEach(v => { cx += v.x; cy += v.y; });
  cx /= victims.length; cy /= victims.length;
  const victimSet = new Set(victims);

  // Drift each victim toward centroid (CSS transition on outer <g> transform).
  victims.forEach(v => {
    if (v._travelTimer) { clearTimeout(v._travelTimer); v._travelTimer = null; }
    if (v.nodeEl) {
      v.nodeEl.style.transition = `transform ${FUSE_DURATION_MS}ms ease-in-out, opacity ${FUSE_DURATION_MS}ms ease-in-out`;
      v.nodeEl.setAttribute('transform', `translate(${cx.toFixed(2)},${cy.toFixed(2)})`);
      v.nodeEl.style.opacity = '0.2';
    }
    if (v.lineEl) {
      v.lineEl.style.transition = `opacity ${FUSE_DURATION_MS}ms, x2 ${FUSE_DURATION_MS}ms, y2 ${FUSE_DURATION_MS}ms`;
      v.lineEl.setAttribute('x2', cx.toFixed(2));
      v.lineEl.setAttribute('y2', cy.toFixed(2));
      v.lineEl.style.opacity = '0.05';
    }
    if (v.extraLines) {
      v.extraLines.forEach(el => {
        el.style.transition = `opacity ${FUSE_DURATION_MS}ms`;
        el.style.opacity = '0';
      });
    }
  });

  setTimeout(() => {
    // If a recursion (or another teardown) wiped the world during our drift
    // animation, bail without spawning an orphaned node.
    if (!victims[0].nodeEl || !victims[0].nodeEl.isConnected) {
      if (done) done();
      return;
    }
    // Collect unique parents that survive (none of the victims themselves).
    const parents = [];
    const seen = new Set();
    victims.forEach(v => {
      const p = v.parent;
      if (!p) return;
      if (victimSet.has(p)) return;
      const key = p.id !== undefined ? `n${p.id}` : 'seed';
      if (seen.has(key)) return;
      seen.add(key);
      parents.push(p);
    });
    if (parents.length === 0) parents.push({ id: 'seed', x: SEED_X, y: SEED_Y });

    // Tear down victims.
    victims.forEach(v => {
      if (v.lineEl && v.lineEl.parentNode) v.lineEl.parentNode.removeChild(v.lineEl);
      if (v.extraLines) v.extraLines.forEach(el => el.parentNode && el.parentNode.removeChild(el));
      if (v.nodeEl && v.nodeEl.parentNode) v.nodeEl.parentNode.removeChild(v.nodeEl);
      const idx = nodes.indexOf(v); if (idx >= 0) nodes.splice(idx, 1);
      const gidx = nodesByGen[gen.id].indexOf(v); if (gidx >= 0) nodesByGen[gen.id].splice(gidx, 1);
    });

    // Build the fused node at the centroid.
    const fused = {
      id: nextNodeId++,
      genId: gen.id,
      stage: newStage,
      x: cx, y: cy,
      parent: parents[0],
    };
    buildNodeElement(fused);
    fused.lineEl = createLineFromParent(parents[0], fused);
    if (parents.length > 1) {
      fused.extraLines = parents.slice(1).map(p => createLineFromParent(p, fused));
    }

    // Re-parent any surviving node that previously pointed at a victim.
    nodes.forEach(other => {
      if (victimSet.has(other.parent)) {
        other.parent = fused;
        if (other.lineEl) {
          other.lineEl.setAttribute('x1', cx.toFixed(2));
          other.lineEl.setAttribute('y1', cy.toFixed(2));
          other.lineEl.style.opacity = '';
        }
      }
    });

    nodes.push(fused);
    nodesByGen[gen.id].push(fused);
    scheduleTravelDot(fused);
    if (typeof playSound === 'function') playSound('fuse');

    if (done) done();
  }, FUSE_DURATION_MS);
}

// === Travel dots ===
// requestAnimationFrame-based to avoid SVG SMIL (deprecated / flaky on iOS).
// A brighter dot travels along the parent-to-node line every 4-6 seconds.
function scheduleTravelDot(node) {
  if (!node.lineEl) return;
  const fire = () => {
    if (!node.nodeEl || !node.nodeEl.parentNode) {
      node._travelTimer = null;
      return;
    }
    const px = parseFloat(node.lineEl.getAttribute('x1'));
    const py = parseFloat(node.lineEl.getAttribute('y1'));
    const tx = node.x; const ty = node.y;
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', '1.4');
    dot.setAttribute('cx', px);
    dot.setAttribute('cy', py);
    dot.setAttribute('class', 'travel-dot');
    gFx.appendChild(dot);
    const duration = 1200;
    const start = performance.now();
    function step(t) {
      const elapsed = t - start;
      const p = Math.min(1, elapsed / duration);
      dot.setAttribute('cx', (px + (tx - px) * p).toFixed(2));
      dot.setAttribute('cy', (py + (ty - py) * p).toFixed(2));
      if (p < 1 && dot.parentNode) {
        requestAnimationFrame(step);
      } else if (dot.parentNode) {
        dot.parentNode.removeChild(dot);
      }
    }
    requestAnimationFrame(step);
    const next = 4000 + Math.random() * 2000;
    node._travelTimer = setTimeout(fire, next);
  };
  node._travelTimer = setTimeout(fire, 1000 + Math.random() * 3000);
}

// === Tap effects ===
function spawnTapEffect(viewX, viewY, gainValue) {
  // Ripple
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  ring.setAttribute('cx', viewX); ring.setAttribute('cy', viewY);
  ring.setAttribute('r', '6');
  ring.setAttribute('fill', 'none');
  ring.setAttribute('stroke', '#9bd6ff');
  ring.setAttribute('stroke-width', '2');
  ring.setAttribute('class', 'tap-ripple');
  gFx.appendChild(ring);
  setTimeout(() => ring.parentNode && ring.parentNode.removeChild(ring), 650);

  // Floating number
  const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  txt.setAttribute('x', viewX); txt.setAttribute('y', viewY - 12);
  txt.setAttribute('text-anchor', 'middle');
  txt.setAttribute('class', 'tap-num');
  txt.textContent = '+' + fmtNum(gainValue);
  gFx.appendChild(txt);
  setTimeout(() => txt.parentNode && txt.parentNode.removeChild(txt), 950);

  // Flash seed
  if (seedEl) {
    seedEl.classList.remove('node-flash');
    void seedEl.getBoundingClientRect();
    seedEl.classList.add('node-flash');
  }
}

// Convert client coords to SVG viewBox coords.
function clientToView(clientX, clientY) {
  const pt = svg.createSVGPoint();
  pt.x = clientX; pt.y = clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: SEED_X, y: SEED_Y };
  const local = pt.matrixTransform(ctm.inverse());
  return { x: local.x, y: local.y };
}

// === Recursion animation ===
function playRecursionAnimation(callback) {
  // 1. Flash white. 2. Spiral toward center. 3. Collapse. 4. Reset.
  const allEls = [...gNodes.children].filter(c => c !== seedEl);
  const allLines = [...gLines.children];

  // Flash
  svg.classList.add('recursing');

  // Spiral phase: 0.8s — 2s; collapse phase: 2s — 2.8s
  allEls.forEach((el, i) => {
    el.style.transition = 'transform 1.2s cubic-bezier(.45,.1,.55,.95), opacity 1s';
    const angle = (i / allEls.length) * Math.PI * 6;
    const radius = 40 + i * 1.2;
    const sx = SEED_X + Math.cos(angle) * radius;
    const sy = SEED_Y + Math.sin(angle) * radius;
    setTimeout(() => {
      el.setAttribute('transform', `translate(${sx.toFixed(1)},${sy.toFixed(1)})`);
    }, 800);
    setTimeout(() => {
      el.style.transition = 'transform 0.8s cubic-bezier(.7,0,.9,.3), opacity 0.6s';
      el.setAttribute('transform', `translate(${SEED_X},${SEED_Y})`);
      el.style.opacity = '0';
    }, 2000);
  });
  allLines.forEach(l => {
    l.style.transition = 'opacity 1.5s';
    setTimeout(() => l.style.opacity = '0', 800);
  });

  setTimeout(() => {
    // clear everything
    nodes.forEach(n => { if (n._travelTimer) clearTimeout(n._travelTimer); });
    nodes.length = 0;
    for (const k in nodesByGen) nodesByGen[k] = [];
    fusionQueue.length = 0;
    fusionRunning = false;
    gLines.innerHTML = '';
    gNodes.innerHTML = '';
    gFx.innerHTML = '';
    seedEl = createSeed();
    svg.classList.remove('recursing');
    if (callback) callback();
  }, 3000);
}

// === Hook: called when a generator is purchased ===
function onGeneratorPurchased(gen) {
  // Manual generators skip rendering
  if (gen.manual) return;
  addNode(gen);
  maybeFuse(gen);
  if (typeof playSound === 'function') playSound('purchase');
}

function onRecursion(gainedEchoes) {
  if (typeof playSound === 'function') playSound('recurse');
  playRecursionAnimation(() => {
    // Clear any anomalies on canvas (visually); collected set persists
    if (anomalyLayer) anomalyLayer.innerHTML = '';
    for (const k in anomalyEls) delete anomalyEls[k];
    showToast(`AWAKENED — +${fmtNum(gainedEchoes)} Echoes`);
  });
}

// === Anomalies on the canvas ===
let anomalyLayer = null;
const anomalyEls = {};         // id → DOM <g> (kept out of state to avoid serialising)
function ensureAnomalyLayer() {
  if (anomalyLayer) return anomalyLayer;
  anomalyLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  anomalyLayer.setAttribute('id', 'anomalies');
  gFx.parentNode.appendChild(anomalyLayer);
  return anomalyLayer;
}

function pickAnomalySpawnPosition(genId) {
  if (genId === 'generic') {
    return {
      x: 30 + Math.random() * (VIEW_W - 60),
      y: 30 + Math.random() * (VIEW_H - 60),
    };
  }
  const same = nodesByGen[genId];
  if (same && same.length > 0) {
    const n = same[Math.floor(Math.random() * same.length)];
    // jitter slightly so it doesn't sit perfectly on top
    const dx = (Math.random() - 0.5) * 18;
    const dy = (Math.random() - 0.5) * 18;
    return { x: Math.max(20, Math.min(VIEW_W - 20, n.x + dx)),
             y: Math.max(20, Math.min(VIEW_H - 20, n.y + dy)) };
  }
  // No nodes of that gen — random position
  return {
    x: 30 + Math.random() * (VIEW_W - 60),
    y: 30 + Math.random() * (VIEW_H - 60),
  };
}

function renderAnomalyOnCanvas(entry) {
  const layer = ensureAnomalyLayer();
  const def = ANOMALY_BY_ID[entry.id];
  if (!def) return;
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'anomaly');
  g.setAttribute('transform', `translate(${entry.x},${entry.y})`);
  g.setAttribute('data-anomaly-id', entry.id);
  g.innerHTML = `
    <circle r="18" fill="#f57cd4" fill-opacity="0.08"/>
    <circle r="14" fill="none" stroke="#f57cd4" stroke-width="0.5" stroke-opacity="0.4" class="anom-ring"/>
    ${def.svg}
  `;
  // Slightly larger hitbox
  const hit = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  hit.setAttribute('r', 18);
  hit.setAttribute('fill', 'transparent');
  hit.setAttribute('style', 'cursor:pointer');
  g.appendChild(hit);
  g.addEventListener('click', (e) => {
    e.stopPropagation();
    collectAnomaly(entry.id);
  });
  g.addEventListener('touchstart', (e) => {
    e.stopPropagation();
    e.preventDefault();
    collectAnomaly(entry.id);
  }, { passive: false });
  layer.appendChild(g);
  anomalyEls[entry.id] = g;

  // Wrongness ripple
  const ripple = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  ripple.setAttribute('cx', entry.x);
  ripple.setAttribute('cy', entry.y);
  ripple.setAttribute('r', 8);
  ripple.setAttribute('fill', 'none');
  ripple.setAttribute('stroke', '#f57cd4');
  ripple.setAttribute('stroke-width', 1);
  ripple.setAttribute('class', 'anom-spawn-ripple');
  gFx.appendChild(ripple);
  setTimeout(() => ripple.parentNode && ripple.parentNode.removeChild(ripple), 1200);
}

function removeAnomalyFromCanvas(entry) {
  const g = anomalyEls[entry.id];
  if (g && g.parentNode) g.parentNode.removeChild(g);
  delete anomalyEls[entry.id];
}

function onAnomalySpawned(entry) {
  renderAnomalyOnCanvas(entry);
  if (typeof playSound === 'function') playSound('anomaly_spawn');
}
function onAnomalyExpired(entry) {
  removeAnomalyFromCanvas(entry);
}
function onAnomalyCollected(entry, info) {
  removeAnomalyFromCanvas(entry);
  if (typeof playSound === 'function') playSound('anomaly_collect');
  // Particle burst
  const layer = gFx;
  const color = '#f57cd4';
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
    const d = 18 + Math.random() * 18;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    p.setAttribute('cx', entry.x);
    p.setAttribute('cy', entry.y);
    p.setAttribute('r', 1.5);
    p.setAttribute('fill', color);
    p.style.transition = 'transform 0.7s ease-out, opacity 0.7s';
    layer.appendChild(p);
    requestAnimationFrame(() => {
      p.style.transform = `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px)`;
      p.style.opacity = '0';
    });
    setTimeout(() => p.parentNode && p.parentNode.removeChild(p), 800);
  }
  if (info.firstEver) playFirstAnomalyReveal();
  else if (!info.alreadyCollected) showToast(`ANOMALY · ${ANOMALY_BY_ID[entry.id].name}`);
}

function playFirstAnomalyReveal() {
  const overlay = document.getElementById('first-anomaly-overlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  setTimeout(() => {
    overlay.classList.add('fading');
  }, 2400);
  setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('fading');
    if (typeof onEchoUiRefresh === 'function') onEchoUiRefresh();
    if (typeof refreshAll === 'function') refreshAll();
  }, 3200);
}

// === Signal activation FX ===
function onSignalActivated(signalId) {
  if (typeof playSound === 'function') playSound('signal_activate');
  // Flash the network in a green/teal tint briefly
  svg.classList.add('signal-flash');
  setTimeout(() => svg.classList.remove('signal-flash'), 700);
  showToast(`SIGNAL · ${SIGNALS[signalId].name}`);
}

// === On Echo Web purchase ===
function onEchoUiRefresh() {
  if (typeof refreshEchoWebUI === 'function') refreshEchoWebUI();
  if (typeof refreshSignalsPanel === 'function') refreshSignalsPanel();
  if (typeof refreshAnomaliesPanel === 'function') refreshAnomaliesPanel();
  if (typeof refreshTabs === 'function') refreshTabs();
}

// === Init ===
function initRender() {
  seedEl = createSeed();
  // Rebuild a visual approximation of the saved state. For each generator:
  //   - numLarge  = fusions.large
  //   - numMedium = fusions.small - 20 * fusions.large
  //   - numSmall  = owned - 25 * fusions.small
  // Place large first (anchors), then medium (branching off large or seed),
  // then small (branching off medium when present, else off large/seed).
  for (const gen of GENERATORS) {
    if (gen.manual) continue;
    const owned = state.owned[gen.id];
    if (owned === 0) continue;
    const fa = state.fusionsApplied[gen.id] || { small: 0, large: 0 };
    const numLarge = fa.large;
    const numMedium = Math.max(0, fa.small - FUSE_LARGE_AT * fa.large);
    const numSmall = Math.max(0, owned - FUSE_SMALL_AT * fa.small);
    placeStaged(gen, 2, numLarge);
    placeStaged(gen, 1, numMedium);
    placeStaged(gen, 0, numSmall);
  }
}

function restoreAnomaliesOnCanvas() {
  if (!state.anomalies || !state.anomalies.activeOnCanvas) return;
  // Drop any that have already expired
  const now = Date.now();
  state.anomalies.activeOnCanvas = state.anomalies.activeOnCanvas.filter(a => a.expiresAt > now);
  for (const entry of state.anomalies.activeOnCanvas) {
    renderAnomalyOnCanvas(entry);
  }
}

function placeStaged(gen, stage, count) {
  // Place `count` nodes of the given stage. Reuses addNode then promotes.
  // Cap visual count per stage to keep the canvas readable.
  const cap = stage === 0 ? 25 : (stage === 1 ? 20 : 5);
  const n = Math.min(count, cap);
  for (let i = 0; i < n; i++) {
    const node = addNode(gen);
    if (!node) break;
    if (stage !== 0) {
      node.stage = stage;
      refreshNodeEl(node);
    }
  }
}
