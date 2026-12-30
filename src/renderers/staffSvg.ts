import {
  Accidental as VexAccidental,
  Annotation,
  BarlineType as VexBarlineType,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Voice
} from 'vexflow';
import { CHORD_SLOTS, chordToneNames, NoteNameStyle, prettyChord } from '../core/chords';
import { jianpuToWestern, Measure, NoteDuration, ScoreIR } from '../core/types';
import { autoMeasuresPerSystem, ViewOptions } from './viewOptions';

function durationToVex(duration: NoteDuration, isRest: boolean, dotted: boolean): string {
  const map: Record<NoteDuration, string> = {
    whole: 'w',
    half: 'h',
    quarter: 'q',
    eighth: '8',
    sixteenth: '16',
    'thirty-second': '32'
  };
  let code = map[duration] || 'q';
  if (dotted) code += 'd';
  if (isRest) code += 'r';
  return code;
}

function keyTonicToVexKey(tonic: string): string {
  const clean = tonic.replace('♯', '#').replace('♭', 'b');
  const valid = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'];
  return valid.includes(clean) ? clean : 'C';
}

function buildMeasureNotes(
  measure: Measure,
  score: ScoreIR,
  clef: ScoreIR['clef']
): { vexNotes: StaveNote[]; tiePairs: Array<[StaveNote, StaveNote]> } {
  const vexNotes: StaveNote[] = [];
  const tiePairs: Array<[StaveNote, StaveNote]> = [];
  let pendingTieStart: StaveNote | null = null;

  for (const ev of measure.events) {
    const durCode = durationToVex(ev.duration, ev.type === 'rest', ev.dotted);
    let keys: string[] = [clef === 'bass' ? 'd/3' : 'b/4'];
    let explicitAccs: Array<'#' | 'b' | 'n' | '##' | 'bb' | null> = [null];

    if (ev.type === 'note') {
      if (ev.chordTones && ev.chordTones.length > 1) {
        const mapped = ev.chordTones.map((ct) =>
          jianpuToWestern(ct.degree, ct.accidental, ct.octaveOffset, score.keySignature)
        );
        keys = mapped.map((wp) => `${wp.step.toLowerCase()}/${wp.octave}`);
        explicitAccs = mapped.map((wp) => wp.explicitAccidental);
      } else {
        const wp = jianpuToWestern(ev.degree, ev.accidental, ev.octaveOffset, score.keySignature);
        keys = [`${wp.step.toLowerCase()}/${wp.octave}`];
        explicitAccs = [wp.explicitAccidental];
      }
    }

    const note = new StaveNote({
      clef,
      keys,
      duration: durCode,
      auto_stem: true
    });

    explicitAccs.forEach((acc, kIdx) => {
      if (acc && clef !== 'percussion') {
        note.addModifier(new VexAccidental(acc), kIdx);
      }
    });
    if (ev.dotted) {
      Dot.buildAndAttach([note], { all: true });
    }
    if (ev.lyric) {
      const ann = new Annotation(ev.lyric)
        .setVerticalJustification(Annotation.VerticalJustify.BOTTOM)
        .setFont("'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif", 11);
      note.addModifier(ann, 0);
    }

    if ((ev.tieEnd || ev.slurEnd) && pendingTieStart) {
      tiePairs.push([pendingTieStart, note]);
      pendingTieStart = null;
    }
    if (ev.tieStart || ev.slurStart) {
      pendingTieStart = note;
    }

    vexNotes.push(note);
  }

  return { vexNotes, tiePairs };
}

function makeVoice(notes: StaveNote[], score: ScoreIR): Voice {
  const voice = new Voice({
    num_beats: score.timeSignature.beats,
    beat_value: score.timeSignature.beatType
  });
  voice.setStrict(false); // Gracefully render even if OMR measure beat sum is slightly off
  voice.addTickables(notes);
  return voice;
}

/** Narrowest width at which the notes of all parts in a measure do not collide. */
function minNotesWidth(columns: StaveNote[][], score: ScoreIR): number {
  const filled = columns.filter((notes) => notes.length);
  if (!filled.length) return 0;
  try {
    const formatter = new Formatter();
    const voices = filled.map((notes) => makeVoice(notes, score));
    voices.forEach((voice) => formatter.joinVoices([voice]));
    return formatter.preCalculateMinTotalWidth(voices);
  } catch {
    return Math.max(...filled.map((notes) => notes.length)) * 28;
  }
}

/**
 * Render one part, or several parts stacked as a full score, as staff notation
 * into a container element and return the generated SVG markup string.
 */
export function renderStaffToElement(
  container: HTMLDivElement,
  input: ScoreIR | ScoreIR[],
  pageWidth = 860,
  noteNameStyle: NoteNameStyle = 'letter',
  view: ViewOptions = {}
): string {
  container.innerHTML = '';

  const scores = Array.isArray(input) ? input : [input];
  const score = scores[0];
  const full = scores.length > 1;
  const zoom = view.zoom || 1;
  const measureCount = Math.max(...scores.map((p) => p.measures.length));

  const marginX = 28;
  const headerH = 74;
  const hasAnyChords = scores.some((p) => p.measures.some((m) => !!m.chords));
  const staveGap = 92;
  const rowH = full ? staveGap * scores.length + 40 : hasAnyChords ? 148 : 136;
  const firstExtra = (rowIdx: number) => (rowIdx === 0 ? 78 : 54);

  // Notes are rebuilt per render: VexFlow objects cannot be drawn twice
  const built = scores.map((p) => p.measures.map((m) => buildMeasureNotes(m, p, p.clef || 'treble')));
  // Width each measure needs, including breathing room beside the barlines
  const needed: number[] = [];
  for (let c = 0; c < measureCount; c++) {
    // chords on later beats need room beside each other
    const spread = scores.some((p) => (p.measures[c]?.chords?.length ?? 0) > 1);
    needed.push(Math.max(minNotesWidth(built.map((part) => part[c]?.vexNotes ?? []), score) * 1.15 + 30, spread ? 170 : 0));
  }

  // The layout is done in unscaled units; zoom shrinks or widens the page it is laid out on
  let layoutW = Math.max(260, pageWidth / zoom);
  const fixed = view.measuresPerSystem || 0;
  const perRow = fixed || autoMeasuresPerSystem(zoom);
  const rows: number[][] = [];
  for (let start = 0; start < measureCount; ) {
    let count = 1;
    let widest = needed[start];
    while (count < perRow && start + count < measureCount) {
      const next = Math.max(widest, needed[start + count]);
      if (!fixed && next * (count + 1) > layoutW - marginX * 2 - 78) break;
      widest = next;
      count++;
    }
    // A chosen line length (or one wide measure) is always honoured: the sheet grows wider
    layoutW = Math.max(layoutW, widest * (fixed ? Math.min(fixed, measureCount) : count) + marginX * 2 + 78);
    rows.push(Array.from({ length: count }, (_, i) => start + i));
    start += count;
  }

  const contentW = layoutW - marginX * 2;
  const totalH = Math.max(260, headerH + rows.length * rowH + 30);

  const renderer = new Renderer(container, Renderer.Backends.SVG);
  renderer.resize(layoutW, totalH);
  const ctx = renderer.getContext();

  // White background & title inside the SVG
  const svgEl = container.querySelector('svg');
  if (svgEl) {
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svgEl.setAttribute('viewBox', `0 0 ${layoutW} ${totalH}`);
    svgEl.style.background = '#ffffff';
    // VexFlow pins a pixel size inline, which stops the sheet from scaling down with its pane
    svgEl.style.width = '';
    svgEl.style.height = '';

    const ns = 'http://www.w3.org/2000/svg';
    const bgRect = document.createElementNS(ns, 'rect');
    bgRect.setAttribute('width', String(layoutW));
    bgRect.setAttribute('height', String(totalH));
    bgRect.setAttribute('fill', '#ffffff');
    svgEl.insertBefore(bgRect, svgEl.firstChild);

    const titleEl = document.createElementNS(ns, 'text');
    titleEl.setAttribute('x', String(layoutW / 2));
    titleEl.setAttribute('y', '34');
    titleEl.setAttribute('text-anchor', 'middle');
    titleEl.setAttribute('font-size', '22');
    titleEl.setAttribute('font-weight', '700');
    titleEl.setAttribute('font-family', "'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif");
    titleEl.setAttribute('fill', '#111827');
    titleEl.textContent = score.title || '오선 악보';
    svgEl.appendChild(titleEl);

    const subEl = document.createElementNS(ns, 'text');
    subEl.setAttribute('x', String(marginX));
    subEl.setAttribute('y', '58');
    subEl.setAttribute('font-size', '13');
    subEl.setAttribute('fill', '#374151');
    subEl.setAttribute('font-family', "'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif");
    subEl.textContent = `♩ = ${score.tempo || 80}`;
    svgEl.appendChild(subEl);

    if (score.composer) {
      const compEl = document.createElementNS(ns, 'text');
      compEl.setAttribute('x', String(layoutW - marginX));
      compEl.setAttribute('y', '58');
      compEl.setAttribute('text-anchor', 'end');
      compEl.setAttribute('font-size', '13');
      compEl.setAttribute('fill', '#4b5563');
      compEl.setAttribute('font-family', "'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif");
      compEl.textContent = `작곡 ${score.composer}`;
      svgEl.appendChild(compEl);
    }
  }

  const vexKey = keyTonicToVexKey(score.keySignature.tonic);
  const timeSig = `${score.timeSignature.beats}/${score.timeSignature.beatType}`;
  const sans = "'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif";

  rows.forEach((rowMeasures, rowIdx) => {
    const y = headerH + rowIdx * rowH;
    // Give the first measure on each row extra width for clef + key signature (+ time sig on row 0)
    const extra = firstExtra(rowIdx);
    const baseW = (contentW - extra) / rowMeasures.length;
    let curX = marginX;

    rowMeasures.forEach((column, mIdx) => {
      const staveW = mIdx === 0 ? baseW + extra : baseW;

      const staves = scores.map((part, partIdx) => {
        const measure: Measure | undefined = part.measures[column];
        const clef = part.clef || 'treble';
        const stave = new Stave(curX, y + partIdx * staveGap, staveW);
        if (mIdx === 0) {
          stave.addClef(clef);
          if (vexKey !== 'C' && clef !== 'percussion') stave.addKeySignature(vexKey);
          if (rowIdx === 0) stave.addTimeSignature(timeSig);
        }
        if (measure?.barlineLeft === 'repeat-start') {
          stave.setBegBarType(VexBarlineType.REPEAT_BEGIN);
        }
        if (measure?.barlineRight === 'repeat-end') {
          stave.setEndBarType(VexBarlineType.REPEAT_END);
        } else if (measure?.barlineRight === 'final') {
          stave.setEndBarType(VexBarlineType.END);
        } else if (measure?.barlineRight === 'double') {
          stave.setEndBarType(VexBarlineType.DOUBLE);
        }
        return stave;
      });

      // Every part starts its first note at the same x, so beats line up vertically
      const noteStart = Math.max(...staves.map((stave) => stave.getNoteStartX()));
      staves.forEach((stave) => {
        stave.setNoteStartX(noteStart);
        stave.setContext(ctx).draw();
      });

      if (full) {
        const join = (type: (typeof StaveConnector.type)[keyof typeof StaveConnector.type]) =>
          new StaveConnector(staves[0], staves[staves.length - 1]).setType(type).setContext(ctx).draw();
        if (mIdx === 0) join(StaveConnector.type.SINGLE_LEFT);
        join(StaveConnector.type.SINGLE_RIGHT);
      }

      // Chord symbols at their quarter of the bar, taken from the first part that has any
      const chords = scores.map((p) => p.measures[column]?.chords).find(Boolean);
      chords?.forEach((chord, slot) => {
        if (!chord || !svgEl) return;
        const ns = 'http://www.w3.org/2000/svg';
        const chordEl = document.createElementNS(ns, 'text');
        const from = mIdx === 0 ? noteStart : curX + 10;
        const chordX = from + ((curX + staveW - from) * slot) / CHORD_SLOTS;
        chordEl.setAttribute('x', String(chordX));
        chordEl.setAttribute('y', String(y + 20));
        chordEl.setAttribute('font-size', chords.length > 1 ? '12.5' : '14');
        chordEl.setAttribute('font-weight', '700');
        chordEl.setAttribute('font-family', sans);
        chordEl.setAttribute('fill', '#0369a1');
        chordEl.setAttribute('stroke', 'none');
        chordEl.textContent = prettyChord(chord);
        const names = chords.length === 1 ? chordToneNames(chord, noteNameStyle) : [];
        if (names.length) {
          const tspan = document.createElementNS(ns, 'tspan');
          tspan.setAttribute('dx', '6');
          tspan.setAttribute('font-size', '11');
          tspan.setAttribute('font-weight', '500');
          tspan.setAttribute('fill', '#64748b');
          tspan.textContent = names.join('·');
          chordEl.appendChild(tspan);
        }
        svgEl.appendChild(chordEl);
      });

      try {
        const playing = staves
          .map((stave, partIdx) => ({ stave, built: built[partIdx][column] }))
          .filter((p) => p.built?.vexNotes.length);
        if (playing.length) {
          const formatter = new Formatter();
          const voices = playing.map((p) => makeVoice(p.built.vexNotes, score));
          voices.forEach((voice) => formatter.joinVoices([voice]));
          const beams = playing.map((p) => Beam.generateBeams(p.built.vexNotes));
          const availW = Math.max(40, curX + staveW - noteStart - 16);
          formatter.format(voices, availW);
          playing.forEach((p, i) => {
            voices[i].draw(ctx, p.stave);
            // Click targets for correcting notes: "part:measure:event"
            const partIdx = staves.indexOf(p.stave);
            p.built.vexNotes.forEach((note, eventIdx) => {
              if (!svgEl) return;
              const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
              const top = p.stave.getYForLine(-1.5);
              hit.setAttribute('class', 'note-hit');
              hit.setAttribute('data-note', `${partIdx}:${column}:${eventIdx}`);
              hit.setAttribute('x', String(note.getAbsoluteX() - 6));
              hit.setAttribute('y', String(top));
              hit.setAttribute('width', '24');
              hit.setAttribute('height', String(p.stave.getYForLine(5.5) - top));
              hit.setAttribute('rx', '4');
              hit.setAttribute('fill', 'transparent');
              hit.setAttribute('stroke', 'none'); // the SVG root sets a stroke
              svgEl.appendChild(hit);
            });
            beams[i].forEach((b) => b.setContext(ctx).draw());
            p.built.tiePairs.forEach(([first, last]) => {
              new StaveTie({
                first_note: first,
                last_note: last,
                first_indices: [0],
                last_indices: [0]
              })
                .setContext(ctx)
                .draw();
            });
          });
        }
      } catch (err) {
        console.warn('VexFlow measure render warning:', err);
      }

      curX += staveW;
    });
  });

  // viewBox keeps the layout; width/height magnify it by the zoom
  if (svgEl) {
    svgEl.setAttribute('viewBox', `0 0 ${layoutW} ${totalH}`);
    svgEl.setAttribute('width', String(Math.round(layoutW * zoom)));
    svgEl.setAttribute('height', String(Math.round(totalH * zoom)));
  }

  return container.innerHTML;
}
