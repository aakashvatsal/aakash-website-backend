import { Types, Model } from 'mongoose';
import {
  getAssessmentCycle,
  progressCycle,
  verifyCycle,
} from './assessment-cycle';
import {
  adaptiveLevel,
  gradeProgressiveSpanish,
  spanishForm,
  spanishKey,
} from './spanish-progressive';
import {
  HobbyPracticeSession,
  HobbyPracticeStatus,
} from '../schemas/hobby-practice-session.schema';
import { HobbySkillAssessment } from './skill-assessment.schema';
const id = new Types.ObjectId();
const last = {
  _id: new Types.ObjectId(),
  benchmarkKey: 'spanish-foundation-v1',
  benchmarkLabel: 'Spanish',
  score: 75,
  source: 'answer_key' as const,
  assessedAt: new Date('2026-12-25'),
  nextPractice: 'Revise',
  findings: [],
  metrics: [],
};
describe('shared assessment cycle', () => {
  it('permits a first baseline, but locks the next attempt until exactly three sessions', () => {
    expect(progressCycle(String(id), null, 0)).toMatchObject({
      ready: true,
      required: 0,
    });
    const locked = progressCycle(String(id), last, 2);
    expect(locked).toMatchObject({
      ready: false,
      remaining: 1,
      completed: 2,
      required: 3,
    });
    expect(() => verifyCycle(locked, locked.cycleId)).toThrow(
      'Complete 1 more',
    );
    const unlocked = progressCycle(String(id), last, 3);
    expect(unlocked.ready).toBe(true);
    expect(() => verifyCycle(unlocked, 'wrong')).toThrow('Refresh');
    expect(() => verifyCycle(unlocked, unlocked.cycleId)).not.toThrow();
    expect(
      progressCycle(String(id), { ...last, _id: new Types.ObjectId() }, 0)
        .cycleId,
    ).not.toBe(unlocked.cycleId);
  });
  it('counts only positive, confirmed, completed sessions after the latest assessment and before now', async () => {
    const query = {
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(last),
    };
    const countDocuments = jest.fn().mockResolvedValue(2);
    await expect(
      getAssessmentCycle(
        {
          findOne: jest.fn().mockReturnValue(query),
        } as unknown as Model<HobbySkillAssessment>,
        { countDocuments } as unknown as Model<HobbyPracticeSession>,
        id,
        new Date('2026-12-30'),
      ),
    ).resolves.toMatchObject({ ready: false, remaining: 1 });
    expect(countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        hobbyId: id,
        status: HobbyPracticeStatus.COMPLETED,
        ownerConfirmed: true,
        durationMinutes: { $gt: 0 },
        $or: [
          { endedAt: { $gt: last.assessedAt, $lte: new Date('2026-12-30') } },
          {
            endedAt: null,
            startedAt: { $gt: last.assessedAt, $lte: new Date('2026-12-30') },
          },
        ],
      }),
    );
  });
  it('changes difficulty both ways and preserves original test as previous benchmark', () => {
    expect(adaptiveLevel(last)).toBe(1);
    expect(adaptiveLevel({ ...last, score: 90 })).toBe(2);
    expect(adaptiveLevel({ benchmarkKey: spanishKey(2), score: 40 })).toBe(1);
    expect(adaptiveLevel({ benchmarkKey: spanishKey(3), score: 100 })).toBe(3);
  });
  it('rotates question forms and grades exact answers, including real decline', () => {
    for (const level of [1, 2, 3])
      for (const sequence of [0, 1, 2]) {
        const q = spanishForm(level, sequence, 'cycle');
        expect(q).toHaveLength(10);
        expect(
          q.every(
            (x) =>
              x.choices.length === 4 &&
              new Set(x.choices).size === 4 &&
              x.choices.includes(x.correct),
          ),
        ).toBe(true);
        const correct = Object.fromEntries(q.map((x) => [x.id, x.correct]));
        const wrong = Object.fromEntries(
          q.map((x) => [x.id, x.choices.find((c) => c !== x.correct)!]),
        );
        expect(
          gradeProgressiveSpanish(level, sequence, 'cycle', correct).score,
        ).toBe(100);
        expect(
          gradeProgressiveSpanish(level, sequence, 'cycle', wrong).score,
        ).toBe(0);
      }
    expect(spanishForm(1, 0, 'cycle')[0].id).not.toBe(
      spanishForm(1, 1, 'cycle')[0].id,
    );
    expect(() => gradeProgressiveSpanish(1, 0, 'cycle', {})).toThrow(
      'Answer every',
    );
  });
});
