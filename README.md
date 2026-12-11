# 큐플레이 웹 (qplay_web)

실시간 트리비아 웹게임. 회원가입 없이 닉네임+비밀번호로 바로 참여, 모두 같은 문제를 동시에 풀고 실시간 랭킹을 확인합니다.

## 실행 방법

```
npm install
npm start
```

브라우저에서 `http://localhost:3000` 접속 (같은 와이파이의 다른 기기에서는 `http://<내PC의 IP>:3000`).

## 동작 방식

- 15초 동안 문제 제공 → 5초 정답 공개 → 자동으로 다음 문제 (`server.js`의 `QUESTION_TIME_MS`, `REVEAL_TIME_MS`로 조절)
- 점수: 정답 시 기본 100점 + 빨리 맞출수록 최대 50점 추가 보너스
- 닉네임/비밀번호는 `data/accounts.json`에 저장 (비밀번호는 bcrypt로 해시). 같은 닉네임 재접속 시 점수 유지
- 문제는 `questions.json`에서 섞어서 출제. `.env`에 `ANTHROPIC_API_KEY`를 설정하면 문제 풀이 줄어들 때 Claude API로 새 문제를 자동 생성해 보충함 (설정 안 하면 기존 문제를 계속 재활용)

## 외부 배포

지금은 로컬 전용입니다. 나중에 Render/Railway 등에 올리고 싶으면 알려주세요.
