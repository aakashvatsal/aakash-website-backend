import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { ChessApiError, ChessPublicApi } from './chess-api';
import { nodeChessEngineAvailable, reviewCompletedGame } from './chess-engine';
import { coaching, parseGame, parseRatings, safeUsername } from './chess-data';
import { ChessAccount, ChessGame } from './chess.schemas';

const DAY = 86400000;
const LOCK_MS = 180000;
const SYNC_COOLDOWN = 30 * 60000;

@Injectable()
export class ChessIntelligenceService {
  private readonly logger = new Logger(ChessIntelligenceService.name);
  private readonly api = new ChessPublicApi();
  constructor(
    @InjectModel(ChessAccount.name)
    private readonly accounts: Model<ChessAccount>,
    @InjectModel(ChessGame.name) private readonly games: Model<ChessGame>,
  ) {}

  private username() {
    return safeUsername(process.env.CHESS_COM_USERNAME || 'aakashvatsal');
  }
  private targetRapid() {
    const configured = Number(process.env.CHESS_TARGET_RAPID || 1600);
    return Number.isInteger(configured) &&
      configured >= 100 &&
      configured <= 3500
      ? configured
      : 1600;
  }
  private get engineEnabled() {
    return nodeChessEngineAvailable();
  }
  private cutoff() {
    return new Date(Date.now() - 90 * DAY);
  }
  private async account() {
    const username = this.username();
    try {
      return await this.accounts
        .findOneAndUpdate(
          { username },
          { $setOnInsert: { username } },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        )
        .lean()
        .exec();
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      return this.accounts.findOne({ username }).lean().exec();
    }
  }
  private async lock(job: string) {
    const account = await this.account();
    if (!account)
      throw new ServiceUnavailableException(
        'Chess account could not be initialized.',
      );
    const now = new Date();
    const lease = randomUUID();
    const filter = {
      username: account.username,
      $and: [
        {
          $or: [
            { busyUntil: { $exists: false } },
            { busyUntil: null },
            { busyUntil: { $lte: now } },
          ],
        },
        ...(job === 'sync'
          ? [
              {
                $or: [
                  { retryAt: { $exists: false } },
                  { retryAt: null },
                  { retryAt: { $lte: now } },
                ],
              },
              {
                $or: [
                  { lastAttemptAt: { $exists: false } },
                  { lastAttemptAt: null },
                  {
                    lastAttemptAt: {
                      $lte: new Date(now.getTime() - SYNC_COOLDOWN),
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    };
    const locked = await this.accounts
      .findOneAndUpdate(
        filter,
        {
          $set: {
            lease,
            job,
            busyUntil: new Date(now.getTime() + LOCK_MS),
            ...(job === 'sync' ? { lastAttemptAt: now } : {}),
          },
        },
        { new: true },
      )
      .lean()
      .exec();
    return { locked, lease };
  }

  async dashboard() {
    const username = this.username();
    const endedAt = { $gte: this.cutoff() };
    const [account, rapid, recent, importedGames, pendingReviews] =
      await Promise.all([
        this.accounts.findOne({ username }).lean().exec(),
        this.games
          .find({ username, endedAt, timeClass: 'rapid', rated: true })
          .sort({ endedAt: -1 })
          .limit(30)
          .lean()
          .exec(),
        this.games
          .find({ username, endedAt })
          .sort({ endedAt: -1 })
          .limit(20)
          .lean()
          .exec(),
        this.games.countDocuments({ username, endedAt }),
        this.games.countDocuments({
          username,
          endedAt,
          timeClass: 'rapid',
          rated: true,
          pgn: { $type: 'string', $ne: '' },
          analyzedAt: { $exists: false },
          analysisFailure: { $exists: false },
        }),
      ]);
    const busy = Boolean(
      account?.busyUntil && account.busyUntil.getTime() > Date.now(),
    );
    return {
      username,
      targetRapid: this.targetRapid(),
      autoSyncEnabled: process.env.CHESS_SYNC_ENABLED !== 'false',
      importedGames,
      pendingReviews,
      ratings: account?.ratings ?? {},
      syncedAt: account?.syncedAt ?? null,
      retryAt: account?.retryAt ?? null,
      nextSyncAllowedAt: account?.lastAttemptAt
        ? new Date(account.lastAttemptAt.getTime() + SYNC_COOLDOWN)
        : null,
      state: busy
        ? account?.job
        : account?.error
          ? 'error'
          : account?.syncedAt
            ? 'ready'
            : 'not_synced',
      error: account?.error ?? null,
      analysisError: account?.analysisError ?? null,
      engineEnabled: this.engineEnabled,
      recent: recent.map((g) => ({
        url: g.url,
        endedAt: g.endedAt,
        color: g.color,
        opponent: g.opponent,
        rating: g.rating,
        opponentRating: g.opponentRating,
        timeClass: g.timeClass,
        timeControl: g.timeControl,
        rated: g.rated,
        result: g.result,
        outcome: g.outcome,
        opening: g.opening,
        eco: g.eco,
        analyzedAt: g.analyzedAt,
        analysis: g.analysis,
        analysisFailure: g.analysisFailure,
      })),
      ...coaching(rapid),
    };
  }

  async sync() {
    const { locked, lease } = await this.lock('sync');
    if (!locked)
      return {
        status: 'skipped',
        reason:
          'Sync or review is running, in cooldown, or waiting for Chess.com retry.',
      };
    const username = locked.username;
    let processed = 0,
      created = 0;
    try {
      const base = '/pub/player/' + username;
      const stats = await this.api.read<Record<string, unknown>>(
        base + '/stats',
      );
      if (
        !stats.data ||
        typeof stats.data !== 'object' ||
        Array.isArray(stats.data)
      )
        throw new Error('Chess.com returned invalid stats.');
      const archive = await this.api.read<{ archives?: string[] }>(
        base + '/games/archives',
      );
      if (!Array.isArray(archive.data?.archives))
        throw new Error('Chess.com returned an invalid archive list.');
      const cutoff = this.cutoff();
      const firstMonth = new Date(
        Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth(), 1),
      );
      const now = new Date();
      const etags: Record<string, string> = {};
      const prefix = 'https://api.chess.com' + base + '/games/';
      // Explicitly constrain paths to this player's monthly archive endpoints.
      const months = [...new Set(archive.data.archives)]
        .filter((url) => {
          if (typeof url !== 'string' || !url.startsWith(prefix)) return false;
          const month = url.slice(prefix.length);
          if (!/^\d{4}\/(0[1-9]|1[0-2])$/.test(month)) return false;
          const date = new Date(month.replace('/', '-') + '-01T00:00:00Z');
          return date >= firstMonth && date <= now;
        })
        .sort();
      for (const url of months) {
        const month = url.slice(prefix.length).replace('/', '-');
        const oldEtag = locked.etags?.[month];
        const res = await this.api.read<{
          games?: import('./chess-data').PublicGame[];
        }>(url.slice('https://api.chess.com'.length), oldEtag);
        if (res.notModified) {
          if (oldEtag) etags[month] = oldEtag;
          continue;
        }
        if (!Array.isArray(res.data?.games))
          throw new Error('Chess.com returned an invalid games archive.');
        const unique = new Map<string, ChessGame>();
        for (const raw of res.data.games) {
          const game = raw && parseGame(raw, username);
          if (game && game.endedAt >= cutoff) unique.set(game.url, game);
        }
        const entries = [...unique.values()];
        for (let i = 0; i < entries.length; i += 200) {
          const chunk = entries.slice(i, i + 200);
          const result = await this.games.bulkWrite(
            chunk.map((game) => ({
              updateOne: {
                filter: { username, url: game.url },
                update: {
                  $set: Object.fromEntries(
                    Object.entries(game).filter(
                      ([, value]) => value !== undefined,
                    ),
                  ),
                },
                upsert: true,
              },
            })),
            { ordered: false },
          );
          created += result.upsertedCount;
          processed += chunk.length;
        }
        if (res.etag) etags[month] = res.etag;
      }
      await this.accounts.updateOne(
        { username, lease },
        {
          $set: {
            ratings: parseRatings(stats.data),
            etags,
            syncedAt: new Date(),
          },
          $unset: { error: 1, retryAt: 1 },
        },
      );
      return {
        status: 'success',
        processed,
        created,
        updated: processed - created,
      };
    } catch (error) {
      const reason =
        error instanceof ChessApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Chess sync failed.';
      // A retry window is persisted even if the process restarts.
      const retryAt =
        error instanceof ChessApiError && error.retryAt
          ? error.retryAt
          : new Date(Date.now() + SYNC_COOLDOWN);
      this.logger.warn('Chess.com sync failed: ' + reason);
      await this.accounts.updateOne(
        { username, lease },
        { $set: { error: reason.slice(0, 500), retryAt } },
      );
      return {
        status: processed ? 'partial' : 'error',
        reason: reason.slice(0, 500),
        processed,
        created,
        retryAt,
      };
    } finally {
      await this.release(username, lease);
    }
  }

  private async release(username: string, lease: string) {
    await this.accounts.updateOne(
      { username, lease },
      { $unset: { lease: 1, busyUntil: 1, job: 1 } },
    );
  }

  async analyzeNext(gameUrl?: string) {
    if (!this.engineEnabled)
      return {
        status: 'skipped',
        reason:
          'The npm chess engine is unavailable or disabled. Install stockfish@19.0.2 and chess.js@1.4.0 and enable CHESS_ANALYSIS_ENABLED.',
      };
    const { locked, lease } = await this.lock('analysis');
    if (!locked)
      return {
        status: 'skipped',
        reason: 'A chess sync or analysis is already running.',
      };
    const username = locked.username;
    try {
      const game = await this.games
        .findOne({
          username,
          timeClass: 'rapid',
          rated: true,
          endedAt: { $gte: this.cutoff(), $lte: new Date() },
          pgn: { $type: 'string', $ne: '' },
          ...(gameUrl
            ? { url: gameUrl }
            : {
                analyzedAt: { $exists: false },
                analysisFailure: { $exists: false },
              }),
        })
        .sort({ endedAt: -1 })
        .select('+pgn')
        .lean()
        .exec();
      if (!game?.pgn)
        return {
          status: 'skipped',
          reason: gameUrl
            ? 'This imported game is not an eligible completed rated rapid game, or its PGN is missing.'
            : 'No eligible completed rated rapid game is waiting for analysis.',
        };
      const result = await reviewCompletedGame(game.pgn, game.color);
      if (result.status === 'invalid_game') {
        await this.games.updateOne(
          { _id: game._id },
          { $set: { analysisFailure: result.reason } },
        );
        return { status: 'skipped', reason: result.reason, url: game.url };
      }
      await this.games.updateOne(
        { _id: game._id },
        {
          $set: { analysis: result.analysis, analyzedAt: new Date() },
          $unset: { analysisFailure: 1 },
        },
      );
      await this.accounts.updateOne(
        { username, lease },
        { $unset: { analysisError: 1 } },
      );
      return { status: 'success', url: game.url };
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message.slice(0, 500)
          : 'Chess engine failed.';
      await this.accounts.updateOne(
        { username, lease },
        { $set: { analysisError: reason } },
      );
      return { status: 'error', reason };
    } finally {
      await this.release(username, lease);
    }
  }

  @Cron('0 15 8,20 * * *', { timeZone: 'Asia/Kolkata' })
  async scheduledSync() {
    if (process.env.CHESS_SYNC_ENABLED === 'false') return;
    try {
      await this.sync();
      if (this.engineEnabled) await this.analyzeNext();
    } catch (error) {
      this.logger.warn(
        'Scheduled Chess Intelligence job failed: ' +
          (error instanceof Error ? error.message : 'unknown error'),
      );
    }
  }
}
