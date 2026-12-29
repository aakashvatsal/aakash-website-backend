import type { ChessGame, ChessRating } from './chess.schemas';

type Player = { username?: string; rating?: number; result?: string };
export type PublicGame = {
  url?: string;
  pgn?: string;
  end_time?: number;
  rules?: string;
  time_class?: string;
  time_control?: string;
  rated?: boolean;
  white?: Player;
  black?: Player;
  eco?: string;
};
const draws = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);
const losses = new Set([
  'checkmated',
  'timeout',
  'resigned',
  'lose',
  'abandoned',
  'kingofthehill',
  'threecheck',
  'bughousepartnerlose',
]);
const classes = ['rapid', 'blitz', 'bullet', 'daily'];
const finite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export function safeUsername(value: string) {
  const name = value.trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,40}$/.test(name))
    throw new Error('Invalid Chess.com username configuration.');
  return name;
}

export function parseGame(
  raw: PublicGame,
  username: string,
  now = Date.now(),
): ChessGame | null {
  if (
    raw.rules !== 'chess' ||
    !raw.end_time ||
    !finite(raw.end_time) ||
    raw.end_time <= 0 ||
    raw.end_time * 1000 > now ||
    !classes.includes(raw.time_class ?? '')
  )
    return null;
  const color =
    typeof raw.white?.username === 'string' &&
    raw.white.username.toLowerCase() === username
      ? 'white'
      : typeof raw.black?.username === 'string' &&
          raw.black.username.toLowerCase() === username
        ? 'black'
        : null;
  if (!color) return null;
  const player = raw[color],
    opponent = raw[color === 'white' ? 'black' : 'white'];
  const outcome = typeof player?.result === 'string' ? player.result : '';
  const result =
    outcome === 'win'
      ? 'win'
      : draws.has(outcome)
        ? 'draw'
        : losses.has(outcome)
          ? 'loss'
          : null;
  if (
    !result ||
    typeof opponent?.username !== 'string' ||
    !opponent.username ||
    typeof raw.url !== 'string'
  )
    return null;
  let url: URL;
  try {
    url = new URL(raw.url);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    !['www.chess.com', 'chess.com'].includes(url.hostname) ||
    !/^\/game\/(live|daily)\/\d+\/?$/.test(url.pathname)
  )
    return null;
  const pgn =
    typeof raw.pgn === 'string' && raw.pgn.length <= 100000
      ? raw.pgn
      : undefined;
  const tag = (name: string) =>
    pgn?.match(new RegExp('^\\[' + name + ' "([^"\\r\\n]*)"\\]', 'm'))?.[1];
  const eco = tag('ECO');
  const openingUrl = raw.eco || tag('ECOUrl');
  let opening = tag('Opening');
  if (!opening && openingUrl) {
    try {
      const path = new URL(openingUrl);
      if (['www.chess.com', 'chess.com'].includes(path.hostname))
        opening = decodeURIComponent(
          path.pathname.split('/').pop() || '',
        ).replace(/-/g, ' ');
    } catch {
      /* Missing opening is fine. */
    }
  }
  return {
    username,
    url: 'https://www.chess.com' + url.pathname.replace(/\/$/, ''),
    endedAt: new Date(raw.end_time * 1000),
    color,
    opponent: opponent.username.slice(0, 80),
    rating: finite(player?.rating) ? player.rating : undefined,
    opponentRating: finite(opponent.rating) ? opponent.rating : undefined,
    timeClass: raw.time_class!,
    timeControl:
      typeof raw.time_control === 'string'
        ? raw.time_control.slice(0, 40)
        : undefined,
    rated: raw.rated === true,
    result,
    outcome,
    opening: opening?.slice(0, 160),
    eco: eco?.slice(0, 8),
    pgn,
  };
}

export function parseRatings(
  raw: Record<string, unknown>,
): Record<string, ChessRating> {
  const result: Record<string, ChessRating> = {};
  for (const kind of classes) {
    const stat = raw['chess_' + kind] as
      | {
          last?: { rating?: number; date?: number };
          best?: { rating?: number };
        }
      | undefined;
    if (finite(stat?.last?.rating)) {
      result[kind] = {
        rating: stat.last.rating,
        date: finite(stat.last.date) ? stat.last.date : undefined,
        best: finite(stat.best?.rating) ? stat.best.rating : undefined,
      };
    }
  }
  return result;
}

function tally(games: ChessGame[]) {
  const wins = games.filter((g) => g.result === 'win').length;
  const draws = games.filter((g) => g.result === 'draw').length;
  const losses = games.length - wins - draws;
  return {
    total: games.length,
    wins,
    draws,
    losses,
    score: games.length
      ? Math.round((100 * (wins + draws / 2)) / games.length)
      : null,
  };
}

export function coaching(games: ChessGame[]) {
  // Input is most recent first. Keep comparisons like-for-like: rated rapid only.
  const rapid = games
    .filter((g) => g.timeClass === 'rapid' && g.rated)
    .slice(0, 30);
  const white = tally(rapid.filter((g) => g.color === 'white'));
  const black = tally(rapid.filter((g) => g.color === 'black'));
  const overall = tally(rapid);
  const openings = new Map<string, ChessGame[]>();
  for (const game of rapid) {
    if (!game.opening) continue;
    const key = game.color + ' · ' + game.opening;
    openings.set(key, [...(openings.get(key) ?? []), game]);
  }
  const openingStats = Array.from(openings, ([name, group]) => ({
    name,
    ...tally(group),
  }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);
  const reviewed = rapid.filter((g) => g.analysis);
  const critical = reviewed.flatMap((g) =>
    g.analysis!.positions.map((p) => ({
      ...p,
      url: g.url,
      color: g.color,
      opponent: g.opponent,
    })),
  );
  const phases = ['opening', 'middlegame', 'endgame'].map((phase) => ({
    phase,
    count: critical.filter((p) => p.phase === phase).length,
  }));
  const weakestPhase = [...phases].sort((a, b) => b.count - a.count)[0];
  const flags = rapid.filter(
    (g) => g.result === 'loss' && g.outcome === 'timeout',
  ).length;
  const advice: { title: string; reason: string; exercise: string }[] = [];
  if (flags >= 2)
    advice.push({
      title: 'Time management',
      reason:
        flags +
        ' of your last ' +
        rapid.length +
        ' rated rapid games ended in a timeout loss.',
      exercise:
        'Play 15+10 if available; check your clock after each five moves and leave time for the final phase.',
    });
  if (
    white.total >= 5 &&
    black.total >= 5 &&
    Math.abs(white.score! - black.score!) >= 20
  ) {
    const weaker = white.score! < black.score! ? 'White' : 'Black';
    advice.push({
      title: 'Strengthen your ' + weaker + ' repertoire',
      reason:
        'Score over this sample: White ' +
        white.score +
        '%, Black ' +
        black.score +
        '%.',
      exercise:
        'Review three losses with ' +
        weaker +
        ' and note the first position where your plan became unclear.',
    });
  }
  const weakOpening = openingStats
    .filter((o) => o.total >= 4 && o.score !== null && o.score < 40)
    .sort((a, b) => a.score! - b.score!)[0];
  if (weakOpening)
    advice.push({
      title: 'Revisit ' + weakOpening.name,
      reason:
        'Score ' +
        weakOpening.score +
        '% from ' +
        weakOpening.total +
        ' games (small sample).',
      exercise:
        'Replay the first 10–12 moves and identify development, king safety and pawn-structure decisions.',
    });
  if (reviewed.length && critical.length)
    advice.push({
      title: 'Review ' + weakestPhase.phase + ' decisions',
      reason:
        weakestPhase.count +
        ' of ' +
        critical.length +
        ' stored critical positions from ' +
        reviewed.length +
        ' engine-reviewed games occur in this phase; not a phase-normalized rate.',
      exercise:
        'Before revealing the alternative, reconstruct the position, list candidate moves, and check forcing replies.',
    });
  if (!advice.length)
    advice.push({
      title:
        rapid.length < 5
          ? 'Build a reliable baseline'
          : 'Improve tactical consistency',
      reason:
        rapid.length < 5
          ? 'Too few recent rated rapid games to identify a reliable pattern.'
          : 'The current sample does not show a clear repeated result pattern. Results alone cannot identify move-level weaknesses.',
      exercise:
        'Solve tactical puzzles for 10 minutes, play one focused rapid game, then review the first missed tactic or unclear decision.',
    });
  const rated = rapid.filter((g) => g.rating !== undefined);
  const trend = rated
    .slice()
    .reverse()
    .map((g) => ({ date: g.endedAt, rating: g.rating!, url: g.url }));
  return {
    overall,
    white,
    black,
    openingStats,
    reviewedGames: reviewed.length,
    phases,
    trend,
    advice,
    criticalPositions: critical.sort((a, b) => b.lossCp - a.lossCp).slice(0, 8),
    plan: [
      {
        minutes: 10,
        task: 'Tactics: calculate forcing moves before answering.',
      },
      {
        minutes: 15,
        task: 'One focused rapid game (allow extra time if needed).',
      },
      {
        minutes: 5,
        task: 'Review a completed game: ' + advice[0].title.toLowerCase() + '.',
      },
    ],
  };
}
