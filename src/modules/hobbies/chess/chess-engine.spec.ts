import { Chess } from 'chess.js';
import {
  nodeChessEngineAvailable,
  parseUciScore,
  explainContinuation,
  legalContinuation,
  reviewCompletedGame,
} from './chess-engine';

const pgn =
  '[Event "Completed practice game"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Qh4 4. Nxh4 1-0';

describe('npm Chess Intelligence engine', () => {
  it('parses exact side-to-move scores and distinguishes mate values', () => {
    expect(parseUciScore('info depth 8 score cp -125 pv e2e4')).toBe(-125);
    expect(parseUciScore('info depth 8 score mate 2 pv e2e4')).toBe(9998);
    expect(parseUciScore('info depth 8 score mate -3 pv e2e4')).toBe(-9997);
    expect(
      parseUciScore('info depth 8 score cp 25 lowerbound'),
    ).toBeUndefined();
  });
  it('provides legal engine replay positions and explains actual replies', () => {
    const fen = new Chess().fen();
    const best = { score: 80, move: 'e2e4', pv: ['e2e4', 'e7e5', 'g1f3'] };
    const actual = { score: -120, move: 'a2a3', pv: ['a2a3', 'd7d5', 'a3a4'] };
    const result = explainContinuation(fen, best, actual);
    expect(result.bestLine.map((x) => x.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(result.playedLine.map((x) => x.san)).toEqual(['a3', 'd5', 'a4']);
    expect(result.explanation).toContain('d7 → d5');
    expect(result.bestEval).toBe(80);
    expect(
      legalContinuation(fen, { score: 0, move: 'e2e4', pv: ['e2e4', 'e2e5'] }),
    ).toHaveLength(1);
  });
  it('does not start an engine for unfinished or malformed PGN', async () => {
    const start = jest.fn(() => {
      throw new Error('should not start');
    });
    expect(
      await reviewCompletedGame('[Result "*"]\n\n1. e4 *', 'white', start),
    ).toMatchObject({ status: 'invalid_game' });
    expect(
      await reviewCompletedGame('[Result "1-0"]\n\n1. e9 1-0', 'white', start),
    ).toMatchObject({ status: 'invalid_game' });
    expect(start).not.toHaveBeenCalled();
  });
  it('checks the actual played move from the same position and cleans up', async () => {
    const bestMoves = ['d2d4', 'f3g5', 'c4f7', 'h4f5'];
    let index = 0;
    const evaluate = jest.fn((fen: string, force?: string) => {
      if (force) return Promise.resolve({ score: 0, move: force });
      const chess = new Chess(fen);
      const moves = chess.moves({ verbose: true });
      // Choose a legal move different from the real move whenever possible.
      const bestMove =
        moves.find((m) => m.lan === bestMoves[index]) ?? moves[0];
      index++;
      return Promise.resolve({ score: 250, move: bestMove.lan });
    });
    const close = jest.fn();
    const result = await reviewCompletedGame(pgn, 'white', () => ({
      start: () => Promise.resolve(),
      evaluate,
      close,
    }));
    expect(result.status).toBe('success');
    expect(close).toHaveBeenCalledTimes(1);
    if (result.status === 'success') {
      expect(result.analysis.reviewedMoves).toBe(4);
      expect(result.analysis.blunders).toBeGreaterThan(0);
      for (const position of result.analysis.positions) {
        expect(() =>
          new Chess(position.fen).move(position.alternative),
        ).not.toThrow();
      }
    }
    const calls = evaluate.mock.calls;
    expect(calls.some(([, force]) => Boolean(force))).toBe(true);
    for (let i = 1; i < calls.length; i++) {
      if (calls[i][1]) expect(calls[i][0]).toBe(calls[i - 1][0]);
    }
  });
  it('reviews a completed PGN with the real installed Stockfish WASM package', async () => {
    expect(nodeChessEngineAvailable()).toBe(true);
    const result = await reviewCompletedGame(pgn, 'black');
    expect(result.status).toBe('success');
    if (result.status === 'success') {
      expect(result.analysis.reviewedMoves).toBe(3);
      expect(Number.isFinite(result.analysis.meanLossCp)).toBe(true);
      for (const position of result.analysis.positions) {
        expect(() =>
          new Chess(position.fen).move(position.alternative),
        ).not.toThrow();
        expect(position.lossCp).toBeGreaterThanOrEqual(100);
      }
    }
  }, 30_000);
});
