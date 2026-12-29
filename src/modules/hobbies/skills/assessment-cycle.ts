import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Model, Types } from 'mongoose';
import {
  HobbyPracticeSession,
  HobbyPracticeStatus,
} from '../schemas/hobby-practice-session.schema';
import { HobbySkillAssessment } from './skill-assessment.schema';
import { hashEvidence } from './skill-benchmarks';

export const SESSIONS_PER_ASSESSMENT = 3;
export const CHESS_CHECKPOINT_KEY = 'chess-rapid-checkpoint-v1';
export type AssessmentStamp = Pick<
  HobbySkillAssessment,
  | 'benchmarkKey'
  | 'benchmarkLabel'
  | 'score'
  | 'source'
  | 'assessedAt'
  | 'nextPractice'
  | 'findings'
  | 'metrics'
> & { _id: Types.ObjectId };
export function progressCycle(
  hobbyId: string,
  latest: AssessmentStamp | null,
  completed: number,
) {
  const required = latest ? SESSIONS_PER_ASSESSMENT : 0;
  const remaining = Math.max(0, required - completed);
  return {
    ready: remaining === 0,
    required,
    completed: Math.min(required, completed),
    remaining,
    cycleId: hashEvidence(
      'assessment-cycle-v2:' +
        hobbyId +
        ':' +
        (latest?._id.toString() ?? 'initial'),
    ),
    latest: latest
      ? {
          id: String(latest._id),
          benchmarkKey: latest.benchmarkKey,
          benchmarkLabel: latest.benchmarkLabel,
          score: latest.score,
          source: latest.source,
          assessedAt: latest.assessedAt,
        }
      : null,
  };
}
export async function getAssessmentCycle(
  assessments: Model<HobbySkillAssessment>,
  sessions: Model<HobbyPracticeSession>,
  hobbyId: Types.ObjectId,
  now = new Date(),
) {
  const latest = await assessments
    .findOne({ hobbyId, assessedAt: { $lte: now } })
    .sort({ assessedAt: -1, _id: -1 })
    .lean()
    .exec();
  const count = latest
    ? await sessions.countDocuments({
        hobbyId,
        status: HobbyPracticeStatus.COMPLETED,
        ownerConfirmed: true,
        durationMinutes: { $gt: 0 },
        $or: [
          { endedAt: { $gt: latest.assessedAt, $lte: now } },
          {
            endedAt: null,
            startedAt: { $gt: latest.assessedAt, $lte: now },
          },
        ],
      })
    : 0;
  return { ...progressCycle(String(hobbyId), latest, count), record: latest };
}
export function verifyCycle(
  cycle: ReturnType<typeof progressCycle>,
  supplied?: string,
) {
  if (!cycle.ready)
    throw new ConflictException(
      'Complete ' +
        cycle.remaining +
        ' more confirmed practice session(s) before your next assessment.',
    );
  if (!supplied || supplied !== cycle.cycleId)
    throw new BadRequestException(
      'Assessment changed or expired. Refresh Skill Intelligence before submitting.',
    );
}
