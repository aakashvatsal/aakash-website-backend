import { BadRequestException } from '@nestjs/common';
import { hashEvidence, type Rating } from './skill-benchmarks';

type Q = [string, string, string, string, string, string];
// Each form covers the same ten topic slots at its level, but is not psychometrically equated.
const BANK: Q[][][] = [
  [
    [
      [
        'Greetings',
        'Good evening / good night',
        'Buenas noches',
        'Buenos días',
        'Hasta luego',
        'Mucho gusto',
      ],
      ['Ser', 'Yo ___ de Madrid.', 'soy', 'es', 'eres', 'somos'],
      [
        'Questions',
        'Where is the library?',
        '¿Dónde está la biblioteca?',
        '¿Cuánto cuesta?',
        '¿Qué hora es?',
        '¿Cómo te llamas?',
      ],
      ['Articles', '___ mesa es grande.', 'La', 'El', 'Los', 'Las'],
      [
        'Present tense',
        'Ellos ___ español.',
        'hablan',
        'hablo',
        'hablas',
        'hablamos',
      ],
      [
        'Requests',
        'Quiero un café.',
        'I want a coffee.',
        'I have a coffee.',
        'I sell coffee.',
        'I make tea.',
      ],
      [
        'Plural agreement',
        'Plural of el gato',
        'los gatos',
        'las gatos',
        'el gatos',
        'los gato',
      ],
      ['Estar', 'Nosotros ___ aquí.', 'estamos', 'están', 'estoy', 'estás'],
      ['Numbers', 'Veinticinco', '25', '15', '35', '52'],
      ['Gustar', 'Me ___ la música.', 'gusta', 'gustan', 'gusto', 'gustas'],
    ],
    [
      [
        'Greetings',
        'See you tomorrow',
        'Hasta mañana',
        'Buenos días',
        'De nada',
        'Buenas noches',
      ],
      ['Ser', 'Tú ___ estudiante.', 'eres', 'soy', 'es', 'son'],
      [
        'Questions',
        'Where do you live?',
        '¿Dónde vives?',
        '¿De dónde eres?',
        '¿Cuándo sales?',
        '¿Qué quieres?',
      ],
      ['Articles', '___ coche es rojo.', 'El', 'La', 'Los', 'Las'],
      [
        'Present tense',
        'Nosotros ___ en casa. (comer)',
        'comemos',
        'comen',
        'como',
        'comes',
      ],
      [
        'Requests',
        'Necesito ayuda.',
        'I need help.',
        'I want water.',
        'I have a ticket.',
        'I am tired.',
      ],
      [
        'Plural agreement',
        'Plural of la flor',
        'las flores',
        'los flores',
        'la flores',
        'las flor',
      ],
      ['Estar', 'Ellas ___ ocupadas.', 'están', 'estoy', 'está', 'estamos'],
      ['Numbers', 'Cuarenta y dos', '42', '24', '32', '40'],
      ['Gustar', 'Me ___ las películas.', 'gustan', 'gusta', 'gusto', 'gustas'],
    ],
    [
      [
        'Greetings',
        'Nice to meet you',
        'Mucho gusto',
        'Hasta mañana',
        'Buenos días',
        'Lo siento',
      ],
      ['Ser', 'Ella ___ médica.', 'es', 'soy', 'eres', 'son'],
      [
        'Questions',
        'What time is it?',
        '¿Qué hora es?',
        '¿Dónde estás?',
        '¿Cuánto cuesta?',
        '¿Cómo te llamas?',
      ],
      ['Articles', '___ zapatos son negros.', 'Los', 'El', 'Las', 'La'],
      [
        'Present tense',
        'Yo ___ un libro. (leer)',
        'leo',
        'lee',
        'lees',
        'leen',
      ],
      [
        'Requests',
        '¿Puedo sentarme?',
        'May I sit down?',
        'Can you help me?',
        'Where is the station?',
        'Do you want to eat?',
      ],
      [
        'Plural agreement',
        'Plural of un animal',
        'unos animales',
        'unas animales',
        'un animales',
        'unos animal',
      ],
      ['Estar', 'Yo ___ cansado.', 'estoy', 'está', 'están', 'estamos'],
      ['Numbers', 'Sesenta y ocho', '68', '86', '58', '60'],
      [
        'Gustar',
        'A Juan le ___ el fútbol.',
        'gusta',
        'gustan',
        'gustas',
        'gusto',
      ],
    ],
  ],
  [
    [
      [
        'Past tense',
        'Ayer yo ___ al mercado. (ir)',
        'fui',
        'voy',
        'iba a',
        'vas',
      ],
      ['Pronouns', 'Veo a Ana. ___ veo.', 'La', 'Lo', 'Le a', 'Las'],
      [
        'Reflexive verbs',
        'Cada mañana yo ___ levanto.',
        'me',
        'te',
        'se',
        'nos',
      ],
      ['Plans', 'Mañana vamos ___ estudiar.', 'a', 'de', 'por', 'en'],
      [
        'Comparisons',
        'Pedro is taller than Luis.',
        'Pedro es más alto que Luis.',
        'Pedro es tan alto de Luis.',
        'Pedro es muy alto Luis.',
        'Pedro es el alto que Luis.',
      ],
      [
        'Prepositions',
        'Study in order to learn: Estudio ___ aprender.',
        'para',
        'por',
        'de',
        'sin',
      ],
      [
        'Connectors',
        'No salí ___ estaba enfermo.',
        'porque',
        'pero',
        'aunque no',
        'para',
      ],
      [
        'Obligation',
        'You have to work: Tienes ___ trabajar.',
        'que',
        'de',
        'en',
        'por',
      ],
      [
        'Past experience',
        'Anoche nosotros ___ una película.',
        'vimos',
        'vemos',
        'veremos',
        'veamos',
      ],
      [
        'Reading',
        'El tren sale a las nueve y llega a las once. ¿Cuánto dura el viaje?',
        'Dos horas',
        'Una hora',
        'Tres horas',
        'Nueve horas',
      ],
    ],
    [
      [
        'Past tense',
        'El lunes pasado ella ___ una carta. (escribir)',
        'escribió',
        'escribe',
        'escribirá',
        'escriba',
      ],
      ['Pronouns', 'Compré el pan. ___ compré.', 'Lo', 'La', 'Las', 'Les'],
      [
        'Reflexive verbs',
        'Tú ___ duchas por la mañana.',
        'te',
        'me',
        'se',
        'nos',
      ],
      ['Plans', 'Voy ___ visitar a mi hermana.', 'a', 'en', 'de', 'por'],
      [
        'Comparisons',
        'This book is less expensive than that one.',
        'Este libro es menos caro que aquel.',
        'Este libro es menos caro de aquel.',
        'Este libro es el caro que aquel.',
        'Este libro es muy caro aquel.',
      ],
      [
        'Prepositions',
        'A gift for Ana: Un regalo ___ Ana.',
        'para',
        'por',
        'desde',
        'sin',
      ],
      [
        'Connectors',
        'Quería salir, ___ llovía mucho.',
        'pero',
        'porque no',
        'para',
        'entonces no',
      ],
      [
        'Obligation',
        'We must study: Tenemos ___ estudiar.',
        'que',
        'a',
        'en',
        'por',
      ],
      [
        'Past experience',
        'Ayer ellos ___ temprano. (llegar)',
        'llegaron',
        'llegan',
        'llegarán',
        'lleguen',
      ],
      [
        'Reading',
        'Marta compra tres manzanas a dos euros cada una. ¿Cuánto paga?',
        'Seis euros',
        'Cinco euros',
        'Tres euros',
        'Dos euros',
      ],
    ],
    [
      [
        'Past tense',
        'Anoche tú ___ mucho. (dormir)',
        'dormiste',
        'duermes',
        'dormirás',
        'duermas',
      ],
      ['Pronouns', 'Busco mis llaves. ___ busco.', 'Las', 'Los', 'La', 'Le'],
      [
        'Reflexive verbs',
        'Nosotros ___ acostamos tarde.',
        'nos',
        'me',
        'te',
        'se',
      ],
      ['Plans', 'Van ___ comer juntos.', 'a', 'de', 'en', 'por'],
      [
        'Comparisons',
        'Ana is as tall as Eva.',
        'Ana es tan alta como Eva.',
        'Ana es tan alta que Eva.',
        'Ana es más alta como Eva.',
        'Ana es la alta de Eva.',
      ],
      [
        'Prepositions',
        'This train is bound for Madrid: Sale ___ Madrid.',
        'para',
        'sin',
        'desde',
        'sobre',
      ],
      [
        'Connectors',
        'No fui al trabajo ___ tenía fiebre.',
        'porque',
        'pero',
        'para',
        'sin embargo',
      ],
      [
        'Obligation',
        'She has to call: Tiene ___ llamar.',
        'que',
        'de',
        'en',
        'por',
      ],
      [
        'Past experience',
        'El domingo pasado yo ___ con mi amigo. (hablar)',
        'hablé',
        'hablo',
        'hablaré',
        'hable',
      ],
      [
        'Reading',
        'La tienda abre de diez a seis, pero cierra los domingos. ¿Puedo comprar allí el domingo?',
        'No',
        'Sí, a las diez',
        'Sí, a las seis',
        'Solo por la mañana',
      ],
    ],
  ],
  [
    [
      [
        'Subjunctive',
        'Espero que tú ___ bien. (estar)',
        'estés',
        'estás',
        'estarás',
        'estuviste',
      ],
      [
        'Past contrast',
        'Cuando era niño, ___ al parque cada día. (ir)',
        'iba',
        'fui una vez',
        'iré',
        'vaya',
      ],
      [
        'Conditional',
        'Con más tiempo, ___ más. (leer)',
        'leería',
        'leo ayer',
        'leeré ayer',
        'leyera',
      ],
      [
        'Pronoun order',
        'Doy el libro a Ana. ___ doy.',
        'Se lo',
        'Le lo',
        'Lo le',
        'Se la',
      ],
      [
        'Relative clauses',
        'La persona ___ llamó es mi hermana.',
        'que',
        'cuya',
        'donde',
        'cual de',
      ],
      [
        'Contrast',
        'Even though it was raining, we went out.',
        'Aunque llovía, salimos.',
        'Porque llovía, no salimos.',
        'Si llueve, salimos.',
        'Para llover, salimos.',
      ],
      [
        'Por / para',
        'Thanks for coming: Gracias ___ venir.',
        'por',
        'para',
        'de',
        'en',
      ],
      [
        'Reported speech',
        'Dijo: «Estoy cansado». Dijo que ___ cansado.',
        'estaba',
        'estoy',
        'estarás',
        'estemos',
      ],
      [
        'Present perfect',
        'Este mes ___ dos libros. (leer)',
        'he leído',
        'he leo',
        'había leer',
        'soy leído',
      ],
      [
        'Reading',
        'El informe no demuestra que la medida funcione, aunque los resultados son prometedores. ¿Qué afirma?',
        'La eficacia aún no está demostrada.',
        'La medida ha fracasado.',
        'La eficacia es segura.',
        'No hay resultados.',
      ],
    ],
    [
      [
        'Subjunctive',
        'Es necesario que nosotros ___ a tiempo. (llegar)',
        'lleguemos',
        'llegamos',
        'llegaremos',
        'llegábamos',
      ],
      [
        'Past contrast',
        'Mientras cocinaba, ___ el teléfono. (sonar)',
        'sonó',
        'sonará',
        'suene',
        'sonando',
      ],
      [
        'Conditional',
        'En tu lugar, ___ la verdad. (decir)',
        'diría',
        'dije mañana',
        'diré ayer',
        'diciendo',
      ],
      [
        'Pronoun order',
        'Enviamos las fotos a Luis. ___ enviamos.',
        'Se las',
        'Le las',
        'Las le',
        'Se los',
      ],
      [
        'Relative clauses',
        'La ciudad ___ nací está lejos.',
        'donde',
        'cuyo',
        'quien de',
        'la cual que',
      ],
      [
        'Contrast',
        'Although I was tired, I studied.',
        'Aunque estaba cansado, estudié.',
        'Como estaba cansado, no estudié.',
        'Si estoy cansado, estudiaré.',
        'Para estar cansado, estudié.',
      ],
      [
        'Por / para',
        'We walked through the park: Caminamos ___ el parque.',
        'por',
        'para',
        'sin',
        'hacia a',
      ],
      [
        'Reported speech',
        'Dijo: «Vivo aquí». Dijo que ___ allí.',
        'vivía',
        'vivo',
        'vivirás',
        'vivamos',
      ],
      [
        'Present perfect',
        'Hoy todavía no ___ nada. (comer)',
        'he comido',
        'he como',
        'soy comido',
        'había comer',
      ],
      [
        'Reading',
        'La biblioteca amplió el horario, pero el número de usuarios apenas cambió. ¿Qué ocurrió?',
        'Hubo poco cambio en la asistencia.',
        'La biblioteca cerró.',
        'Los usuarios se duplicaron.',
        'El horario se redujo.',
      ],
    ],
    [
      [
        'Subjunctive',
        'Quiero que ella ___ conmigo. (venir)',
        'venga',
        'viene',
        'vendrá',
        'vino',
      ],
      [
        'Past contrast',
        'Todos los veranos ___ a la playa. (ir, hábito pasado)',
        'íbamos',
        'fuimos una vez',
        'iremos',
        'vayamos',
      ],
      [
        'Conditional',
        'Si pudiera, ___ por todo el mundo. (viajar)',
        'viajaría',
        'viajé',
        'viajo ayer',
        'viajando',
      ],
      [
        'Pronoun order',
        'Cuento la historia a mis amigos. ___ cuento.',
        'Se la',
        'Les la',
        'La les',
        'Se lo',
      ],
      [
        'Relative clauses',
        'El libro ___ me prestaste es interesante.',
        'que',
        'quien',
        'donde',
        'cuyo de',
      ],
      [
        'Contrast',
        'Despite the difficulty, they finished.',
        'A pesar de la dificultad, terminaron.',
        'Por la dificultad, no terminaron.',
        'Para la dificultad, terminan.',
        'Si hay dificultad, terminarán.',
      ],
      [
        'Por / para',
        'I exchange euros for dollars: Cambio euros ___ dólares.',
        'por',
        'para',
        'en',
        'desde',
      ],
      [
        'Reported speech',
        'Dijo: «Trabajo mucho». Dijo que ___ mucho.',
        'trabajaba',
        'trabajo',
        'trabajarás',
        'trabajemos',
      ],
      [
        'Present perfect',
        'Nunca ___ ese museo. (visitar)',
        'he visitado',
        'he visito',
        'soy visitado',
        'había visitar',
      ],
      [
        'Reading',
        'El precio bajó, sin embargo, las ventas no aumentaron. ¿Cuál es la conclusión?',
        'La reducción no elevó las ventas.',
        'El precio subió.',
        'Las ventas aumentaron.',
        'No hubo cambios en el precio.',
      ],
    ],
  ],
];
export const SPANISH_LEVELS = [
  'Foundation',
  'Everyday grammar',
  'Complex sentences',
];
export const spanishKey = (level: number) => 'spanish-progress-v2-l' + level;
export const spanishLevel = (key: string) =>
  key === 'spanish-foundation-v1'
    ? 1
    : Number(/^spanish-progress-v2-l([1-3])$/.exec(key)?.[1]) || 0;
export const adaptiveLevel = (
  last?: { benchmarkKey: string; score: number } | null,
) => {
  const level = last ? spanishLevel(last.benchmarkKey) || 1 : 1;
  return !last
    ? 1
    : Math.min(
        3,
        Math.max(1, level + (last.score >= 80 ? 1 : last.score < 50 ? -1 : 0)),
      );
};
export function spanishForm(level: number, sequence: number, cycleId: string) {
  const forms = BANK[level - 1];
  if (!forms) throw new BadRequestException('Invalid Spanish test level.');
  const form = sequence % forms.length;
  return forms[form].map(([topic, prompt, correct, ...wrong], i) => {
    const choices = [correct, ...wrong].sort((a, b) =>
      hashEvidence(cycleId + i + a).localeCompare(
        hashEvidence(cycleId + i + b),
      ),
    );
    return {
      id: 'l' + level + 'f' + form + 'q' + i,
      topic,
      prompt,
      correct,
      choices,
    };
  });
}
export function gradeProgressiveSpanish(
  level: number,
  sequence: number,
  cycleId: string,
  answers: Record<string, string>,
): Rating {
  const questions = spanishForm(level, sequence, cycleId);
  if (
    Object.keys(answers).length !== questions.length ||
    questions.some((q) => !q.choices.includes(answers[q.id]))
  )
    throw new BadRequestException('Answer every question in the current quiz.');
  const missed = questions.filter((q) => answers[q.id] !== q.correct);
  const score = (questions.length - missed.length) * 10;
  return {
    benchmarkKey: spanishKey(level),
    benchmarkLabel: 'Spanish · ' + SPANISH_LEVELS[level - 1],
    protocol:
      '10 multiple-choice questions, same topic blueprint per level; rotating forms; one point per answer.',
    source: 'answer_key',
    score,
    metrics: [
      {
        label: 'Correct answers',
        value: questions.length - missed.length,
        unit: '/10',
      },
      { label: 'Difficulty level', value: level, unit: '/3' },
    ],
    findings: missed.map((q) => ({
      label: q.topic,
      evidence: 'Selected: ' + answers[q.id] + ' · Correct: ' + q.correct,
      improvement:
        'Practise ' +
        q.topic.toLowerCase() +
        ' using new examples and explain the grammar choice.',
    })),
    limitation:
      'Practice quiz, not a CEFR or conversational ability rating. Forms share a topic blueprint but are not statistically equated; compare within the same level cautiously.',
    nextPractice: missed.length
      ? 'Review ' +
        [...new Set(missed.map((q) => q.topic))].slice(0, 3).join(', ') +
        '. Produce sentences independently and check your choices.'
      : 'Apply these structures in original written and spoken sentences; practise the next level when ready.',
  };
}
