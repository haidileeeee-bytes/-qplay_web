const socket = io();

const loginScreen = document.getElementById('login-screen');
const gameScreen = document.getElementById('game-screen');
const nicknameInput = document.getElementById('nickname-input');
const passwordInput = document.getElementById('password-input');
const loginBtn = document.getElementById('login-btn');
const loginError = document.getElementById('login-error');

const meNickname = document.getElementById('me-nickname');
const meScore = document.getElementById('me-score');
const phaseLabel = document.getElementById('phase-label');
const categoryEl = document.getElementById('category');
const timerBar = document.getElementById('timer-bar');
const questionText = document.getElementById('question-text');
const choicesEl = document.getElementById('choices');
const feedbackEl = document.getElementById('feedback');
const leaderboardList = document.getElementById('leaderboard-list');
const chatInput = document.getElementById('chat-input');
const chatToasts = document.getElementById('chat-toasts');

let myNickname = '';
let myScore = 0;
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
    meNickname.textContent = myNickname;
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
      myScore += myResult.points;
      meScore.textContent = myScore;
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
    li.dataset.nickname = entry.nickname;
    if (entry.nickname === myNickname) {
      li.classList.add('me-row');
      myScore = entry.score;
      meScore.textContent = myScore;
    }
    li.innerHTML = `<span>${idx + 1}. ${entry.nickname}</span><span>${entry.score}점</span>`;
    leaderboardList.appendChild(li);
  });
  // 채팅 말풍선이 떠 있던 중 랭킹이 다시 그려져도 유지되도록 복원
  activeBubbles.forEach((bubble, nickname) => attachBubbleDom(nickname, bubble.text));
}

// --- 채팅: 저장 없이 2초간 표시, 사용자별 말풍선 ---
const activeBubbles = new Map(); // nickname -> { text, timeoutId }

function attachBubbleDom(nickname, text) {
  const li = leaderboardList.querySelector(`li[data-nickname="${CSS.escape(nickname)}"]`);
  if (!li) return false;
  let bubble = li.querySelector('.chat-bubble');
  if (!bubble) {
    bubble = document.createElement('span');
    bubble.className = 'chat-bubble';
    li.appendChild(bubble);
  }
  bubble.textContent = text;
  return true;
}

function showToast(nickname, text) {
  const toast = document.createElement('div');
  toast.className = 'chat-toast';
  toast.innerHTML = `<b>${nickname}</b>${text}`;
  chatToasts.appendChild(toast);
  setTimeout(() => toast.remove(), 2000);
}

function handleChatMessage(nickname, text) {
  const existing = activeBubbles.get(nickname);
  if (existing) clearTimeout(existing.timeoutId);

  const attached = attachBubbleDom(nickname, text);
  if (!attached) showToast(nickname, text);

  const timeoutId = setTimeout(() => {
    const li = leaderboardList.querySelector(`li[data-nickname="${CSS.escape(nickname)}"]`);
    if (li) {
      const bubble = li.querySelector('.chat-bubble');
      if (bubble) bubble.remove();
    }
    activeBubbles.delete(nickname);
  }, 2000);

  activeBubbles.set(nickname, { text, timeoutId });
}

socket.on('chat', ({ nickname, text }) => handleChatMessage(nickname, text));

chatInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit('chat', text);
  chatInput.value = '';
});
