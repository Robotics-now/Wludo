// Classic 15x15 Ludo board geometry, drawn on a 0..15 SVG viewBox (1 unit = 1 cell)

const COLOR_HEX = { red: '#ff4d5e', green: '#2ecf6b', yellow: '#ffc93c', blue: '#4d7bff' };

// 52-cell shared ring, in order, starting at RED's entry square
const TRACK = [
  [6,1],[6,2],[6,3],[6,4],[6,5],
  [5,6],[4,6],[3,6],[2,6],[1,6],[0,6],
  [0,7],
  [0,8],[1,8],[2,8],[3,8],[4,8],[5,8],
  [6,9],[6,10],[6,11],[6,12],[6,13],[6,14],
  [7,14],
  [8,14],[8,13],[8,12],[8,11],[8,10],[8,9],
  [9,8],[10,8],[11,8],[12,8],[13,8],[14,8],
  [14,7],
  [14,6],[13,6],[12,6],[11,6],[10,6],[9,6],
  [8,5],[8,4],[8,3],[8,2],[8,1],[8,0],
  [7,0],[6,0]
];
// NOTE: [6,0] was missing here for a while -- the ring only had 51 squares
// instead of the required 52, and the path jumped [7,0] -> [6,1] which isn't
// an adjacent step. That caused TRACK[51] to be undefined for any token
// whose rel landed on that index, breaking its rendered position. [6,0] sits
// between [7,0] and [6,1] and restores a fully continuous, valid 52-cell loop.

const HOME_STRETCH = {
  red:    [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
  green:  [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
  yellow: [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
  blue:   [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]]
};

const YARD_SPOTS = {
  red:    [[1.5,1.5],[1.5,4],[4,1.5],[4,4]],
  green:  [[1.5,10.5],[1.5,13],[4,10.5],[4,13]],
  yellow: [[10.5,10.5],[10.5,13],[13,10.5],[13,13]],
  blue:   [[10.5,1.5],[10.5,4],[13,1.5],[13,4]]
};

const SAFE_INDEXES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

function cellCenter(row, col) { return [col + 0.5, row + 0.5]; }

// Convert a token's relative position (-1 base, 0-50 ring, 51-56 home stretch) to [x,y]
function tokenXY(color, rel, tokenIdx) {
  if (rel === -1) {
    const [r, c] = YARD_SPOTS[color][tokenIdx];
    return [c, r];
  }
  if (rel <= 50) {
    const startIdx = { red: 0, green: 13, yellow: 26, blue: 39 }[color];
    const globalIdx = (startIdx + rel) % 52;
    const [row, col] = TRACK[globalIdx];
    return cellCenter(row, col);
  }
  const stretchIdx = rel - 51; // 0..5
  const [row, col] = HOME_STRETCH[color][Math.min(stretchIdx, 5)];
  return cellCenter(row, col);
}

function starPath(cx, cy, outerR, innerR) {
  const ns = 'http://www.w3.org/2000/svg';
  const points = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    points.push(`${cx + r * Math.cos(angle)},${cy + r * Math.sin(angle)}`);
  }
  const star = document.createElementNS(ns, 'polygon');
  star.setAttribute('points', points.join(' '));
  star.setAttribute('fill', '#ffe27a');
  star.setAttribute('stroke', '#c9a227');
  star.setAttribute('stroke-width', 0.02);
  star.setAttribute('opacity', 0.9);
  return star;
}

function buildBoardSVG() {
  const svg = document.getElementById('board');
  svg.innerHTML = '';
  const ns = 'http://www.w3.org/2000/svg';

  function el(tag, attrs) {
    const e = document.createElementNS(ns, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  // base background
  svg.appendChild(el('rect', { x: 0, y: 0, width: 15, height: 15, fill: '#1f2338', rx: 0.4 }));

  // 4 corner yards
  const yardDefs = [
    { color: 'red', x: 0, y: 0 },
    { color: 'green', x: 9, y: 0 },
    { color: 'yellow', x: 9, y: 9 },
    { color: 'blue', x: 0, y: 9 }
  ];
  yardDefs.forEach(({ color, x, y }) => {
    svg.appendChild(el('rect', { x, y, width: 6, height: 6, rx: 0.6, fill: COLOR_HEX[color], opacity: 0.16 }));
    svg.appendChild(el('rect', { x: x + 0.6, y: y + 0.6, width: 4.8, height: 4.8, rx: 0.5, fill: '#171a2b', stroke: '#43486e', 'stroke-width': 0.04 }));
    // 4 yard pockets
    YARD_SPOTS[color].forEach(([r, c]) => {
      svg.appendChild(el('circle', { cx: c, cy: r, r: 0.55, fill: COLOR_HEX[color], opacity: 0.35 }));
    });
  });

  // ring cells
  TRACK.forEach(([row, col], idx) => {
    const [cx, cy] = cellCenter(row, col);
    svg.appendChild(el('rect', {
      x: col, y: row, width: 1, height: 1,
      fill: '#232742', stroke: '#565c85', 'stroke-width': 0.045
    }));
    if (SAFE_INDEXES.has(idx)) {
      svg.appendChild(starPath(cx, cy, 0.32, 0.14));
    }
  });

  // color the 4 entry squares
  const entryIdx = { red: 0, green: 13, yellow: 26, blue: 39 };
  Object.entries(entryIdx).forEach(([color, idx]) => {
    const [row, col] = TRACK[idx];
    svg.appendChild(el('rect', { x: col, y: row, width: 1, height: 1, fill: COLOR_HEX[color], opacity: 0.55 }));
  });

  // home stretches
  Object.entries(HOME_STRETCH).forEach(([color, cells]) => {
    cells.forEach(([row, col]) => {
      svg.appendChild(el('rect', {
        x: col, y: row, width: 1, height: 1,
        fill: COLOR_HEX[color], opacity: 0.45,
        stroke: '#565c85', 'stroke-width': 0.045
      }));
    });
  });

  // center home triangle
  const center = el('g', {});
  const pts = {
    red: '6,6 7.5,7.5 6,9',
    green: '6,6 7.5,7.5 9,6',
    yellow: '9,9 7.5,7.5 9,6',
    blue: '6,9 7.5,7.5 9,9'
  };
  Object.entries(pts).forEach(([color, points]) => {
    center.appendChild(el('polygon', { points, fill: COLOR_HEX[color] }));
  });
  svg.appendChild(center);

  // token layer (populated separately)
  const tokenLayer = el('g', { id: 'tokenLayer' });
  svg.appendChild(tokenLayer);

  // Animating tokens live in their own layer, on top of the static one, and
  // are NEVER touched by renderTokens' clear-and-redraw -- only the specific
  // animation that owns an element removes it (when that jump finishes).
  // Without this separation, any unrelated render (a new mover, a dice-roll
  // update, the heartbeat) would wipe out a still-in-flight animation's DOM
  // node purely because it happened to live in the same cleared layer.
  const animLayer = el('g', { id: 'animLayer' });
  svg.appendChild(animLayer);
}

function renderTokens(state, myColor, onTokenClick, skip = []) {
  const layer = document.getElementById('tokenLayer');
  if (!layer) return;
  layer.innerHTML = '';
  const ns = 'http://www.w3.org/2000/svg';
  const skipSet = new Set(skip.map(s => `${s.color}-${s.idx}`));

  // First pass: figure out which cell each token sits on, so we can offset stacks
  const all = [];
  Object.entries(state.tokens).forEach(([color, tokens]) => {
    tokens.forEach((rel, idx) => {
      if (skipSet.has(`${color}-${idx}`)) return;
      // One malformed token's position must never blank the whole board --
      // skip just that token and keep drawing everyone else.
      try {
        const [x, y] = tokenXY(color, rel, idx);
        all.push({ color, idx, rel, x, y });
      } catch (e) {
        console.error(`Skipping unrenderable token ${color}[${idx}] (rel=${rel}):`, e);
      }
    });
  });

  const groups = {};
  all.forEach(t => {
    // tokens in base already have unique yard spots, don't stack those
    const key = t.rel === -1 ? `base-${t.color}-${t.idx}` : `${t.x.toFixed(2)},${t.y.toFixed(2)}`;
    (groups[key] = groups[key] || []).push(t);
  });

  const CLUSTER_OFFSETS = {
    1: [[0, 0]],
    2: [[-0.16, -0.16], [0.16, 0.16]],
    3: [[-0.18, -0.12], [0.18, -0.12], [0, 0.2]],
    4: [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]
  };

  Object.values(groups).forEach(group => {
    const offsets = CLUSTER_OFFSETS[Math.min(group.length, 4)];
    group.forEach((t, i) => {
      // Same principle here: one bad token in the loop should never take the
      // rest of the board down with it.
      try {
        const [ox, oy] = offsets[i] || [0, 0];
        const x = t.x + ox;
        const y = t.y + oy;
        const g = document.createElementNS(ns, 'g');

        // Highlight legally movable pieces for whoever's turn it is (visible to
        // everyone), but only the owning player can actually click to move them.
        const isCurrentTurnColor = state.players[state.turn]?.color === t.color;
        const isLegalMove = isCurrentTurnColor && state.movableTokens?.includes(t.idx);
        const isClickable = isLegalMove && t.color === myColor;

        g.setAttribute('class', 'token' + (isLegalMove ? ' movable' : '') + (isClickable ? ' clickable' : ''));
        g.setAttribute('transform', `translate(${x},${y})`);

        const scale = group.length > 1 ? 0.72 : 1;

        if (isLegalMove) {
          const ring = document.createElementNS(ns, 'circle');
          ring.setAttribute('r', 0.5 * scale);
          ring.setAttribute('fill', 'none');
          ring.setAttribute('stroke', '#ffffff');
          ring.setAttribute('stroke-width', 0.05);
          ring.setAttribute('class', 'movable-ring');
          g.appendChild(ring);
        }

        const circle = document.createElementNS(ns, 'circle');
        circle.setAttribute('r', 0.38 * scale);
        circle.setAttribute('fill', COLOR_HEX[t.color]);
        circle.setAttribute('stroke', '#0f1220');
        circle.setAttribute('stroke-width', 0.07 * scale);
        g.appendChild(circle);

        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('r', 0.14 * scale);
        dot.setAttribute('fill', 'rgba(255,255,255,0.85)');
        g.appendChild(dot);

        if (isClickable) {
          g.addEventListener('click', () => onTokenClick(t.idx));
        }
        layer.appendChild(g);
      } catch (e) {
        console.error(`Skipping token render for ${t.color}[${t.idx}]:`, e);
      }
    });
  });
}

// Animate a token jumping in one arc directly from fromRel to toRel
// (start position to final position), instead of hopping tile by tile.
function animateTokenMove(color, idx, fromRel, toRel, onDone) {
  // Uses its own dedicated layer (see buildBoardSVG), never #tokenLayer --
  // that layer gets fully cleared on every static redraw, which would
  // destroy this element out from under an in-flight animation the instant
  // any unrelated render happened (a new mover, a dice roll, the heartbeat).
  const layer = document.getElementById('animLayer');
  if (!layer || typeof onDone !== 'function') { if (onDone) onDone(); return; }
  if (fromRel === toRel) { onDone(); return; } // nothing to animate, resolve immediately
  const ns = 'http://www.w3.org/2000/svg';

  const g = document.createElementNS(ns, 'g');
  g.setAttribute('class', 'token');
  g.style.transition = 'none'; // belt-and-suspenders: never let CSS transitions touch a JS-driven animation
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('r', 0.38);
  circle.setAttribute('fill', COLOR_HEX[color]);
  circle.setAttribute('stroke', '#0f1220');
  circle.setAttribute('stroke-width', 0.07);
  g.appendChild(circle);
  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('r', 0.14);
  dot.setAttribute('fill', 'rgba(255,255,255,0.85)');
  g.appendChild(dot);
  layer.appendChild(g);

  const from = tokenXY(color, fromRel, idx);
  const to = tokenXY(color, toRel, idx);

  // Longer jumps (more squares travelled) get a slightly longer, higher arc
  const steps = fromRel === -1 ? 1 : Math.max(1, toRel - fromRel);
  const DURATION = Math.min(650, 220 + steps * 35);
  const ARC_HEIGHT = Math.min(1.4, 0.35 + steps * 0.06);

  const start = performance.now();
  function frame(now) {
    const t = Math.min(1, (now - start) / DURATION);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // ease-in-out
    const x = from[0] + (to[0] - from[0]) * ease;
    const y = from[1] + (to[1] - from[1]) * ease - Math.sin(Math.PI * t) * ARC_HEIGHT;
    g.setAttribute('transform', `translate(${x},${y})`);
    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      g.remove();
      onDone();
    }
  }
  requestAnimationFrame(frame);
}

// Render a physical-looking dice face into #diceSvg: a rounded square body
// with pips laid out in the real 1-6 dot patterns (not an emoji glyph).
const PIP_LAYOUTS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]]
};

function renderDiceFace(value) {
  const svg = document.getElementById('diceSvg');
  if (!svg) return;
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';

  const body = document.createElementNS(ns, 'rect');
  body.setAttribute('x', 6);
  body.setAttribute('y', 6);
  body.setAttribute('width', 88);
  body.setAttribute('height', 88);
  body.setAttribute('rx', 18);
  body.setAttribute('fill', '#f5f4ff');
  body.setAttribute('stroke', '#1b1830');
  body.setAttribute('stroke-width', 4);
  svg.appendChild(body);

  const highlight = document.createElementNS(ns, 'rect');
  highlight.setAttribute('x', 12);
  highlight.setAttribute('y', 11);
  highlight.setAttribute('width', 76);
  highlight.setAttribute('height', 22);
  highlight.setAttribute('rx', 10);
  highlight.setAttribute('fill', 'rgba(255,255,255,0.55)');
  svg.appendChild(highlight);

  const pips = PIP_LAYOUTS[value] || [];
  pips.forEach(([cx, cy]) => {
    const pip = document.createElementNS(ns, 'circle');
    pip.setAttribute('cx', cx);
    pip.setAttribute('cy', cy);
    pip.setAttribute('r', 8);
    pip.setAttribute('fill', '#232742');
    svg.appendChild(pip);
  });

  if (!value) {
    // idle / not-yet-rolled state: faint single center pip so the button
    // still reads as "a die" rather than a blank square
    const idlePip = document.createElementNS(ns, 'circle');
    idlePip.setAttribute('cx', 50);
    idlePip.setAttribute('cy', 50);
    idlePip.setAttribute('r', 8);
    idlePip.setAttribute('fill', '#232742');
    idlePip.setAttribute('opacity', 0.25);
    svg.appendChild(idlePip);
  }
}
