import { BadRequestException } from '@nestjs/common';
import type {
  CustomBenchmarkConfig,
  SkillFinding,
  SkillMetric,
  SkillSource,
} from './skill-assessment.schema';
import { createHash } from 'node:crypto';

export type Rating = {
  benchmarkKey: string;
  benchmarkLabel: string;
  protocol: string;
  source: SkillSource;
  score: number;
  metrics: SkillMetric[];
  findings: SkillFinding[];
  limitation: string;
  nextPractice: string;
  customConfig?: CustomBenchmarkConfig;
};
export const hashEvidence = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
export const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export function adapterFor(slug: string, name = '') {
  const key = slug.toLowerCase().trim();
  const label = name.toLowerCase().trim();
  if (key === 'chess' || label === 'chess') return 'chess';
  if (key === 'guitar' || label === 'guitar') return 'guitar';
  if (
    key === 'voice-singing' ||
    label === 'voice improvement' ||
    key === 'voice-improvement'
  )
    return 'voice';
  if (key === 'spanish' || label === 'spanish') return 'spanish';
  if (key === 'storytelling' || label === 'storytelling') return 'storytelling';
  return 'custom';
}
export const GUITAR_NOTES = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'];
export const VOICE_NOTES = [
  'C3',
  'D3',
  'E3',
  'F3',
  'G3',
  'A3',
  'B3',
  'C4',
  'D4',
  'E4',
  'F4',
  'G4',
  'A4',
];
export const noteFrequency = (note: string) => {
  const pitch = /^([A-G])([2-4])$/.exec(note);
  if (!pitch) throw new BadRequestException('Invalid benchmark note.');
  const semitones: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  const midi = (Number(pitch[2]) + 1) * 12 + semitones[pitch[1]];
  return 440 * 2 ** ((midi - 69) / 12);
};

const QUESTIONS = [
  {
    id: 'q01',
    prompt: 'Choose the natural translation of “Good morning”.',
    choices: ['Buenas noches', 'Buenos días', 'Buenas tardes', 'Hasta mañana'],
    correct: 'Buenos días',
    topic: 'Everyday greetings',
  },
  {
    id: 'q02',
    prompt: 'Complete: Yo ___ de India.',
    choices: ['es', 'eres', 'soy', 'son'],
    correct: 'soy',
    topic: 'Present tense of ser',
  },
  {
    id: 'q03',
    prompt: 'Which phrase means “Where is the station?”',
    choices: [
      '¿Cuánto cuesta?',
      '¿Dónde está la estación?',
      '¿Qué hora es?',
      '¿Cómo estás?',
    ],
    correct: '¿Dónde está la estación?',
    topic: 'Travel questions',
  },
  {
    id: 'q04',
    prompt: 'Choose the correct article: ___ casa.',
    choices: ['El', 'Los', 'Las', 'La'],
    correct: 'La',
    topic: 'Noun gender',
  },
  {
    id: 'q05',
    prompt: 'Complete: Nosotros ___ español.',
    choices: ['habla', 'hablan', 'hablamos', 'hablo'],
    correct: 'hablamos',
    topic: 'Regular present tense',
  },
  {
    id: 'q06',
    prompt: '“Quiero agua” means…',
    choices: [
      'I have water',
      'I want water',
      'I drink coffee',
      'I need a ticket',
    ],
    correct: 'I want water',
    topic: 'Everyday requests',
  },
  {
    id: 'q07',
    prompt: 'Select the correct plural of “el libro”.',
    choices: ['la libros', 'los libros', 'las libro', 'el libros'],
    correct: 'los libros',
    topic: 'Plural agreement',
  },
  {
    id: 'q08',
    prompt: 'Complete: Ella ___ cansada hoy.',
    choices: ['está', 'estoy', 'son', 'estamos'],
    correct: 'está',
    topic: 'Present tense of estar',
  },
  {
    id: 'q09',
    prompt: 'Which phrase asks “How much does it cost?”',
    choices: [
      '¿Cuántos años tienes?',
      '¿Dónde vives?',
      '¿Cuánto cuesta?',
      '¿Qué haces?',
    ],
    correct: '¿Cuánto cuesta?',
    topic: 'Shopping',
  },
  {
    id: 'q10',
    prompt: 'Complete: Tengo ___ años. (30)',
    choices: ['trece', 'treinta', 'tres', 'trescientos'],
    correct: 'treinta',
    topic: 'Numbers',
  },
  {
    id: 'q11',
    prompt: 'Choose the natural way to ask “Can you help me?”',
    choices: [
      '¿Puedes ayudarme?',
      '¿Puedo sentarme?',
      '¿Quieres viajar?',
      '¿Sabes cocinar?',
    ],
    correct: '¿Puedes ayudarme?',
    topic: 'Polite requests',
  },
  {
    id: 'q12',
    prompt: 'Complete: Me ___ los libros.',
    choices: ['gusta', 'gustan', 'gustas', 'gustamos'],
    correct: 'gustan',
    topic: 'Agreement with gustar',
  },
];
export const publicSpanishQuiz = () =>
  QUESTIONS.map(({ id, prompt, choices, topic }) => ({
    id,
    prompt,
    choices,
    topic,
  }));
export function gradeSpanish(answers: Record<string, string>): Rating {
  if (
    Object.keys(answers).length !== QUESTIONS.length ||
    QUESTIONS.some((q) => !q.choices.includes(answers[q.id]))
  ) {
    throw new BadRequestException(
      'Answer all 12 questions using the provided choices.',
    );
  }
  const missed = QUESTIONS.filter((q) => answers[q.id] !== q.correct);
  return {
    benchmarkKey: 'spanish-foundation-v1',
    benchmarkLabel: 'Spanish foundation quiz',
    protocol:
      '12 fixed multiple-choice reading, vocabulary and grammar questions; 1 point per correct answer.',
    source: 'answer_key',
    score: clamp(((QUESTIONS.length - missed.length) / QUESTIONS.length) * 100),
    metrics: [
      {
        label: 'Correct answers',
        value: QUESTIONS.length - missed.length,
        unit: '/12',
      },
      { label: 'Incorrect answers', value: missed.length, unit: 'questions' },
    ],
    findings: missed.map((q) => ({
      label: q.topic,
      evidence: 'Selected: ' + answers[q.id] + ' • Correct: ' + q.correct,
      improvement:
        'Revise ' +
        q.topic.toLowerCase() +
        ' then answer new examples without looking up the answer.',
    })),
    limitation:
      'Fixed foundation test, not a CEFR rating or proof of speaking fluency. Repeat scores can reflect memorisation.',
    nextPractice: missed.length
      ? 'Practise ' +
        [...new Set(missed.map((q) => q.topic))].slice(0, 3).join(', ') +
        ' before retesting.'
      : 'Try a new listening or spontaneous speaking assessment; this quiz cannot establish conversational proficiency.',
  };
}

export async function measurePitch(
  wav: Buffer,
  note: string,
  adapter: 'guitar' | 'voice',
): Promise<Rating> {
  const allowed = adapter === 'guitar' ? GUITAR_NOTES : VOICE_NOTES;
  if (!allowed.includes(note))
    throw new BadRequestException('Choose a supported target note.');
  const { samples, sampleRate } = readPcmWav(wav);
  const { PitchDetector } = await import('pitchy');
  const size = 2048,
    hop = 512,
    detector = PitchDetector.forFloat32Array(size);
  detector.minVolumeDecibels = -45;
  const targetHz = noteFrequency(note);
  const cents: number[] = [];
  let clipped = 0;
  for (const s of samples) if (Math.abs(s) >= 0.99) clipped++;
  if (clipped / samples.length > 0.02)
    throw new BadRequestException(
      'Recording clips. Lower the microphone level and record again.',
    );
  for (let i = 0; i + size <= samples.length; i += hop) {
    const frame = samples.subarray(i, i + size);
    const [hz, clarity] = detector.findPitch(frame, sampleRate);
    if (clarity >= 0.85 && Number.isFinite(hz) && hz >= 60 && hz <= 1200)
      cents.push(1200 * Math.log2(hz / targetHz));
  }
  if ((cents.length * hop) / sampleRate < 1.5)
    throw new BadRequestException(
      'Insufficient clear pitched audio; record one sustained note in a quiet room. No score was assigned.',
    );
  const tolerance = adapter === 'guitar' ? 25 : 35;
  const accurate = cents.filter((v) => Math.abs(v) <= tolerance).length;
  const sorted = cents.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const spread = cents.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
  const score = clamp((100 * accurate) / cents.length);
  return {
    benchmarkKey: adapter + '-sustained-' + note.toLowerCase() + '-v1',
    benchmarkLabel:
      (adapter === 'guitar'
        ? 'Single-string pitch accuracy'
        : 'Sustained vocal pitch') +
      ' · ' +
      note,
    protocol:
      '4–12 second mono PCM sample, minimum 1.5s clear voiced frames; % within ±' +
      tolerance +
      ' cents of ' +
      note +
      ' (A4=440 Hz).',
    source: 'recording_measured',
    score,
    metrics: [
      {
        label: 'Target pitch',
        value: Math.round(targetHz * 10) / 10,
        unit: 'Hz',
      },
      {
        label: 'Median deviation (negative = flat)',
        value: Math.round(median),
        unit: 'cents',
      },
      {
        label: 'Median pitch variation',
        value: Math.round(spread[Math.floor(spread.length / 2)]),
        unit: 'cents',
      },
      {
        label: 'Clear pitched sample',
        value: Math.round(((cents.length * hop) / sampleRate) * 10) / 10,
        unit: 'sec',
      },
    ],
    findings: [
      {
        label: 'On-target voiced frames',
        score,
        outOf: 100,
        evidence:
          accurate +
          ' of ' +
          cents.length +
          ' clear pitch frames within tolerance.',
        improvement:
          score < 70
            ? 'Match the target note slowly and repeat without forcing volume.'
            : 'Repeat the same benchmark with a consistent, comfortable sound.',
      },
    ],
    limitation:
      'Measures pitch of the submitted single-note recording, not chord technique, singing range, general technique, or instrument identity.',
    nextPractice:
      Math.abs(median) > tolerance
        ? 'Check the reference pitch and focus on correcting ' +
          (median < 0 ? 'flat' : 'sharp') +
          ' pitch.'
        : score < 80
          ? 'Practise a steady sustained note; avoid changing intensity.'
          : 'Repeat on another comfortable note; this score is limited to the selected benchmark.',
  };
}

/** Strict bounded PCM WAV parser: no arbitrary codecs, URLs or user-controlled commands. */
export function readPcmWav(buf: Buffer) {
  if (
    buf.length < 44 ||
    buf.length > 500000 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WAVE'
  )
    throw new BadRequestException(
      'Upload a valid PCM WAV recording under 500 KB.',
    );
  let rate = 0,
    channels = 0,
    bits = 0,
    encoding = 0,
    data: Buffer | undefined;
  for (let offset = 12; offset + 8 <= buf.length;) {
    const kind = buf.toString('ascii', offset, offset + 4),
      size = buf.readUInt32LE(offset + 4),
      start = offset + 8,
      end = start + size;
    if (end > buf.length)
      throw new BadRequestException('Truncated WAV recording.');
    if (kind === 'fmt ' && size >= 16) {
      encoding = buf.readUInt16LE(start);
      channels = buf.readUInt16LE(start + 2);
      rate = buf.readUInt32LE(start + 4);
      bits = buf.readUInt16LE(start + 14);
    }
    if (kind === 'data') data = buf.subarray(start, end);
    offset = end + (size % 2);
  }
  if (
    !data ||
    encoding !== 1 ||
    channels !== 1 ||
    bits !== 16 ||
    rate !== 16000 ||
    data.length % 2 ||
    data.length / (rate * 2) < 4 ||
    data.length / (rate * 2) > 12
  )
    throw new BadRequestException(
      'Record 4–12 seconds of mono 16 kHz, 16-bit PCM WAV audio.',
    );
  const samples = new Float32Array(data.length / 2);
  for (let i = 0; i < samples.length; i++)
    samples[i] = data.readInt16LE(i * 2) / 32768;
  return { samples, sampleRate: rate };
}

export const STORY_CRITERIA = [
  {
    id: 'scene',
    label: 'Scene construction',
    anchor:
      'A specific time/place and a character taking concrete action; not an abstract summary.',
  },
  {
    id: 'clarity',
    label: 'Clarity',
    anchor: 'A reader can follow who did what and why without guessing.',
  },
  {
    id: 'tension',
    label: 'Tension',
    anchor:
      'A concrete obstacle, conflict, question or stakes creates movement.',
  },
  {
    id: 'detail',
    label: 'Specific detail',
    anchor:
      'Specific sensory or observable details serve the scene rather than generic adjectives.',
  },
  {
    id: 'ending',
    label: 'Ending beat',
    anchor:
      'An ending action, consequence, realisation or payoff follows meaningfully from the scene.',
  },
] as const;
export type StoryResult = {
  criteria: {
    id: string;
    score: number;
    quote: string;
    rationale: string;
    improvement: string;
  }[];
};
export const STORY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['criteria'],
  properties: {
    criteria: {
      type: 'array',
      minItems: 5,
      maxItems: 5,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'score', 'quote', 'rationale', 'improvement'],
        properties: {
          id: { type: 'string', enum: STORY_CRITERIA.map((c) => c.id) },
          score: { type: 'integer', minimum: 0, maximum: 4 },
          quote: { type: 'string' },
          rationale: { type: 'string' },
          improvement: { type: 'string' },
        },
      },
    },
  },
};
export function gradeStory(
  text: string,
  result: StoryResult,
  model: string,
): Rating {
  const criteria = STORY_CRITERIA.map((c) => {
    const matches = result?.criteria?.filter((r) => r.id === c.id) ?? [];
    const r = matches[0];
    if (
      matches.length !== 1 ||
      !r ||
      !Number.isInteger(r.score) ||
      r.score < 0 ||
      r.score > 4 ||
      typeof r.quote !== 'string' ||
      r.quote.trim().length < 4 ||
      r.quote.length > 300 ||
      !text.includes(r.quote) ||
      typeof r.rationale !== 'string' ||
      !r.rationale.trim() ||
      typeof r.improvement !== 'string' ||
      !r.improvement.trim()
    )
      throw new BadRequestException(
        'The model did not return reliable evidence for every criterion. No score saved; try another review.',
      );
    return {
      label: c.label,
      score: r.score,
      outOf: 4,
      evidence: '“' + r.quote + '” — ' + r.rationale.slice(0, 500),
      improvement: r.improvement.slice(0, 500),
    };
  });
  const weakest = [...criteria].sort((a, b) => a.score - b.score)[0];
  return {
    benchmarkKey: 'story-scene-v1-' + hashEvidence(model).slice(0, 12),
    benchmarkLabel: 'Written scene rubric',
    protocol:
      '150–250 word scene assessed against 5 explicit criteria, each 0–4 (0 absent, 1 weak, 2 partial, 3 effective, 4 exceptional). Model: ' +
      model,
    source: 'ai_review',
    score: clamp((criteria.reduce((sum, c) => sum + c.score, 0) / 20) * 100),
    metrics: [
      {
        label: 'Words submitted',
        value: text.trim().split(/\s+/).length,
        unit: 'words',
      },
    ],
    findings: criteria,
    limitation:
      'Text-only AI rubric judgment, not an objective or population-normed storytelling score. Quotes must be present in your submitted scene. No voice or audience performance is assessed.',
    nextPractice: weakest.label + ': ' + weakest.improvement,
  };
}

export function gradeBenchmark(input: {
  name: string;
  protocol: string;
  unit: string;
  direction: 'higher' | 'lower';
  target: number;
  measured: number;
  evidence: string;
}): Rating {
  const name = input.name.trim(),
    protocol = input.protocol.trim(),
    unit = input.unit.trim();
  if (
    name.length < 3 ||
    protocol.length < 10 ||
    !unit ||
    input.evidence.trim().length < 10 ||
    !Number.isFinite(input.target) ||
    input.target <= 0 ||
    !Number.isFinite(input.measured) ||
    input.measured < 0 ||
    !['higher', 'lower'].includes(input.direction)
  )
    throw new BadRequestException(
      'Define a clear benchmark, positive target, actual measurement and evidence.',
    );
  const score = clamp(
    (input.direction === 'higher'
      ? input.measured / input.target
      : input.measured === 0
        ? 1
        : input.target / input.measured) * 100,
  );
  const key = hashEvidence(
    JSON.stringify([name, protocol, unit, input.direction, input.target]),
  ).slice(0, 24);
  return {
    benchmarkKey: 'custom-v1-' + key,
    customConfig: {
      name,
      protocol,
      unit,
      direction: input.direction,
      target: input.target,
    },
    benchmarkLabel: name,
    protocol,
    source: 'owner_reported',
    score,
    metrics: [
      { label: 'Reported measurement', value: input.measured, unit },
      { label: 'User-defined target', value: input.target, unit },
    ],
    findings: [
      {
        label: 'Evidence description (not verified)',
        evidence: input.evidence.trim(),
        improvement:
          score < 100
            ? 'Repeat the same benchmark and work toward the specified target.'
            : 'Target met according to the submitted measurement. Increase difficulty only if independently warranted.',
      },
    ],
    limitation:
      'Self-reported target attainment, not independently verified ability. A 100 only means the chosen target was reported met. Formula: ' +
      (input.direction === 'higher'
        ? 'min(100, 100 × measurement / target)'
        : 'min(100, 100 × target / measurement); zero is treated as target met.'),
    nextPractice:
      score < 100
        ? 'Use the same protocol and remeasure against the same target.'
        : 'Retest for consistency or define a separate harder benchmark.',
  };
}
