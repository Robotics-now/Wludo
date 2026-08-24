const socket = io();

let myPlayer = null;
let currentRoom = null;
let lastDice = null;
let lastRolledFace = null; // remembered so the die shows the last roll instead of going blank between turns
let lastTurnColor = null;
let prevTokens = null;
// Every currently-animating token lives in this Set (keyed "color-idx"), not
// a single variable -- multiple tokens can legitimately be mid-jump at once
// (e.g. an extra turn from a capture lets the same player move again almost
// immediately), and a single shared variable let one animation's completion
// clobber another's still-in-flight DOM element, permanently orphaning it.
let activeAnimKeys = new Set();

function animKey(color, idx) { return `${color}-${idx}`; }
function currentSkipList() {
  return Array.from(activeAnimKeys).map(key => {
    const i = key.lastIndexOf('-');
    return { color: key.slice(0, i), idx: Number(key.slice(i + 1)) };
  });
}

const screens = { lobby: byId('lobby'), waiting: byId('waiting'), game: byId('game') };
function byId(id) { return document.getElementById(id); }
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}
function toast(msg) {
  const t = byId('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

// Play a sound effect defensively: if the Web Audio API throws for any
// reason (autoplay quirks, browser limits, etc.), it must never block the
// actual game action (emit) that triggered it.
function playSound(fn) {
  try { fn(); } catch (e) { console.error('Sound playback failed (ignored):', e); }
}

// ---------- THEME + SOUND TOGGLES ----------
const themeToggle = byId('themeToggle');
const muteToggle = byId('muteToggle');

function applyTheme(light) {
  document.body.classList.toggle('light', light);
  themeToggle.textContent = light ? '☀️' : '🌙';
  localStorage.setItem('ludo-theme', light ? 'light' : 'dark');
}
applyTheme(localStorage.getItem('ludo-theme') === 'light');
themeToggle.onclick = () => applyTheme(!document.body.classList.contains('light'));

function applyMute(muted) {
  playSound(() => Sound.setMuted(muted));
  muteToggle.textContent = muted ? '🔇' : '🔊';
  localStorage.setItem('ludo-muted', muted ? '1' : '0');
}
applyMute(localStorage.getItem('ludo-muted') === '1');
muteToggle.onclick = () => applyMute(!Sound.isMuted());

// ---------- PODIUM ----------
const MEDALS = ['🥇', '🥈', '🥉', '🎖️'];
function showPodium(placements) {
  const list = byId('podiumList');
  list.innerHTML = '';
  placements.forEach((color, i) => {
    const p = currentRoom.players.find(pl => pl.color === color);
    const row = document.createElement('div');
    row.className = 'podium-row';
    row.innerHTML = `<span class="podium-medal">${MEDALS[i] || '🏅'}</span> ${i + 1}. ${p ? p.name : color}${p?.id === myPlayer?.id ? ' (you)' : ''}`;
    list.appendChild(row);
  });

  const isLeader = currentRoom.leaderId === myPlayer.id;
  byId('newGameBtn').style.display = isLeader ? 'block' : 'none';
  byId('podiumWaitHint').style.display = isLeader ? 'none' : 'block';

  byId('podiumOverlay').classList.add('show');
}
byId('podiumCloseBtn').onclick = () => byId('podiumOverlay').classList.remove('show');

// Ultimate safety net: periodically force a full, clean re-render while the
// game screen is up. If literally anything managed to leave the board in a
// bad state despite the guards above, this self-corrects within a few
// seconds instead of requiring a manual restart.
setInterval(() => {
  if (!screens.game.classList.contains('active') || !currentRoom?.state) return;
  try {
    renderTokens(currentRoom.state, myPlayer.color, onTokenClickHandler, currentSkipList());
  } catch (e) {
    console.error('Heartbeat re-render failed:', e);
  }
}, 4000);

byId('newGameBtn').onclick = () => {
  socket.emit('new_game', { code: currentRoom.code }, (res) => {
    if (!res.ok) toast(res.error);
  });
};


// ---------- LOBBY ----------
byId('createBtn').onclick = () => {
  const name = byId('nameInput').value.trim() || 'Player';
  socket.emit('create_room', { name }, (res) => {
    if (!res.ok) return (byId('lobbyError').textContent = res.error);
    myPlayer = res.you;
    currentRoom = res.room;
    enterWaitingRoom();
  });
};

byId('joinBtn').onclick = () => {
  const name = byId('nameInput').value.trim() || 'Player';
  const code = byId('codeInput').value.trim().toUpperCase();
  if (!code) return (byId('lobbyError').textContent = 'Enter a party code');
  socket.emit('join_room', { code, name }, (res) => {
    if (!res.ok) return (byId('lobbyError').textContent = res.error);
    myPlayer = res.you;
    currentRoom = res.room;
    enterWaitingRoom();
  });
};

function enterWaitingRoom() {
  byId('lobbyError').textContent = '';
  showScreen('waiting');
  byId('partyCode').textContent = currentRoom.code;
  renderPlayerList();
}

function renderPlayerList() {
  const list = byId('playerList');
  list.innerHTML = '';
  currentRoom.players.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = `<span class="dot ${p.color}"></span> ${p.name}${p.id === myPlayer.id ? ' (you)' : ''}${i === 0 ? ' 👑' : ''}`;
    list.appendChild(row);
  });

  const isLeader = currentRoom.leaderId === myPlayer.id;
  const startBtn = byId('startBtn');

  if (!isLeader) {
    startBtn.style.display = 'none';
    byId('startHint').textContent = 'Waiting for the party leader to start the game…';
    return;
  }

  startBtn.style.display = 'block';
  startBtn.disabled = currentRoom.players.length < 2;
  byId('startHint').textContent = currentRoom.players.length < 2
    ? 'Need at least 2 players'
    : `${currentRoom.players.length}/4 players — ready when you are`;
}

byId('startBtn').onclick = () => {
  socket.emit('start_game', { code: currentRoom.code }, (res) => {
    if (res && !res.ok) toast(res.error);
  });
};

// ---------- SOCKET EVENTS ----------
socket.on('room_update', (room) => {
  currentRoom = room;
  if (screens.waiting.classList.contains('active')) renderPlayerList();
  if (screens.game.classList.contains('active')) renderGame();
});

socket.on('game_started', (room) => {
  currentRoom = room;
  const me = room.players.find(p => p.id === myPlayer.id);
  if (me) myPlayer = me; // colors are reassigned at start (e.g. 2p -> red/yellow across the board)
  byId('podiumOverlay').classList.remove('show'); // in case this is a restart from the podium
  showScreen('game');
  buildBoardSVG();
  byId('partyCodeSmall').textContent = 'PARTY ' + room.code;
  prevTokens = null;
  activeAnimKeys.clear();
  lastDice = null;
  lastRolledFace = null;
  lastTurnColor = null;
  renderGame();
});

socket.on('game_error', (err) => toast(err.replace(/_/g, ' ')));

socket.on('player_left', ({ name }) => toast(`${name} left the game`));

socket.on('fx', ({ type }) => {
  if (type === 'capture') playSound(() => Sound.capture());
  if (type === 'home') playSound(() => Sound.tokenHome());
});

socket.on('game_over', ({ placements }) => {
  playSound(() => Sound.win());
  showPodium(placements);
});

// ---------- GAME SCREEN ----------
function renderGame() {
  const state = currentRoom.state;
  if (!state) return;

  try {
    renderChrome(state);
    updateTokens(state);
  } catch (e) {
    console.error('renderGame failed, recovering with a clean re-render:', e);
    // Self-heal: drop any stuck animation tracking and force a full,
    // non-animated redraw so a single bad frame can't freeze the board.
    activeAnimKeys.clear();
    try {
      renderTokens(state, myPlayer.color, onTokenClickHandler);
    } catch (e2) {
      console.error('Recovery re-render also failed:', e2);
    }
  }
}

function renderChrome(state) {
  const turnPlayer = state.players[state.turn];
  if (!turnPlayer) {
    // Defensive: an out-of-range turn index should never happen, but if it
    // ever does, don't let it throw and freeze every future render.
    console.error('Invalid turn index in game state:', state.turn, state.players);
    return;
  }
  const isMyTurn = turnPlayer.id === myPlayer.id;
  byId('turnBanner').textContent = isMyTurn ? "Your turn" : `${turnPlayer.name}'s turn`;
  byId('turnBanner').style.color = isMyTurn ? '#00d2a0' : '';

  if (lastTurnColor !== null && lastTurnColor !== turnPlayer.color && isMyTurn) {
    playSound(() => Sound.turnChime());
  }
  lastTurnColor = turnPlayer.color;

  if (state.dice && state.dice !== lastDice) {
    playSound(() => Sound.diceResult(state.dice));
  }
  lastDice = state.dice;
  if (state.dice) lastRolledFace = state.dice;

  renderDiceFace(state.dice || lastRolledFace);
  const diceBtn = byId('diceBtn');
  diceBtn.disabled = !isMyTurn || state.rolledThisTurn;

  renderChips(state);
}

function onTokenClickHandler(tokenIdx) {
  // Emit first: a sound-playback hiccup must never prevent the actual move.
  socket.emit('move_token', { code: currentRoom.code, tokenIdx });
  playSound(() => Sound.move());
}

// Diff the new token positions against what we last drew, and animate every
// token that advanced since then (usually just one, but an extra turn from a
// capture can let the same player move again before the first jump finishes,
// so more than one can legitimately be in flight at once). Every render call
// -- whether from a fresh state update or one animation's own completion --
// always skips the FULL current set of in-flight tokens, so one animation
// finishing can never wipe out another one that's still playing.
function updateTokens(state) {
  if (!prevTokens) {
    prevTokens = deepCopyTokens(state.tokens);
    renderTokens(state, myPlayer.color, onTokenClickHandler, currentSkipList());
    return;
  }

  const movers = [];
  for (const color of Object.keys(state.tokens)) {
    state.tokens[color].forEach((rel, idx) => {
      const key = animKey(color, idx);
      if (activeAnimKeys.has(key)) return; // already animating this one -- don't restart it
      const old = prevTokens[color]?.[idx];
      if (old === undefined) return;
      const advanced = rel !== -1 && (old === -1 || rel > old);
      if (advanced) movers.push({ color, idx, from: old, to: rel, key });
    });
  }

  if (movers.length === 0) {
    prevTokens = deepCopyTokens(state.tokens);
    renderTokens(state, myPlayer.color, onTokenClickHandler, currentSkipList());
    return;
  }

  movers.forEach(m => activeAnimKeys.add(m.key));
  renderTokens(state, myPlayer.color, onTokenClickHandler, currentSkipList());

  movers.forEach(m => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      activeAnimKeys.delete(m.key);
      // prevTokens is updated first (before the risky render call) so that
      // even if the render below fails, the diff logic is already caught up
      // and won't get stuck re-detecting the same stale mover forever.
      prevTokens = deepCopyTokens(currentRoom.state.tokens);
      // finish() can run from inside a requestAnimationFrame tick or the
      // watchdog setTimeout -- a different call stack than renderGame()'s own
      // try/catch, so it needs its own safety net. Crucially, this render
      // still passes the CURRENT skip list (any other tokens still mid-jump),
      // so finishing one animation can never erase another one in progress.
      try {
        renderTokens(currentRoom.state, myPlayer.color, onTokenClickHandler, currentSkipList());
      } catch (e) {
        console.error('Token render failed inside animation completion, recovering:', e);
        try {
          renderTokens(currentRoom.state, myPlayer.color, onTokenClickHandler, currentSkipList());
        } catch (e2) {
          console.error('Recovery render also failed:', e2);
        }
      }
    };

    try {
      animateTokenMove(m.color, m.idx, m.from, m.to, finish);
    } catch (e) {
      console.error('Token animation failed to start, recovering:', e);
      finish();
    }
    // Safety net: if this animation's callback never fires for any reason,
    // force it to resolve after a short delay so it can't stay stuck.
    setTimeout(finish, 1200);
  });
}

function deepCopyTokens(tokens) {
  const copy = {};
  Object.entries(tokens).forEach(([color, arr]) => { copy[color] = arr.slice(); });
  return copy;
}

function renderChips(state) {
  const wrap = byId('playerChips');
  wrap.innerHTML = '';
  state.players.forEach((p, i) => {
    const chip = document.createElement('div');
    chip.className = 'chip' + (i === state.turn ? ' active' : '');
    chip.innerHTML = `<span class="dot ${p.color}"></span> ${p.name}`;
    wrap.appendChild(chip);
  });
}

byId('diceBtn').onclick = () => {
  // Emit first: a sound-playback hiccup must never prevent the actual roll.
  socket.emit('roll_dice', { code: currentRoom.code });
  playSound(() => Sound.diceRoll());
  const svg = byId('diceSvg');
  svg.classList.remove('dice-spin');
  void svg.offsetWidth; // restart animation
  svg.classList.add('dice-spin');
};

// draw an idle die immediately, before any game state exists
renderDiceFace(null);
