import { ChessPublicApi, ChessApiError } from './chess-api';
import { coaching, parseGame, parseRatings, safeUsername } from './chess-data';
import type { PublicGame } from './chess-data';

const username = 'aakashvatsal';
const now = Date.UTC(2026, 11, 29);
const sample: PublicGame = {
  url: 'https://www.chess.com/game/live/123456',
  pgn: '[ECO "C50"]\n[ECOUrl "https://www.chess.com/openings/Italian-Game"]\n[Result "0-1"]\n\n1. e4 e5 0-1',
  rules: 'chess',
  end_time: now / 1000 - 10,
  rated: true,
  time_class: 'rapid',
  time_control: '900+10',
  white: { username: 'Opponent', result: 'win', rating: 1350 },
  black: { username: 'AakashVatsal', result: 'timeout', rating: 1315 },
};
describe('Chess Intelligence data', () => {
  it('uses the owner perspective and preserves official URL, opening and rating', () => {
    expect(parseGame(sample, username, now)).toMatchObject({
      username,
      color: 'black',
      opponent: 'Opponent',
      result: 'loss',
      outcome: 'timeout',
      rating: 1315,
      eco: 'C50',
      opening: 'Italian Game',
    });
  });
  it('rejects future, unfinished, variant, unrelated and unsafe-URL games', () => {
    expect(
      parseGame({ ...sample, end_time: now / 1000 + 1 }, username, now),
    ).toBeNull();
    expect(
      parseGame({ ...sample, rules: 'chess960' }, username, now),
    ).toBeNull();
    expect(
      parseGame(
        { ...sample, black: { username, result: 'playing' } },
        username,
        now,
      ),
    ).toBeNull();
    expect(parseGame(sample, 'different-user', now)).toBeNull();
    expect(
      parseGame(
        { ...sample, url: 'https://evil.example/game/live/123' },
        username,
        now,
      ),
    ).toBeNull();
    expect(() => safeUsername('../../other')).toThrow();
  });
  it('does not invent ratings and preserves each separate game type', () => {
    expect(
      parseRatings({
        chess_rapid: {
          last: { rating: 1320, date: 123 },
          best: { rating: 1400 },
        },
        chess_blitz: { last: { rating: 900 } },
        chess_bullet: {},
      }),
    ).toEqual({
      rapid: { rating: 1320, date: 123, best: 1400 },
      blitz: { rating: 900, date: undefined, best: undefined },
    });
  });
  it('generates advice only from rated rapid evidence and treats draws as half points', () => {
    const game = parseGame(sample, username, now)!;
    const dashboard = coaching([
      game,
      { ...game, url: 'https://www.chess.com/game/live/2' },
      { ...game, result: 'draw', outcome: 'agreed' },
      { ...game, result: 'win', outcome: 'win', timeClass: 'blitz' },
      { ...game, rated: false, result: 'win' },
    ]);
    expect(dashboard.overall).toEqual({
      total: 3,
      wins: 0,
      draws: 1,
      losses: 2,
      score: 17,
    });
    expect(dashboard.advice[0].title).toBe('Time management');
    expect(dashboard.plan.reduce((sum, p) => sum + p.minutes, 0)).toBe(30);
    expect(coaching([]).overall.score).toBeNull();
    expect(coaching([]).advice[0].title).toBe('Build a reliable baseline');
  });
});

describe('Chess.com API controls', () => {
  it('uses the official URL, conditional ETag and disables redirects', async () => {
    const request = jest
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 304 }),
      ) as jest.MockedFunction<typeof fetch>;
    const api = new ChessPublicApi(request);
    expect(
      await api.read('/pub/player/aakashvatsal/games/2026/12', '"etag"'),
    ).toEqual({ notModified: true });
    expect(request).toHaveBeenCalledWith(
      'https://api.chess.com/pub/player/aakashvatsal/games/2026/12',
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({
          'If-None-Match': '"etag"',
        }) as object,
      }),
    );
  });
  it('honors retry-after instead of retrying concurrently', async () => {
    const request = jest
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 429, headers: { 'Retry-After': '7200' } }),
      ) as jest.MockedFunction<typeof fetch>;
    const api = new ChessPublicApi(request);
    const before = Date.now();
    try {
      await api.read('/pub/player/aakashvatsal/stats');
      throw new Error('Expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(ChessApiError);
      expect(
        (error as ChessApiError).retryAt!.getTime(),
      ).toBeGreaterThanOrEqual(before + 7200000);
    }
    expect(request).toHaveBeenCalledTimes(1);
  });
});
