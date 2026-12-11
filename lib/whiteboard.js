const MAX_HISTORY = 4000; // 메모리 보호용 상한

class WhiteboardManager {
  constructor() {
    this.history = [];
  }

  addSegment(seg) {
    this.history.push(seg);
    if (this.history.length > MAX_HISTORY) {
      this.history.splice(0, this.history.length - MAX_HISTORY);
    }
  }

  getHistory() {
    return this.history;
  }

  clear() {
    this.history = [];
  }
}

module.exports = WhiteboardManager;
