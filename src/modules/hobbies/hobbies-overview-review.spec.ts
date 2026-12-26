import { Types } from 'mongoose';
import { HobbiesService } from './hobbies.service';
import { HobbyStatus } from './schemas/hobby.schema';

function chain<T>(value: T) {
  const query = {
    sort: jest.fn(),
    select: jest.fn(),
    lean: jest.fn(async () => value),
  };
  query.sort.mockReturnValue(query);
  query.select.mockReturnValue(query);
  return query;
}

function serviceWithReview(review: Record<string, unknown> | null) {
  const hobbyId = new Types.ObjectId();
  const hobby = {
    _id: hobbyId, name: 'Guitar', slug: 'guitar', status: HobbyStatus.ACTIVE,
    intensity: 'primary', weeklyTargetMinutes: 150, targetSessionsPerWeek: 5,
    recommendedSessionMinutes: 30, curriculum: [], linkedLibraryItemIds: [],
  };
  // Emulate Mongo's inclusive projection: fields excluded by select() really disappear.
  let fields: string[] = [];
  const reviewQuery = {
    sort: jest.fn(),
    select: jest.fn((projection: string) => { fields = projection.split(/\s+/); return reviewQuery; }),
    lean: jest.fn(async () => review && Object.fromEntries(Object.entries(review).filter(([key]) => key === '_id' || fields.includes(key)))),
  };
  reviewQuery.sort.mockReturnValue(reviewQuery);
  const service = new HobbiesService(
    { find: () => chain([hobby]) } as never,
    { find: () => chain([]), findOne: () => chain(null) } as never,
    {} as never,
    {} as never,
    { findOne: () => reviewQuery } as never,
    {} as never,
  );
  return { service, reviewQuery };
}

describe('Hobbies overview coaching review projection', () => {
  it('returns the actual stored practice and session metrics, not just the AI prose', async () => {
    const metrics = {
      practiceMinutes: 75, sessions: 3, targetMinutes: 150, targetSessions: 5,
      minutesAdherence: 50, sessionAdherence: 60, evidenceCount: 0,
    };
    const review = { period: 'weekly', summary: 'Three completed sessions', metrics, wins: ['Consistent practice'], coachingNotes: ['Practice slowly'] };
    const { service, reviewQuery } = serviceWithReview(review);
    const overview = await service.getOverview();
    expect(reviewQuery.select).toHaveBeenCalledWith(expect.stringMatching(/\bmetrics\b/));
    expect(overview.active[0].latestReview).toMatchObject(review);
    // Review figures are historical; the current week's metrics remain independent.
    expect(overview.active[0].weeklyMinutes).toBe(0);
  });

  it('leaves legacy missing review metrics unknown instead of inventing practice totals', async () => {
    const { service } = serviceWithReview({ period: 'weekly', summary: 'Legacy review' });
    const overview = await service.getOverview();
    expect(overview.active[0].latestReview).toMatchObject({ summary: 'Legacy review' });
    expect(overview.active[0].latestReview).not.toHaveProperty('metrics');
  });

  it('returns null if there is no saved review yet', async () => {
    const { service } = serviceWithReview(null);
    const overview = await service.getOverview();
    expect(overview.active[0].latestReview).toBeNull();
  });
});
