import { dateFromKey, dayKey, splitMinutes, timeline } from './roadmap.logic';

const date = (key: string) => dateFromKey(key)!;
describe('deadline roadmap', () => {
  it('validates ISO dates and consistently uses India calendar days', () => {
    expect(dateFromKey('2027-02-30')).toBeNull();
    expect(dayKey(new Date('2027-01-01T19:00:00Z'))).toBe('2027-01-02');
  });
  it('never guesses ability or progress without evidence', () => {
    expect(
      timeline({
        now: date('2027-01-01'),
        deadline: date('2027-02-01'),
        target: 80,
      }),
    ).toMatchObject({ status: 'needs_baseline', gap: null, progress: null });
  });
  it('calculates checkpoints against a real common baseline', () => {
    const result = timeline({
      now: date('2027-01-15'),
      deadline: date('2027-01-29'),
      baseline: 40,
      baselineAt: date('2027-01-01'),
      value: 50,
      measuredAt: date('2027-01-15'),
      target: 80,
    });
    expect(result).toMatchObject({
      status: 'below_checkpoint',
      plannedToday: 60,
      progress: 25,
      gap: 30,
      daysLeft: 14,
      requiredPerWeek: 15,
    });
    expect(result.checkpoints.at(-1)).toEqual({
      date: '2027-01-29',
      value: 80,
    });
  });
  it('marks stale high scores for reassessment, not achievement', () => {
    expect(
      timeline({
        now: date('2027-01-19'),
        deadline: date('2027-02-01'),
        target: 80,
        value: 90,
        measuredAt: date('2027-01-01'),
      }).status,
    ).toBe('retest_due');
  });
  it('does not count a late result as on-time or recommend over an expired deadline', () => {
    expect(
      timeline({
        now: date('2027-02-02'),
        deadline: date('2027-02-01'),
        target: 80,
        value: 90,
        measuredAt: date('2027-02-02'),
      }).status,
    ).toBe('deadline_passed');
    expect(
      timeline({ now: date('2027-02-02'), deadline: date('2027-02-01') })
        .status,
    ).toBe('deadline_passed');
  });
  it('fits the exercise blocks in the actual session budget', () => {
    expect(splitMinutes(25, ['a', 'b', 'c']).map((s) => s.minutes)).toEqual([
      9, 8, 8,
    ]);
  });
});
