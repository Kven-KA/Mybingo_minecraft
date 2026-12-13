'use strict';

const socket = io();
const homeScreen = document.getElementById('home-screen');
const gameScreen = document.getElementById('game-screen');
const createForm = document.getElementById('create-form');
const joinForm = document.getElementById('join-form');
const sizeSelect = document.getElementById('board-size');
const jsonInput = document.getElementById('json-input');
const jsonFile = document.getElementById('json-file');
const tileCount = document.getElementById('tile-count');
const toast = document.getElementById('toast');
const board = document.getElementById('bingo-board');
const playerList = document.getElementById('player-list');
const customColor = document.getElementById('custom-color');

let currentState = null;
let toastTimer = null;
let isInLobby = false;

const sampleTasks = [
  'Добудь 3 алмаза', 'Найди заброшенную шахту', 'Скрафти наковальню', 'Добудь обсидиан', 'Посети Нижний мир',
  'Добудь стержень ифрита', 'Получи жемчуг Края', 'Обменяйся с жителем', 'Найди сокровище по карте', 'Поймай рыбу',
  'Скрафти золотое яблоко', 'Разведи двух животных', 'Найди бастион', 'Найди крепость Нижнего мира', 'Скрафти зельеварку',
  'Приготовь любое зелье', 'Добудь 16 железных слитков', 'Найди пустынный храм', 'Победи ведьму', 'Добудь трезубец',
  'Скрафти алмазную кирку', 'Найди древние обломки', 'Приручи волка', 'Получи 10 уровней опыта', 'Добудь музыкальный диск'
];

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function updateTileCount() {
  const size = Number(sizeSelect.value);
  tileCount.textContent = `Нужно ${size * size} заданий для поля ${size} × ${size}`;
}
sizeSelect.addEventListener('change', updateTileCount);
updateTileCount();

function parseTasks(raw, expectedCount) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error('Не удалось прочитать JSON. Проверь кавычки и запятые.');
  }
  if (!Array.isArray(parsed)) throw new Error('JSON должен быть массивом объектов с полем "name".');
  if (parsed.length !== expectedCount) throw new Error(`В JSON ${parsed.length} заданий, а для этого поля нужно ${expectedCount}.`);

  const tasks = parsed.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (item && typeof item.name === 'string') return item.name.trim();
    return '';
  });
  if (tasks.some((task) => !task)) throw new Error('У каждого задания должно быть непустое поле "name".');
  return tasks;
}

createForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const nickname = document.getElementById('create-nickname').value.trim();
  const password = document.getElementById('create-password').value.trim();
  const size = Number(sizeSelect.value);
  let items;
  try {
    items = parseTasks(jsonInput.value, size * size);
  } catch (error) {
    showToast(error.message, true);
    return;
  }

  socket.emit('lobby:create', { nickname, password, size, items }, (result) => {
    if (!result?.ok) return showToast(result?.error || 'Не удалось создать лобби.', true);
    showToast(`Лобби ${result.roomId} создано. Передай пароль друзьям!`);
    isInLobby = true;
  });
});

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const nickname = document.getElementById('join-nickname').value.trim();
  const password = document.getElementById('join-password').value.trim();
  socket.emit('lobby:join', { nickname, password }, (result) => {
    if (!result?.ok) return showToast(result?.error || 'Не удалось войти в лобби.', true);
    isInLobby = true;
    showToast(`Ты присоединился к лобби ${result.roomId}!`);
  });
});

jsonFile.addEventListener('change', async () => {
  const file = jsonFile.files?.[0];
  if (!file) return;
  try {
    jsonInput.value = await file.text();
    showToast(`Файл «${file.name}» загружен. Проверь количество заданий.`);
  } catch (_error) {
    showToast('Не удалось прочитать файл.', true);
  }
  jsonFile.value = '';
});

document.getElementById('sample-button').addEventListener('click', () => {
  sizeSelect.value = '5';
  updateTileCount();
  jsonInput.value = JSON.stringify(sampleTasks.map((name) => ({ name })), null, 2);
  showToast('Пример из 25 заданий добавлен.');
});

socket.on('connect', () => {
  // Подключение установлено.
});
socket.on('connect_error', () => showToast('Нет соединения с сервером. Обнови страницу.', true));
socket.on('lobby:state', (state) => {
  currentState = state;
  isInLobby = true;
  renderGame(state);
});

function renderGame(state) {
  homeScreen.hidden = true;
  gameScreen.hidden = false;
  document.getElementById('room-id').textContent = `#${state.roomId}`;
  document.getElementById('board-meta').textContent = `${state.size} × ${state.size} · ${state.items.length} заданий`;
  document.getElementById('player-count').textContent = state.players.length;
  document.getElementById('game-subtitle').textContent = 'Поле и отметки синхронизируются у всех игроков';

  const marked = state.claims.filter(Boolean).length;
  document.getElementById('progress-count').textContent = `${marked} / ${state.items.length}`;

  board.style.setProperty('--board-size', state.size);
  board.replaceChildren();
  state.items.forEach((task, index) => {
    const color = state.claims[index];
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `bingo-cell${color ? ' claimed' : ''}`;
    if (color) cell.style.setProperty('--claim-color', color);
    cell.setAttribute('aria-label', `${index + 1}. ${task}${color ? ', отмечено' : ''}`);
    const number = document.createElement('span');
    number.className = 'cell-number';
    number.textContent = `#${index + 1}`;
    const text = document.createElement('span');
    text.textContent = task;
    cell.append(number, text);
    cell.addEventListener('click', () => socket.emit('cell:toggle', index));
    board.append(cell);
  });

  renderPlayers(state);
  const me = state.players.find((player) => player.id === socket.id);
  if (me) {
    customColor.value = me.teamColor;
    document.getElementById('current-color-dot').style.background = me.teamColor;
    document.getElementById('current-team-name').textContent = `Твой цвет · ${me.teamColor.toUpperCase()}`;
  }
}

function renderPlayers(state) {
  playerList.replaceChildren();
  const myId = socket.id;
  state.players.forEach((player) => {
    const isMe = player.id === myId;
    const row = document.createElement(isMe ? 'div' : 'button');
    if (!isMe) row.type = 'button';
    row.className = `player-row${isMe ? ' me' : ''}`;
    row.style.setProperty('--player-color', player.teamColor);

    const nameWrap = document.createElement('span');
    nameWrap.className = 'player-name-wrap';
    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.setProperty('--player-color', player.teamColor);
    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = player.nickname;
    nameWrap.append(dot, name);
    if (isMe) {
      const tag = document.createElement('span');
      tag.className = 'player-tag';
      tag.textContent = 'ТЫ';
      nameWrap.append(tag);
    }
    row.append(nameWrap);

    const action = document.createElement('span');
    action.className = 'join-team';
    action.textContent = isMe ? 'Твоя команда' : 'В команду →';
    row.append(action);
    if (!isMe) row.addEventListener('click', () => socket.emit('player:setColor', player.teamColor));
    playerList.append(row);
  });
}

customColor.addEventListener('input', () => socket.emit('player:setColor', customColor.value));

document.getElementById('leave-button').addEventListener('click', () => {
  socket.emit('lobby:leave', () => {
    currentState = null;
    isInLobby = false;
    gameScreen.hidden = true;
    homeScreen.hidden = false;
    showToast('Ты вышел из лобби.');
  });
});

window.addEventListener('beforeunload', () => {
  if (isInLobby) socket.emit('lobby:leave');
});
