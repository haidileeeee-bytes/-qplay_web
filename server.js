const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

// .env 파일이 있으면 간단히 읽어서 process.env에 채워줌 (dotenv 의존성 없이)
(function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  fs.readFileSync(envPath, 'utf8')
    .split('\n')
    .forEach((line) => {
      const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = (m[2] || '').trim();
      }
    });
})();

const accounts = require('./lib/accounts');
const QuestionGenerator = require('./lib/questionGenerator');
const GomokuManager = require('./lib/gomoku');
const WhiteboardManager = require('./lib/whiteboard');

const PORT = process.env.PORT || 3000;
const QUESTION_TIME_MS = 30000;
const REVEAL_TIME_MS = 6000;
const WB_WIDTH = 900;
const WB_HEIGHT = 500;
const WB_MAX_SIZE = 60;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server);

const questionGenerator = new QuestionGenerator();
const gomoku = new GomokuManager();
const whiteboard = new WhiteboardManager();

// nickname -> score (메모리, accounts.json에도 미러링)
const scores = new Map();
// socket.id -> nickname
const players = new Map();

let phase = 'waiting'; // 'question' | 'reveal' | 'waiting'
let currentQuestion = null; // { id, q, choices, answer, category }
let roundStartedAt = 0;
let answersThisRound = new Map(); // nickname -> { choice, answeredAt }

function leaderboard() {
  return Array.from(scores.entries())
    .map(([nickname, score]) => ({ nickname, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
}

function publicQuestion(q, remainingMs) {
  return {
    id: q.id,
    q: q.q,
    choices: q.choices,
    category: q.category || '상식',
    timeLimit: QUESTION_TIME_MS,
    remaining: remainingMs,
  };
}

async function startRound() {
  const q = await questionGenerator.next();
  currentQuestion = q;
  answersThisRound = new Map();
  phase = 'question';
  roundStartedAt = Date.now();

  io.emit('question', publicQuestion(q, QUESTION_TIME_MS));
  setTimeout(endRound, QUESTION_TIME_MS);
}

function endRound() {
  phase = 'reveal';
  const results = [];

  for (const [nickname, ans] of answersThisRound.entries()) {
    const correct = ans.choice === currentQuestion.answer;
    if (correct) {
      const elapsed = ans.answeredAt - roundStartedAt;
      const timeFraction = Math.max(0, (QUESTION_TIME_MS - elapsed) / QUESTION_TIME_MS);
      const points = 100 + Math.round(50 * timeFraction);
      const newScore = (scores.get(nickname) || 0) + points;
      scores.set(nickname, newScore);
      accounts.setScore(nickname, newScore);
      results.push({ nickname, correct: true, points });
    } else {
      results.push({ nickname, correct: false, points: 0 });
    }
  }

  io.emit('reveal', {
    questionId: currentQuestion.id,
    answer: currentQuestion.answer,
    results,
    leaderboard: leaderboard(),
  });

  setTimeout(startRound, REVEAL_TIME_MS);
}

io.on('connection', (socket) => {
  socket.on('login', ({ nickname, password } = {}, cb) => {
    const result = accounts.loginOrRegister(nickname, password);
    if (!result.ok) {
      if (typeof cb === 'function') cb({ ok: false, reason: result.reason });
      return;
    }

    nickname = nickname.trim();
    players.set(socket.id, nickname);
    socket.data.nickname = nickname;

    if (!scores.has(nickname)) {
      scores.set(nickname, accounts.getScore(nickname));
    }

    const state = { ok: true, isNew: result.isNew, nickname, leaderboard: leaderboard() };

    if (phase === 'question' && currentQuestion) {
      const remaining = Math.max(0, QUESTION_TIME_MS - (Date.now() - roundStartedAt));
      state.question = publicQuestion(currentQuestion, remaining);
      state.alreadyAnswered = answersThisRound.has(nickname);
    }

    if (typeof cb === 'function') cb(state);
  });

  socket.on('answer', ({ questionId, choice } = {}) => {
    const nickname = socket.data.nickname;
    if (!nickname) return;
    if (phase !== 'question' || !currentQuestion || questionId !== currentQuestion.id) return;
    if (answersThisRound.has(nickname)) return;
    if (typeof choice !== 'number' || choice < 0 || choice >= currentQuestion.choices.length) return;

    answersThisRound.set(nickname, { choice, answeredAt: Date.now() });
    socket.emit('answer-ack', { choice });
  });

  socket.on('reset-leaderboard', () => {
    const by = socket.data.nickname || '익명';
    for (const nickname of scores.keys()) {
      scores.set(nickname, 0);
      accounts.setScore(nickname, 0);
    }
    io.emit('leaderboard', leaderboard());
    io.emit('system-message', { text: `${by}님이 랭킹을 초기화했습니다.` });
  });

  socket.on('chat', (text) => {
    const nickname = socket.data.nickname;
    if (!nickname) return;
    if (typeof text !== 'string') return;
    const trimmed = text.trim().slice(0, 60);
    if (!trimmed) return;
    io.emit('chat', { nickname, text: trimmed });
  });

  socket.on('gomoku:join-queue', () => {
    if (!socket.data.nickname) return;
    gomoku.joinQueue(socket);
  });

  socket.on('gomoku:leave-queue', () => {
    gomoku.leaveQueue(socket);
  });

  socket.on('gomoku:move', (data) => {
    if (!socket.data.nickname) return;
    gomoku.move(socket, data);
  });

  socket.on('whiteboard:join', (_data, cb) => {
    if (typeof cb === 'function') cb({ history: whiteboard.getHistory() });
  });

  socket.on('whiteboard:segment', (seg) => {
    if (!socket.data.nickname) return;
    if (!seg || typeof seg !== 'object') return;
    const { x0, y0, x1, y1, color, size } = seg;
    if (![x0, y0, x1, y1].every((n) => typeof n === 'number' && Number.isFinite(n))) return;
    if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) return;
    if (typeof size !== 'number' || size <= 0) return;

    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    const clean = {
      x0: clamp(x0, WB_WIDTH),
      y0: clamp(y0, WB_HEIGHT),
      x1: clamp(x1, WB_WIDTH),
      y1: clamp(y1, WB_HEIGHT),
      color,
      size: Math.min(size, WB_MAX_SIZE),
    };
    whiteboard.addSegment(clean);
    socket.broadcast.emit('whiteboard:segment', clean);
  });

  socket.on('whiteboard:clear', () => {
    if (!socket.data.nickname) return;
    whiteboard.clear();
    io.emit('whiteboard:clear');
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    gomoku.disconnect(socket);
  });
});

server.listen(PORT, () => {
  console.log(`큐플레이 웹게임 서버 실행 중: http://localhost:${PORT}`);
  startRound();
});
