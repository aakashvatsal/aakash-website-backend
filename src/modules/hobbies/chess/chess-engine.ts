import { Chess, type Move } from 'chess.js';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import type {
  ChessAnalysis,
  CriticalPosition,
  ChessLineStep,
} from './chess.schemas';

const localRequire = createRequire(__filename);
type StockfishPackage = { findEngine: (variant: string) => string };
const MAX_MS = 75_000;
const SEARCH_MS = 130;
const MAX_OWNER_MOVES = 80;
const MATE_SCORE = 10_000;

type ReviewResult =
  | { status: 'success'; analysis: ChessAnalysis }
  | { status: 'invalid_game'; reason: string };

type Evaluation = { score: number; move: string; pv?: string[] };
type Engine = {
  start(): Promise<void>;
  evaluate(fen: string, forceMove?: string): Promise<Evaluation>;
  close(): void;
};

function enginePath() {
  const stockfish = localRequire('stockfish') as StockfishPackage;
  if (typeof stockfish.findEngine !== 'function') {
    throw new Error('Unsupported stockfish package; install stockfish@19.0.2.');
  }
  // The package ships both JS and WASM. Use the small single-threaded engine
  // instead of loading the much larger full versions into the API process.
  const path = stockfish.findEngine('lite-single');
  if (typeof path !== 'string' || !existsSync(path)) {
    throw new Error(
      'Stockfish WASM engine assets are missing; reinstall stockfish@19.0.2.',
    );
  }
  return path;
}

export function nodeChessEngineAvailable() {
  if (process.env.CHESS_ANALYSIS_ENABLED === 'false') return false;
  try {
    enginePath();
    return true;
  } catch {
    return false;
  }
}

function uciMove(move: Pick<Move, 'from' | 'to' | 'promotion'>) {
  return move.from + move.to + (move.promotion || '');
}

/** UCI scores are from the side to move; both candidate searches use the same FEN. */
export function parseUciScore(line: string): number | undefined {
  if (!line.startsWith('info ') || /\b(lowerbound|upperbound)\b/.test(line))
    return undefined;
  const match = /\bscore (cp|mate) (-?\d+)\b/.exec(line);
  if (!match) return undefined;
  const value = Number(match[2]);
  if (!Number.isSafeInteger(value)) return undefined;
  return match[1] === 'cp'
    ? value
    : Math.sign(value || -1) * (MATE_SCORE - Math.min(Math.abs(value), 1000));
}

class StockfishUci implements Engine {
  private child: ChildProcessWithoutNullStreams;
  private lines: ReturnType<typeof createInterface>;
  private waiting?: {
    receive: (line: string) => void;
    reject: (error: Error) => void;
  };
  private closed = false;
  private fault?: Error;
  private readonly deadline = Date.now() + MAX_MS;

  constructor(path: string) {
    this.child = spawn(process.execPath, [path], {
      shell: false,
      stdio: 'pipe',
    });
    this.lines = createInterface({ input: this.child.stdout });
    this.lines.on('line', (line) => this.waiting?.receive(line.trim()));
    // Consume stderr to prevent blocking. Expose a fixed, actionable error rather
    // than raw engine output or local machine paths.
    this.child.stderr.resume();
    this.child.on('error', () =>
      this.fail(
        new Error(
          'Unable to launch the npm Stockfish engine. Reinstall the backend dependencies.',
        ),
      ),
    );
    this.child.stdin.on('error', () =>
      this.fail(new Error('Stockfish stopped accepting commands.')),
    );
    this.child.on('exit', () => {
      if (!this.closed)
        this.fail(new Error('Stockfish exited before completing the review.'));
    });
  }

  private fail(error: Error) {
    this.fault = error;
    this.waiting?.reject(error);
  }

  private exchange<T>(
    commands: string[],
    consume: (line: string) => T | undefined,
    timeout: number,
  ): Promise<T> {
    if (this.closed || this.fault)
      return Promise.reject(this.fault || new Error('Stockfish is closed.'));
    if (this.waiting)
      return Promise.reject(
        new Error('Stockfish already has a pending command.'),
      );
    const remaining = Math.min(timeout, this.deadline - Date.now());
    if (remaining <= 0)
      return Promise.reject(
        new Error('Chess review exceeded the 75-second limit.'),
      );
    return new Promise<T>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.waiting = undefined;
      };
      const rejectCommand = (error: Error) => {
        cleanup();
        reject(error);
      };
      const timer = setTimeout(() => {
        rejectCommand(
          new Error('Stockfish did not respond within its review time limit.'),
        );
        this.close();
      }, remaining);
      this.waiting = {
        reject: rejectCommand,
        receive: (line) => {
          try {
            const result = consume(line);
            if (result !== undefined) {
              cleanup();
              resolve(result);
            }
          } catch (error) {
            rejectCommand(
              error instanceof Error
                ? error
                : new Error('Invalid Stockfish response.'),
            );
          }
        },
      };
      this.child.stdin.write(commands.join('\n') + '\n');
    });
  }

  async start() {
    await this.exchange(
      ['uci'],
      (line) => (line === 'uciok' ? true : undefined),
      10_000,
    );
    await this.exchange(
      [
        'setoption name Hash value 16',
        'setoption name MultiPV value 1',
        'ucinewgame',
        'isready',
      ],
      (line) => (line === 'readyok' ? true : undefined),
      10_000,
    );
  }

  async evaluate(fen: string, forceMove?: string) {
    if (forceMove && !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(forceMove)) {
      throw new Error('Invalid move supplied to Stockfish.');
    }
    // FEN originates exclusively from chess.js validation of completed PGN.
    if (fen.includes('\n') || fen.includes('\r'))
      throw new Error('Invalid FEN.');
    let score: number | undefined;
    let pv: string[] = [];
    return this.exchange<Evaluation>(
      [
        'position fen ' + fen,
        'go movetime ' +
          SEARCH_MS +
          (forceMove ? ' searchmoves ' + forceMove : ''),
      ],
      (line) => {
        const parsed = parseUciScore(line);
        if (parsed !== undefined) {
          const match = /\bpv ((?:[a-h][1-8][a-h][1-8][qrbn]?\s*)+)/.exec(line);
          score = parsed;
          pv = match?.[1].trim().split(/\s+/) ?? [];
        }
        if (!line.startsWith('bestmove ')) return undefined;
        const move = line.split(/\s+/)[1];
        if (
          !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move) ||
          score === undefined
        ) {
          throw new Error(
            'Stockfish returned no exact evaluation for the position.',
          );
        }
        if (forceMove && move !== forceMove)
          throw new Error('Stockfish did not evaluate the requested move.');
        return { score, move, pv: pv[0] === move ? pv : [move] };
      },
      4_000,
    );
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.waiting?.reject(new Error('Stockfish review closed.'));
    this.lines.close();
    // Node process is dedicated to this one game. Hard termination also covers
    // engine initialization failures and timed-out WASM computations.
    this.child.kill('SIGKILL');
  }
}

function phase(fen: string, moveNumber: number): CriticalPosition['phase'] {
  if (moveNumber <= 12) return 'opening';
  const weights: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 };
  const material = Array.from(fen.split(' ')[0].toLowerCase()).reduce(
    (sum, char) => sum + (weights[char] || 0),
    0,
  );
  return material <= 24 ? 'endgame' : 'middlegame';
}

function sanFor(fen: string, move: string) {
  return new Chess(fen).move({
    from: move.slice(0, 2),
    to: move.slice(2, 4),
    ...(move.length === 5 ? { promotion: move[4] } : {}),
  }).san;
}

const pieceName: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};
export function legalContinuation(
  fen: string,
  candidate: Evaluation,
): ChessLineStep[] {
  const chess = new Chess(fen);
  const line: ChessLineStep[] = [];
  const pv =
    candidate.pv?.[0] === candidate.move ? candidate.pv : [candidate.move];
  for (const uci of pv.slice(0, 8)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) break;
    try {
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci.length === 5 ? { promotion: uci[4] } : {}),
      });
      let description =
        (move.color === 'w' ? 'White' : 'Black') +
        ' ' +
        pieceName[move.piece] +
        ' moves ' +
        move.from +
        ' → ' +
        move.to;
      if (move.captured)
        description =
          (move.color === 'w' ? 'White' : 'Black') +
          ' ' +
          pieceName[move.piece] +
          ' captures a ' +
          pieceName[move.captured] +
          (move.flags.includes('e') ? ' en passant, arriving on ' : ' on ') +
          move.to;
      if (move.san.startsWith('O-O'))
        description =
          (move.color === 'w' ? 'White' : 'Black') +
          ' castles ' +
          (move.san.startsWith('O-O-O') ? 'queenside' : 'kingside');
      if (move.promotion)
        description += ', promoting to ' + pieceName[move.promotion];
      if (chess.isCheckmate()) description += ' — checkmate';
      else if (chess.isCheck()) description += ' — check';
      line.push({
        san: move.san,
        fen: chess.fen(),
        from: move.from,
        to: move.to,
        description,
      });
    } catch {
      break;
    }
  }
  return line;
}
function evaluationLabel(score: number) {
  if (Math.abs(score) >= 9000)
    return (
      (score > 0 ? 'mate for you' : 'mate against you') +
      ' in ' +
      (10000 - Math.abs(score))
    );
  return (score >= 0 ? '+' : '') + (score / 100).toFixed(2) + ' pawns';
}
function balance(fen: string, color: string) {
  const weights: Record<string, number> = {
    p: 1,
    n: 3,
    b: 3,
    r: 5,
    q: 9,
    k: 0,
  };
  return [...fen.split(' ')[0]].reduce(
    (n, c) =>
      n +
      (weights[c.toLowerCase()] ?? 0) *
        ((c === c.toUpperCase()) === (color === 'w') ? 1 : -1),
    0,
  );
}
export function explainContinuation(
  fen: string,
  best: Evaluation,
  played: Evaluation,
) {
  const bestLine = legalContinuation(fen, best),
    playedLine = legalContinuation(fen, played);
  const reply = playedLine[1],
    preferred = bestLine[0];
  let explanation =
    'From your side’s perspective, the engine estimates ' +
    evaluationLabel(best.score) +
    ' after ' +
    (preferred?.san ?? best.move) +
    ' versus ' +
    evaluationLabel(played.score) +
    ' after ' +
    (playedLine[0]?.san ?? played.move) +
    '.';
  if (best.score >= 9000 && played.score < 9000)
    explanation +=
      ' The better move preserves a mating line found by the engine; the played move does not show that mate at this search depth.';
  if (played.score <= -9000 && best.score > -9000)
    explanation +=
      ' Your move allows an opponent mating line that the alternative avoids at this depth.';
  if (reply)
    explanation +=
      ' In the played-move continuation, ' + reply.description + '.';
  if (bestLine[1])
    explanation +=
      ' In the better-move continuation, ' + bestLine[1].description + '.';
  const n = Math.min(bestLine.length, playedLine.length, 6);
  if (n >= 2) {
    const color = fen.split(' ')[1];
    const delta =
      balance(bestLine[n - 1].fen, color) -
      balance(playedLine[n - 1].fen, color);
    if (delta > 0)
      explanation +=
        ' After ' +
        n +
        ' plies in these engine lines, the better choice retains ' +
        delta +
        ' more material point' +
        (delta === 1 ? '' : 's') +
        '.';
    else if (delta === 0)
      explanation +=
        ' Both sampled lines have equal material balance at this horizon; the engine difference may be positional, tactical or beyond the displayed moves.';
  }
  const lesson = reply
    ? 'Before choosing a move, calculate the opponent’s strongest reply (' +
      reply.san +
      ' in this line). Compare forcing checks, captures and threats with the alternative.'
    : 'Calculate checks, captures and threats for your candidate and the alternative; a full engine continuation was not available.';
  return {
    bestEval: best.score,
    playedEval: played.score,
    bestLine,
    playedLine,
    explanation,
    lesson,
  };
}

/** Accept only completed standard-chess PGNs; no arbitrary live positions. */
export async function reviewCompletedGame(
  pgn: string,
  color: 'white' | 'black',
  createEngine: () => Engine = () => new StockfishUci(enginePath()),
): Promise<ReviewResult> {
  const invalid = (reason: string): ReviewResult => ({
    status: 'invalid_game',
    reason,
  });
  if (!pgn || pgn.length > 100_000 || !['white', 'black'].includes(color)) {
    return invalid('PGN or player color is missing or exceeds review limits.');
  }
  let history: Move[];
  try {
    const game = new Chess();
    game.loadPgn(pgn);
    const headers = game.getHeaders();
    if (!['1-0', '0-1', '1/2-1/2'].includes(headers.Result))
      return invalid('PGN is not a completed game.');
    if (
      headers.Variant &&
      !['standard', 'chess', 'normal'].includes(headers.Variant.toLowerCase())
    ) {
      return invalid('Only completed standard chess games are eligible.');
    }
    history = game.history({ verbose: true });
  } catch {
    return invalid('Completed PGN could not be parsed.');
  }
  const own = history
    .filter((move) => move.color === (color === 'white' ? 'w' : 'b'))
    .slice(0, MAX_OWNER_MOVES);
  if (!own.length)
    return invalid('No eligible player moves could be evaluated.');
  const positions: CriticalPosition[] = [];
  let lossTotal = 0,
    mistakes = 0,
    blunders = 0;
  const engine = createEngine();
  try {
    await engine.start();
    for (const move of own) {
      const best = await engine.evaluate(move.before);
      const actual = uciMove(move);
      const played =
        best.move === actual
          ? best
          : await engine.evaluate(move.before, actual);
      const loss = Math.max(0, Math.min(1000, best.score - played.score));
      lossTotal += loss;
      if (loss >= 200) blunders++;
      else if (loss >= 100) mistakes++;
      if (loss >= 100) {
        const moveNumber = Number(move.before.split(' ')[5]);
        positions.push({
          move: moveNumber,
          phase: phase(move.before, moveNumber),
          played: move.san,
          alternative: sanFor(move.before, best.move),
          fen: move.before,
          lossCp: loss,
          ...explainContinuation(move.before, best, played),
        });
      }
    }
    return {
      status: 'success',
      analysis: {
        version: 2,
        reviewedMoves: own.length,
        meanLossCp: Math.round(lossTotal / own.length),
        mistakes,
        blunders,
        positions: positions.sort((a, b) => b.lossCp - a.lossCp),
      },
    };
  } finally {
    engine.close();
  }
}
