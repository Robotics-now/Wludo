const crypto = require('crypto');

// Core Ludo rules engine - server authoritative
// Colors in seat order
const COLORS = ['red', 'green', 'yellow', 'blue'];

// Each color enters the shared 52-cell ring at this index
const START_OFFSET = { red: 0, green: 13, yellow: 26, blue: 39 };

// Star/safe cells on the shared ring (can't be captured here)
const SAFE_CELLS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

const TRACK_LEN = 52;   // shared ring squares
const HOME_STRETCH = 6; // squares 51..56 relative (56 = fully home)
const FINISH_REL = 56;

function newGame(players) {
  // players: [{id, name, color}] in seat order, color assigned from COLORS
  const tokens = {};
  players.forEach(p => {
    tokens[p.color] = [ -1, -1, -1, -1 ]; // -1 = in base/yard
  });
  return {
    players,
    tokens,
    turn: 0,          // index into players[]
    dice: null,
    sixStreak: 0,
    rolledThisTurn: false,
    movableTokens: [],
    winners: [],
    log: []
  };
}

function currentColor(state) {
  return state.players[state.turn].color;
}

function globalCell(color, rel) {
  if (rel < 0 || rel > 50) return null; // in base or already in home stretch
  return (START_OFFSET[color] + rel) % TRACK_LEN;
}

// Which of the current player's tokens can legally move with this dice value
function getMovableTokens(state, color, dice) {
  const movable = [];
  state.tokens[color].forEach((rel, idx) => {
    if (rel === -1) {
      if (dice === 6) movable.push(idx); // need a 6 to leave base
      return;
    }
    if (rel === FINISH_REL) return; // already home
    const next = rel + dice;
    if (next <= FINISH_REL) movable.push(idx);
  });
  return movable;
}

function rollDice(state, playerId) {
  if (state.players[state.turn].id !== playerId) {
    return { error: 'not_your_turn' };
  }
  if (state.rolledThisTurn) {
    return { error: 'already_rolled' };
  }

  // Two 6s in a row is fine and keeps the turn going as usual, but a 3rd
  // consecutive 6 is never allowed to come up -- constrain the roll itself
  // to 1-5 in that case, rather than forcing the turn to end.
  const noSixAllowed = state.sixStreak >= 2;
  const dice = noSixAllowed ? crypto.randomInt(1, 6) : crypto.randomInt(1, 7);

  state.dice = dice;
  state.rolledThisTurn = true;
  state.sixStreak = dice === 6 ? state.sixStreak + 1 : 0;

  const color = currentColor(state);
  const movable = getMovableTokens(state, color, dice);
  state.movableTokens = movable;

  if (movable.length === 0) {
    // no legal move -> pass immediately
    advanceTurn(state, dice === 6);
  }
  return { dice, movable };
}

function moveToken(state, playerId, tokenIdx) {
  if (state.players[state.turn].id !== playerId) return { error: 'not_your_turn' };
  if (!state.rolledThisTurn || state.dice == null) return { error: 'roll_first' };
  const color = currentColor(state);
  if (!state.movableTokens.includes(tokenIdx)) return { error: 'illegal_move' };

  const dice = state.dice;
  let rel = state.tokens[color][tokenIdx];
  let captured = null;

  if (rel === -1) {
    rel = 0; // leaves base onto its start square
  } else {
    rel = rel + dice;
  }
  state.tokens[color][tokenIdx] = rel;

  // Capture check - only on shared ring, not on safe cells, not your own color
  if (rel <= 50) {
    const cell = globalCell(color, rel);
    if (!SAFE_CELLS.has(cell)) {
      for (const other of COLORS) {
        if (other === color || !state.tokens[other]) continue;
        state.tokens[other] = state.tokens[other].map(oRel => {
          if (oRel >= 0 && oRel <= 50 && globalCell(other, oRel) === cell) {
            captured = { color: other };
            return -1; // sent back to base
          }
          return oRel;
        });
      }
    }
  }

  // Win check for this color
  const allHome = state.tokens[color].every(r => r === FINISH_REL);
  let justWon = false;
  if (allHome && !state.winners.includes(color)) {
    state.winners.push(color);
    justWon = true;
  }

  // A 6 grants another roll. Reaching FINISH_REL normally grants a bonus
  // turn too (a common house rule) -- but NOT if that was the player's last
  // token and they just won: the game is over for them, so the turn must
  // always pass to someone else regardless of dice/capture/finish, rather
  // than looping back to a player who has nothing left to do.
  const gotExtraTurn = !justWon && (dice === 6 || captured !== null || rel === FINISH_REL);
  advanceTurn(state, gotExtraTurn);

  return { moved: { color, tokenIdx, rel }, captured, winners: state.winners };
}

function advanceTurn(state, extraTurn) {
  state.dice = null;
  state.rolledThisTurn = false;
  state.movableTokens = [];

  if (!extraTurn) {
    nextPlayer(state); // switches immediately, no delay
  }
}

function nextPlayer(state) {
  state.sixStreak = 0; // fresh streak for whoever's turn it becomes
  const active = state.players.filter(p => !state.winners.includes(p.color));
  if (active.length <= 1) return; // game over
  let i = state.turn;
  do {
    i = (i + 1) % state.players.length;
  } while (state.winners.includes(state.players[i].color));
  state.turn = i;
}

// Given a turn index that's already been positioned (e.g. after a player left
// and indices shifted), nudge it forward if it happens to land on someone
// who has already finished/won -- turns should never be handed to a player
// who can no longer play. Bounded by array length so it can't infinite-loop
// even if state is unexpectedly all-winners (callers should check for that
// game-over case separately before calling this).
function skipWonPlayers(state) {
  const len = state.players.length;
  if (len === 0) return;
  for (let n = 0; n < len; n++) {
    const p = state.players[state.turn];
    if (p && !state.winners.includes(p.color)) return;
    state.turn = (state.turn + 1) % len;
  }
}

module.exports = {
  COLORS, START_OFFSET, SAFE_CELLS, TRACK_LEN, FINISH_REL,
  newGame, rollDice, moveToken, getMovableTokens, currentColor, skipWonPlayers
};
