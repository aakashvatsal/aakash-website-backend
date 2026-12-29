import { Types, Model } from 'mongoose';
import { SkillIntelligenceService } from './skill-intelligence.service';
import { Hobby } from '../schemas/hobby.schema';
import { HobbySkillAssessment } from './skill-assessment.schema';
import { HobbyPracticeSession } from '../schemas/hobby-practice-session.schema';
import { ChessAccount } from '../chess/chess.schemas';
import { progressCycle } from './assessment-cycle';
import { AiService } from '../../ai/ai.service';

function chain<T>(value: T) {
  const q = {
    sort: jest.fn(),
    select: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn(),
    exec: jest.fn().mockResolvedValue(value),
  };
  q.sort.mockReturnValue(q);
  q.select.mockReturnValue(q);
  q.limit.mockReturnValue(q);
  q.lean.mockReturnValue(q);
  return q;
}
const id = new Types.ObjectId();
const hobby = {
  _id: id,
  name: 'Pottery',
  slug: 'pottery',
  goal: 'Make bowls',
  status: 'active',
  isArchived: false,
  isActive: true,
};
const manual = {
  cycleId: progressCycle(String(id), null, 0).cycleId,
  name: 'Bowl centering',
  protocol: 'Center the same weight of clay in one minute',
  unit: 'attempts',
  direction: 'higher' as const,
  target: 10,
  measured: 3,
  evidence: 'Three successful attempts in the session',
};
function service(archived = false, history: unknown[] = [], completed = 3) {
  const h = { ...hobby, isArchived: archived };
  const hobbies = {
    find: jest.fn(() => chain([h])),
    findById: jest.fn(() => chain(h)),
  };
  const assessments = {
    find: jest.fn(() => chain(history)),
    findOne: jest.fn((filter: Record<string, unknown>) => {
      void filter;
      return chain<unknown>(null);
    }),
    create: jest.fn((data: Record<string, unknown>) =>
      Promise.resolve({
        toObject: () => ({ ...data, _id: new Types.ObjectId() }),
      }),
    ),
  };
  const ai = { generateStructuredResponse: jest.fn() };
  return {
    hobbies,
    assessments,
    ai,
    service: new SkillIntelligenceService(
      hobbies as unknown as Model<Hobby>,
      assessments as unknown as Model<HobbySkillAssessment>,
      ai as unknown as AiService,
      {
        countDocuments: jest.fn().mockResolvedValue(completed),
      } as unknown as Model<HobbyPracticeSession>,
      {} as Model<ChessAccount>,
    ),
  };
}

describe('Skill Intelligence portfolio', () => {
  it('discovers an arbitrary new hobby and leaves its overall ability unrated', async () => {
    const { service: s } = service();
    expect(await s.list()).toMatchObject([
      { id: String(id), name: 'Pottery', adapter: 'custom' },
    ]);
    expect(await s.detail(String(id))).toMatchObject({
      overallScore: null,
      benchmarks: [],
      history: [],
    });
  });
  it('saves a real zero or low reported target attainment as-is, without elevating it to measured skill', async () => {
    const { service: s, assessments } = service();
    const result = await s.benchmark(String(id), manual);
    expect(result.status).toBe('assessed');
    expect(assessments.create).toHaveBeenCalledWith(
      expect.objectContaining({
        hobbyId: id,
        score: 30,
        source: 'owner_reported',
      }),
    );
    expect(result.assessment).not.toHaveProperty('evidenceHash');
  });
  it('does not save identical evidence twice', async () => {
    const { service: s, assessments } = service();
    assessments.findOne.mockImplementation((filter) =>
      chain(filter.evidenceHash ? { score: 30 } : null),
    );
    expect(await s.benchmark(String(id), manual)).toMatchObject({
      status: 'already_assessed',
    });
    expect(assessments.create).not.toHaveBeenCalled();
  });
  it('rejects a repeated custom assessment after only two sessions at the service boundary', async () => {
    const { service: s, assessments } = service(false, [], 2);
    const latest = {
      _id: new Types.ObjectId(),
      benchmarkKey: 'custom-v1',
      benchmarkLabel: 'Custom',
      score: 30,
      source: 'owner_reported',
      assessedAt: new Date(),
      nextPractice: 'Practise',
      findings: [],
      metrics: [],
    };
    assessments.findOne.mockImplementation((filter) =>
      chain(filter.assessedAt ? latest : null),
    );
    await expect(
      s.benchmark(String(id), {
        ...manual,
        cycleId: progressCycle(
          String(id),
          latest as Parameters<typeof progressCycle>[1],
          2,
        ).cycleId,
      }),
    ).rejects.toThrow('Complete 1 more');
    expect(assessments.create).not.toHaveBeenCalled();
  });
  it('preserves archived history and rejects new ratings for archived hobbies', async () => {
    const { service: s } = service(true);
    expect(await s.detail(String(id))).toMatchObject({ archived: true });
    await expect(s.benchmark(String(id), manual)).rejects.toThrow(
      'Archived hobbies are read-only',
    );
  });
  it('compares only the same benchmark; no unrelated overall rating', async () => {
    const now = new Date();
    const { service: s } = service(false, [
      {
        benchmarkKey: 'a',
        benchmarkLabel: 'A',
        source: 'recording_measured',
        score: 40,
        assessedAt: now,
      },
      {
        benchmarkKey: 'b',
        benchmarkLabel: 'B',
        source: 'owner_reported',
        score: 100,
        assessedAt: now,
      },
      {
        benchmarkKey: 'a',
        benchmarkLabel: 'A',
        source: 'recording_measured',
        score: 60,
        assessedAt: new Date(now.getTime() - 86400000),
      },
    ]);
    expect(await s.detail(String(id))).toMatchObject({
      overallScore: null,
      benchmarks: [
        { benchmarkKey: 'a', score: 40, previousScore: 60, change: -20 },
        { benchmarkKey: 'b', score: 100, previousScore: null, change: null },
      ],
    });
  });
});
