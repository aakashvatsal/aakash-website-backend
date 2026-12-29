import {
  adapterFor,
  gradeBenchmark,
  gradeSpanish,
  gradeStory,
  measurePitch,
  publicSpanishQuiz,
  readPcmWav,
  STORY_CRITERIA,
} from './skill-benchmarks';

function wav(hz: number, volume = 0.35) {
  const rate = 16000,
    n = rate * 5,
    buffer = Buffer.alloc(44 + n * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    buffer.writeInt16LE(
      Math.round(32767 * volume * Math.sin((2 * Math.PI * hz * i) / rate)),
      44 + i * 2,
    );
  return buffer;
}

describe('Skill Intelligence benchmark policy', () => {
  it('supports newly added hobbies without inventing skill adapters', () => {
    expect(adapterFor('voice-singing')).toBe('voice');
    expect(adapterFor('chess')).toBe('chess');
    expect(adapterFor('pottery')).toBe('custom');
  });
  it('grades answer-key questions honestly including zero and does not expose solution keys', () => {
    const quiz = publicSpanishQuiz();
    expect(quiz.every((q) => !('correct' in q))).toBe(true);
    const correct = [
      'Buenos días',
      'soy',
      '¿Dónde está la estación?',
      'La',
      'hablamos',
      'I want water',
      'los libros',
      'está',
      '¿Cuánto cuesta?',
      'treinta',
      '¿Puedes ayudarme?',
      'gustan',
    ];
    const wrong = Object.fromEntries(
      quiz.map((q, i) => [q.id, q.choices.find((c) => c !== correct[i])!]),
    );
    expect(gradeSpanish(wrong).score).toBe(0);
    expect(
      gradeSpanish(Object.fromEntries(quiz.map((q, i) => [q.id, correct[i]])))
        .score,
    ).toBe(100);
    expect(() => gradeSpanish({ q01: 'Buenos días' })).toThrow('Answer all');
  });
  it('labels manual metrics as owner reported and isolates different benchmark protocols', () => {
    const input = {
      name: 'Practice accuracy',
      protocol: 'Twenty attempts on the same exercise',
      unit: '%',
      direction: 'higher' as const,
      target: 80,
      measured: 20,
      evidence: 'Manually recorded four correct attempts out of twenty',
    };
    const r = gradeBenchmark(input);
    expect(r.score).toBe(25);
    expect(r.source).toBe('owner_reported');
    expect(gradeBenchmark({ ...input, measured: 0 }).score).toBe(0);
    expect(gradeBenchmark({ ...input, measured: 60 }).benchmarkKey).toBe(
      r.benchmarkKey,
    );
    expect(gradeBenchmark({ ...input, target: 100 }).benchmarkKey).not.toBe(
      r.benchmarkKey,
    );
    expect(
      gradeBenchmark({ ...input, direction: 'lower', target: 20, measured: 80 })
        .score,
    ).toBe(25);
  });
  it('scores AI rubric without inflation only if each finding cites real text', () => {
    const text = 'The door slammed in the alley. Mira looked down.';
    const result = {
      criteria: STORY_CRITERIA.map((c) => ({
        id: c.id,
        score: 1,
        quote: 'The door slammed',
        rationale: 'Limited scene evidence.',
        improvement: 'Clarify the stakes.',
      })),
    };
    const rating = gradeStory(text, result, 'test-model');
    expect(rating.source).toBe('ai_review');
    expect(rating.score).toBe(25);
    expect(() =>
      gradeStory(
        text,
        {
          criteria: result.criteria.map((r, i) => ({
            ...r,
            quote: i === 0 ? 'Invented quotation' : r.quote,
          })),
        },
        'test-model',
      ),
    ).toThrow('reliable evidence');
    expect(gradeStory(text, result, 'another-model').benchmarkKey).not.toBe(
      rating.benchmarkKey,
    );
  });
  it('rejects invalid audio formats before scoring', () => {
    expect(() => readPcmWav(Buffer.from('invalid'))).toThrow();
    expect(readPcmWav(wav(440)).sampleRate).toBe(16000);
  });
  it('measures an actual signal with pitchy, penalizes inaccurate pitch, and does not score silence', async () => {
    const correct = await measurePitch(wav(440), 'A4', 'voice');
    const wrong = await measurePitch(wav(415), 'A4', 'voice');
    expect(correct.score).toBeGreaterThan(95);
    expect(wrong.score).toBeLessThan(5);
    await expect(measurePitch(wav(440, 0), 'A4', 'voice')).rejects.toThrow(
      'Insufficient clear pitched audio',
    );
  });
});
