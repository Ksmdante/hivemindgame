// Echo Web renderer — SVG graph with branch-coloured radiating nodes and
// connection lines. Owned, available, locked, and hidden states are all
// visually distinct. Tapping a node opens the side panel for purchase.

const EW_VIEW_W = 400;
const EW_VIEW_H = 600;
const EW_CX = EW_VIEW_W / 2;
const EW_CY = EW_VIEW_H / 2;
const EW_UNIT = 32;            // px per "web unit" of node.position
const EW_NODE_R = 13;          // hit radius / icon radius

let echoWebSvg = null;
let echoWebSelected = null;
let echoWebAnomalyRevealed = false;

function _ewPos(node) {
  return {
    x: EW_CX + node.position.x * EW_UNIT,
    y: EW_CY + node.position.y * EW_UNIT,
  };
}

function _ewNodeState(node) {
  // 'hidden' | 'preview' | 'available' | 'owned' | 'maxed'
  // Reveal rule: a node is visible if it (or one of its parents) is within 2
  // hops of an owned node. That gives the player a one-step peek beyond the
  // currently purchasable tier without unveiling the entire branch up front.
  const lvl = echoLevel(node.id);
  if (node.hidden && !echoAnomalyBranchRevealed()) return 'hidden';
  if (node.maxLevel === 1 && lvl >= 1) return 'maxed';
  if (lvl >= node.maxLevel) return 'maxed';
  if (lvl >= 1) return 'owned';
  if (echoNodeAvailable(node)) return 'available';
  // Preview: any grandparent is owned (= one tier beyond available).
  for (const pid of node.parents) {
    const p = ECHO_NODE_BY_ID[pid];
    if (!p) continue;
    for (const gpid of p.parents) {
      if (echoOwned(gpid)) return 'preview';
    }
  }
  return 'hidden';
}

function buildEchoWeb() {
  echoWebSvg = document.getElementById('echo-web-svg');
  if (!echoWebSvg) return;
  renderEchoWeb();
  echoWebSvg.addEventListener('click', (e) => {
    const nodeG = e.target.closest('[data-ewnode]');
    if (nodeG) {
      const id = nodeG.dataset.ewnode;
      openEchoNodePanel(id);
      e.stopPropagation();
      return;
    }
    closeEchoNodePanel();
  });
}

function renderEchoWeb() {
  if (!echoWebSvg) return;
  const revealed = echoAnomalyBranchRevealed();
  const anomalyTransition = revealed && !echoWebAnomalyRevealed;
  echoWebAnomalyRevealed = revealed;

  // Build lines first (so they render under nodes)
  let lines = '';
  let nodes = '';
  for (const n of ECHO_WEB_NODES) {
    const ns = _ewNodeState(n);
    if (ns === 'hidden') continue;
    const pos = _ewPos(n);
    for (const pid of n.parents) {
      const parent = ECHO_NODE_BY_ID[pid];
      if (!parent) continue;
      const ps = _ewNodeState(parent);
      if (ps === 'hidden') continue;
      const ppos = _ewPos(parent);
      const branchColor = ECHO_BRANCHES[n.branch].color;
      const owned = (ns === 'owned' || ns === 'maxed') && (ps === 'owned' || ps === 'maxed');
      const opacity = owned ? 0.7 : 0.18;
      lines += `<line x1="${ppos.x}" y1="${ppos.y}" x2="${pos.x}" y2="${pos.y}" stroke="${branchColor}" stroke-width="${owned ? 1.4 : 0.8}" stroke-opacity="${opacity}"/>`;
    }
  }
  for (const n of ECHO_WEB_NODES) {
    const ns = _ewNodeState(n);
    if (ns === 'hidden') continue;
    const pos = _ewPos(n);
    const branchColor = ECHO_BRANCHES[n.branch].color;
    const lvl = echoLevel(n.id);
    let fillOpacity = 0;
    let strokeOpacity = 0.4;
    let nodeClass = `ew-node ew-${ns}`;
    if (ns === 'owned' || ns === 'maxed') { fillOpacity = 0.9; strokeOpacity = 1; }
    else if (ns === 'available') { fillOpacity = 0.4; strokeOpacity = 0.9; nodeClass += ' ew-pulse'; }
    else if (ns === 'preview') { fillOpacity = 0; strokeOpacity = 0.3; nodeClass += ' ew-preview'; }
    else { fillOpacity = 0; strokeOpacity = 0.2; }

    const labelOpacity = ns === 'locked' ? 0.3 : 1;
    const lvlLabel = n.maxLevel > 1 ? `${lvl}/${n.maxLevel}` : '';
    const lvlText = lvlLabel
      ? `<text x="${pos.x}" y="${pos.y + EW_NODE_R + 10}" text-anchor="middle" class="ew-level" fill="${branchColor}">${lvlLabel}</text>`
      : '';
    nodes += `
      <g data-ewnode="${n.id}" class="${nodeClass}" style="cursor:pointer">
        <circle cx="${pos.x}" cy="${pos.y}" r="${EW_NODE_R + 4}" fill="${branchColor}" fill-opacity="${fillOpacity * 0.15}"/>
        <circle cx="${pos.x}" cy="${pos.y}" r="${EW_NODE_R}" fill="${branchColor}" fill-opacity="${fillOpacity}" stroke="${branchColor}" stroke-width="1.4" stroke-opacity="${strokeOpacity}"/>
        ${ns === 'owned' || ns === 'maxed' ? `<circle cx="${pos.x}" cy="${pos.y}" r="${EW_NODE_R * 0.4}" fill="#ffffff" fill-opacity="0.7"/>` : ''}
        ${lvlText}
      </g>
    `;
  }
  echoWebSvg.innerHTML = `
    <g class="ew-lines">${lines}</g>
    <g class="ew-nodes ${anomalyTransition ? 'ew-anom-reveal' : ''}">${nodes}</g>
  `;
}

// === Side panel ===
let echoNodePanel = null;
function ensureEchoNodePanel() {
  if (echoNodePanel) return echoNodePanel;
  echoNodePanel = document.getElementById('echo-node-panel');
  return echoNodePanel;
}

function openEchoNodePanel(nodeId) {
  const node = ECHO_NODE_BY_ID[nodeId];
  if (!node) return;
  echoWebSelected = nodeId;
  const panel = ensureEchoNodePanel();
  if (!panel) return;
  refreshEchoNodePanel();
  panel.classList.remove('hidden');
}

function refreshEchoNodePanel() {
  if (!echoWebSelected) return;
  const node = ECHO_NODE_BY_ID[echoWebSelected];
  if (!node) return;
  const panel = ensureEchoNodePanel();
  if (!panel) return;
  const lvl = echoLevel(node.id);
  const maxed = echoNodeMaxed(node);
  const available = echoNodeAvailable(node);
  const cost = maxed ? null : echoNodeCost(node);
  const canBuy = !maxed && available && state.echoes >= cost;
  const branchColor = ECHO_BRANCHES[node.branch].color;
  const levelText = node.maxLevel > 1 ? `Level ${lvl} / ${node.maxLevel}` : (lvl >= 1 ? 'UNLOCKED' : 'LOCKED');
  panel.style.borderColor = branchColor;
  panel.innerHTML = `
    <div class="ew-panel-head" style="color:${branchColor}">${node.name}</div>
    <div class="ew-panel-desc">${node.description}</div>
    <div class="ew-panel-level">${levelText}</div>
    ${!available ? `<div class="ew-panel-locked">Requires: ${node.parents.map(p => ECHO_NODE_BY_ID[p].name).join(', ')}</div>` : ''}
    <div class="ew-panel-actions">
      ${maxed ? '<div class="ew-panel-maxed">MAX</div>' :
        `<button class="ew-panel-buy" data-ewbuy="${node.id}" ${canBuy ? '' : 'disabled'}>BUY · ${fmtNum(cost)}♢</button>`}
      <button class="ew-panel-close" data-ewclose>CLOSE</button>
    </div>
  `;
  panel.querySelector('[data-ewclose]').addEventListener('click', closeEchoNodePanel);
  const buy = panel.querySelector('[data-ewbuy]');
  if (buy) buy.addEventListener('click', () => {
    if (buyEchoNode(node.id)) {
      if (typeof onEchoUiRefresh === 'function') onEchoUiRefresh();
      refreshEchoNodePanel();
      renderEchoWeb();
    }
  });
}

function closeEchoNodePanel() {
  echoWebSelected = null;
  const panel = ensureEchoNodePanel();
  if (panel) panel.classList.add('hidden');
}

function refreshEchoWebUI() {
  renderEchoWeb();
  if (echoWebSelected) refreshEchoNodePanel();
}

// Hook called when an anomaly is first collected to reveal the branch.
function revealAnomalyBranch() {
  // Trigger a re-render with the reveal animation
  renderEchoWeb();
}
