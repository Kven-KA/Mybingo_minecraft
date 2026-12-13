'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true }));

// Активные лобби хранятся в памяти процесса. После перезапуска сервера они исчезнут.
const rooms = new Map();
const roomByPassword = new Map();

const COLORS = [
  '#ef5350', '#42a5f5', '#66bb6a', '#ffca28', '#ab47bc', '#ff7043',
  '#26c6da', '#ec407a', '#9ccc65', '#7e57c2', '#ffa726', '#78909c'
];

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function validColor(color) {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
}

function publicState(room) {
  return {
    roomId: room.id,
    size: room.size,
    items: room.items,
    claims: room.claims,
    players: [...room.players.values()].map((player) => ({
      id: player.id,
      nickname: player.nickname,
      teamColor: player.teamColor
    }))
  };
}

function broadcastState(room) {
  io.to(room.id).emit('lobby:state', publicState(room));
}

function leaveRoom(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;

  const room = rooms.get(roomId);
  socket.leave(roomId);
  socket.data.roomId = null;

  if (!room) return;
  room.players.delete(socket.id);

  if (room.players.size === 0) {
    rooms.delete(room.id);
    roomByPassword.delete(room.passwordHash);
  } else {
    broadcastState(room);
  }
}

function addPlayer(socket, room, nickname) {
  leaveRoom(socket);
  const player = {
    id: socket.id,
    nickname,
    teamColor: COLORS[Math.floor(Math.random() * COLORS.length)]
  };
  room.players.set(socket.id, player);
  socket.data.roomId = room.id;
  socket.join(room.id);
  broadcastState(room);
}

io.on('connection', (socket) => {
  socket.on('lobby:create', (payload = {}, acknowledge = () => {}) => {
    const nickname = cleanText(payload.nickname, 20);
    const password = cleanText(payload.password, 64);
    const size = Number(payload.size);
    const items = Array.isArray(payload.items) ? payload.items : [];

    if (!nickname) return acknowledge({ ok: false, error: 'Введи никнейм.' });
    if (password.length < 4) return acknowledge({ ok: false, error: 'Пароль должен содержать минимум 4 символа.' });
    if (!Number.isInteger(size) || size < 2 || size > 15) {
      return acknowledge({ ok: false, error: 'Размер поля должен быть от 2×2 до 15×15.' });
    }
    if (items.length !== size * size) {
      return acknowledge({ ok: false, error: `Для поля ${size}×${size} нужно ровно ${size * size} заданий.` });
    }

    const cleanItems = items.map((item) => cleanText(item, 180));
    if (cleanItems.some((item) => !item)) {
      return acknowledge({ ok: false, error: 'Каждая ячейка должна содержать непустое задание.' });
    }

    const passwordHash = hashPassword(password);
    if (roomByPassword.has(passwordHash)) {
      return acknowledge({ ok: false, error: 'Лобби с таким паролем уже существует. Придумай другой пароль.' });
    }

    const id = crypto.randomBytes(4).toString('hex').toUpperCase();
    const room = {
      id,
      passwordHash,
      size,
      items: cleanItems,
      claims: Array(size * size).fill(null),
      players: new Map()
    };

    rooms.set(id, room);
    roomByPassword.set(passwordHash, id);
    addPlayer(socket, room, nickname);
    acknowledge({ ok: true, roomId: id });
  });

  socket.on('lobby:join', (payload = {}, acknowledge = () => {}) => {
    const nickname = cleanText(payload.nickname, 20);
    const password = cleanText(payload.password, 64);

    if (!nickname) return acknowledge({ ok: false, error: 'Введи никнейм.' });
    if (!password) return acknowledge({ ok: false, error: 'Введи пароль лобби.' });

    const roomId = roomByPassword.get(hashPassword(password));
    const room = roomId ? rooms.get(roomId) : null;
    if (!room) return acknowledge({ ok: false, error: 'Лобби с таким паролем не найдено.' });

    addPlayer(socket, room, nickname);
    acknowledge({ ok: true, roomId: room.id });
  });

  socket.on('player:setColor', (color) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || !validColor(color)) return;
    const player = room.players.get(socket.id);
    if (!player) return;
    player.teamColor = color.toLowerCase();
    broadcastState(room);
  });

  socket.on('cell:toggle', (index) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || !Number.isInteger(index) || index < 0 || index >= room.claims.length) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    // Пустая клетка получает цвет игрока; свою клетку можно очистить,
    // а клетку другой команды — перекрасить в свой цвет.
    room.claims[index] = room.claims[index] === player.teamColor ? null : player.teamColor;
    broadcastState(room);
  });

  socket.on('lobby:leave', (acknowledge = () => {}) => {
    leaveRoom(socket);
    acknowledge({ ok: true });
  });

  socket.on('disconnect', () => leaveRoom(socket));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Minecraft Bingo запущен: http://localhost:${PORT}`);
});
