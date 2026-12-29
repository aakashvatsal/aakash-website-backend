import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { Hobby, HobbyStageStatus, HobbyStatus } from '../schemas/hobby.schema';
import {
  HobbyPracticeSession,
  HobbyPracticeStatus,
} from '../schemas/hobby-practice-session.schema';
import { HobbyReview } from '../schemas/hobby-review.schema';
import { HobbySkillAssessment } from '../skills/skill-assessment.schema';
import { adapterFor } from '../skills/skill-benchmarks';
import {
  getAssessmentCycle,
  CHESS_CHECKPOINT_KEY,
} from '../skills/assessment-cycle';
import { adaptiveLevel, SPANISH_LEVELS } from '../skills/spanish-progressive';
import { ChessAccount, ChessGame } from '../chess/chess.schemas';
import { coaching, safeUsername } from '../chess/chess-data';
import { Task, TaskSource } from '../../tasks/schemas/task.schema';
import { NowSource, NowStatus } from '../../now/schemas/now-status.schema';
import { RoadmapGoalDto } from './roadmap.dto';
import {
  DAY,
  dateFromKey,
  dayKey,
  splitMinutes,
  timeline,
} from './roadmap.logic';

type HobbyRow = Hobby & { _id: Types.ObjectId };
const playable = (h: Hobby) =>
  [HobbyStatus.ACTIVE, HobbyStatus.MAINTENANCE].includes(h.status) &&
  h.isActive &&
  !h.isArchived;
const baselineInstructions: Record<string, string> = {
  guitar:
    'Record one sustained guitar note in Skill Intelligence; this measures pitch stability, not playing proficiency.',
  voice:
    'Record a comfortable sustained note in Skill Intelligence; do not strain your voice.',
  spanish: 'Take the Spanish foundation quiz without looking up the answers.',
  storytelling:
    'Write a 150–250-word scene and submit it for rubric assessment.',
  custom:
    'Define one repeatable, observable benchmark in Skill Intelligence; record the result honestly.',
  chess: 'Sync Chess.com and review a completed rated rapid game.',
};

@Injectable()
export class HobbyRoadmapService {
  constructor(
    @InjectModel(Hobby.name) private readonly hobbies: Model<Hobby>,
    @InjectModel(HobbyPracticeSession.name)
    private readonly sessions: Model<HobbyPracticeSession>,
    @InjectModel(HobbyReview.name) private readonly reviews: Model<HobbyReview>,
    @InjectModel(HobbySkillAssessment.name)
    private readonly assessments: Model<HobbySkillAssessment>,
    @InjectModel(ChessAccount.name)
    private readonly accounts: Model<ChessAccount>,
    @InjectModel(ChessGame.name) private readonly games: Model<ChessGame>,
    @InjectModel(Task.name) private readonly tasks: Model<Task>,
    @InjectModel(NowStatus.name) private readonly nowStatuses: Model<NowStatus>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private username() {
    return safeUsername(process.env.CHESS_COM_USERNAME || 'aakashvatsal');
  }
  private async chessRating() {
    const account = await this.accounts
      .findOne({ username: this.username() })
      .lean();
    const rapid = account?.ratings?.rapid;
    return rapid
      ? {
          value: rapid.rating,
          measuredAt: rapid.date
            ? new Date(rapid.date * 1000)
            : account?.syncedAt,
          label: 'Chess.com rapid rating',
          source: 'chess_com',
          key: 'chess-rapid',
          limitation:
            'Official rating, not a guaranteed forecast. Sync regularly.',
        }
      : null;
  }

  async list() {
    const hobbies = await this.hobbies
      .find({ isArchived: false })
      .sort({ status: 1, seasonOrder: 1, name: 1 })
      .lean();
    const items = await Promise.all(hobbies.map((h) => this.card(h)));
    const activeSession = await this.sessions
      .findOne({ status: HobbyPracticeStatus.IN_PROGRESS })
      .lean();
    const priority = {
      needs_baseline: 0,
      retest_due: 1,
      awaiting_practice: 2,
      below_checkpoint: 2,
      deadline_passed: 3,
      needs_target: 4,
      building_baseline: 5,
      on_checkpoint: 6,
      target_met: 7,
    } as Record<string, number>;
    const ready = items.filter(
      (h) =>
        h.canPractice &&
        (h.assessmentCycle.ready ||
          (h.weeklyMinutes > h.minutesThisWeek &&
            h.weeklySessions > h.sessionsThisWeek)) &&
        h.timeline.status !== 'deadline_passed',
    );
    ready.sort(
      (a, b) =>
        Number(b.assessmentCycle.ready) - Number(a.assessmentCycle.ready) ||
        (priority[a.timeline.status] ?? 9) -
          (priority[b.timeline.status] ?? 9) ||
        (a.timeline.daysLeft ?? 99999) - (b.timeline.daysLeft ?? 99999),
    );
    return {
      items,
      activeSession,
      recommendedId: ready[0]?.id ?? null,
      generatedAt: new Date(),
    };
  }

  async card(h: HobbyRow, now = new Date()) {
    const adapter = adapterFor(h.slug, h.name);
    const reset = h.roadmapResetAt;
    const history = await this.assessments
      .find({
        hobbyId: h._id,
        ...(reset ? { assessedAt: { $gte: reset } } : {}),
      })
      .sort({ assessedAt: -1, _id: -1 })
      .limit(150)
      .lean();
    const byKey = new Map<string, (typeof history)[number]>();
    for (const a of history)
      if (!byKey.has(a.benchmarkKey)) byKey.set(a.benchmarkKey, a);
    const rating = adapter === 'chess' ? await this.chessRating() : null;
    const cycle = await getAssessmentCycle(
      this.assessments,
      this.sessions,
      h._id,
      now,
    );
    const options: Array<{
      key: string;
      label: string;
      value: number | null;
      source: string;
      measuredAt?: Date;
      limitation: string;
    }> = [...byKey.values()]
      .filter((a) => a.benchmarkKey !== CHESS_CHECKPOINT_KEY)
      .map((a) => ({
        key: a.benchmarkKey,
        label: a.benchmarkLabel,
        value: a.score,
        source: a.source,
        measuredAt: a.assessedAt,
        limitation: a.limitation,
      }));
    if (adapter === 'chess')
      options.unshift({
        key: 'chess-rapid',
        label: 'Chess.com rapid rating',
        value: rating?.value ?? null,
        source: 'chess_com',
        measuredAt: rating?.measuredAt,
        limitation: rating?.limitation ?? 'Not synced yet.',
      });
    // Never compare unlike scores to infer a broad proficiency.
    const key =
      h.roadmapBenchmarkKey ??
      (adapter === 'chess' ? 'chess-rapid' : undefined);
    const target = h.roadmapTarget;
    const selected = key ? byKey.get(key) : history[0];
    const evidence =
      key === 'chess-rapid'
        ? rating
        : selected
          ? {
              key: selected.benchmarkKey,
              label: selected.benchmarkLabel,
              value: selected.score,
              source: selected.source,
              measuredAt: selected.assessedAt,
              limitation: selected.limitation,
            }
          : null;
    let baseline = h.roadmapBaselineValue;
    let baselineAt = h.roadmapBaselineAt;
    if (key && baseline === undefined && key !== 'chess-rapid') {
      const after = h.roadmapGoalSetAt ?? reset;
      const first = await this.assessments
        .findOne({
          hobbyId: h._id,
          benchmarkKey: key,
          ...(after ? { assessedAt: { $gte: after } } : {}),
        })
        .sort({ assessedAt: 1, _id: 1 })
        .lean();
      if (first) {
        baseline = first.score;
        baselineAt = first.assessedAt;
      }
    }
    if (key === 'chess-rapid' && baseline === undefined && rating) {
      // After reset, preserve imported games but establish a new local baseline.
      const first = await this.games
        .findOne({
          username: this.username(),
          timeClass: 'rapid',
          rated: true,
          rating: { $exists: true },
          ...(reset ? { endedAt: { $gte: reset } } : {}),
        })
        .sort({ endedAt: 1 })
        .lean();
      baseline = first?.rating ?? rating.value;
      baselineAt = first?.endedAt ?? rating.measuredAt;
    }
    const state = timeline({
      now,
      deadline: h.targetDate,
      target,
      value: evidence?.value,
      measuredAt: evidence?.measuredAt,
      baseline,
      baselineAt,
    });
    const today = dateFromKey(dayKey(now))!;
    const weekday = (today.getUTCDay() + 6) % 7;
    const weekStart = new Date(today.getTime() - weekday * DAY - 12 * 3600000);
    const since = reset && reset > weekStart ? reset : weekStart;
    const completed = await this.sessions
      .find({
        hobbyId: h._id,
        status: HobbyPracticeStatus.COMPLETED,
        ownerConfirmed: true,
        startedAt: { $gte: since, $lte: now },
      })
      .select('durationMinutes startedAt')
      .lean();
    const minutesThisWeek = completed.reduce(
      (sum, s) => sum + (s.durationMinutes || 0),
      0,
    );
    const weeklyMinutes = h.weeklyTargetMinutes || 0;
    const weeklySessions = h.targetSessionsPerWeek || 0;
    const minutes = Math.max(
      5,
      Math.min(
        180,
        h.recommendedSessionMinutes ||
          Math.ceil(weeklyMinutes / Math.max(1, weeklySessions)) ||
          20,
        weeklyMinutes > minutesThisWeek ? weeklyMinutes - minutesThisWeek : 180,
      ),
    );
    let focus = 'Establish your baseline';
    let reason =
      'No comparable assessment yet. Practice time is not evidence of ability.';
    let tasks = [
      baselineInstructions[adapter],
      'Save the result and note the conditions so the next test is comparable.',
    ];
    let assessment = true;
    if (adapter === 'chess' && rating) {
      const sample = await this.games
        .find({ username: this.username(), rated: true, timeClass: 'rapid' })
        .sort({ endedAt: -1 })
        .limit(30)
        .lean();
      const advice = coaching(sample).advice[0];
      focus = advice.title;
      reason = advice.reason;
      tasks = [
        'Calculate forcing moves in 2–3 tactical positions.',
        advice.exercise,
        'Write one mistake and one concrete rule from a completed game.',
      ];
      assessment = false;
    }
    // Assessments use a portfolio-wide per-hobby cycle, not a weekly count or elapsed days.
    if (cycle.ready) {
      assessment = true;
      const last = cycle.record;
      focus = last ? 'Reassess your current skill' : 'Establish your baseline';
      reason = last
        ? 'Three confirmed practice sessions completed. Measure again before adjusting the score.'
        : 'No recorded assessment yet. Establish real evidence first.';
      if (adapter === 'spanish') {
        const lastSpanish = history.find((a) =>
          /^(spanish-foundation-v1|spanish-progress-v2-l[1-3])$/.test(
            a.benchmarkKey,
          ),
        );
        const level = adaptiveLevel(lastSpanish);
        focus = 'Spanish assessment · ' + SPANISH_LEVELS[level - 1];
        tasks = [
          'Take the new Spanish quiz without looking up answers.',
          'Review missed topics and use them for the next three practice sessions.',
        ];
      } else if (adapter === 'chess') {
        focus = 'Record your rapid rating checkpoint';
        tasks = [
          'Sync completed rated rapid games in Chess Intelligence.',
          'Record the official rating checkpoint in Skill Intelligence. Review a completed game.',
        ];
      } else {
        if (last) focus = 'Reassess ' + last.benchmarkLabel;
        tasks = [
          last
            ? 'Repeat the same benchmark under comparable conditions: ' +
              last.protocol
            : baselineInstructions[adapter],
          'Save the assessment result. Compare against the same benchmark, not different task difficulty.',
        ];
      }
    } else {
      assessment = false;
      const last = cycle.record;
      const step = cycle.completed + 1;
      const mode =
        step === 1
          ? 'Review weaknesses'
          : step === 2
            ? 'Apply in new examples'
            : 'Independent practice';
      if (adapter === 'chess') {
        focus = mode + ' · ' + focus;
        reason +=
          ' ' +
          cycle.completed +
          '/3 completed sessions toward your next official rating checkpoint.';
      } else {
        const finding = last?.findings
          ?.filter((f) => f.improvement)
          .sort(
            (a, b) =>
              (a.score !== undefined && a.outOf ? a.score / a.outOf : 1) -
              (b.score !== undefined && b.outOf ? b.score / b.outOf : 1),
          )[0];
        focus = mode + (last ? ' · ' + last.benchmarkLabel : '');
        reason =
          cycle.completed +
          '/3 confirmed practice sessions since assessment. ' +
          (last ? 'Last task score ' + last.score + '/100. ' : '') +
          'The score remains unchanged until you submit new evidence.';
        const weakness =
          finding?.improvement ||
          last?.nextPractice ||
          'Practise one clearly defined skill.';
        const challenge =
          last && last.score < 50
            ? 'Simplify the task, isolate the weakest component and use slow, accurate repetitions.'
            : last && last.score >= 80
              ? 'Increase challenge gradually with fresh examples or controlled complexity; keep the measured benchmark comparable.'
              : 'Repeat the target skill with deliberate corrections and gradually remove prompts.';
        tasks = [
          weakness,
          step === 1
            ? challenge
            : step === 2
              ? 'Apply the same skill to new examples without copying answers. ' +
                challenge
              : 'Perform an independent practice attempt under test-like conditions without submitting an assessment yet.',
          'Log real practice and one observation for the next assessment.',
        ];
      }
    }
    if (!cycle.ready && state.status === 'retest_due')
      state.status = 'awaiting_practice';
    if (state.status === 'deadline_passed')
      reason +=
        ' Deadline passed; revise your target date before scheduling more sessions.';
    if (state.status === 'below_checkpoint')
      reason +=
        ' Current evidence is below the linear milestone. Review feasibility or adjust the practice budget; no guaranteed rate of improvement.';
    if (state.status === 'target_met')
      reason += ' Target recorded; confirm retention before raising the goal.';
    const deadline = h.targetDate ? dayKey(h.targetDate) : '';
    return {
      id: String(h._id),
      name: h.name,
      adapter,
      status: h.status,
      canPractice: playable(h),
      goal: h.goal ?? '',
      deadline,
      benchmarkKey: key ?? '',
      target: target ?? null,
      options,
      evidence,
      baseline: baseline ?? null,
      baselineAt: baselineAt ?? null,
      timeline: state,
      weeklyMinutes,
      weeklySessions,
      minutesThisWeek,
      sessionsThisWeek: completed.length,
      next: {
        focus,
        reason,
        minutes,
        steps: splitMinutes(minutes, tasks),
        assessment,
      },
      resetAt: reset ?? null,
      assessmentCycle: {
        ready: cycle.ready,
        completed: cycle.completed,
        required: cycle.required,
        remaining: cycle.remaining,
        latest: cycle.latest,
        change: cycle.latest
          ? (() => {
              const previous = history.find(
                (a) =>
                  a.benchmarkKey === cycle.latest?.benchmarkKey &&
                  String(a._id) !== cycle.latest?.id &&
                  a.assessedAt <= cycle.latest.assessedAt,
              );
              return previous ? cycle.latest.score - previous.score : null;
            })()
          : null,
      },
    };
  }

  async setGoal(id: string, dto: RoadmapGoalDto) {
    if (!Types.ObjectId.isValid(id))
      throw new BadRequestException('Invalid hobby.');
    const h = await this.hobbies.findOne({ _id: id, isArchived: false });
    if (!h) throw new NotFoundException('Hobby not found.');
    const date = dateFromKey(dto.deadline);
    if (!date || dayKey(date) < dayKey(new Date()))
      throw new BadRequestException('Choose today or a future deadline (IST).');
    if (
      !dto.goal.trim() ||
      dto.weeklyMinutes < dto.weeklySessions * 5 ||
      dto.weeklyMinutes > dto.weeklySessions * 180
    )
      throw new BadRequestException(
        'Provide a goal and 5–180 minutes per planned session.',
      );
    if (
      Boolean(dto.benchmarkKey) !==
      (dto.target !== undefined && dto.target !== null)
    )
      throw new BadRequestException(
        'Choose both a benchmark and target value, or leave both unset.',
      );
    const key = dto.benchmarkKey || undefined;
    let value: number | undefined;
    if (key === 'chess-rapid') {
      if (
        adapterFor(h.slug, h.name) !== 'chess' ||
        dto.target! < 100 ||
        dto.target! > 3500 ||
        !Number.isInteger(dto.target)
      )
        throw new BadRequestException(
          'Rapid rating target must be an integer from 100 to 3500.',
        );
      const rating = await this.chessRating();
      value = rating?.value;
    } else if (key) {
      if (dto.target! < 1 || dto.target! > 100)
        throw new BadRequestException('Benchmark score target must be 1–100.');
      const row = await this.assessments
        .findOne({ hobbyId: h._id, benchmarkKey: key })
        .sort({ assessedAt: -1 })
        .lean();
      if (!row && key !== h.roadmapBenchmarkKey)
        throw new BadRequestException('Complete this benchmark first.');
      value = row?.score;
    }
    const changed =
      h.roadmapBenchmarkKey !== key ||
      h.roadmapTarget !== dto.target ||
      !h.targetDate ||
      dayKey(h.targetDate) !== dto.deadline;
    h.goal = dto.goal.trim();
    h.targetDate = date;
    h.weeklyTargetMinutes = dto.weeklyMinutes;
    h.targetSessionsPerWeek = dto.weeklySessions;
    h.recommendedSessionMinutes = Math.ceil(
      dto.weeklyMinutes / dto.weeklySessions,
    );
    h.targetHorizonWeeks = Math.max(
      1,
      Math.min(104, Math.ceil((date.getTime() - Date.now()) / (7 * DAY))),
    );
    h.roadmapBenchmarkKey = key;
    h.roadmapTarget = dto.target ?? undefined;
    if (changed) {
      h.roadmapGoalSetAt = new Date();
      h.roadmapBaselineValue = value;
      h.roadmapBaselineAt = value === undefined ? undefined : new Date();
    }
    // A stored baseline is taken at goal-setting time; evidence date is reported separately.
    await h.save();
    return this.card(h.toObject());
  }

  private taskFilter() {
    return {
      source: TaskSource.HSAKAA,
      sourceExternalId: /^(hobby-plan|hobby-practice):[a-f\d]{24}:/i,
      area: 'Hobbies',
    };
  }

  async preview() {
    const [
      hobbies,
      sessions,
      reviews,
      skillAssessments,
      generatedTasks,
      hobbyNowRecords,
      activeSessions,
    ] = await Promise.all([
      this.hobbies.countDocuments(),
      this.sessions.countDocuments(),
      this.reviews.countDocuments(),
      this.assessments.countDocuments(),
      this.tasks.countDocuments(this.taskFilter()),
      this.nowStatuses.countDocuments({ source: NowSource.HOBBY }),
      this.sessions.countDocuments({ status: HobbyPracticeStatus.IN_PROGRESS }),
    ]);
    return {
      hobbies,
      sessions,
      reviews,
      skillAssessments,
      generatedTasks,
      hobbyNowRecords,
      activeSessions,
      chessHistoryKept: true,
    };
  }

  async reset(confirmation: string) {
    if (confirmation !== 'RESET HOBBIES')
      throw new BadRequestException('Type RESET HOBBIES to confirm.');
    if (await this.sessions.exists({ status: HobbyPracticeStatus.IN_PROGRESS }))
      throw new ConflictException('Finish your active practice session first.');
    const session = await this.connection.startSession();
    const now = new Date();
    let result: Record<string, number> = {};
    try {
      await session.withTransaction(async () => {
        if (
          await this.sessions
            .exists({ status: HobbyPracticeStatus.IN_PROGRESS })
            .session(session)
        )
          throw new ConflictException(
            'Finish your active practice session first.',
          );
        const hobbies = await this.hobbies.find().session(session);
        const rating = await this.accounts
          .findOne({ username: this.username() })
          .session(session)
          .lean();
        for (const hobby of hobbies) {
          const stages = [...(hobby.curriculum ?? [])].sort(
            (a, b) => a.order - b.order,
          );
          stages.forEach((stage, i) => {
            stage.status =
              i === 0 ? HobbyStageStatus.CURRENT : HobbyStageStatus.PENDING;
          });
          hobby.curriculum = stages;
          hobby.currentStageKey = stages[0]?.key;
          hobby.nextAction = stages[0]?.exercises?.[0] || undefined;
          hobby.currentSkillLevel = undefined;
          hobby.roadmapResetAt = now;
          hobby.roadmapGoalSetAt = now;
          hobby.roadmapBaselineValue =
            adapterFor(hobby.slug, hobby.name) === 'chess'
              ? rating?.ratings?.rapid?.rating
              : undefined;
          hobby.roadmapBaselineAt =
            hobby.roadmapBaselineValue === undefined ? undefined : now;
          await hobby.save({ session });
        }
        const sessions = await this.sessions
          .deleteMany({ status: { $ne: HobbyPracticeStatus.IN_PROGRESS } })
          .session(session);
        const reviews = await this.reviews.deleteMany({}).session(session);
        const assessments = await this.assessments
          .deleteMany({})
          .session(session);
        const tasks = await this.tasks
          .deleteMany(this.taskFilter())
          .session(session);
        const hobbyNow = await this.nowStatuses
          .deleteMany({ source: NowSource.HOBBY })
          .session(session);
        result = {
          hobbiesKept: hobbies.length,
          sessionsDeleted: sessions.deletedCount,
          reviewsDeleted: reviews.deletedCount,
          assessmentsDeleted: assessments.deletedCount,
          tasksDeleted: tasks.deletedCount,
          hobbyNowDeleted: hobbyNow.deletedCount,
        };
      });
    } finally {
      await session.endSession();
    }
    return { ...result, chessHistoryKept: true, resetAt: now };
  }
}
