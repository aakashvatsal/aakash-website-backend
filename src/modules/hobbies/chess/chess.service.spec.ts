import { ChessIntelligenceService } from './chess.service';
import { ChessAccount, ChessGame } from './chess.schemas';
import { Model } from 'mongoose';

describe('Chess Intelligence sync', () => {
  it('upserts one canonical URL despite duplicate archive entries; preserves existing analyses', async () => {
    const username = (
      process.env.CHESS_COM_USERNAME || 'aakashvatsal'
    ).toLowerCase();
    const month = new Date().toISOString().slice(0, 7).replace('-', '/');
    const game = {
      url: 'https://www.chess.com/game/live/12345',
      rules: 'chess',
      time_class: 'rapid',
      rated: true,
      end_time: Math.floor(Date.now() / 1000) - 2,
      white: { username, result: 'win', rating: 1300 },
      black: { username: 'opponent', result: 'resigned' },
    };
    const read = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ chess_rapid: { last: { rating: 1300 } } }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            archives: [
              `https://api.chess.com/pub/player/${username}/games/${month}`,
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ games: [game, { ...game }] }), {
          headers: { ETag: 'new-etag' },
        }),
      );
    const account = { username, etags: {} };
    const accounts = {
      findOneAndUpdate: jest.fn().mockReturnValue({
        lean: () => ({ exec: () => Promise.resolve(account) }),
      }),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    const games = {
      bulkWrite: jest
        .fn<
          Promise<{ upsertedCount: number }>,
          [
            { updateOne: { update: { $set: Record<string, unknown> } } }[],
            { ordered: boolean },
          ]
        >()
        .mockResolvedValue({ upsertedCount: 0 }),
    };
    try {
      const service = new ChessIntelligenceService(
        accounts as unknown as Model<ChessAccount>,
        games as unknown as Model<ChessGame>,
      );
      const result = await service.sync();
      expect(result).toEqual({
        status: 'success',
        processed: 1,
        created: 0,
        updated: 1,
      });
      expect(games.bulkWrite).toHaveBeenCalledWith(
        [
          {
            updateOne: {
              filter: { username, url: game.url },
              update: {
                $set: expect.objectContaining({
                  username,
                  url: game.url,
                  result: 'win',
                }) as object,
              },
              upsert: true,
            },
          },
        ],
        { ordered: false },
      );
      const inserted =
        games.bulkWrite.mock.calls[0][0][0].updateOne.update.$set;
      expect(inserted).not.toHaveProperty('analysis');
      expect(accounts.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ username }),
        expect.objectContaining({ $unset: { lease: 1, busyUntil: 1, job: 1 } }),
      );
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      read.mockRestore();
    }
  });

  it('skips a concurrent or cooling-down sync, without making a provider request', async () => {
    const username = (
      process.env.CHESS_COM_USERNAME || 'aakashvatsal'
    ).toLowerCase();
    const read = jest.spyOn(global, 'fetch');
    const accounts = {
      findOneAndUpdate: jest
        .fn()
        .mockReturnValueOnce({
          lean: () => ({ exec: () => Promise.resolve({ username }) }),
        })
        .mockReturnValueOnce({
          lean: () => ({ exec: () => Promise.resolve(null) }),
        }),
    };
    try {
      const service = new ChessIntelligenceService(
        accounts as unknown as Model<ChessAccount>,
        {} as Model<ChessGame>,
      );
      expect(await service.sync()).toMatchObject({ status: 'skipped' });
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it('persists Chess.com rate-limit cooldown and releases its lease', async () => {
    const username = (
      process.env.CHESS_COM_USERNAME || 'aakashvatsal'
    ).toLowerCase();
    const read = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { 'Retry-After': '3600' } }),
      );
    const accounts = {
      findOneAndUpdate: jest.fn().mockReturnValue({
        lean: () => ({ exec: () => Promise.resolve({ username }) }),
      }),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    try {
      const service = new ChessIntelligenceService(
        accounts as unknown as Model<ChessAccount>,
        {} as Model<ChessGame>,
      );
      expect(await service.sync()).toMatchObject({ status: 'error' });
      expect(accounts.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ username }),
        expect.objectContaining({
          $set: {
            error: 'Chess.com temporarily limited requests (429).',
            retryAt: expect.any(Date) as object,
          },
        }),
      );
      expect(accounts.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ username }),
        expect.objectContaining({ $unset: { lease: 1, busyUntil: 1, job: 1 } }),
      );
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      read.mockRestore();
    }
  });
});
