export type NoteDuration =
  | 'whole'
  | 'half'
  | 'quarter'
  | 'eighth'
  | 'sixteenth'
  | 'thirty-second';

export type Accidental = '#' | 'b' | 'n' | '##' | 'bb' | null;

export function accidentalToDelta(acc: Accidental): number {
  if (acc === '#') return 1;
  if (acc === 'b') return -1;
  if (acc === '##') return 2;
  if (acc === 'bb') return -2;
  return 0;
}

export function deltaToAccidental(delta: number, showNatural = false): Accidental {
  if (delta >= 2) return '##';
  if (delta === 1) return '#';
  if (delta === -1) return 'b';
  if (delta <= -2) return 'bb';
  return showNatural ? 'n' : null;
}

export type BarlineType =
  | 'single'
  | 'double'
  | 'final'
  | 'repeat-start'
  | 'repeat-end';

export interface NoteEvent {
  id: string;
  type: 'note' | 'rest';
  /** Jianpu scale degree 1..7 (0 for rest) */
  degree: number;
  /** Chromatic alteration relative to the current key signature */
  accidental: Accidental;
  /** Octave shift relative to the middle register (0 = middle, +1 = dot above, -1 = dot below) */
  octaveOffset: number;
  duration: NoteDuration;
  dotted: boolean;
  tieStart?: boolean;
  tieEnd?: boolean;
  slurStart?: boolean;
  slurEnd?: boolean;
  lyric?: string;
  /** Optional stacked chord tones (in Jianpu movable-Do) for polyphonic chord voicing */
  chordTones?: Array<{ degree: number; accidental: Accidental; octaveOffset: number }>;
}

export interface Measure {
  number: number;
  events: NoteEvent[];
  barlineLeft?: BarlineType;
  barlineRight?: BarlineType;
  ending?: string;
  sectionMark?: string; // e.g. 'D.S.', 'Fine', 'Coda'
  /** Chord symbols above the measure: up to 4, at each quarter of the bar ('' = empty slot) */
  chords?: string[];
  /** True when OMR detected a beat/spacing mismatch and performed 2nd-pass re-inspection */
  rechecked?: boolean;
}

export interface KeySignature {
  /** Key tonic name for Jianpu header, e.g. 'C', 'D', 'Eb', 'F#' */
  tonic: string;
  /** Circle of fifths: -7..+7 (C=0, G=+1, D=+2, F=-1, Bb=-2, etc.) */
  fifths: number;
  mode: 'major' | 'minor';
}

export interface TimeSignature {
  beats: number;
  beatType: number;
}

export interface ScoreIR {
  title: string;
  composer?: string;
  lyricist?: string;
  keySignature: KeySignature;
  timeSignature: TimeSignature;
  tempo: number;
  /** 'percussion' notes keep their staff position, spelled as if on a treble staff */
  clef: 'treble' | 'bass' | 'percussion';
  measures: Measure[];
  sourceFormat?: 'musicxml' | 'jianpu-text' | 'pdf-staff' | 'pdf-jianpu' | 'image-staff' | 'image-jianpu';
}

export interface KeyInfo {
  tonic: string;
  fifths: number;
  /** Semitone offset of tonic from C (0..11) */
  tonicSemitone: number;
  /** Diatonic step index of tonic (C=0, D=1, E=2, F=3, G=4, A=5, B=6) */
  tonicStep: number;
  /** Default middle octave for degree 1 in treble clef */
  baseOctave: number;
}

export const KEY_LIST: KeyInfo[] = [
  { tonic: 'C', fifths: 0, tonicSemitone: 0, tonicStep: 0, baseOctave: 4 },
  { tonic: 'G', fifths: 1, tonicSemitone: 7, tonicStep: 4, baseOctave: 4 },
  { tonic: 'D', fifths: 2, tonicSemitone: 2, tonicStep: 1, baseOctave: 4 },
  { tonic: 'A', fifths: 3, tonicSemitone: 9, tonicStep: 5, baseOctave: 4 },
  { tonic: 'E', fifths: 4, tonicSemitone: 4, tonicStep: 2, baseOctave: 4 },
  { tonic: 'B', fifths: 5, tonicSemitone: 11, tonicStep: 6, baseOctave: 3 },
  { tonic: 'F#', fifths: 6, tonicSemitone: 6, tonicStep: 3, baseOctave: 4 },
  { tonic: 'Gb', fifths: -6, tonicSemitone: 6, tonicStep: 4, baseOctave: 4 },
  { tonic: 'Db', fifths: -5, tonicSemitone: 1, tonicStep: 1, baseOctave: 4 },
  { tonic: 'Ab', fifths: -4, tonicSemitone: 8, tonicStep: 5, baseOctave: 4 },
  { tonic: 'Eb', fifths: -3, tonicSemitone: 3, tonicStep: 2, baseOctave: 4 },
  { tonic: 'Bb', fifths: -2, tonicSemitone: 10, tonicStep: 6, baseOctave: 4 },
  { tonic: 'F', fifths: -1, tonicSemitone: 5, tonicStep: 3, baseOctave: 4 }
];

const MAJOR_SCALE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const NATURAL_STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
export const STEP_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

export function getKeyInfoByTonic(tonic: string): KeyInfo {
  const normalized = tonic
    .trim()
    .replace('♯', '#')
    .replace('♭', 'b');
  return (
    KEY_LIST.find((k) => k.tonic.toLowerCase() === normalized.toLowerCase()) ||
    KEY_LIST[0]
  );
}

export function getKeyInfoByFifths(fifths: number): KeyInfo {
  const clamped = Math.max(-6, Math.min(6, Math.round(fifths)));
  return KEY_LIST.find((k) => k.fifths === clamped) || KEY_LIST[0];
}

/**
 * Duration in quarter-note beats.
 */
export function durationToBeats(duration: NoteDuration, dotted: boolean): number {
  const base: Record<NoteDuration, number> = {
    whole: 4,
    half: 2,
    quarter: 1,
    eighth: 0.5,
    sixteenth: 0.25,
    'thirty-second': 0.125
  };
  const b = base[duration] ?? 1;
  return dotted ? b * 1.5 : b;
}

/**
 * Best matching NoteDuration + dotted flag from beat length (in quarter notes).
 */
export function beatsToDuration(beats: number): { duration: NoteDuration; dotted: boolean } {
  const candidates: Array<{ duration: NoteDuration; dotted: boolean; beats: number }> = [
    { duration: 'whole', dotted: false, beats: 4 },
    { duration: 'half', dotted: true, beats: 3 },
    { duration: 'half', dotted: false, beats: 2 },
    { duration: 'quarter', dotted: true, beats: 1.5 },
    { duration: 'quarter', dotted: false, beats: 1 },
    { duration: 'eighth', dotted: true, beats: 0.75 },
    { duration: 'eighth', dotted: false, beats: 0.5 },
    { duration: 'sixteenth', dotted: true, beats: 0.375 },
    { duration: 'sixteenth', dotted: false, beats: 0.25 },
    { duration: 'thirty-second', dotted: false, beats: 0.125 }
  ];
  let best = candidates[4];
  let bestDiff = Math.abs(beats - best.beats);
  for (const c of candidates) {
    const diff = Math.abs(beats - c.beats);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return { duration: best.duration, dotted: best.dotted };
}

export interface WesternPitch {
  step: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  /** -1 for flat, 0 for natural, +1 for sharp */
  alter: number;
  octave: number;
  midi: number;
  /** Whether an explicit accidental symbol should be drawn given the key signature */
  explicitAccidental: Accidental;
}

/**
 * Convert a Jianpu note (degree 1..7, accidental, octaveOffset) in a given key to Western pitch.
 */
export function jianpuToWestern(
  degree: number,
  accidental: Accidental,
  octaveOffset: number,
  keySig: KeySignature
): WesternPitch {
  const keyInfo = getKeyInfoByTonic(keySig.tonic);
  const degIdx = Math.max(0, Math.min(6, degree - 1));

  // Diatonic step & octave
  const totalStep = keyInfo.tonicStep + degIdx;
  const stepIndex = ((totalStep % 7) + 7) % 7;
  const stepOctaveCarry = Math.floor(totalStep / 7);
  const octave = keyInfo.baseOctave + stepOctaveCarry + octaveOffset;

  // Target MIDI pitch from major scale + accidental
  const baseMidi = (keyInfo.baseOctave + 1) * 12 + keyInfo.tonicSemitone;
  const accDelta = accidentalToDelta(accidental);

  const targetMidi =
    baseMidi + MAJOR_SCALE_SEMITONES[degIdx] + octaveOffset * 12 + accDelta;

  // Compute exact alter relative to natural step
  const naturalMidi = (octave + 1) * 12 + NATURAL_STEP_SEMITONES[stepIndex];
  let alter = targetMidi - naturalMidi;
  if (alter > 2) alter -= 12;
  if (alter < -2) alter += 12;

  // Determine key signature's default alter for this step
  const keyDefaultAlter = getKeyDefaultAlterForStep(stepIndex, keyInfo.fifths);
  let explicitAccidental: Accidental = null;
  if (alter !== keyDefaultAlter) {
    explicitAccidental = deltaToAccidental(alter, true);
  }

  return {
    step: STEP_NAMES[stepIndex],
    alter,
    octave,
    midi: targetMidi,
    explicitAccidental
  };
}

/**
 * Convert Western pitch (step, alter, octave) to movable-Do Jianpu note in a given key.
 *
 * Spelling-preserving: the Jianpu degree is derived from the LETTER name (C,D,E...)
 * relative to the key tonic letter, never guessed from semitone counts. This guarantees
 * E♭ stays ♭3 (not #2), F stays 4 (not #3), B♭♭ stays bb7, etc.
 */
export function westernToJianpu(
  step: string,
  alter: number,
  octave: number,
  keySig: KeySignature
): { degree: number; accidental: Accidental; octaveOffset: number } {
  const keyInfo = getKeyInfoByTonic(keySig.tonic);
  const stepIndex = STEP_NAMES.indexOf(step.toUpperCase() as (typeof STEP_NAMES)[number]);
  const safeStep = stepIndex >= 0 ? stepIndex : 0;

  const diatonic = octave * 7 + safeStep;
  const tonicDiatonic = keyInfo.baseOctave * 7 + keyInfo.tonicStep;
  const rel = diatonic - tonicDiatonic;
  const octaveOffset = Math.floor(rel / 7);
  const degIdx = ((rel % 7) + 7) % 7;

  // Alteration that this letter carries in the key's major scale
  const scaleAlter = getKeyDefaultAlterForStep(safeStep, keyInfo.fifths);
  const diff = alter - scaleAlter;

  return {
    degree: degIdx + 1,
    accidental: deltaToAccidental(diff),
    octaveOffset
  };
}

/**
 * Returns default alter (-1, 0, +1) for a diatonic step (0=C..6=B) under a key signature fifths (-7..+7).
 */
export function getKeyDefaultAlterForStep(stepIndex: number, fifths: number): number {
  const sharpOrder = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
  const flatOrder = [6, 2, 5, 1, 4, 0, 3];  // B E A D G C F
  if (fifths > 0) {
    return sharpOrder.slice(0, fifths).includes(stepIndex) ? 1 : 0;
  }
  if (fifths < 0) {
    return flatOrder.slice(0, -fifths).includes(stepIndex) ? -1 : 0;
  }
  return 0;
}

let idCounter = 1;
export function nextNoteId(): string {
  return `n_${idCounter++}`;
}
