import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';

type GameId = 'tetris' | 'snake' | '2048' | 'pacman';

const GAME_TABS: Array<{ id: GameId; label: string; hint: string }> = [
  { id: 'tetris', label: '俄罗斯方块', hint: '← → 移动 · ↑ 旋转 · ↓ 加速 · 空格硬降 · P 暂停' },
  { id: 'snake', label: '贪吃蛇', hint: '方向键 / WASD 控制方向 · P 暂停' },
  { id: '2048', label: '2048', hint: '方向键 / WASD 合并数字，目标是拼出 2048' },
  { id: 'pacman', label: '吃豆人', hint: '方向键 / WASD 移动，吃掉所有豆子，避开幽灵' }
];

const BEST_KEY_PREFIX = 'toolbox-game-best-';

function readBest(id: GameId): number {
  try {
    return Math.max(0, Number(localStorage.getItem(BEST_KEY_PREFIX + id)) || 0);
  } catch {
    return 0;
  }
}

function useBestScore(id: GameId, score: number): number {
  const [best, setBest] = useState(() => readBest(id));
  useEffect(() => {
    if (score > best) {
      setBest(score);
      try {
        localStorage.setItem(BEST_KEY_PREFIX + id, String(score));
      } catch {
        // 存不下不影响游戏
      }
    }
  }, [id, score, best]);
  return best;
}

function useFocusOnMount() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

function DirectionPad({ onDirection, extra }: { onDirection: (x: number, y: number) => void; extra?: ReactNode }) {
  const button = (x: number, y: number, label: string, icon: ReactNode) => (
    <button
      type="button"
      className="game-pad-btn"
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault();
        onDirection(x, y);
      }}
    >
      {icon}
    </button>
  );
  return (
    <div className="game-pad">
      <div className="game-pad-row">{button(0, -1, '上', <ChevronUp size={18} />)}</div>
      <div className="game-pad-row">
        {button(-1, 0, '左', <ChevronLeft size={18} />)}
        {extra || <span className="game-pad-spacer" />}
        {button(1, 0, '右', <ChevronRight size={18} />)}
      </div>
      <div className="game-pad-row">{button(0, 1, '下', <ChevronDown size={18} />)}</div>
    </div>
  );
}

/* ============================== 俄罗斯方块 ============================== */

const TETRIS_COLS = 10;
const TETRIS_ROWS = 20;
const TETRIS_SHAPES: number[][][] = [
  [[1, 1, 1, 1]],
  [[1, 1], [1, 1]],
  [[0, 1, 0], [1, 1, 1]],
  [[1, 0, 0], [1, 1, 1]],
  [[0, 0, 1], [1, 1, 1]],
  [[0, 1, 1], [1, 1, 0]],
  [[1, 1, 0], [0, 1, 1]]
];
const TETRIS_COLORS = ['#38bdf8', '#facc15', '#c084fc', '#60a5fa', '#fb923c', '#4ade80', '#f87171'];

interface TetrisPiece { shape: number[][]; color: number; x: number; y: number }
interface TetrisState { board: number[][]; piece: TetrisPiece | null; score: number; lines: number; level: number; status: 'idle' | 'running' | 'paused' | 'over' }

function emptyTetrisBoard(): number[][] {
  return Array.from({ length: TETRIS_ROWS }, () => Array<number>(TETRIS_COLS).fill(0));
}

function rotateTetrisShape(shape: number[][]): number[][] {
  const height = shape.length;
  const width = shape[0].length;
  const next = Array.from({ length: width }, () => Array<number>(height).fill(0));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      next[x][height - 1 - y] = shape[y][x];
    }
  }
  return next;
}

function tetrisCollides(board: number[][], shape: number[][], px: number, py: number): boolean {
  for (let y = 0; y < shape.length; y += 1) {
    for (let x = 0; x < shape[y].length; x += 1) {
      if (!shape[y][x]) continue;
      const bx = px + x;
      const by = py + y;
      if (bx < 0 || bx >= TETRIS_COLS || by >= TETRIS_ROWS) return true;
      if (by >= 0 && board[by][bx]) return true;
    }
  }
  return false;
}

function spawnTetrisPiece(board: number[][]): TetrisPiece | null {
  const index = Math.floor(Math.random() * TETRIS_SHAPES.length);
  const shape = TETRIS_SHAPES[index].map((row) => row.slice());
  const x = Math.floor((TETRIS_COLS - shape[0].length) / 2);
  if (tetrisCollides(board, shape, x, 0)) return null;
  return { shape, color: index + 1, x, y: 0 };
}

function tetrisLock(state: TetrisState): TetrisState {
  const piece = state.piece;
  if (!piece) return state;
  const board = state.board.map((row) => row.slice());
  for (let y = 0; y < piece.shape.length; y += 1) {
    for (let x = 0; x < piece.shape[y].length; x += 1) {
      if (!piece.shape[y][x]) continue;
      const by = piece.y + y;
      const bx = piece.x + x;
      if (by >= 0 && by < TETRIS_ROWS && bx >= 0 && bx < TETRIS_COLS) board[by][bx] = piece.color;
    }
  }
  let cleared = 0;
  for (let y = TETRIS_ROWS - 1; y >= 0; y -= 1) {
    if (board[y].every((value) => value !== 0)) {
      board.splice(y, 1);
      board.unshift(Array<number>(TETRIS_COLS).fill(0));
      cleared += 1;
      y += 1;
    }
  }
  const lines = state.lines + cleared;
  const level = Math.floor(lines / 10) + 1;
  const score = state.score + [0, 100, 300, 500, 800][cleared] * level;
  const nextPiece = spawnTetrisPiece(board);
  return { ...state, board, piece: nextPiece, score, lines, level, status: nextPiece ? 'running' : 'over' };
}

function tetrisStep(state: TetrisState): TetrisState {
  if (state.status !== 'running' || !state.piece) return state;
  const piece = state.piece;
  if (!tetrisCollides(state.board, piece.shape, piece.x, piece.y + 1)) {
    return { ...state, piece: { ...piece, y: piece.y + 1 } };
  }
  return tetrisLock(state);
}

function TetrisGame() {
  const rootRef = useFocusOnMount();
  const [state, setState] = useState<TetrisState>({ board: emptyTetrisBoard(), piece: null, score: 0, lines: 0, level: 1, status: 'idle' });
  const best = useBestScore('tetris', state.score);

  const start = useCallback(() => {
    setState(() => {
      const board = emptyTetrisBoard();
      const piece = spawnTetrisPiece(board);
      return { board, piece, score: 0, lines: 0, level: 1, status: piece ? 'running' : 'over' };
    });
  }, []);

  const step = useCallback(() => setState((prev) => tetrisStep(prev)), []);
  const move = useCallback((dx: number) => {
    setState((prev) => {
      if (prev.status !== 'running' || !prev.piece) return prev;
      if (tetrisCollides(prev.board, prev.piece.shape, prev.piece.x + dx, prev.piece.y)) return prev;
      return { ...prev, piece: { ...prev.piece, x: prev.piece.x + dx } };
    });
  }, []);
  const rotate = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running' || !prev.piece) return prev;
      const shape = rotateTetrisShape(prev.piece.shape);
      for (const kick of [0, 1, -1, 2, -2]) {
        if (!tetrisCollides(prev.board, shape, prev.piece.x + kick, prev.piece.y)) {
          return { ...prev, piece: { ...prev.piece, shape, x: prev.piece.x + kick } };
        }
      }
      return prev;
    });
  }, []);
  const hardDrop = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running' || !prev.piece) return prev;
      let y = prev.piece.y;
      while (!tetrisCollides(prev.board, prev.piece.shape, prev.piece.x, y + 1)) y += 1;
      const dropped = tetrisLock({ ...prev, piece: { ...prev.piece, y } });
      return { ...dropped, score: dropped.score + Math.max(0, y - prev.piece.y) * 2 };
    });
  }, []);
  const togglePause = useCallback(() => {
    setState((prev) => (prev.status === 'running' ? { ...prev, status: 'paused' } : prev.status === 'paused' ? { ...prev, status: 'running' } : prev));
  }, []);

  useEffect(() => {
    if (state.status !== 'running') return;
    const speed = Math.max(90, 560 - (state.level - 1) * 45);
    const timer = window.setInterval(step, speed);
    return () => window.clearInterval(timer);
  }, [state.status, state.level, step]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const key = event.key;
    const handled = ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', ' ', 'p', 'P', 'Enter', 'x', 'X'].includes(key);
    if (!handled) return;
    event.preventDefault();
    if (key === 'p' || key === 'P') { togglePause(); return; }
    if (state.status === 'idle' || state.status === 'over') { if (key === 'Enter' || key === ' ') start(); return; }
    if (state.status !== 'running') return;
    if (key === 'ArrowLeft') move(-1);
    else if (key === 'ArrowRight') move(1);
    else if (key === 'ArrowDown') step();
    else if (key === 'ArrowUp' || key === 'x' || key === 'X') rotate();
    else if (key === ' ') hardDrop();
  };

  const display = useMemo(() => {
    const copy = state.board.map((row) => row.slice());
    const piece = state.piece;
    if (piece) {
      piece.shape.forEach((row, dy) => row.forEach((value, dx) => {
        if (!value) return;
        const y = piece.y + dy;
        const x = piece.x + dx;
        if (y >= 0 && y < TETRIS_ROWS && x >= 0 && x < TETRIS_COLS) copy[y][x] = piece.color;
      }));
    }
    return copy;
  }, [state.board, state.piece]);

  return (
    <div className="game-shell" ref={rootRef} tabIndex={0} onKeyDown={onKeyDown} onClick={() => rootRef.current?.focus({ preventScroll: true })}>
      <div className="game-hud">
        <span>得分 <strong>{state.score}</strong></span>
        <span>消行 <strong>{state.lines}</strong></span>
        <span>等级 <strong>{state.level}</strong></span>
        <span>最高 <strong>{best}</strong></span>
        <span className="game-hud-spacer" />
        <button type="button" className="game-btn" onClick={start}><RotateCcw size={13} /> 重新开始</button>
        <button type="button" className="game-btn" onClick={togglePause} disabled={state.status !== 'running' && state.status !== 'paused'}>
          {state.status === 'paused' ? <Play size={13} /> : <Pause size={13} />} {state.status === 'paused' ? '继续' : '暂停'}
        </button>
      </div>
      <div className="game-stage">
        <div className="game-tetris" style={{ gridTemplateColumns: 'repeat(' + TETRIS_COLS + ', 1fr)' }} aria-label="俄罗斯方块棋盘">
          {display.flatMap((row, y) => row.map((value, x) => (
            <span key={y + '-' + x} className={'game-cell' + (value ? ' is-filled' : '')} style={value ? { background: TETRIS_COLORS[value - 1] } : undefined} />
          )))}
        </div>
      </div>
      {state.status === 'idle' ? <p className="game-overlay-text">按「开始」或 Enter 开始游戏</p> : null}
      {state.status === 'paused' ? <p className="game-overlay-text">已暂停，按 P 继续</p> : null}
      {state.status === 'over' ? <p className="game-overlay-text is-over">游戏结束 · 得分 {state.score}</p> : null}
      <div className="game-touch">
        <button type="button" className="game-pad-btn" aria-label="左移" onClick={() => move(-1)}><ChevronLeft size={18} /></button>
        <button type="button" className="game-pad-btn" aria-label="旋转" onClick={rotate}><RotateCw size={18} /></button>
        <button type="button" className="game-pad-btn" aria-label="下移" onClick={step}><ChevronDown size={18} /></button>
        <button type="button" className="game-pad-btn" aria-label="右移" onClick={() => move(1)}><ChevronRight size={18} /></button>
        <button type="button" className="game-pad-btn" aria-label="硬降" onClick={hardDrop}>⤓</button>
      </div>
      {state.status === 'idle' ? <button type="button" className="game-btn primary game-start-btn" onClick={start}><Play size={14} /> 开始游戏</button> : null}
    </div>
  );
}

/* ============================== 贪吃蛇 ============================== */

const SNAKE_SIZE = 16;
interface SnakePoint { x: number; y: number }
interface SnakeState { snake: SnakePoint[]; dir: SnakePoint; food: SnakePoint; score: number; status: 'idle' | 'running' | 'paused' | 'over' }

function randomSnakeFood(snake: SnakePoint[]): SnakePoint {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const point = { x: Math.floor(Math.random() * SNAKE_SIZE), y: Math.floor(Math.random() * SNAKE_SIZE) };
    if (!snake.some((item) => item.x === point.x && item.y === point.y)) return point;
  }
  return { x: 0, y: 0 };
}

function initialSnake(): SnakeState {
  const snake = [{ x: 8, y: 8 }, { x: 7, y: 8 }, { x: 6, y: 8 }];
  return { snake, dir: { x: 1, y: 0 }, food: randomSnakeFood(snake), score: 0, status: 'running' };
}

function snakeStep(prev: SnakeState): SnakeState {
  if (prev.status !== 'running') return prev;
  const head = prev.snake[0];
  const next = { x: head.x + prev.dir.x, y: head.y + prev.dir.y };
  if (next.x < 0 || next.y < 0 || next.x >= SNAKE_SIZE || next.y >= SNAKE_SIZE) return { ...prev, status: 'over' };
  const eating = next.x === prev.food.x && next.y === prev.food.y;
  const body = eating ? prev.snake : prev.snake.slice(0, -1);
  if (body.some((item) => item.x === next.x && item.y === next.y)) return { ...prev, status: 'over' };
  const snake = [next, ...prev.snake];
  if (!eating) snake.pop();
  return {
    ...prev,
    snake,
    score: prev.score + (eating ? 10 : 0),
    food: eating ? randomSnakeFood(snake) : prev.food
  };
}

function SnakeGame() {
  const rootRef = useFocusOnMount();
  const [state, setState] = useState<SnakeState>(() => ({ ...initialSnake(), status: 'idle' }));
  const best = useBestScore('snake', state.score);
  const start = useCallback(() => setState(initialSnake()), []);
  const togglePause = useCallback(() => {
    setState((prev) => (prev.status === 'running' ? { ...prev, status: 'paused' } : prev.status === 'paused' ? { ...prev, status: 'running' } : prev));
  }, []);
  const turn = useCallback((x: number, y: number) => {
    setState((prev) => {
      if (prev.status !== 'running') return prev;
      if (prev.dir.x === -x && prev.dir.y === -y) return prev;
      if (prev.dir.x === x && prev.dir.y === y) return prev;
      return { ...prev, dir: { x, y } };
    });
  }, []);

  useEffect(() => {
    if (state.status !== 'running') return;
    const speed = Math.max(75, 155 - Math.floor(state.score / 50) * 8);
    const timer = window.setInterval(() => setState((prev) => snakeStep(prev)), speed);
    return () => window.clearInterval(timer);
  }, [state.status, state.score]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const key = event.key.toLowerCase();
    if (key === 'p') { event.preventDefault(); togglePause(); return; }
    if (state.status === 'idle' || state.status === 'over') {
      if (key === 'enter' || key === ' ') { event.preventDefault(); start(); }
      return;
    }
    const map: Record<string, [number, number]> = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] };
    const dir = map[key];
    if (!dir) return;
    event.preventDefault();
    turn(dir[0], dir[1]);
  };

  const headIndex = 0;
  return (
    <div className="game-shell" ref={rootRef} tabIndex={0} onKeyDown={onKeyDown} onClick={() => rootRef.current?.focus({ preventScroll: true })}>
      <div className="game-hud">
        <span>得分 <strong>{state.score}</strong></span>
        <span>长度 <strong>{state.snake.length}</strong></span>
        <span>最高 <strong>{best}</strong></span>
        <span className="game-hud-spacer" />
        <button type="button" className="game-btn" onClick={start}><RotateCcw size={13} /> 重新开始</button>
        <button type="button" className="game-btn" onClick={togglePause} disabled={state.status !== 'running' && state.status !== 'paused'}>
          {state.status === 'paused' ? <Play size={13} /> : <Pause size={13} />} {state.status === 'paused' ? '继续' : '暂停'}
        </button>
      </div>
      <div className="game-stage">
        <div className="game-snake" style={{ gridTemplateColumns: 'repeat(' + SNAKE_SIZE + ', 1fr)' }} aria-label="贪吃蛇棋盘">
          {Array.from({ length: SNAKE_SIZE * SNAKE_SIZE }, (_, index) => {
            const x = index % SNAKE_SIZE;
            const y = Math.floor(index / SNAKE_SIZE);
            const snakeIndex = state.snake.findIndex((item) => item.x === x && item.y === y);
            const isFood = state.food.x === x && state.food.y === y;
            const className = 'game-cell' + (snakeIndex === headIndex ? ' is-head' : snakeIndex >= 0 ? ' is-body' : isFood ? ' is-food' : '');
            return <span key={index} className={className} data-snake={snakeIndex >= 0 ? '1' : undefined} />;
          })}
        </div>
      </div>
      {state.status === 'idle' ? <p className="game-overlay-text">按「开始」或 Enter 开始游戏</p> : null}
      {state.status === 'paused' ? <p className="game-overlay-text">已暂停，按 P 继续</p> : null}
      {state.status === 'over' ? <p className="game-overlay-text is-over">游戏结束 · 得分 {state.score}</p> : null}
      <div className="game-play-row">
        <DirectionPad onDirection={turn} />
        {state.status === 'idle' || state.status === 'over' ? <button type="button" className="game-btn primary game-start-btn" onClick={start}><Play size={14} /> 开始游戏</button> : null}
      </div>
    </div>
  );
}

/* ============================== 2048 ============================== */

interface Game2048State { board: number[]; score: number; status: 'running' | 'over' }

function spawn2048Tile(board: number[]): number[] | null {
  const empty: number[] = [];
  board.forEach((value, index) => { if (!value) empty.push(index); });
  if (!empty.length) return null;
  const copy = board.slice();
  copy[empty[Math.floor(Math.random() * empty.length)]] = Math.random() < 0.9 ? 2 : 4;
  return copy;
}

function initial2048(): Game2048State {
  let board = Array<number>(16).fill(0);
  board = spawn2048Tile(board) || board;
  board = spawn2048Tile(board) || board;
  return { board, score: 0, status: 'running' };
}

function canMove2048(board: number[]): boolean {
  for (let i = 0; i < 16; i += 1) {
    if (!board[i]) return true;
    if (i % 4 !== 3 && board[i] === board[i + 1]) return true;
    if (i < 12 && board[i] === board[i + 4]) return true;
  }
  return false;
}

function move2048(board: number[], dir: number): { board: number[]; gained: number; moved: boolean } {
  const next = board.slice();
  let gained = 0;
  let moved = false;
  for (let i = 0; i < 4; i += 1) {
    const indices = [0, 1, 2, 3].map((k) => {
      if (dir === 0) return i * 4 + k;
      if (dir === 1) return i * 4 + (3 - k);
      if (dir === 2) return k * 4 + i;
      return (3 - k) * 4 + i;
    });
    const values = indices.map((index) => next[index]).filter((value) => value !== 0);
    const out: number[] = [];
    for (let j = 0; j < values.length; j += 1) {
      if (values[j] === values[j + 1]) {
        out.push(values[j] * 2);
        gained += values[j] * 2;
        j += 1;
      } else {
        out.push(values[j]);
      }
    }
    while (out.length < 4) out.push(0);
    indices.forEach((index, k) => {
      if (next[index] !== out[k]) moved = true;
      next[index] = out[k];
    });
  }
  return { board: next, gained, moved };
}

function Game2048() {
  const rootRef = useFocusOnMount();
  const [state, setState] = useState<Game2048State>(initial2048);
  const best = useBestScore('2048', state.score);
  const start = useCallback(() => setState(initial2048()), []);
  const move = useCallback((dir: number) => {
    setState((prev) => {
      if (prev.status !== 'running') return prev;
      const result = move2048(prev.board, dir);
      if (!result.moved) return prev;
      const spawned = spawn2048Tile(result.board);
      const board = spawned || result.board;
      return { board, score: prev.score + result.gained, status: canMove2048(board) ? 'running' : 'over' };
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!rootRef.current?.contains(document.activeElement)) return;
      const map: Record<string, number> = { ArrowLeft: 0, ArrowRight: 1, ArrowUp: 2, ArrowDown: 3, a: 0, d: 1, w: 2, s: 3 };
      const dir = map[event.key] ?? map[event.key.toLowerCase()];
      if (dir === undefined) return;
      event.preventDefault();
      move(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, rootRef]);

  const won = state.board.some((value) => value >= 2048);
  return (
    <div className="game-shell" ref={rootRef} tabIndex={0} onClick={() => rootRef.current?.focus({ preventScroll: true })}>
      <div className="game-hud">
        <span>得分 <strong>{state.score}</strong></span>
        <span>最高 <strong>{best}</strong></span>
        {won ? <span className="game-badge">已达成 2048</span> : null}
        <span className="game-hud-spacer" />
        <button type="button" className="game-btn" onClick={start}><RotateCcw size={13} /> 重新开始</button>
      </div>
      <div className="game-stage">
        <div className="game-2048" aria-label="2048 棋盘">
          {state.board.map((value, index) => (
            <span key={index} className={'game-2048-cell' + (value ? ' v' + Math.min(2048, value) : '') + (value > 2048 ? ' is-super' : '')}>{value || ''}</span>
          ))}
        </div>
      </div>
      {state.status === 'over' ? <p className="game-overlay-text is-over">没有可合并的数字了 · 得分 {state.score}</p> : null}
      <div className="game-play-row">
        <DirectionPad onDirection={(x, y) => move(y < 0 ? 2 : y > 0 ? 3 : x < 0 ? 0 : 1)} />
        {state.status === 'over' ? <button type="button" className="game-btn primary game-start-btn" onClick={start}><Play size={14} /> 再来一局</button> : null}
      </div>
    </div>
  );
}

/* ============================== 吃豆人 ============================== */

const PAC_MAZE = [
  '###############',
  '#o....#.......#',
  '#.##.#.###.#.##',
  '#.............#',
  '#.##.##.##.##.#',
  '#....#...#....#',
  '###.#.###.#.###',
  '....#.....#....',
  '###.#.###.#.###',
  '#....#...#....#',
  '#.##.##.##.##.#',
  '#o............#',
  '###############'
];
const PAC_DIRS = [{ x: 0, y: -1 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }];
const PAC_PLAYER_START = { x: 7, y: 9 };
const PAC_GHOST_STARTS = [
  { x: 1, y: 1, color: '#ef4444' },
  { x: 13, y: 1, color: '#f59e0b' },
  { x: 7, y: 3, color: '#22d3ee' },
  { x: 7, y: 7, color: '#f472b6' }
];
interface PacGhost { x: number; y: number; dir: { x: number; y: number }; color: string; home: { x: number; y: number } }
interface PacState { cells: string[][]; player: { x: number; y: number }; dir: { x: number; y: number }; nextDir: { x: number; y: number }; ghosts: PacGhost[]; score: number; lives: number; fright: number; status: 'idle' | 'running' | 'paused' | 'over' | 'won' }

function pacGhosts(): PacGhost[] {
  return PAC_GHOST_STARTS.map((item) => ({ x: item.x, y: item.y, dir: { x: 0, y: -1 }, color: item.color, home: { x: item.x, y: item.y } }));
}

function initialPac(): PacState {
  return {
    cells: PAC_MAZE.map((row) => row.split('')),
    player: { ...PAC_PLAYER_START },
    dir: { x: 0, y: 0 },
    nextDir: { x: 0, y: 0 },
    ghosts: pacGhosts(),
    score: 0,
    lives: 3,
    fright: 0,
    status: 'running'
  };
}

function isPacWall(cells: string[][], x: number, y: number): boolean {
  if (y < 0 || y >= cells.length) return true;
  const row = cells[y];
  if (!row || x < 0 || x >= row.length) return true;
  return row[x] === '#';
}

function pacStep(prev: PacState): PacState {
  if (prev.status !== 'running') return prev;
  const cells = prev.cells.map((row) => row.slice());
  const width = cells[0].length;
  const wrapX = (x: number) => ((x % width) + width) % width;
  const tryMove = (from: { x: number; y: number }, dir: { x: number; y: number }) => {
    const nx = wrapX(from.x + dir.x);
    const ny = from.y + dir.y;
    return isPacWall(cells, nx, ny) ? null : { x: nx, y: ny };
  };
  let player = prev.player;
  let dir = prev.dir;
  let nextDir = prev.nextDir;
  let moved = false;
  if (nextDir.x || nextDir.y) {
    const attempt = tryMove(player, nextDir);
    if (attempt) {
      player = attempt;
      dir = nextDir;
      moved = true;
    }
  }
  if (!moved && (dir.x || dir.y)) {
    const attempt = tryMove(player, dir);
    if (attempt) player = attempt;
  }
  if (dir.x === nextDir.x && dir.y === nextDir.y) nextDir = dir;

  let score = prev.score;
  let fright = prev.fright;
  const eaten = cells[player.y][player.x];
  if (eaten === '.' || eaten === 'o') {
    cells[player.y][player.x] = ' ';
    score += eaten === 'o' ? 50 : 10;
    if (eaten === 'o') fright = 50;
  }
  fright = Math.max(0, fright - 1);
  const dotsLeft = cells.some((row) => row.some((value) => value === '.' || value === 'o'));
  if (!dotsLeft) return { ...prev, cells, player, dir, nextDir, score, fright, status: 'won' };

  let ghosts = prev.ghosts.map((ghost) => {
    const reverse = { x: -ghost.dir.x, y: -ghost.dir.y };
    let options = PAC_DIRS.filter((option) => {
      if (option.x === reverse.x && option.y === reverse.y) return false;
      return !isPacWall(cells, wrapX(ghost.x + option.x), ghost.y + option.y);
    });
    if (!options.length) {
      options = PAC_DIRS.filter((option) => !isPacWall(cells, wrapX(ghost.x + option.x), ghost.y + option.y));
    }
    let choice = options[Math.floor(Math.random() * options.length)] || ghost.dir;
    if (options.length > 1 && Math.random() < 0.72) {
      const scored = options.map((option) => {
        const distance = Math.abs(wrapX(ghost.x + option.x) - player.x) + Math.abs(ghost.y + option.y - player.y);
        return { option, distance };
      });
      scored.sort((a, b) => (fright > 0 ? b.distance - a.distance : a.distance - b.distance));
      choice = scored[0].option;
    }
    return { ...ghost, x: wrapX(ghost.x + choice.x), y: ghost.y + choice.y, dir: choice };
  });

  let lives = prev.lives;
  let status: PacState['status'] = prev.status;
  ghosts = ghosts.map((ghost) => {
    if (ghost.x !== player.x || ghost.y !== player.y) return ghost;
    if (fright > 0) {
      score += 200;
      return { ...ghost, x: ghost.home.x, y: ghost.home.y, dir: { x: 0, y: -1 } };
    }
    lives -= 1;
    return ghost;
  });
  if (lives !== prev.lives) {
    if (lives <= 0) {
      status = 'over';
    } else {
      player = { ...PAC_PLAYER_START };
      dir = { x: 0, y: 0 };
      nextDir = { x: 0, y: 0 };
      ghosts = pacGhosts();
      fright = 0;
    }
  }
  return { ...prev, cells, player, dir, nextDir, ghosts, score, lives, fright, status };
}

function PacmanGame() {
  const rootRef = useFocusOnMount();
  const [state, setState] = useState<PacState>(() => ({ ...initialPac(), status: 'idle' }));
  const best = useBestScore('pacman', state.score);
  const start = useCallback(() => setState(initialPac()), []);
  const togglePause = useCallback(() => {
    setState((prev) => (prev.status === 'running' ? { ...prev, status: 'paused' } : prev.status === 'paused' ? { ...prev, status: 'running' } : prev));
  }, []);
  const turn = useCallback((x: number, y: number) => {
    setState((prev) => (prev.status === 'running' || prev.status === 'idle' ? { ...prev, nextDir: { x, y } } : prev));
  }, []);

  useEffect(() => {
    if (state.status !== 'running') return;
    const timer = window.setInterval(() => setState((prev) => pacStep(prev)), 175);
    return () => window.clearInterval(timer);
  }, [state.status]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const key = event.key.toLowerCase();
    if (key === 'p') { event.preventDefault(); togglePause(); return; }
    if (state.status === 'idle' || state.status === 'over' || state.status === 'won') {
      if (key === 'enter' || key === ' ') { event.preventDefault(); start(); }
      return;
    }
    const map: Record<string, [number, number]> = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] };
    const dir = map[key];
    if (!dir) return;
    event.preventDefault();
    turn(dir[0], dir[1]);
  };

  return (
    <div className="game-shell" ref={rootRef} tabIndex={0} onKeyDown={onKeyDown} onClick={() => rootRef.current?.focus({ preventScroll: true })}>
      <div className="game-hud">
        <span>得分 <strong>{state.score}</strong></span>
        <span>生命 <strong>{'●'.repeat(Math.max(0, state.lives))}</strong></span>
        <span>最高 <strong>{best}</strong></span>
        {state.fright > 0 ? <span className="game-badge">幽灵可吃</span> : null}
        <span className="game-hud-spacer" />
        <button type="button" className="game-btn" onClick={start}><RotateCcw size={13} /> 重新开始</button>
        <button type="button" className="game-btn" onClick={togglePause} disabled={state.status !== 'running' && state.status !== 'paused'}>
          {state.status === 'paused' ? <Play size={13} /> : <Pause size={13} />} {state.status === 'paused' ? '继续' : '暂停'}
        </button>
      </div>
      <div className="game-stage">
        <div className="game-pacman" style={{ gridTemplateColumns: 'repeat(' + PAC_MAZE[0].length + ', 1fr)' }} aria-label="吃豆人棋盘">
          {state.cells.flatMap((row, y) => row.map((value, x) => {
            const ghost = state.ghosts.find((item) => item.x === x && item.y === y);
            const isPlayer = state.player.x === x && state.player.y === y;
            return (
              <span key={y + '-' + x} className={'game-pac-cell' + (value === '#' ? ' is-wall' : '')}>
                {value === '.' ? <i className="game-pac-dot" /> : null}
                {value === 'o' ? <i className="game-pac-pellet" /> : null}
                {isPlayer ? <b className="game-pac-player" /> : null}
                {ghost ? <b className={'game-pac-ghost' + (state.fright > 0 ? ' is-fright' : '')} style={{ background: state.fright > 0 ? undefined : ghost.color }} /> : null}
              </span>
            );
          }))}
        </div>
      </div>
      {state.status === 'idle' ? <p className="game-overlay-text">按「开始」或 Enter 开始游戏</p> : null}
      {state.status === 'paused' ? <p className="game-overlay-text">已暂停，按 P 继续</p> : null}
      {state.status === 'over' ? <p className="game-overlay-text is-over">游戏结束 · 得分 {state.score}</p> : null}
      {state.status === 'won' ? <p className="game-overlay-text">通关！所有豆子都吃完了 · 得分 {state.score}</p> : null}
      <div className="game-play-row">
        <DirectionPad onDirection={turn} />
        {state.status === 'idle' || state.status === 'over' || state.status === 'won' ? <button type="button" className="game-btn primary game-start-btn" onClick={start}><Play size={14} /> 开始游戏</button> : null}
      </div>
    </div>
  );
}

export function GamesTool() {
  const [game, setGame] = useState<GameId>(() => {
    try {
      const saved = localStorage.getItem('toolbox-game');
      return GAME_TABS.some((item) => item.id === saved) ? (saved as GameId) : 'tetris';
    } catch {
      return 'tetris';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('toolbox-game', game);
    } catch {
      // 忽略本地存储限制
    }
  }, [game]);
  const current = GAME_TABS.find((item) => item.id === game) || GAME_TABS[0];
  return (
    <div className="game-tool">
      <div className="game-tabs" role="tablist" aria-label="选择小游戏">
        {GAME_TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={game === item.id} className={game === item.id ? 'is-active' : ''} onClick={() => setGame(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <p className="toolbox-hint">{current.hint}</p>
      {game === 'tetris' ? <TetrisGame key="tetris" /> : null}
      {game === 'snake' ? <SnakeGame key="snake" /> : null}
      {game === '2048' ? <Game2048 key="2048" /> : null}
      {game === 'pacman' ? <PacmanGame key="pacman" /> : null}
    </div>
  );
}
