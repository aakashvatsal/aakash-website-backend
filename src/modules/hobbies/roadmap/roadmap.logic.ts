export const DAY = 86_400_000;
export const dayKey = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

export function dateFromKey(key: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const date = new Date(key + 'T12:00:00+05:30');
  return Number.isFinite(date.getTime()) && dayKey(date) === key ? date : null;
}

export function timeline(input: {
  now: Date;
  deadline?: Date;
  target?: number;
  value?: number;
  baseline?: number;
  baselineAt?: Date;
  measuredAt?: Date;
}) {
  const { now, deadline, target, value, baseline, baselineAt, measuredAt } =
    input;
  const daysLeft = deadline
    ? Math.round((Date.parse(dayKey(deadline)) - Date.parse(dayKey(now))) / DAY)
    : null;
  const gap =
    target !== undefined && value !== undefined
      ? Math.max(0, target - value)
      : null;
  let status = 'needs_target';
  let plannedToday: number | null = null;
  let progress: number | null = null;
  let requiredPerWeek: number | null = null;
  if (target !== undefined && value !== undefined && baseline !== undefined) {
    progress =
      baseline >= target
        ? value >= target
          ? 100
          : 0
        : Math.round(
            Math.max(
              0,
              Math.min(100, ((value - baseline) / (target - baseline)) * 100),
            ),
          );
  }
  if (target !== undefined && deadline) {
    if (gap !== null && daysLeft !== null && daysLeft > 0)
      requiredPerWeek = Math.round((gap / (daysLeft / 7)) * 10) / 10;
    if (daysLeft !== null && daysLeft < 0) {
      status =
        value !== undefined &&
        value >= target &&
        measuredAt &&
        dayKey(measuredAt) <= dayKey(deadline)
          ? 'target_met'
          : 'deadline_passed';
    } else if (value === undefined || !measuredAt) status = 'needs_baseline';
    else if (now.getTime() - measuredAt.getTime() > 14 * DAY)
      status = 'retest_due';
    else if (value >= target) status = 'target_met';
    else if (baseline === undefined || !baselineAt || deadline <= baselineAt)
      status = 'building_baseline';
    else {
      const elapsed = Math.max(
        0,
        Math.min(
          1,
          (now.getTime() - baselineAt.getTime()) /
            (deadline.getTime() - baselineAt.getTime()),
        ),
      );
      plannedToday =
        Math.round((baseline + (target - baseline) * elapsed) * 10) / 10;
      status = value >= plannedToday ? 'on_checkpoint' : 'below_checkpoint';
    }
  }
  if (daysLeft !== null && daysLeft < 0 && status !== 'target_met')
    status = 'deadline_passed';
  const checkpoints =
    baseline !== undefined &&
    baselineAt &&
    target !== undefined &&
    deadline &&
    deadline > baselineAt
      ? [0.25, 0.5, 0.75, 1].map((fraction) => ({
          date: dayKey(
            new Date(
              baselineAt.getTime() +
                (deadline.getTime() - baselineAt.getTime()) * fraction,
            ),
          ),
          value:
            Math.round((baseline + (target - baseline) * fraction) * 10) / 10,
        }))
      : [];
  return {
    daysLeft,
    gap,
    status,
    plannedToday,
    progress,
    requiredPerWeek,
    checkpoints,
  };
}

export function splitMinutes(minutes: number, tasks: string[]) {
  const base = Math.floor(minutes / tasks.length);
  return tasks.map((task, i) => ({
    task,
    minutes: base + (i < minutes % tasks.length ? 1 : 0),
  }));
}
