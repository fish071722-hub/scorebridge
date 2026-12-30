import {
  Accidental,
  beatsToDuration,
  KeySignature,
  Measure,
  nextNoteId,
  NoteEvent,
  ScoreIR,
  STEP_NAMES,
  westernToJianpu
} from './types';

/**
 * Each chord tone is defined by BOTH its semitone distance and its letter distance
 * from the root. Letter distance guarantees correct spelling:
 *   3rd = 2 letters, 4th = 3, 5th = 4, 7th = 6, 9th = 8.
 * e.g. Dm -> D F A (never D E# A), Cdim7 -> C Eb Gb Bbb, Fm7b5 -> F Ab Cb Eb.
 */
export interface ChordToneDef {
  semitones: number;
  letters: number;
}

export interface ChordQualityDef {
  id: string;
  label: string;
  suffix: string;
  tones: ChordToneDef[];
}

const R: ChordToneDef = { semitones: 0, letters: 0 };
const m3: ChordToneDef = { semitones: 3, letters: 2 };
const M3: ChordToneDef = { semitones: 4, letters: 2 };
const P4: ChordToneDef = { semitones: 5, letters: 3 };
const d5: ChordToneDef = { semitones: 6, letters: 4 };
const P5: ChordToneDef = { semitones: 7, letters: 4 };
const A5: ChordToneDef = { semitones: 8, letters: 4 };
const d7: ChordToneDef = { semitones: 9, letters: 6 };
const m7: ChordToneDef = { semitones: 10, letters: 6 };
const M7: ChordToneDef = { semitones: 11, letters: 6 };
const M9: ChordToneDef = { semitones: 14, letters: 8 };
const M2: ChordToneDef = { semitones: 2, letters: 1 };
const M6: ChordToneDef = { semitones: 9, letters: 5 };

export const CHORD_ROOTS = [
  'C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'
] as const;

export const CHORD_QUALITIES: ChordQualityDef[] = [
  { id: 'maj', label: 'Major', suffix: '', tones: [R, M3, P5] },
  { id: 'min', label: 'm', suffix: 'm', tones: [R, m3, P5] },
  { id: 'maj7', label: 'maj7', suffix: 'maj7', tones: [R, M3, P5, M7] },
  { id: 'm7', label: 'm7', suffix: 'm7', tones: [R, m3, P5, m7] },
  { id: '7', label: '7', suffix: '7', tones: [R, M3, P5, m7] },
  { id: 'sus4', label: 'sus4', suffix: 'sus4', tones: [R, P4, P5] },
  { id: 'dim', label: 'dim', suffix: 'dim', tones: [R, m3, d5] },
  { id: 'aug', label: 'aug', suffix: 'aug', tones: [R, M3, A5] },
  { id: 'm7b5', label: 'm7b5', suffix: 'm7b5', tones: [R, m3, d5, m7] },
  { id: 'dim7', label: 'dim7', suffix: 'dim7', tones: [R, m3, d5, d7] },
  { id: 'add9', label: 'add9', suffix: 'add9', tones: [R, M3, P5, M9] },
  { id: 'b5', label: 'b5', suffix: 'b5', tones: [R, M3, d5] },
  { id: '6', label: '6', suffix: '6', tones: [R, M3, P5, M6] },
  { id: 'm6', label: 'm6', suffix: 'm6', tones: [R, m3, P5, M6] },
  { id: 'sus2', label: 'sus2', suffix: 'sus2', tones: [R, M2, P5] },
  { id: '7sus4', label: '7sus4', suffix: '7sus4', tones: [R, P4, P5, m7] },
  { id: '9', label: '9', suffix: '9', tones: [R, M3, P5, m7, M9] },
  { id: 'maj9', label: 'maj9', suffix: 'maj9', tones: [R, M3, P5, M7, M9] },
  { id: 'm9', label: 'm9', suffix: 'm9', tones: [R, m3, P5, m7, M9] },
  { id: 'mmaj7', label: 'mM7', suffix: 'mM7', tones: [R, m3, P5, M7] }
];

const NATURAL_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export interface SpelledPitch {
  step: (typeof STEP_NAMES)[number];
  alter: number;
  octave: number;
  midi: number;
}

export interface ParsedChord {
  root: string;
  quality: ChordQualityDef;
  display: string;
  tones: SpelledPitch[];
  midiNotes: number[];
}

function normalizeChordText(raw: string): string {
  return raw
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/△7?/g, 'maj7')
    .replace(/°7/g, 'dim7')
    .replace(/°/g, 'dim')
    .replace(/ø7?/g, 'm7b5');
}

function matchQuality(qRaw: string): ChordQualityDef | null {
  const q = qRaw.replace(/[()\s]/g, '');
  const lower = q.toLowerCase();
  const byId = (id: string) => CHORD_QUALITIES.find((c) => c.id === id)!;

  // capital M means major, so look at it before lower-casing
  if (q === '' || q === 'M' || lower === 'maj' || lower === 'major') return byId('maj');
  if (q === 'mM7' || lower === 'mmaj7' || lower === 'minmaj7') return byId('mmaj7');
  if (q === 'M9' || lower === 'maj9') return byId('maj9');
  if (lower === 'm9' || lower === 'min9') return byId('m9');
  if (lower === 'm6' || lower === 'min6') return byId('m6');
  if (lower === '6') return byId('6');
  if (lower === 'sus2') return byId('sus2');
  if (lower === '7sus4' || lower === '7sus') return byId('7sus4');
  if (lower === '9') return byId('9');
  if (q === 'M7' || lower === 'maj7' || lower === 'major7' || lower === 'ma7') return byId('maj7');
  if (lower === 'm7b5' || lower === 'min7b5' || lower === '-7b5' || lower === 'm7-5') return byId('m7b5');
  if (lower === 'm7' || lower === 'min7' || lower === '-7' || lower === 'mi7') return byId('m7');
  if (lower === 'm' || lower === 'min' || lower === '-' || lower === 'mi') return byId('min');
  if (lower === '7' || lower === 'dom7') return byId('7');
  if (lower === 'sus4' || lower === 'sus') return byId('sus4');
  if (lower === 'dim7') return byId('dim7');
  if (lower === 'dim') return byId('dim');
  if (lower === 'aug' || lower === '+') return byId('aug');
  if (lower === 'add9' || lower === 'add2') return byId('add9');
  if (lower === 'b5' || lower === '-5' || lower === '(b5)') return byId('b5');
  return null;
}

/**
 * Parse a chord symbol such as C, Am, Fmaj7, Dm7, Gsus4, Bdim, Caug, Bm7b5, Cdim7, Cadd9, Cb5.
 * Chord tones are spelled by interval letter distance (never by semitone guessing).
 */
export function parseChordSymbol(raw: string): ParsedChord | null {
  const clean = normalizeChordText(raw);
  const m = clean.match(/^([A-Ga-g])(#|b)?(.*)$/);
  if (!m) return null;

  const rootLetter = m[1].toUpperCase() as (typeof STEP_NAMES)[number];
  const rootAlter = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const [qualityText, bassText, ...extra] = (m[3] || '').split('/');
  const bass = bassText === undefined ? null : bassText.trim().match(/^([A-Ga-g])(#|b)?$/);
  if (extra.length || (bassText !== undefined && !bass)) return null;
  const quality = matchQuality(qualityText);
  if (!quality) return null;

  const rootStep = STEP_NAMES.indexOf(rootLetter);
  const rootOctave = 4;
  const rootMidi = (rootOctave + 1) * 12 + NATURAL_SEMITONES[rootStep] + rootAlter;

  const tones: SpelledPitch[] = quality.tones.map((t) => {
    const letterIdx = rootStep + t.letters;
    const step = STEP_NAMES[letterIdx % 7];
    const octave = rootOctave + Math.floor(letterIdx / 7);
    const naturalMidi = (octave + 1) * 12 + NATURAL_SEMITONES[letterIdx % 7];
    const midi = rootMidi + t.semitones;
    return { step, alter: midi - naturalMidi, octave, midi };
  });

  const root = `${rootLetter}${m[2] || ''}`;
  let display = `${root}${quality.suffix}`;
  if (bass) {
    const step = bass[1].toUpperCase() as (typeof STEP_NAMES)[number];
    const alter = bass[2] === '#' ? 1 : bass[2] === 'b' ? -1 : 0;
    tones.unshift({ step, alter, octave: 3, midi: 48 + NATURAL_SEMITONES[STEP_NAMES.indexOf(step)] + alter });
    display += `/${step}${bass[2] || ''}`;
  }

  return {
    root,
    quality,
    display,
    tones,
    midiNotes: tones.map((t) => t.midi)
  };
}

const KO_SOLFEGE: Record<string, string> = {
  C: '도',
  D: '레',
  E: '미',
  F: '파',
  G: '솔',
  A: '라',
  B: '시'
};

function alterSymbol(alter: number): string {
  if (alter === 1) return '♯';
  if (alter === -1) return '♭';
  if (alter === 2) return '𝄪';
  if (alter === -2) return '♭♭';
  return '';
}

export type NoteNameStyle = 'ko' | 'letter';

/**
 * Human-readable chord tone names, e.g. Dm -> ["레","파","라"], Cmaj7 -> ["도","미","솔","시"].
 */
export function chordToneNames(symbol: string, style: NoteNameStyle): string[] {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return [];
  return parsed.tones.map((t) =>
    style === 'ko'
      ? `${KO_SOLFEGE[t.step]}${alterSymbol(t.alter)}`
      : `${t.step}${alterSymbol(t.alter)}`
  );
}

/**
 * Pretty chord display: Bb -> B♭, F#m7 -> F♯m7, Bm7b5 -> Bm7♭5.
 */
export function prettyChord(symbol: string): string {
  const m = symbol.match(/^([A-G])([#b])?(.*)$/);
  if (!m) return symbol;
  const acc = m[2] === '#' ? '♯' : m[2] === 'b' ? '♭' : '';
  const rest = (m[3] || '')
    .replace(/b(\d)/g, '♭$1')
    .replace(/#(\d)/g, '♯$1')
    .replace(/\/([A-G])b/, '/$1♭')
    .replace(/\/([A-G])#/, '/$1♯');
  return `${m[1]}${acc}${rest}`;
}

/**
 * Parse a chord progression string (e.g. "C | Am7 | Dm7 | Gsus4" or "Cmaj7 Fmaj7 Bm7b5 E7").
 */
export function parseChordList(input: string): string[] {
  return input
    .replace(/\|/g, ' ')
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Convert spelled chord tones into Jianpu (movable-Do) tones for a given key.
 * In 1=C: Dm -> 2 4 6, Cmaj7 -> 1 3 5 7, Bdim7 -> 7 2' 4' b6'.
 */
export function chordSymbolToJianpuTones(
  symbol: string,
  keySignature: KeySignature
): Array<{ degree: number; accidental: Accidental; octaveOffset: number }> {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return [];
  return parsed.tones.map((t) => westernToJianpu(t.step, t.alter, t.octave, keySignature));
}

function buildChordEvent(symbol: string, keySignature: KeySignature, measureBeats: number): NoteEvent {
  const { duration, dotted } = beatsToDuration(measureBeats);
  const tones = chordSymbolToJianpuTones(symbol, keySignature);
  const rootTone = tones[0] || { degree: 1, accidental: null, octaveOffset: 0 };
  return {
    id: nextNoteId(),
    type: 'note',
    degree: rootTone.degree,
    accidental: rootTone.accidental,
    octaveOffset: rootTone.octaveOffset,
    duration,
    dotted,
    chordTones: tones.length > 1 ? tones : undefined
  };
}

/**
 * Create a chord sheet: one chord per measure, normal barlines, voiced chord shown
 * on both Jianpu and Staff. Uses 1=C by default so chord tones read as fixed names
 * (Dm = 2 4 6 = 레 파 라).
 */
export function buildChordSheetScore(
  progressionInput: string,
  baseScore: ScoreIR,
  keySignature: KeySignature = { tonic: 'C', fifths: 0, mode: 'major' }
): ScoreIR {
  const symbols = parseChordList(progressionInput);
  if (symbols.length === 0) return baseScore;

  const measureBeats = baseScore.timeSignature.beats * (4 / baseScore.timeSignature.beatType);

  const measures: Measure[] = symbols.map((rawSym, idx) => {
    const parsed = parseChordSymbol(rawSym);
    const label = parsed ? parsed.display : rawSym;
    return {
      number: idx + 1,
      chords: [label],
      barlineRight: idx === symbols.length - 1 ? 'final' : 'single',
      events: [buildChordEvent(label, keySignature, measureBeats)]
    };
  });

  return {
    ...baseScore,
    title: '코드 악보',
    composer: undefined,
    lyricist: undefined,
    keySignature,
    measures
  };
}

/**
 * Attach one chord symbol per measure onto an existing score (keeping its melody).
 */
export function applyChordsToExistingScore(progressionInput: string, score: ScoreIR): ScoreIR {
  const symbols = parseChordList(progressionInput);
  const measureBeats = score.timeSignature.beats * (4 / score.timeSignature.beatType);
  const count = Math.max(score.measures.length, symbols.length);
  const nextMeasures: Measure[] = [];

  for (let i = 0; i < count; i++) {
    const existing = score.measures[i];
    const rawSym = symbols[i];
    const parsed = rawSym ? parseChordSymbol(rawSym) : null;
    const chord = parsed ? parsed.display : rawSym || undefined;

    if (existing) {
      nextMeasures.push({
        ...existing,
        number: i + 1,
        chords: chord ? [chord] : undefined,
        barlineRight:
          i === count - 1
            ? 'final'
            : existing.barlineRight === 'final'
              ? 'single'
              : existing.barlineRight || 'single'
      });
    } else if (chord) {
      nextMeasures.push({
        number: i + 1,
        chords: [chord],
        barlineRight: i === count - 1 ? 'final' : 'single',
        events: [buildChordEvent(chord, score.keySignature, measureBeats)]
      });
    }
  }

  return { ...score, measures: nextMeasures };
}

/**
 * After a key change, re-derive voiced chord tones from the (absolute) chord symbols,
 * so the chord symbol and its notes always agree.
 */
export function refreshChordVoicings(score: ScoreIR): ScoreIR {
  return {
    ...score,
    measures: score.measures.map((m) => {
      const single = m.chords?.length === 1 ? m.chords[0] : '';
      if (!single || !m.events.some((e) => e.chordTones && e.chordTones.length > 1)) return m;
      const tones = chordSymbolToJianpuTones(single, score.keySignature);
      if (tones.length === 0) return m;
      return {
        ...m,
        events: m.events.map((e) =>
          e.chordTones && e.chordTones.length > 1
            ? {
                ...e,
                degree: tones[0].degree,
                accidental: tones[0].accidental,
                octaveOffset: tones[0].octaveOffset,
                chordTones: tones
              }
            : e
        )
      };
    })
  };
}

export const CHORD_SLOTS = 4;

/** Slots up to the last filled one, or undefined when the measure has no chord. */
export function trimChords(slots: string[]): string[] | undefined {
  const filled = Array.from({ length: CHORD_SLOTS }, (_, i) => slots[i] || '');
  while (filled.length && !filled[filled.length - 1]) filled.pop();
  return filled.length ? filled : undefined;
}

/** Chords belong to the song, not to one staff: copy them measure by measure. */
export function copyChords(from: ScoreIR, to: ScoreIR): ScoreIR {
  return { ...to, measures: to.measures.map((m, i) => ({ ...m, chords: from.measures[i]?.chords })) };
}

/** Longest single note values that add up to a length in quarter beats. */
function splitBeats(beats: number): number[] {
  const values = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.125];
  const out: number[] = [];
  let left = beats;
  while (left > 0.0625) {
    const value = values.find((v) => v <= left + 1e-6) ?? 0.125;
    out.push(value);
    left -= value;
  }
  return out;
}

/**
 * A staff that spells out the tones of every chord symbol, each held until the
 * next one. An empty first slot keeps the chord of the measure before.
 */
export function buildChordToneScore(score: ScoreIR): ScoreIR {
  const barBeats = score.timeSignature.beats * (4 / score.timeSignature.beatType);
  let held = '';

  const measures: Measure[] = score.measures.map((m) => {
    const starts = (m.chords ?? [])
      .map((symbol, slot) => ({ symbol, at: (slot * barBeats) / CHORD_SLOTS }))
      .filter((c) => c.symbol);
    if (!starts.length || starts[0].at > 0) starts.unshift({ symbol: held, at: 0 });
    held = starts[starts.length - 1].symbol;

    const events: NoteEvent[] = starts.flatMap((chord, i) => {
      const lengths = splitBeats((starts[i + 1]?.at ?? barBeats) - chord.at);
      return lengths.map((length, part): NoteEvent => {
        if (!parseChordSymbol(chord.symbol)) {
          return { id: nextNoteId(), type: 'rest', degree: 0, accidental: null, octaveOffset: 0, ...beatsToDuration(length) };
        }
        return {
          ...buildChordEvent(chord.symbol, score.keySignature, length),
          tieStart: part < lengths.length - 1 || undefined,
          tieEnd: part > 0 || undefined
        };
      });
    });

    return { number: m.number, events, barlineLeft: m.barlineLeft, barlineRight: m.barlineRight, chords: m.chords };
  });

  return { ...score, clef: 'treble', measures };
}
