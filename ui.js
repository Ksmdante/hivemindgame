// Panels, generator list, echo web, signals, anomalies, tabs, tap handling.

const el = {
  sentience: document.getElementById('sentience'),
  rate: document.getElementById('sentience-rate'),
  echoes: document.getElementById('echoes'),
  rcount: document.getElementById('recursion-count'),
  genList: document.getElementById('gen-list'),
  panels: document.querySelectorAll('.panel'),
  tabs: document.querySelectorAll('.tab'),
  recurseBtn: document.getElementById('recursion-btn'),
  toast: document.getElementById('toast'),
  offlineModal: document.getElementById('offline-modal'),
  offlineBody: document.getElementById('offline-body'),
  offlineClose: document.getElementById('offline-close'),
  signalsList: document.getElementById('signals-list'),
  signalsDrawer: document.getElementById('signals-drawer'),
  signalsScrim: document.getElementById('signals-scrim'),
  signalsDrawerClose: document.getElementById('signals-drawer-close'),
  anomalyGrid: document.getElementById('anomaly-grid'),
  anomalyProgress: document.getElementById('anomaly-progress'),
  activeSignals: document.getElementById('active-signals'),
  migrationModal: document.getElementById('migration-modal'),
  migrationBody: document.getElementById('migration-body'),
  migrationClose: document.getElementById('migration-close'),
};

// === Tab switching ===
// Signals tab is special: it toggles a right-side slideout drawer rather
// than swapping the main panel. Other tabs behave as full-screen panels.
function setSignalsDrawerOpen(open) {
  if (!el.signalsDrawer) return;
  el.signalsDrawer.classList.toggle('hidden', !open);
  el.signalsDrawer.setAttribute('aria-hidden', open ? 'false' : 'true');
  el.signalsScrim.classList.toggle('hidden', !open);
  const sigTab = document.querySelector('[data-tab="signals"]');
  if (sigTab) sigTab.classList.toggle('active', open);
  if (open) {
    refreshSignalsPanel();
    setDrawerOpen(false);                // auto-close the bottom generators drawer
  }
}

el.tabs.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    if (target === 'signals') {
      const opening = el.signalsDrawer.classList.contains('hidden');
      setSignalsDrawerOpen(opening);
      return;
    }
    // Any panel-switching tab also closes the slideout.
    setSignalsDrawerOpen(false);
    el.tabs.forEach(t => {
      if (t.dataset.tab === 'signals') return;        // leave signals state alone
      t.classList.toggle('active', t === btn);
    });
    el.panels.forEach(p => p.classList.toggle('active', p.dataset.panel === target));
    // Leaving the network view collapses the generators drawer so the new
    // panel gets the full screen.
    if (target !== 'network') setDrawerOpen(false);
    if (target === 'echoes') refreshEchoWebUI();
    if (target === 'anomalies') refreshAnomaliesPanel();
  });
});

if (el.signalsScrim) el.signalsScrim.addEventListener('click', () => setSignalsDrawerOpen(false));
if (el.signalsDrawerClose) el.signalsDrawerClose.addEventListener('click', () => setSignalsDrawerOpen(false));

// === Tab visibility ===
const tabBar = document.getElementById('tabs');
const echoTab = document.querySelector('[data-tab="echoes"]');
const signalsTab = document.querySelector('[data-tab="signals"]');
const anomTab = document.querySelector('[data-tab="anomalies"]');
const netTab = document.querySelector('[data-tab="network"]');

function refreshTabs() {
  const echoVisible = state.recursions >= 1 || (state.echoes > 0) || Object.keys(state.echoWeb.purchased).length > 0;
  const signalsVisible = (state.signals.unlocked && state.signals.unlocked.length > 0);
  const anomVisible = (state.anomalies.collected && state.anomalies.collected.length > 0);
  echoTab.classList.toggle('hidden', !echoVisible);
  signalsTab.classList.toggle('hidden', !signalsVisible);
  anomTab.classList.toggle('hidden', !anomVisible);
  const anyExtra = echoVisible || signalsVisible || anomVisible;
  tabBar.classList.toggle('hidden', !anyExtra);
  // If active tab got hidden, fall back to network
  const active = document.querySelector('.tab.active');
  if (active && active.classList.contains('hidden')) netTab.click();
}
// Back-compat alias for echoes
function refreshEchoVisibility() { refreshTabs(); }

// === Drawer ===
const drawer = document.getElementById('drawer');
const drawerHandle = document.getElementById('drawer-handle');
function setDrawerOpen(open) {
  drawer.classList.toggle('open', open);
  state.drawerOpen = open;
  scheduleSave();
  if (open) refreshGenRows();
}
drawerHandle.addEventListener('click', (e) => {
  e.stopPropagation();
  setDrawerOpen(!drawer.classList.contains('open'));
});

// === Generators panel ===
function buildGenList() {
  el.genList.innerHTML = `
    <div class="buy-mode">
      <button data-qty="1">×1</button>
      <button data-qty="10">×10</button>
      <button data-qty="max">MAX</button>
    </div>
    <div id="gen-rows"></div>
  `;
  const rows = document.getElementById('gen-rows');
  for (const gen of GENERATORS) {
    const row = document.createElement('div');
    row.className = 'gen-row';
    row.dataset.gen = gen.id;
    row.innerHTML = `
      <div class="gen-icon">
        <svg viewBox="-18 -18 36 36">${gen.shape(1, gen.color)}</svg>
      </div>
      <div class="gen-info">
        <div class="gen-name">${gen.name}</div>
        <div class="gen-meta">
          <span class="owned">×<span data-owned>0</span></span>
          <span class="rate" data-rate></span>
        </div>
      </div>
      <button class="gen-buy" data-buy>
        <div class="qty">BUY <span data-buyqty>1</span></div>
        <div class="cost" data-cost>—</div>
      </button>
    `;
    if (gen.manual) {
      const btn = row.querySelector('.gen-buy');
      btn.disabled = true;
      btn.querySelector('.cost').textContent = 'TAP';
      btn.querySelector('.qty').textContent = 'MANUAL';
    } else {
      row.querySelector('.gen-buy').addEventListener('click', () => attemptBuy(gen));
    }
    rows.appendChild(row);
  }
  const modeBtns = el.genList.querySelectorAll('.buy-mode button');
  function syncMode() {
    modeBtns.forEach(b => {
      const q = b.dataset.qty === 'max' ? 'max' : Number(b.dataset.qty);
      b.classList.toggle('active', q === state.buyMode);
    });
  }
  modeBtns.forEach(b => b.addEventListener('click', () => {
    state.buyMode = b.dataset.qty === 'max' ? 'max' : Number(b.dataset.qty);
    syncMode();
    scheduleSave();
    refreshGenRows();
  }));
  syncMode();
}

function attemptBuy(gen) {
  const qty = state.buyMode;
  const bought = buyGenerator(gen, qty);
  if (bought === 0) showToast('insufficient');
}

function isNameRevealed(gen) {
  if (gen.manual) return true;
  if (!unlockedFor(gen)) return false;
  if (state.owned[gen.id] >= 1) return true;
  return state.totalSentienceEverEarned >= gen.baseCost * 0.5;
}

function redactName(name) { return name.replace(/[^\s]/g, '█'); }

function refreshGenRows() {
  const rows = el.genList.querySelectorAll('.gen-row');
  rows.forEach(row => {
    const gen = GEN_BY_ID[row.dataset.gen];
    const revealed = isNameRevealed(gen);
    // Hide the entire row until the player is close enough — no icon, no
    // redacted name, no placeholder. The catalogue is discovered through play.
    row.classList.toggle('hidden', !revealed);
    if (!revealed) return;
    const locked = !unlockedFor(gen);
    row.classList.toggle('locked', locked);
    row.classList.toggle('redacted', false);
    const nameEl = row.querySelector('.gen-name');
    nameEl.textContent = gen.name;
    row.querySelector('[data-owned]').textContent = state.owned[gen.id];
    const rateEl = row.querySelector('[data-rate]');
    if (gen.manual) {
      rateEl.textContent = pulseValue() + '/tap';
    } else {
      const out = genOutput(gen);
      rateEl.textContent = out > 0 ? ' • ' + fmtNum(out) + '/s' : '';
    }
    const buyBtn = row.querySelector('[data-buy]');
    if (gen.manual) return;
    const qty = state.buyMode === 'max' ? Math.max(1, maxAffordable(gen)) : state.buyMode;
    const cost = bulkCost(gen, qty);
    buyBtn.querySelector('[data-cost]').textContent = locked
      ? `R${gen.unlockRecursion}`
      : fmtNum(cost);
    buyBtn.querySelector('[data-buyqty]').textContent = `×${qty}`;
    const afford = !locked && state.sentience >= cost && (state.buyMode === 'max' ? maxAffordable(gen) > 0 : true);
    buyBtn.disabled = locked || !afford;
    buyBtn.classList.toggle('afford', afford);
    row.classList.toggle('afford', afford);
  });
}

// === Signals panel ===
function buildSignalsPanel() {
  el.signalsList.innerHTML = '';
}

function refreshSignalsPanel() {
  if (!el.signalsList) return;
  const unlocked = state.signals.unlocked.filter(id => SIGNALS[id]);
  if (unlocked.length === 0) {
    el.signalsList.innerHTML = `<div class="signals-empty">// no signals unlocked.<br/>buy a signal node in the echo web.</div>`;
    return;
  }
  const order = SIGNAL_ORDER.filter(id => unlocked.includes(id));
  const persistent = state.signals.persistentSignal;
  let html = '';
  if (state.signals.charges > 0) {
    html += `<div class="charges-banner">⚡ ${state.signals.charges} TWIN BROADCAST CHARGE${state.signals.charges === 1 ? '' : 'S'} (TAP A SIGNAL TO USE)</div>`;
  }
  for (const id of order) {
    const base = SIGNALS[id];
    const eff = getEffectiveSignal(id);
    const active = state.signals.active.find(a => a.id === id);
    const cdRemaining = signalCooldownRemaining(id);
    const isReady = signalReady(id) || state.signals.charges > 0;
    const isPersistent = persistent === id;
    let btnLabel, btnClass = '';
    if (active) {
      btnLabel = `ACTIVE — ${fmtCountdown(active.endsAt - Date.now())} REMAINING`;
      btnClass = 'active-state';
    } else if (cdRemaining > 0 && state.signals.charges === 0) {
      btnLabel = `${fmtCountdown(cdRemaining)} CD`;
      btnClass = 'cooldown';
    } else {
      btnLabel = state.signals.charges > 0 ? 'ACTIVATE ⚡' : 'ACTIVATE';
    }
    const cardClass = active ? 'active' : (isReady && !cdRemaining ? 'ready' : '');
    html += `
      <div class="signal-card ${cardClass}">
        <div class="signal-name">${base.name}</div>
        <div class="signal-desc">${base.description}</div>
        <button class="signal-btn ${btnClass}" data-signal="${id}" ${active || (cdRemaining > 0 && state.signals.charges === 0) ? 'disabled' : ''}>${btnLabel}</button>
        <div class="signal-meta">
          <span>CD ${fmtTime(eff.cooldown)} · ${eff.duration != null ? fmtTime(eff.duration) : (eff.charges != null ? `${eff.charges} charges` : 'pending')}</span>
          ${echoPersistentEcho() ? `<button class="signal-persist ${isPersistent ? 'on' : ''}" data-persist="${id}">${isPersistent ? '✓ PERSISTENT' : 'MAKE PERSISTENT'}</button>` : ''}
        </div>
      </div>
    `;
  }
  el.signalsList.innerHTML = html;
  el.signalsList.querySelectorAll('[data-signal]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.signal;
      const fromCharge = state.signals.charges > 0 && signalCooldownRemaining(id) > 0;
      if (activateSignal(id, { fromCharge })) {
        refreshSignalsPanel();
      } else {
        showToast('not ready');
      }
    });
  });
  el.signalsList.querySelectorAll('[data-persist]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.persist;
      setPersistentSignal(persistent === id ? null : id);
      refreshSignalsPanel();
    });
  });
}

// === Anomalies panel ===
function refreshAnomaliesPanel() {
  if (!el.anomalyGrid) return;
  const collected = state.anomalies.collected || [];
  const total = collected.length;
  el.anomalyProgress.textContent = `· ${total} / ${ANOMALY_TOTAL}`;

  let bar = `<div class="anomaly-set-bar">`;
  for (const t of ANOMALY_SET_THRESHOLDS) {
    const met = total >= t.at;
    bar += `<div class="threshold ${met ? 'met' : ''}">${met ? '◆' : '◇'} ${t.label}${met && echoAnomalySetDouble() ? ' ×2' : ''}</div>`;
  }
  bar += `</div>`;

  let rows = '';
  const showSilhouettes = echoAnomalySilhouettes();
  for (const genId of ANOMALY_GEN_ORDER) {
    const unlocked = anomalyGroupUnlocked(genId);
    const gen = GEN_BY_ID[genId];
    const groupColor = (typeof anomalyGroupColor === 'function') ? anomalyGroupColor(genId) : (gen ? gen.color : '#cfe6ff');
    const groupName = !unlocked
      ? '???'
      : (genId === 'generic' ? 'Generic' : (gen ? gen.name : genId));
    let cells = '';
    for (let tier = 1; tier <= 3; tier++) {
      const id = `${genId}_t${tier}`;
      const def = ANOMALY_BY_ID[id];
      const owned = collected.includes(id);
      let cls = 'anomaly-cell';
      let body = '';
      if (!unlocked) {
        cls += ' locked';
      } else if (owned) {
        cls += ' collected';
        body = `<svg viewBox="-18 -18 36 36" style="color:${groupColor}">${def.svg}</svg>`;
      } else if (showSilhouettes) {
        cls += ' silhouette';
        body = `<svg viewBox="-18 -18 36 36" style="color:${groupColor}">${def.svg}</svg>`;
      } else {
        cls += ' empty';
      }
      cells += `<div class="${cls}" data-anomaly="${id}">${body}</div>`;
    }
    let buffText;
    if (!unlocked) {
      buffText = ' (buffs ?)';
    } else if (genId === 'generic') {
      const pct = anomalyGenericBuff() * 100;
      buffText = pct > 0 ? ` (+${pct.toFixed(0)}% global)` : '';
    } else {
      const buffTier = anomalyGenBuffTier(genId);
      const buffPct = anomalyGenBuff(genId) * 100;
      buffText = buffTier > 0 ? ` (+${buffPct.toFixed(0)}%)` : '';
    }
    rows += `
      <div class="anomaly-row ${unlocked ? '' : 'row-locked'}">
        <div class="anomaly-row-label">${groupName}${buffText}</div>
        ${cells}
      </div>
    `;
  }

  el.anomalyGrid.innerHTML = bar + rows;
}

// === Active signal indicators (topbar) ===
function refreshActiveSignals() {
  if (!el.activeSignals) return;
  const now = Date.now();
  const chips = state.signals.active
    .filter(a => a.endsAt > now)
    .map(a => `<div class="active-signal-chip"><div class="name">${SIGNALS[a.id].name.slice(0, 6).toUpperCase()}</div><div class="time">${fmtCountdown(a.endsAt - now)}</div></div>`)
    .join('');
  el.activeSignals.innerHTML = chips;
}

// === Top bar / recursion button ===
function refreshTopbar() {
  el.sentience.textContent = fmtNum(state.sentience);
  el.rate.textContent = fmtNum(totalOutput()) + '/s';
  el.echoes.textContent = fmtNum(state.echoes);
  el.rcount.textContent = `R${state.recursions}`;

  const canRec = canRecurse();
  el.recurseBtn.classList.toggle('hidden', !canRec);
  if (canRec) {
    el.recurseBtn.innerHTML = `▼ RECURSE +${fmtNum(echoesGain())}♢ ▼`;
  }
  refreshActiveSignals();
}

el.recurseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!canRecurse()) return;
  const gain = echoesGain();
  if (gain <= 0) return;
  if (recursingInProgress) return;
  recursingInProgress = true;
  doRecursion();
  setTimeout(() => {
    recursingInProgress = false;
    refreshTabs();
    refreshAll();
  }, 3100);
});

let recursingInProgress = false;

// === Network canvas — tap to pulse, pinch/wheel to zoom, drag to pan ===
const canvasWrap = document.getElementById('canvas-wrap');
const netSvg = document.getElementById('net');
const VIEW_W_UI = 400, VIEW_H_UI = 600;
const MIN_ZOOM = 1, MAX_ZOOM = 4;

let canvasZoom = 1;
let canvasPanX = 0;          // viewBox top-left x in SVG units
let canvasPanY = 0;
let resetZoomBtn = null;

function clampZoom(z) { return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)); }

function applyCanvasView() {
  const w = VIEW_W_UI / canvasZoom;
  const h = VIEW_H_UI / canvasZoom;
  const maxPanX = Math.max(0, VIEW_W_UI - w);
  const maxPanY = Math.max(0, VIEW_H_UI - h);
  if (canvasPanX < 0) canvasPanX = 0;
  if (canvasPanY < 0) canvasPanY = 0;
  if (canvasPanX > maxPanX) canvasPanX = maxPanX;
  if (canvasPanY > maxPanY) canvasPanY = maxPanY;
  netSvg.setAttribute('viewBox', `${canvasPanX.toFixed(2)} ${canvasPanY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
  if (resetZoomBtn) resetZoomBtn.classList.toggle('hidden', canvasZoom <= 1.001);
}

function zoomToward(clientX, clientY, newZoom) {
  newZoom = clampZoom(newZoom);
  if (Math.abs(newZoom - canvasZoom) < 0.001) return;
  // SVG point currently under the cursor (before zoom)
  const before = clientToView(clientX, clientY);
  const rect = netSvg.getBoundingClientRect();
  const cx = (clientX - rect.left) / rect.width;
  const cy = (clientY - rect.top) / rect.height;
  canvasZoom = newZoom;
  const w = VIEW_W_UI / canvasZoom;
  const h = VIEW_H_UI / canvasZoom;
  canvasPanX = before.x - cx * w;
  canvasPanY = before.y - cy * h;
  applyCanvasView();
}

function resetCanvasZoom() {
  canvasZoom = 1; canvasPanX = 0; canvasPanY = 0;
  applyCanvasView();
}

function handleTap(clientX, clientY) {
  if (typeof startAmbient === 'function') startAmbient();
  const gain = doPulse();
  const view = clientToView(clientX, clientY);
  spawnTapEffect(view.x, view.y, gain);
  if (typeof playSound === 'function') playSound('tap');
}

let lastTouchTime = 0;
function tapShouldIgnore(target) {
  if (!target) return false;
  if (target.closest('button')) return true;
  if (target.closest('#drawer')) return true;
  if (target.closest('.anomaly')) return true;
  return false;
}

// Gesture state: distinguish single-finger tap from drag/pan and from pinch.
let gesture = null;

function pinchDist(t1, t2) {
  return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

canvasWrap.addEventListener('touchstart', (e) => {
  if (tapShouldIgnore(e.target)) return;
  if (e.touches.length === 2) {
    const t1 = e.touches[0], t2 = e.touches[1];
    const midX = (t1.clientX + t2.clientX) / 2;
    const midY = (t1.clientY + t2.clientY) / 2;
    gesture = {
      kind: 'pinch',
      startDist: pinchDist(t1, t2),
      startZoom: canvasZoom,
      anchorView: clientToView(midX, midY),
    };
    e.preventDefault();
  } else if (e.touches.length === 1) {
    const t = e.touches[0];
    gesture = {
      kind: 'maybeTap',
      startX: t.clientX, startY: t.clientY,
      startPanX: canvasPanX, startPanY: canvasPanY,
      moved: false,
    };
    e.preventDefault();
  }
}, { passive: false });

canvasWrap.addEventListener('touchmove', (e) => {
  if (!gesture) return;
  if (gesture.kind === 'pinch' && e.touches.length === 2) {
    const t1 = e.touches[0], t2 = e.touches[1];
    const dist = pinchDist(t1, t2);
    const newZoom = clampZoom(gesture.startZoom * (dist / gesture.startDist));
    const midX = (t1.clientX + t2.clientX) / 2;
    const midY = (t1.clientY + t2.clientY) / 2;
    canvasZoom = newZoom;
    const w = VIEW_W_UI / canvasZoom, h = VIEW_H_UI / canvasZoom;
    const rect = netSvg.getBoundingClientRect();
    const cx = (midX - rect.left) / rect.width;
    const cy = (midY - rect.top) / rect.height;
    canvasPanX = gesture.anchorView.x - cx * w;
    canvasPanY = gesture.anchorView.y - cy * h;
    applyCanvasView();
    e.preventDefault();
  } else if ((gesture.kind === 'maybeTap' || gesture.kind === 'pan') && e.touches.length === 1) {
    const t = e.touches[0];
    const dx = t.clientX - gesture.startX;
    const dy = t.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) > 8) {
      gesture.moved = true;
      if (canvasZoom > 1.01) gesture.kind = 'pan';
    }
    if (gesture.kind === 'pan') {
      const rect = netSvg.getBoundingClientRect();
      const w = VIEW_W_UI / canvasZoom, h = VIEW_H_UI / canvasZoom;
      canvasPanX = gesture.startPanX - (dx / rect.width) * w;
      canvasPanY = gesture.startPanY - (dy / rect.height) * h;
      applyCanvasView();
      e.preventDefault();
    }
  }
}, { passive: false });

canvasWrap.addEventListener('touchend', (e) => {
  if (!gesture) return;
  if (gesture.kind === 'maybeTap' && !gesture.moved && e.touches.length === 0) {
    handleTap(gesture.startX, gesture.startY);
  }
  if (e.touches.length === 0) {
    gesture = null;
    lastTouchTime = Date.now();
  }
});

canvasWrap.addEventListener('touchcancel', () => { gesture = null; });

canvasWrap.addEventListener('click', (e) => {
  if (tapShouldIgnore(e.target)) return;
  if (Date.now() - lastTouchTime < 500) return;
  handleTap(e.clientX, e.clientY);
});

// Mouse wheel: zoom around cursor.
canvasWrap.addEventListener('wheel', (e) => {
  if (tapShouldIgnore(e.target)) return;
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  zoomToward(e.clientX, e.clientY, canvasZoom * factor);
}, { passive: false });

// Mouse drag-pan when zoomed in (desktop only — touch handled above).
let mouseDrag = null;
canvasWrap.addEventListener('mousedown', (e) => {
  if (canvasZoom <= 1.01) return;
  if (tapShouldIgnore(e.target)) return;
  mouseDrag = { startX: e.clientX, startY: e.clientY, startPanX: canvasPanX, startPanY: canvasPanY, moved: false };
});
window.addEventListener('mousemove', (e) => {
  if (!mouseDrag) return;
  const dx = e.clientX - mouseDrag.startX;
  const dy = e.clientY - mouseDrag.startY;
  if (!mouseDrag.moved && Math.hypot(dx, dy) > 4) mouseDrag.moved = true;
  if (mouseDrag.moved) {
    const rect = netSvg.getBoundingClientRect();
    const w = VIEW_W_UI / canvasZoom, h = VIEW_H_UI / canvasZoom;
    canvasPanX = mouseDrag.startPanX - (dx / rect.width) * w;
    canvasPanY = mouseDrag.startPanY - (dy / rect.height) * h;
    applyCanvasView();
  }
});
window.addEventListener('mouseup', () => {
  if (mouseDrag && mouseDrag.moved) lastTouchTime = Date.now();   // suppress click pulse
  mouseDrag = null;
});

// === Toast ===
let toastTimer = null;
function showToast(text) {
  el.toast.textContent = text;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1500);
}

// === Offline + migration modals ===
function showOfflineModal(offline) {
  if (!offline || offline.gained < 1) return;
  el.offlineBody.innerHTML = `
    <div>You were away.</div>
    <div class="time">${fmtTime(offline.elapsed)}${offline.capped ? ' (capped)' : ''}${offline.quietHumApplied ? ' · QUIET HUM ✓' : ''}</div>
    <div style="margin-top:10px">Recovered <span class="amount">${fmtNum(offline.gained)}</span> Sentience.</div>
  `;
  el.offlineModal.classList.remove('hidden');
}
el.offlineClose.addEventListener('click', () => el.offlineModal.classList.add('hidden'));

function showMigrationModal(refunded) {
  if (!refunded || refunded <= 0) return;
  el.migrationBody.innerHTML = `
    <div>The Echo tree has restructured.</div>
    <div style="margin-top:10px">Refunded <span style="color:var(--good);font-weight:600">${fmtNum(refunded)}♢</span> for re-spending in the Echo Web.</div>
  `;
  el.migrationModal.classList.remove('hidden');
}
if (el.migrationClose) el.migrationClose.addEventListener('click', () => el.migrationModal.classList.add('hidden'));

// === Dev tools ===
const devModal = document.getElementById('dev-modal');
const devToggle = document.getElementById('dev-toggle');
const devClose = document.getElementById('dev-close');
const devThreshold = document.getElementById('dev-threshold');
const devEarned = document.getElementById('dev-earned');

function refreshDevModal() {
  devThreshold.textContent = fmtNum(recursionThreshold()) + `  (R${state.recursions} → R${state.recursions + 1})`;
  devEarned.textContent = fmtNum(state.totalSentienceEverEarned);
}

devToggle.addEventListener('click', () => {
  refreshDevModal();
  devModal.classList.remove('hidden');
});
devClose.addEventListener('click', () => devModal.classList.add('hidden'));

devModal.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-dev]');
  if (!btn) return;
  const action = btn.dataset.dev;
  const amount = Number(btn.dataset.amount || 0);
  switch (action) {
    case 'add-sent':
      state.sentience += amount;
      state.totalSentienceEverEarned += amount;
      state.runSentienceEarned += amount;
      break;
    case 'add-echo':
      state.echoes += amount;
      break;
    case 'to-recursion': {
      const needed = recursionThreshold() - state.totalSentienceEverEarned;
      if (needed > 0) {
        state.sentience += needed;
        state.totalSentienceEverEarned += needed;
        state.runSentienceEarned += needed;
      }
      break;
    }
    case 'spawn-anom':
      spawnAnomaly();
      break;
    case 'reset-cd':
      state.signals.cooldowns = {};
      break;
    case 'wipe':
      if (confirm('Wipe save and reload? This cannot be undone.')) {
        saveSuppressed = true;
        savePending = false;
        localStorage.removeItem(SAVE_KEY);
        location.reload();
        return;
      }
      break;
  }
  scheduleSave();
  refreshDevModal();
  refreshAll();
});

// === Update loop ===
let lastUIUpdate = 0;
function updateUI() {
  refreshTopbar();
  const now = Date.now();
  if (now - lastUIUpdate >= 250) {
    lastUIUpdate = now;
    if (drawer.classList.contains('open')) refreshGenRows();
    const active = document.querySelector('.panel.active');
    if (!active) return;
    if (el.signalsDrawer && !el.signalsDrawer.classList.contains('hidden')) refreshSignalsPanel();
    if (active.dataset.panel === 'anomalies') refreshAnomaliesPanel();
    if (active.dataset.panel === 'echoes') refreshEchoWebUI();
    refreshTabs();
  }
}

function refreshAll() {
  refreshTopbar();
  refreshGenRows();
  refreshEchoWebUI();
  refreshSignalsPanel();
  refreshAnomaliesPanel();
  refreshTabs();
}

// Reset-zoom button — only visible when zoomed in.
function setupZoomReset() {
  resetZoomBtn = document.createElement('button');
  resetZoomBtn.id = 'reset-zoom';
  resetZoomBtn.className = 'hidden';
  resetZoomBtn.textContent = '1:1';
  resetZoomBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    resetCanvasZoom();
  });
  canvasWrap.appendChild(resetZoomBtn);
}

// === Mute toggle ===
const muteBtn = document.getElementById('mute-toggle');
if (muteBtn) {
  function updateMuteBtn() {
    muteBtn.textContent = (typeof isMuted === 'function' && isMuted()) ? '♪̶' : '♪';
    muteBtn.title = (typeof isMuted === 'function' && isMuted()) ? 'unmute' : 'mute';
  }
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (typeof startAmbient === 'function') startAmbient();
    if (typeof toggleMute === 'function') toggleMute();
    updateMuteBtn();
  });
  updateMuteBtn();
}

// === Dev audio test ===
// Hook into the existing devModal click handler — extend the switch statement
// by adding a separate listener that handles test-audio before the main one.
if (typeof devModal !== 'undefined' && devModal) {
  devModal.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-dev="test-audio"]');
    if (!btn) return;
    const sound = btn.dataset.sound;
    if (typeof devTestSound === 'function') devTestSound(sound);
  });
}

// === Boot ===
window.addEventListener('DOMContentLoaded', () => {
  setupZoomReset();
  buildGenList();
  buildSignalsPanel();
  const { loaded, offline } = initGame();
  initRender();
  buildEchoWeb();
  if (typeof restoreAnomaliesOnCanvas === 'function') restoreAnomaliesOnCanvas();
  refreshTabs();
  drawer.classList.toggle('open', !!state.drawerOpen);
  refreshAll();
  if (loaded && offline) showOfflineModal(offline);
  if (window.__migrationRefund) {
    setTimeout(() => showMigrationModal(window.__migrationRefund), 600);
  }
});
