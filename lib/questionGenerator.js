const fs = require('fs');
const path = require('path');

const SEED_FILE = path.join(__dirname, '..', 'questions.json');
const LOW_WATERMARK = 6; // 이 개수 이하로 남으면 보충 시도
const RECENT_WINDOW = 15; // 최근 이만큼의 문제는 다시 내지 않음
const REUSE_CHANCE = 0.15; // 새 문제가 남아있어도 이 확률로 지난 문제를 재활용

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class QuestionGenerator {
  constructor() {
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    this.allKnown = seed.map((q, i) => ({ ...q, id: `seed-${i}` }));
    this.freshQueue = shuffle(this.allKnown); // 한 번도 안 나온 문제
    this.usedPool = []; // 이미 나온 문제 - 낮은 확률로만 재활용
    this.recentTexts = [];
    this.generating = false;
    this.apiKey = process.env.ANTHROPIC_API_KEY || '';
  }

  _remember(q) {
    this.recentTexts.push(q.q);
    if (this.recentTexts.length > RECENT_WINDOW) this.recentTexts.shift();
  }

  async next() {
    if (this.freshQueue.length <= LOW_WATERMARK) {
      this._refill(); // 비동기로, 기다리지 않음 (끊김 방지)
    }

    const reusableIdx = this.usedPool.findIndex((q) => !this.recentTexts.includes(q.q));
    let q;

    if (this.freshQueue.length > 0 && (reusableIdx === -1 || Math.random() > REUSE_CHANCE)) {
      q = this.freshQueue.shift();
    } else if (reusableIdx !== -1) {
      q = this.usedPool.splice(reusableIdx, 1)[0];
    } else if (this.freshQueue.length > 0) {
      q = this.freshQueue.shift();
    } else {
      // 새 문제도 없고 재활용할 것도 전부 최근에 나온 극단적인 경우: 그냥 하나 재사용
      q = this.usedPool.shift() || this.allKnown[0];
    }

    this._remember(q);
    this.usedPool.push(q); // 재활용 풀 맨 뒤로 보내 다음엔 또 낮은 확률로만 뽑히게 함
    return q;
  }

  async _refill() {
    if (this.generating || !this.apiKey) return;
    this.generating = true;
    try {
      const fresh = await this._generateViaClaude(10);
      if (fresh && fresh.length) {
        fresh.forEach((q, i) => {
          q.id = `gen-${Date.now()}-${i}`;
          this.allKnown.push(q);
        });
        this.freshQueue = this.freshQueue.concat(shuffle(fresh));
      }
    } catch (err) {
      console.error('문제 자동 생성 실패, 기존 문제로 계속 진행:', err.message);
    } finally {
      this.generating = false;
    }
  }

  async _generateViaClaude(count) {
    const avoid = this.recentTexts.slice(-RECENT_WINDOW);
    const prompt = `한국어로 트리비아 퀴즈 문제 ${count}개를 만들어줘. 절반 정도는 아래 "스토리형" 스타일로, 나머지 절반은 "단문형" 스타일로 만들어줘.

[스토리형] (3~5문장 분량의 흥미로운 배경 설명 + 마지막에 질문, 보기는 3개)
예시:
"우리가 고기나 튀김을 찍어 먹는 '토마토 케첩(Ketchup)'은 17세기 말 영국 선원들이 아시아에서 들여온 발효 소스에서 유래했어. 그런데 초창기 유럽에서 만들던 '케첩'에는 정작 토마토가 전혀 들어가지 않았고, 대신 '이 재료'를 주원료로 발효시켜 만들었어. 토마토 케첩의 원조 재료는 무엇이었을까?"
choices: ["생선 내장과 소금물 (어장·피시소스)", "잘 익은 자두와 사과 식초", "삶은 강낭콩과 호두"]

[단문형] (한두 문장의 구체적인 질문, 보기는 4개, 퀴즈쇼 수준의 중간~어려움 난이도)

공통 조건:
- 초등 상식 수준의 뻔한 문제는 금지. 잘 알려지지 않았지만 검증 가능한 사실(음식/기업/지리/역사의 기원 이야기 등)을 다뤄줘
- 다양한 카테고리(과학/역사/지리/문학/스포츠/경제/시사/우주/수학/음식/기업사)를 섞어줘
- 아래에 이미 나온 문제와 겹치지 않게 해줘: ${JSON.stringify(avoid)}
- 반드시 아래 JSON 배열 형식으로만, 다른 텍스트 없이 출력해줘. choices는 스토리형이면 3개, 단문형이면 4개:
[{"q": "문제 내용", "choices": ["보기1","보기2","보기3"], "answer": 0, "category": "카테고리"}]
answer는 choices 배열 안에서 정답의 인덱스(0부터 시작)야.`;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 2000,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!res.ok) {
      throw new Error(`Claude API 응답 오류: ${res.status}`);
    }
    const data = await res.json();
    const text = data.content?.[0]?.text || '[]';
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text);
    return parsed.filter(
      (q) =>
        q &&
        typeof q.q === 'string' &&
        Array.isArray(q.choices) &&
        q.choices.length >= 3 &&
        q.choices.length <= 4 &&
        typeof q.answer === 'number' &&
        q.answer >= 0 &&
        q.answer < q.choices.length
    );
  }
}

module.exports = QuestionGenerator;
