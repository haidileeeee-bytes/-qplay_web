const socket = io();

const loginScreen = document.getElementById('login-screen');
const gameScreen = document.getElementById('game-screen');
const nicknameInput = document.getElementById('nickname-input');
const passwordInput = document.getElementById('password-input');
const loginBtn = document.getElementById('login-btn');
const loginError = document.getElementById('login-error');

const phaseLabel = document.getElementById('phase-label');
const categoryEl = document.getElementById('category');
const timerBar = document.getElementById('timer-bar');
const questionText = document.getElementById('question-text');
const choicesEl = document.getElementById('choices');
const feedbackEl = document.getElementById('feedback');
const leaderboardList = document.getElementById('leaderboard-list');
const chatInput = document.getElementById('chat-input');
const chatFeed = document.getElementById('chat-feed');
const resetLeaderboardBtn = document.getElementById('reset-leaderboard-btn');

let myNickname = '';
let currentQuestionId = null;
let hasAnswered = false;
let selectedChoice = null;
let timerInterval = null;

function doLogin() {
  const nickname = nicknameInput.value.trim();
  const password = passwordInput.value;
  loginError.textContent = '';

  if (!nickname || !password) {
    loginError.textContent = '닉네임과 비밀번호를 모두 입력해주세요.';
    return;
  }

  loginBtn.disabled = true;
  socket.emit('login', { nickname, password }, (res) => {
    loginBtn.disabled = false;
    if (!res.ok) {
      loginError.textContent = res.reason || '로그인에 실패했습니다.';
      return;
    }
    myNickname = res.nickname;
    loginScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    updateLeaderboard(res.leaderboard);

    if (res.question) {
      hasAnswered = !!res.alreadyAnswered;
      renderQuestion(res.question, hasAnswered);
    } else {
      phaseLabel.textContent = '다음 문제를 기다리는 중...';
    }
  });
}

loginBtn.addEventListener('click', doLogin);
passwordInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
nicknameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') passwordInput.focus(); });

function clearTimerLoop() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function startTimerBar(remainingMs, totalMs) {
  clearTimerLoop();
  const endsAt = Date.now() + remainingMs;
  timerBar.style.width = `${Math.max(0, (remainingMs / totalMs) * 100)}%`;
  timerInterval = setInterval(() => {
    const left = endsAt - Date.now();
    const pct = Math.max(0, (left / totalMs) * 100);
    timerBar.style.width = `${pct}%`;
    if (left <= 0) clearTimerLoop();
  }, 100);
}

function renderQuestion(q, alreadyAnswered) {
  currentQuestionId = q.id;
  hasAnswered = alreadyAnswered;
  selectedChoice = null;

  phaseLabel.textContent = '문제 진행 중';
  categoryEl.textContent = q.category;
  questionText.textContent = q.q;
  feedbackEl.textContent = '';
  feedbackEl.className = 'feedback';

  choicesEl.innerHTML = '';
  q.choices.forEach((choice, idx) => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn';
    btn.textContent = `${idx + 1}. ${choice}`;
    btn.disabled = alreadyAnswered;
    btn.addEventListener('click', () => submitAnswer(idx, btn));
    choicesEl.appendChild(btn);
  });

  startTimerBar(q.remaining, q.timeLimit);
}

function submitAnswer(idx, btn) {
  if (hasAnswered) return;
  hasAnswered = true;
  selectedChoice = idx;

  document.querySelectorAll('.choice-btn').forEach((b) => (b.disabled = true));
  btn.classList.add('selected');

  socket.emit('answer', { questionId: currentQuestionId, choice: idx });
}

socket.on('answer-ack', () => {
  feedbackEl.textContent = '제출 완료! 결과를 기다리는 중...';
});

socket.on('question', (q) => {
  hasAnswered = false;
  renderQuestion(q, false);
});

socket.on('reveal', (data) => {
  if (data.questionId !== currentQuestionId) return;
  clearTimerLoop();
  phaseLabel.textContent = '정답 공개!';

  document.querySelectorAll('.choice-btn').forEach((b, idx) => {
    b.disabled = true;
    if (idx === data.answer) b.classList.add('correct');
    else if (idx === selectedChoice) b.classList.add('wrong');
  });

  const myResult = data.results.find((r) => r.nickname === myNickname);
  if (myResult) {
    if (myResult.correct) {
      feedbackEl.textContent = `정답입니다! +${myResult.points}점`;
      feedbackEl.className = 'feedback correct';
    } else {
      feedbackEl.textContent = '아쉽네요, 오답입니다.';
      feedbackEl.className = 'feedback wrong';
    }
  } else {
    feedbackEl.textContent = '시간 안에 답을 제출하지 못했어요.';
    feedbackEl.className = 'feedback wrong';
  }

  updateLeaderboard(data.leaderboard);
});

function updateLeaderboard(list) {
  leaderboardList.innerHTML = '';
  list.forEach((entry, idx) => {
    const li = document.createElement('li');
    if (entry.nickname === myNickname) {
      li.classList.add('me-row');
    }
    const nameSpan = document.createElement('span');
    nameSpan.textContent = `${idx + 1}. ${entry.nickname}`;
    const scoreSpan = document.createElement('span');
    scoreSpan.textContent = `${entry.score}점`;
    li.appendChild(nameSpan);
    li.appendChild(scoreSpan);
    leaderboardList.appendChild(li);
  });
}

socket.on('leaderboard', updateLeaderboard);

// --- 채팅: 저장 없이 헤더 아래에 4초만 표시 ---
function addChatFeedItem(contentEl) {
  chatFeed.appendChild(contentEl);
  setTimeout(() => contentEl.remove(), 4000);
}

socket.on('chat', ({ nickname, text }) => {
  const item = document.createElement('div');
  item.className = 'chat-feed-item';
  const b = document.createElement('b');
  b.textContent = nickname;
  item.appendChild(b);
  item.appendChild(document.createTextNode(text));
  addChatFeedItem(item);
});

socket.on('system-message', ({ text }) => {
  const item = document.createElement('div');
  item.className = 'chat-feed-item';
  item.textContent = `🔔 ${text}`;
  addChatFeedItem(item);
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit('chat', text);
  chatInput.value = '';
});

resetLeaderboardBtn.addEventListener('click', () => {
  if (!confirm('정말 모든 참가자의 점수를 0으로 초기화할까요?')) return;
  socket.emit('reset-leaderboard');
});

// --- 탭 전환 ---
const tabButtons = document.querySelectorAll('.tab-btn');
const tabPanels = {
  trivia: document.getElementById('trivia-panel'),
  gomoku: document.getElementById('gomoku-panel'),
  whiteboard: document.getElementById('whiteboard-panel'),
};

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    tabButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    Object.entries(tabPanels).forEach(([name, panel]) => panel.classList.toggle('hidden', name !== tab));
    if (tab === 'whiteboard') loadWhiteboardOnce();
  });
});

// --- 오목 ---
const GOMOKU_SIZE = 15;
const gomokuStatus = document.getElementById('gomoku-status');
const gomokuQueueBtn = document.getElementById('gomoku-queue-btn');
const gomokuBoardEl = document.getElementById('gomoku-board');

let gomoku = { gameId: null, color: null, turn: null };

function renderGomokuBoard(board) {
  gomokuBoardEl.innerHTML = '';
  for (let y = 0; y < GOMOKU_SIZE; y++) {
    for (let x = 0; x < GOMOKU_SIZE; x++) {
      const cell = document.createElement('div');
      cell.className = 'gomoku-cell';
      const val = board[y][x];
      if (val) {
        const stone = document.createElement('div');
        stone.className = `stone ${val}`;
        cell.appendChild(stone);
      } else {
        cell.addEventListener('click', () => {
          if (!gomoku.gameId || gomoku.turn !== gomoku.color) return;
          socket.emit('gomoku:move', { gameId: gomoku.gameId, x, y });
        });
      }
      gomokuBoardEl.appendChild(cell);
    }
  }
}

function resetGomokuUi() {
  gomoku = { gameId: null, color: null, turn: null };
  gomokuQueueBtn.disabled = false;
  gomokuQueueBtn.classList.remove('hidden');
  gomokuQueueBtn.textContent = '다시 대전 찾기';
}

gomokuQueueBtn.addEventListener('click', () => {
  if (gomoku.gameId) return;
  gomokuQueueBtn.disabled = true;
  gomokuStatus.textContent = '상대를 찾는 중...';
  socket.emit('gomoku:join-queue');
});

socket.on('gomoku:queued', () => {
  gomokuStatus.textContent = '상대를 찾는 중... (다른 사람이 들어오면 바로 시작돼요)';
});

socket.on('gomoku:start', (data) => {
  gomoku = { gameId: data.gameId, color: data.color, turn: data.turn };
  gomokuQueueBtn.classList.add('hidden');
  gomokuBoardEl.classList.remove('hidden');
  const myColorLabel = data.color === 'black' ? '흑' : '백';
  gomokuStatus.textContent = `${data.opponent}님과 대전 시작! 당신은 ${myColorLabel}입니다. ${
    data.turn === data.color ? '당신 차례!' : '상대 차례'
  }`;
  renderGomokuBoard(data.board);
});

socket.on('gomoku:update', (data) => {
  if (data.gameId && data.gameId !== gomoku.gameId) return;
  gomoku.turn = data.turn;
  renderGomokuBoard(data.board);
  if (data.turn) {
    gomokuStatus.textContent = data.turn === gomoku.color ? '당신 차례입니다' : '상대 차례입니다';
  }
});

socket.on('gomoku:end', (data) => {
  if (data.winner) {
    const iWon = data.winner === gomoku.color;
    gomokuStatus.textContent = iWon ? `🎉 승리했습니다!` : `아쉽네요, ${data.winnerNickname}님이 승리했습니다.`;
  } else {
    gomokuStatus.textContent = '무승부입니다!';
  }
  resetGomokuUi();
});

socket.on('gomoku:opponent-left', () => {
  gomokuStatus.textContent = '상대가 나갔습니다. 다시 상대를 찾아보세요.';
  gomokuBoardEl.classList.add('hidden');
  resetGomokuUi();
});

// --- 화이트보드 ---
const wbCanvas = document.getElementById('wb-canvas');
const wbCtx = wbCanvas.getContext('2d');
const wbColorBtns = document.querySelectorAll('.wb-color');
const wbEraserBtns = document.querySelectorAll('.wb-tool-btn[data-eraser]');
const wbClearBtn = document.getElementById('wb-clear-btn');

const PEN_SIZE = 4;
let wbColor = '#1a1a1a';
let wbSize = PEN_SIZE;
let wbDrawing = false;
let wbLast = null;
let wbLoaded = false;

function wbFillWhite() {
  wbCtx.fillStyle = '#ffffff';
  wbCtx.fillRect(0, 0, wbCanvas.width, wbCanvas.height);
}
wbFillWhite();

function drawWbSegment({ x0, y0, x1, y1, color, size }) {
  wbCtx.strokeStyle = color;
  wbCtx.fillStyle = color;
  wbCtx.lineWidth = size;
  wbCtx.lineCap = 'round';
  wbCtx.lineJoin = 'round';
  if (x0 !== x1 || y0 !== y1) {
    wbCtx.beginPath();
    wbCtx.moveTo(x0, y0);
    wbCtx.lineTo(x1, y1);
    wbCtx.stroke();
  }
  wbCtx.beginPath();
  wbCtx.arc(x1, y1, size / 2, 0, Math.PI * 2);
  wbCtx.fill();
}

function loadWhiteboardOnce() {
  if (wbLoaded) return;
  wbLoaded = true;
  socket.emit('whiteboard:join', {}, (res) => {
    if (!res || !res.history) return;
    wbFillWhite();
    res.history.forEach(drawWbSegment);
  });
}

function getWbPos(e) {
  const rect = wbCanvas.getBoundingClientRect();
  const scaleX = wbCanvas.width / rect.width;
  const scaleY = wbCanvas.height / rect.height;
  return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
}

function wbEmitAndDraw(x0, y0, x1, y1) {
  const seg = { x0, y0, x1, y1, color: wbColor, size: wbSize };
  drawWbSegment(seg);
  socket.emit('whiteboard:segment', seg);
}

wbCanvas.addEventListener('pointerdown', (e) => {
  wbDrawing = true;
  wbLast = getWbPos(e);
  wbEmitAndDraw(wbLast.x, wbLast.y, wbLast.x, wbLast.y);
});

wbCanvas.addEventListener('pointermove', (e) => {
  if (!wbDrawing) return;
  const pos = getWbPos(e);
  wbEmitAndDraw(wbLast.x, wbLast.y, pos.x, pos.y);
  wbLast = pos;
});

['pointerup', 'pointerleave', 'pointercancel'].forEach((evt) => {
  wbCanvas.addEventListener(evt, () => { wbDrawing = false; });
});

wbColorBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    wbColor = btn.dataset.color;
    wbSize = PEN_SIZE;
    wbColorBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    wbEraserBtns.forEach((b) => b.classList.remove('active'));
  });
});

wbEraserBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    wbColor = '#ffffff';
    wbSize = Number(btn.dataset.eraser);
    wbEraserBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    wbColorBtns.forEach((b) => b.classList.remove('active'));
  });
});

wbClearBtn.addEventListener('click', () => {
  if (!confirm('화이트보드를 전부 지울까요?')) return;
  socket.emit('whiteboard:clear');
});

socket.on('whiteboard:segment', (seg) => drawWbSegment(seg));
socket.on('whiteboard:clear', () => wbFillWhite());
