export class ChessApiError extends Error {
  constructor(
    message: string,
    readonly retryAt?: Date,
  ) {
    super(message);
  }
}
export class ChessPublicApi {
  constructor(private readonly request: typeof fetch = fetch) {}
  async read<T>(
    path: string,
    etag?: string,
  ): Promise<{ data?: T; notModified?: boolean; etag?: string }> {
    const response = await this.request('https://api.chess.com' + path, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          process.env.CHESS_HTTP_USER_AGENT || 'HSAKAA-Chess-Intelligence/1.0',
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (response.status === 304 && etag) return { notModified: true };
    if (response.status === 429 || response.status === 503) {
      const retry = response.headers.get('retry-after');
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : NaN;
      const duration = Number.isFinite(seconds)
        ? seconds
        : retry
          ? Date.parse(retry) - Date.now()
          : NaN;
      throw new ChessApiError(
        'Chess.com temporarily limited requests (' + response.status + ').',
        new Date(
          Date.now() +
            Math.max(
              30 * 60000,
              Number.isFinite(duration) ? duration : 60 * 60000,
            ),
        ),
      );
    }
    if (!response.ok)
      throw new ChessApiError(
        'Chess.com returned HTTP ' + response.status + '.',
      );
    return {
      data: (await response.json()) as T,
      etag: response.headers.get('etag') ?? undefined,
    };
  }
}
