import { Accidental, durationToBeats, NoteDuration, NoteEvent, nextNoteId, ScoreIR } from './types';

export interface NoteRef {
  measure: number;
  event: number;
}

type Tone = { degree: number; accidental: Accidental; octaveOffset: number };

export type NoteChange =
  | { kind: 'step'; delta: 1 | -1 }
  | { kind: 'degree'; degree: number }
  | { kind: 'octave'; delta: 1 | -1 }
  | { kind: 'accidental'; value: Accidental }
  | { kind: 'duration'; value: NoteDuration }
  | { kind: 'dot' }
  | { kind: 'rest' }
  | { kind: 'addTone' }
  | { kind: 'removeTone' };

const MAX_OCTAVE = 3;
const clampOctave = (o: number) => Math.max(-MAX_OCTAVE, Math.min(MAX_OCTAVE, o));

/** Move along the scale by letter, so spelling follows the key (7 up becomes the next 1). */
function stepTone(tone: Tone, delta: number): Tone {
  const index = tone.degree - 1 + delta;
  const degree = (((index % 7) + 7) % 7) + 1;
  const octaveOffset = tone.octaveOffset + Math.floor(index / 7);
  if (Math.abs(octaveOffset) > MAX_OCTAVE) return tone;
  return { degree, accidental: null, octaveOffset };
}

function tonesOf(ev: NoteEvent): Tone[] {
  return ev.chordTones?.length
    ? ev.chordTones.map((t) => ({ ...t }))
    : [{ degree: ev.degree, accidental: ev.accidental, octaveOffset: ev.octaveOffset }];
}

function withTones(ev: NoteEvent, tones: Tone[]): NoteEvent {
  return {
    ...ev,
    type: 'note',
    degree: tones[0].degree,
    accidental: tones[0].accidental,
    octaveOffset: tones[0].octaveOffset,
    chordTones: tones.length > 1 ? tones : undefined
  };
}

/** `tone` picks one note of a chord; -1 changes the whole chord. */
export function changeEvent(ev: NoteEvent, change: NoteChange, tone = -1): NoteEvent {
  if (change.kind === 'duration') return { ...ev, duration: change.value };
  if (change.kind === 'dot') return { ...ev, dotted: !ev.dotted };
  if (change.kind === 'rest' || (change.kind === 'degree' && change.degree === 0)) {
    return {
      ...ev,
      type: 'rest',
      degree: 0,
      accidental: null,
      octaveOffset: 0,
      chordTones: undefined,
      lyric: undefined,
      tieStart: undefined,
      tieEnd: undefined
    };
  }
  // Pitch changes on a rest turn it into a note, starting from degree 1
  if (ev.type === 'rest') {
    const degree = change.kind === 'degree' ? change.degree : 1;
    return withTones(ev, [{ degree, accidental: null, octaveOffset: 0 }]);
  }

  const tones = tonesOf(ev);
  if (change.kind === 'addTone') {
    const top = tones[tones.length - 1];
    return withTones(ev, [...tones, stepTone(top, 2)]);
  }
  if (change.kind === 'removeTone') {
    if (tones.length < 2) return ev;
    const drop = tone >= 0 ? tone : tones.length - 1;
    return withTones(ev, tones.filter((_, i) => i !== drop));
  }

  return withTones(
    ev,
    tones.map((t, i) => {
      if (tone >= 0 && i !== tone) return t;
      if (change.kind === 'step') return stepTone(t, change.delta);
      if (change.kind === 'degree') return { ...t, degree: change.degree, accidental: null };
      if (change.kind === 'octave') return { ...t, octaveOffset: clampOctave(t.octaveOffset + change.delta) };
      if (change.kind === 'accidental') return { ...t, accidental: change.value };
      return t;
    })
  );
}

function withEvents(score: ScoreIR, index: number, events: NoteEvent[]): ScoreIR {
  return {
    ...score,
    measures: score.measures.map((m, i) => (i === index ? { ...m, events, rechecked: false } : m))
  };
}

export function changeNote(score: ScoreIR, ref: NoteRef, change: NoteChange, tone = -1): ScoreIR {
  const events = score.measures[ref.measure]?.events;
  if (!events?.[ref.event]) return score;
  return withEvents(
    score,
    ref.measure,
    events.map((e, i) => (i === ref.event ? changeEvent(e, change, tone) : e))
  );
}

/** Insert a copy of the note (without lyric or ties) right after it. */
export function insertNoteAfter(score: ScoreIR, ref: NoteRef): ScoreIR {
  const events = score.measures[ref.measure]?.events;
  const source = events?.[ref.event];
  if (!events || !source) return score;
  const copy: NoteEvent = {
    id: nextNoteId(),
    type: source.type,
    degree: source.degree,
    accidental: source.accidental,
    octaveOffset: source.octaveOffset,
    duration: source.duration,
    dotted: source.dotted,
    chordTones: source.chordTones?.map((t) => ({ ...t }))
  };
  return withEvents(score, ref.measure, [...events.slice(0, ref.event + 1), copy, ...events.slice(ref.event + 1)]);
}

/** A measure keeps at least one event: deleting the last one leaves a rest. */
export function deleteNote(score: ScoreIR, ref: NoteRef): ScoreIR {
  const events = score.measures[ref.measure]?.events;
  if (!events?.[ref.event]) return score;
  if (events.length === 1) return changeNote(score, ref, { kind: 'rest' });
  return withEvents(score, ref.measure, events.filter((_, i) => i !== ref.event));
}

export function neighbourNote(score: ScoreIR, ref: NoteRef, delta: 1 | -1): NoteRef {
  let { measure, event } = ref;
  event += delta;
  if (event < 0) {
    if (measure === 0) return ref;
    measure -= 1;
    event = score.measures[measure].events.length - 1;
  } else if (event >= score.measures[measure].events.length) {
    if (measure === score.measures.length - 1) return ref;
    measure += 1;
    event = 0;
  }
  return { measure, event };
}

export function measureBeats(score: ScoreIR, measure: number): { have: number; want: number } {
  const events = score.measures[measure]?.events ?? [];
  return {
    have: events.reduce((sum, e) => sum + durationToBeats(e.duration, e.dotted), 0),
    want: score.timeSignature.beats * (4 / score.timeSignature.beatType)
  };
}
