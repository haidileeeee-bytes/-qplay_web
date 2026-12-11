const SIZE = 15;
const WIN_COUNT = 5;
const DIRECTIONS = [[1, 0], [0, 1], [1, 1], [1, -1]];

function createBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
}

function checkWin(board, x, y, color) {
  for (const [dx, dy] of DIRECTIONS) {
    let count = 1;
    for (let s = 1; s < WIN_COUNT; s++) {
      const nx = x + dx * s;
      const ny = y + dy * s;
      if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE || board[ny][nx] !== color) break;
      count++;
    }
    for (let s = 1; s < WIN_COUNT; s++) {
      const nx = x - dx * s;
      const ny = y - dy * s;
      if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE || board[ny][nx] !== color) break;
      count++;
    }
    if (count >= WIN_COUNT) return true;
  }
  return false;
}

class GomokuManager {
  constructor() {
    this.queue = []; // 대기중인 socket 목록
    this.games = new Map(); // gameId -> game
    this.socketGame = new Map(); // socket.id -> gameId
  }

  joinQueue(socket) {
    if (this.socketGame.has(socket.id)) return;
    if (this.queue.includes(socket)) return;
    this.queue.push(socket);
    if (this.queue.length >= 2) {
      const a = this.queue.shift();
      const b = this.queue.shift();
      this._startGame(a, b);
    } else {
      socket.emit('gomoku:queued');
    }
  }

  leaveQueue(socket) {
    this.queue = this.queue.filter((s) => s !== socket);
  }

  _startGame(a, b) {
    const gameId = `g-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const game = {
      board: createBoard(),
      turn: 'black',
      players: { black: a, white: b },
      nicknames: { black: a.data.nickname, white: b.data.nickname },
    };
    this.games.set(gameId, game);
    this.socketGame.set(a.id, gameId);
    this.socketGame.set(b.id, gameId);

    a.emit('gomoku:start', { gameId, color: 'black', opponent: game.nicknames.white, board: game.board, turn: 'black' });
    b.emit('gomoku:start', { gameId, color: 'white', opponent: game.nicknames.black, board: game.board, turn: 'black' });
  }

  move(socket, { gameId, x, y } = {}) {
    const game = this.games.get(gameId);
    if (!game) return;
    const myColor = game.players.black === socket ? 'black' : game.players.white === socket ? 'white' : null;
    if (!myColor || game.turn !== myColor) return;
    if (typeof x !== 'number' || typeof y !== 'number' || x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    if (game.board[y][x]) return;

    game.board[y][x] = myColor;
    const won = checkWin(game.board, x, y, myColor);
    const isDraw = !won && game.board.every((row) => row.every((c) => c));

    if (won || isDraw) {
      this._emitBoth(game, 'gomoku:update', { board: game.board, turn: null, lastMove: { x, y, color: myColor } });
      this._emitBoth(game, 'gomoku:end', {
        winner: won ? myColor : null,
        winnerNickname: won ? game.nicknames[myColor] : null,
      });
      this._cleanup(gameId, game);
    } else {
      game.turn = myColor === 'black' ? 'white' : 'black';
      this._emitBoth(game, 'gomoku:update', { board: game.board, turn: game.turn, lastMove: { x, y, color: myColor } });
    }
  }

  _emitBoth(game, event, payload) {
    game.players.black.emit(event, payload);
    game.players.white.emit(event, payload);
  }

  _cleanup(gameId, game) {
    this.games.delete(gameId);
    this.socketGame.delete(game.players.black.id);
    this.socketGame.delete(game.players.white.id);
  }

  disconnect(socket) {
    this.leaveQueue(socket);
    const gameId = this.socketGame.get(socket.id);
    if (!gameId) return;
    const game = this.games.get(gameId);
    if (!game) return;
    const opponent = game.players.black === socket ? game.players.white : game.players.black;
    opponent.emit('gomoku:opponent-left');
    this._cleanup(gameId, game);
  }
}

module.exports = GomokuManager;
