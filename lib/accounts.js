const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const ACCOUNTS_FILE = path.join(__dirname, '..', 'data', 'accounts.json');

fs.mkdirSync(path.dirname(ACCOUNTS_FILE), { recursive: true });

function loadAccounts() {
  try {
    const raw = fs.readFileSync(ACCOUNTS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    return {};
  }
}

function saveAccounts(accounts) {
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), 'utf8');
}

let accounts = loadAccounts();

/**
 * 닉네임+비밀번호로 로그인/등록을 한번에 처리.
 * 닉네임이 없으면 새로 등록, 있으면 비밀번호 검증.
 * 성공 시 { ok: true, isNew } 반환, 실패 시 { ok: false, reason }.
 */
function loginOrRegister(nickname, password) {
  nickname = (nickname || '').trim();
  password = password || '';

  if (!nickname || nickname.length < 2 || nickname.length > 12) {
    return { ok: false, reason: '닉네임은 2~12자로 입력해주세요.' };
  }
  if (!password || password.length < 4) {
    return { ok: false, reason: '비밀번호는 4자 이상 입력해주세요.' };
  }

  const existing = accounts[nickname];
  if (!existing) {
    const hash = bcrypt.hashSync(password, 10);
    accounts[nickname] = { hash, score: 0, createdAt: Date.now() };
    saveAccounts(accounts);
    return { ok: true, isNew: true };
  }

  const matches = bcrypt.compareSync(password, existing.hash);
  if (!matches) {
    return { ok: false, reason: '이미 사용 중인 닉네임이고 비밀번호가 일치하지 않습니다.' };
  }
  return { ok: true, isNew: false };
}

function getScore(nickname) {
  return accounts[nickname] ? accounts[nickname].score || 0 : 0;
}

function setScore(nickname, score) {
  if (!accounts[nickname]) return;
  accounts[nickname].score = score;
  saveAccounts(accounts);
}

module.exports = { loginOrRegister, getScore, setScore };
