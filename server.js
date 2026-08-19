const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { COLORS, newGame, rollDice, moveToken } = require('./gameLogic');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// In-memory rooms. Fine for a family server; swap for redis if you ever need persistence.
const rooms = new Map(); // code -> { code, players:[{id,name,color,socketId}], state, started }

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => chars[crypto.randomInt(0, chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

// red(0) and yellow(2) sit opposite corners on the board, green(1) and blue(3)
// sit opposite each other too -- so 2-player games should use red+yellow to
// match how physical Ludo is played 1v1 (across the board, not adjacent).
function colorsForPlayerCount(count) {
  if (count === 2) return ['red', 'yellow'];
  if (count === 3) return ['red', 'green', 'blue'];
  return ['red', 'green', 'yellow', 'blue'];
}

function publicRoom(room) {
  return {
    code: room.code,
    players: room.players.map(p => ({ id: p.id, name: p.name, color: p.color })),
    started: room.started,
    state: room.state,
    leaderId: room.players[0]?.id || null
  };
}

io.on('connection', (socket) => {
  let joinedCode = null;
  let playerId = null;

  socket.on('create_room', ({ name }, cb) => {
    const code = genCode();
    playerId = socket.id;
    const player = { id: playerId, name: name?.slice(0, 20) || 'Player', color: COLORS[0], socketId: socket.id };
    const room = { code, players: [player], state: null, started: false };
    rooms.set(code, room);
    joinedCode = code;
    socket.join(code);
    cb({ ok: true, room: publicRoom(room), you: player });
  });

  socket.on('join_room', ({ code, name }, cb) => {
    code = (code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb({ ok: false, error: 'Room not found' });
    if (room.started) return cb({ ok: false, error: 'Game already started' });
    if (room.players.length >= 4) return cb({ ok: false, error: 'Room is full (4/4)' });

    playerId = socket.id;
    const usedColors = new Set(room.players.map(p => p.color));
    const color = COLORS.find(c => !usedColors.has(c));
    const player = { id: playerId, name: name?.slice(0, 20) || 'Player', color, socketId: socket.id };
    room.players.push(player);
    joinedCode = code;
    socket.join(code);

    io.to(code).emit('room_update', publicRoom(room));
    cb({ ok: true, room: publicRoom(room), you: player });
  });

  socket.on('start_game', ({ code }, cb) => {
    const room = rooms.get(code);
    if (!room) return cb?.({ ok: false, error: 'Room not found' });
    if (room.players[0]?.id !== socket.id) return cb?.({ ok: false, error: 'Only the party leader can start the game' });
    if (room.players.length < 2) return cb?.({ ok: false, error: 'Need at least 2 players' });

    // Reassign seat colors now that we know the final player count, so a
    // 2-player game seats opponents opposite each other (red vs yellow),
    // matching how real Ludo is played 1v1, instead of adjacent corners.
    const finalColors = colorsForPlayerCount(room.players.length);
    room.players.forEach((p, i) => { p.color = finalColors[i]; });

    room.started = true;
    room.state = newGame(room.players);
    io.to(code).emit('game_started', publicRoom(room));
    cb?.({ ok: true });
  });

  socket.on('roll_dice', ({ code }) => {
    const room = rooms.get(code);
    if (!room || !room.state) return;
    const result = rollDice(room.state, socket.id);
    io.to(code).emit('room_update', publicRoom(room));
    if (result?.error) socket.emit('game_error', result.error);
  });

  socket.on('move_token', ({ code, tokenIdx }) => {
    const room = rooms.get(code);
    if (!room || !room.state) return;
    const result = moveToken(room.state, socket.id, tokenIdx);
    io.to(code).emit('room_update', publicRoom(room));
    if (result?.error) socket.emit('game_error', result.error);
    if (result?.captured) io.to(code).emit('fx', { type: 'capture' });
    if (result?.moved?.rel === 56) io.to(code).emit('fx', { type: 'home' });

    const remaining = room.players.length - room.state.winners.length;
    if (remaining <= 1) {
      // last player standing takes the final placement automatically
      const last = room.players.find(p => !room.state.winners.includes(p.color));
      if (last && !room.state.winners.includes(last.color)) room.state.winners.push(last.color);
      io.to(code).emit('game_over', { placements: room.state.winners });
    }
  });

  socket.on('new_game', ({ code }, cb) => {
    const room = rooms.get(code);
    if (!room) return cb?.({ ok: false, error: 'Room not found' });
    if (room.players[0]?.id !== socket.id) return cb?.({ ok: false, error: 'Only the party leader can start a new game' });
    if (room.players.length < 2) return cb?.({ ok: false, error: 'Need at least 2 players' });

    const finalColors = colorsForPlayerCount(room.players.length);
    room.players.forEach((p, i) => { p.color = finalColors[i]; });

    room.started = true;
    room.state = newGame(room.players);
    io.to(code).emit('game_started', publicRoom(room));
    cb?.({ ok: true });
  });

  socket.on('leave_room', () => handleLeave());
  socket.on('disconnect', () => handleLeave());

  function handleLeave() {
    if (!joinedCode) return;
    const room = rooms.get(joinedCode);
    if (!room) { joinedCode = null; return; }

    const idx = room.players.findIndex(p => p.id === socket.id);
    if (idx === -1) { joinedCode = null; return; }
    const leavingName = room.players[idx].name;
    const leavingColor = room.players[idx].color;

    // room.players and room.state.players are the SAME array reference once a
    // game has started, so splicing here keeps both in sync automatically
    // (previously this reassigned room.players to a new array, which silently
    // desynced it from the in-progress game state).
    room.players.splice(idx, 1);

    if (room.players.length === 0) {
      rooms.delete(joinedCode);
      joinedCode = null;
      return;
    }

    if (room.started && room.state) {
      const wasCurrentTurn = room.state.turn === idx;
      if (idx < room.state.turn) {
        room.state.turn -= 1;
      } else if (wasCurrentTurn) {
        // the next player now sits at this same index after the splice;
        // clear any in-flight roll so they start their turn cleanly
        state_resetTurn(room.state);
        if (room.state.turn >= room.state.players.length) room.state.turn = 0;
      }
      if (room.state.turn >= room.state.players.length) {
        room.state.turn = room.state.players.length - 1;
      }

      const remainingActive = room.state.players.length - room.state.winners.length;
      if (remainingActive <= 1) {
        const last = room.state.players.find(p => !room.state.winners.includes(p.color));
        if (last) room.state.winners.push(last.color);
        io.to(joinedCode).emit('room_update', publicRoom(room));
        io.to(joinedCode).emit('game_over', { placements: room.state.winners });
        joinedCode = null;
        return;
      }
    }

    io.to(joinedCode).emit('player_left', { name: leavingName });
    io.to(joinedCode).emit('room_update', publicRoom(room));
    joinedCode = null;
  }
});

function state_resetTurn(state) {
  state.dice = null;
  state.rolledThisTurn = false;
  state.movableTokens = [];
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Ludo server running on port ${PORT}`));
