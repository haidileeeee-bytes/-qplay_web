const fs = require('fs');
const path = require('path');

const SEED_FILE = path.join(__dirname, '..', 'questions.json');
const LOW_WATERMARK = 6; // 이 개수 이하로 남으면 보충 시도
const RECENT_WINDOW = 15; // 최근 이만큼의 문제는 다시 내지 않음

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
    this.pool = shuffle(this.allKnown);
    this.recentTexts = [];
    this.generating = false;
    this.apiKey = process.env.ANTHROPIC_API_KEY || '';
  }

  _remember(q) {
    this.recentTexts.push(q.q);
    if (this.recentTexts.length > RECENT_WINDOW) this.recentTexts.shift();
  }

  async next() {
    if (this.pool.length <= LOW_WATERMARK) {
      this._refill(); // 비동기로, 기다리지 않음 (끊김 방지)
    }
    if (this.pool.length === 0) {
      // 생성이 아직 끝나지 않았다면 알고 있는 문제 중 최근에 안 나온 걸 재사용
      this.pool = shuffle(
        this.allKnown.filter((q) => !this.recentTexts.includes(q.q))
      );
      if (this.pool.length === 0) this.pool = shuffle(this.allKnown);
    }
    const q = this.pool.shift();
    this._remember(q);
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
        this.pool = this.pool.concat(shuffle(fresh));
      }
    } catch (err) {
      console.error('문제 자동 생성 실패, 기존 문제로 계속 진행:', err.message);
    } finally {
      this.generating = false;
    }
  }

  async _generateViaClaude(count) {
    const avoid = this.recentTexts.slice(-RECENT_WINDOW);
    const prompt = `한국어로 꽤 어려운 트리비아 퀴즈 문제 ${count}개를 만들어줘.
다음 조건을 지켜줘:
- 난이도는 중간~어려움 위주 (초등 상식 수준 문제는 금지). 퀴즈쇼나 지식 대회에 나올 법한 수준으로, 구체적인 숫자/연도/이름을 묻는 깊이 있는 문제를 섞어줘
- 다양한 카테고리(과학/역사/지리/문학/스포츠/경제/시사/우주/수학)를 섞어줘
- 아래에 이미 나온 문제와 겹치지 않게 해줘: ${JSON.stringify(avoid)}
- 반드시 아래 JSON 배열 형식으로만, 다른 텍스트 없이 출력해줘:
[{"q": "문제 내용", "choices": ["보기1","보기2","보기3","보기4"], "answer": 0, "category": "카테고리"}]
answer는 choices 배열의 정답 인덱스(0~3)야.`;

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
        q.choices.length === 4 &&
        typeof q.answer === 'number'
    );
  }
}

module.exports = QuestionGenerator;
