import { CHORD_SLOTS, chordToneNames, NoteNameStyle, prettyChord } from '../core/chords';
import { Accidental, durationToBeats, Measure, NoteDuration, NoteEvent, ScoreIR } from '../core/types';
import { autoMeasuresPerSystem, ViewOptions } from './viewOptions';

function accidentalGlyph(acc: Accidental): string {
  if (acc === '#') return '♯';
  if (acc === 'b') return '♭';
  if (acc === 'n') return '♮';
  if (acc === '##') return 'x';
  if (acc === 'bb') return '♭♭';
  return '';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function underlineCount(duration: NoteDuration): number {
  if (duration === 'eighth') return 1;
  if (duration === 'sixteenth') return 2;
  if (duration === 'thirty-second') return 3;
  return 0;
}

function dashCount(ev: NoteEvent): number {
  if (ev.type === 'rest') return 0;
  if (ev.duration === 'half' && !ev.dotted) return 1;
  if (ev.duration === 'half' && ev.dotted) return 2;
  if (ev.duration === 'whole') return 3;
  return 0;
}

interface RenderSlot {
  kind: 'event' | 'dash';
  event?: NoteEvent;
  x: number;
  width: number;
  /** Position inside the measure, in quarter-note beats */
  beat: number;
}

/**
 * Render one part, or several parts stacked as a full score, into a
 * publication-grade vector SVG Jianpu (숫자보/간보) sheet.
 */
export function renderJianpuSvg(
  input: ScoreIR | ScoreIR[],
  pageWidth = 860,
  noteNameStyle: NoteNameStyle = 'letter',
  view: ViewOptions = {}
): string {
  const scores = Array.isArray(input) ? input : [input];
  const score = scores[0];
  const full = scores.length > 1;
  const zoom = view.zoom || 1;
  const marginX = 44;
  const headerH = 98;
  const measureCount = Math.max(...scores.map((p) => p.measures.length));
  const STACK_STEP = 17;

  // Vertical room of each part (stacked chord tones need more)
  const layouts = scores.map((part) => {
    const maxStack = Math.max(1, ...part.measures.flatMap((m) => m.events.map((e) => e.chordTones?.length || 1)));
    const hasStackedChords = maxStack > 1;
    const hasAnyChords =
      hasStackedChords || (part === score && scores.some((p) => p.measures.some((m) => !!m.chords)));
    const stackExtra = hasStackedChords ? (maxStack - 1) * STACK_STEP + 14 : 0;
    const baseOffset = (hasAnyChords ? 58 : 42) + stackExtra;
    const height = (full ? (hasAnyChords ? 92 : 72) : hasAnyChords ? 124 : 104) + stackExtra;
    return { stackExtra, baseOffset, height };
  });
  const rowH = layouts.reduce((sum, l) => sum + l.height, 0) + (full ? 24 : 0);

  const needed: number[] = [];
  for (let c = 0; c < measureCount; c++) {
    const slots = scores.map((p) =>
      (p.measures[c]?.events ?? []).reduce((n, e) => n + 1 + dashCount(e), 0)
    );
    // chords on later beats need room beside each other
    const spread = scores.some((p) => (p.measures[c]?.chords?.length ?? 0) > 1);
    needed.push(Math.max(spread ? 7 : 1, ...slots) * 21 + 24);
  }

  let layoutW = Math.max(260, pageWidth / zoom);
  const fixed = view.measuresPerSystem || 0;
  const perRow = fixed || autoMeasuresPerSystem(zoom);
  const rows: number[][] = [];
  for (let start = 0; start < measureCount; ) {
    let count = 1;
    let widest = needed[start];
    while (count < perRow && start + count < measureCount) {
      const next = Math.max(widest, needed[start + count]);
      if (!fixed && next * (count + 1) > layoutW - marginX * 2) break;
      widest = next;
      count++;
    }
    // A chosen line length (or one wide measure) is always honoured: the sheet grows wider
    layoutW = Math.max(layoutW, widest * (fixed ? Math.min(fixed, measureCount) : count) + marginX * 2);
    rows.push(Array.from({ length: count }, (_, i) => start + i));
    start += count;
  }

  const contentW = layoutW - marginX * 2;
  const totalH = Math.max(240, headerH + rows.length * rowH + 40);
  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(layoutW * zoom)}" height="${Math.round(totalH * zoom)}" viewBox="0 0 ${layoutW} ${totalH}" style="background:#ffffff;font-family:'Pretendard','Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;">`
  );

  // Title
  parts.push(
    `<text x="${layoutW / 2}" y="36" text-anchor="middle" font-size="24" font-weight="700" fill="#111827">${escapeHtml(
      score.title || '숫자 악보'
    )}</text>`
  );

  // Composer / Lyricist
  const metaRight = [score.lyricist ? `작사 ${score.lyricist}` : '', score.composer ? `작곡 ${score.composer}` : '']
    .filter(Boolean)
    .join(' · ');
  if (metaRight) {
    parts.push(
      `<text x="${layoutW - marginX}" y="${layoutW < 420 ? 52 : 62}" text-anchor="end" font-size="13" fill="#4b5563">${escapeHtml(
        metaRight
      )}</text>`
    );
  }

  // Key, Time, Tempo header (classic Jianpu format: 1=D  4/4  ♩ = 66)
  const keyText = `1=${score.keySignature.tonic.replace('#', '♯').replace('b', '♭')}`;
  const timeText = `${score.timeSignature.beats}/${score.timeSignature.beatType}`;
  const tempoText = `♩ = ${score.tempo || 80}`;

  parts.push(
    `<text x="${marginX}" y="66" font-size="15" font-weight="700" fill="#111827">${escapeHtml(
      keyText
    )}</text>`
  );
  parts.push(
    `<text x="${marginX + 54}" y="66" font-size="15" font-weight="700" fill="#111827">${escapeHtml(
      timeText
    )}</text>`
  );
  parts.push(
    `<text x="${marginX + 102}" y="66" font-size="13.5" fill="#374151">${escapeHtml(
      tempoText
    )}</text>`
  );

  // Subtle divider line
  parts.push(
    `<line x1="${marginX}" y1="80" x2="${layoutW - marginX}" y2="80" stroke="#e5e7eb" stroke-width="1"/>`
  );

  const barTotal = score.timeSignature.beats * (4 / score.timeSignature.beatType);

  rows.forEach((rowMeasures, rowIdx) => {
    const rowTop = headerH + rowIdx * rowH;
    const measureW = contentW / rowMeasures.length;
    let partTop = rowTop;
    const bases = layouts.map((l) => {
      const base = partTop + l.baseOffset;
      partTop += l.height;
      return base;
    });

    // Measure number at start of row
    parts.push(
      `<text x="${marginX - 24}" y="${bases[0] - 4}" font-size="11" fill="#9ca3af">${rowMeasures[0] + 1}</text>`
    );
    if (full) {
      parts.push(
        `<line x1="${marginX - 6}" y1="${bases[0] - 19}" x2="${marginX - 6}" y2="${bases[bases.length - 1] + 7}" stroke="#111827" stroke-width="3"/>`
      );
    }

    scores.forEach((part, partIdx) => rowMeasures.forEach((column, mIdx) => {
      const hits: string[] = [];
      const measure: Measure | undefined = part.measures[column];
      if (!measure) return;
      const baseY = bases[partIdx];
      const { stackExtra } = layouts[partIdx];
      const percussion = part.clef === 'percussion';
      const mx = marginX + mIdx * measureW;
      const mxEnd = mx + measureW;

      // Subtle indicator above measures that were automatically re-checked for beat/spacing alignment
      if (measure.rechecked) {
        parts.push(
          `<rect x="${mx + 3}" y="${baseY - 26 - stackExtra}" width="${Math.max(8, measureW - 6)}" height="3" rx="1.5" fill="#f59e0b" opacity="0.75"/>`
        );
      }

      // Left repeat barline if applicable
      if (measure.barlineLeft === 'repeat-start') {
        drawBarline(parts, mx, baseY, 'repeat-start');
      } else if (mIdx === 0) {
        drawBarline(parts, mx, baseY, 'single');
      }

      // Build render slots (each note/rest + its dashes)
      const slots: RenderSlot[] = [];
      let beat = 0;
      for (const ev of measure.events) {
        slots.push({ kind: 'event', event: ev, x: 0, width: 0, beat });
        const length = durationToBeats(ev.duration, ev.dotted);
        const dashes = dashCount(ev);
        for (let d = 0; d < dashes; d++) {
          slots.push({ kind: 'dash', x: 0, width: 0, beat: beat + d + 1 });
        }
        beat += length;
      }

      const padLeft = measure.barlineLeft === 'repeat-start' ? 18 : 12;
      const padRight = measure.barlineRight === 'repeat-end' || measure.barlineRight === 'final' ? 18 : 12;
      const innerW = Math.max(20, measureW - padLeft - padRight);
      const slotW = innerW / Math.max(1, slots.length);

      slots.forEach((slot, sIdx) => {
        // In a full score notes sit at their beat so the parts line up vertically
        slot.x = full
          ? mx + padLeft + 8 + (innerW - 8) * (slot.beat / Math.max(barTotal, beat))
          : mx + padLeft + slotW * (sIdx + 0.5);
        slot.width = slotW;
      });

      // Click targets for correcting notes: "part:measure:event"
      let eventIndex = 0;
      for (const slot of slots) {
        if (slot.kind !== 'event' || !slot.event) continue;
        const stack = ((slot.event.chordTones?.length || 1) - 1) * STACK_STEP;
        const w = Math.max(14, Math.min(26, slot.width));
        hits.push(
          `<rect class="note-hit" data-note="${partIdx}:${column}:${eventIndex++}" x="${slot.x - w / 2}" y="${baseY - 26 - stack}" width="${w}" height="${42 + stack}" rx="4" fill="transparent" stroke="none"/>`
        );
      }

      // Chord symbols above the top staff, at their quarter of the bar
      const chords = partIdx === 0 ? scores.map((p) => p.measures[column]?.chords).find(Boolean) : undefined;
      chords?.forEach((chord, slot) => {
        if (!chord) return;
        const x = mx + padLeft + (innerW * slot) / CHORD_SLOTS;
        const names = chords.length === 1 ? chordToneNames(chord, noteNameStyle) : [];
        const namesSpan = names.length
          ? `<tspan dx="6" font-size="11" font-weight="500" fill="#64748b">${escapeHtml(names.join('·'))}</tspan>`
          : '';
        parts.push(
          `<text x="${x - 2}" y="${baseY - 34 - stackExtra}" font-size="${chords.length > 1 ? 12.5 : 14}" font-weight="700" fill="#0369a1">${escapeHtml(
            prettyChord(chord)
          )}${namesSpan}</text>`
        );
      });

      // Draw slots
      const slurStarts: number[] = [];
      for (let sIdx = 0; sIdx < slots.length; sIdx++) {
        const slot = slots[sIdx];
        if (slot.kind === 'dash') {
          parts.push(
            `<line x1="${slot.x - 6}" y1="${baseY - 6}" x2="${slot.x + 6}" y2="${baseY - 6}" stroke="#111827" stroke-width="1.8" stroke-linecap="round"/>`
          );
          continue;
        }

        const ev = slot.event!;
        // Percussion has no scale degrees: a struck note is written X
        const digitText = ev.type === 'rest' ? '0' : percussion ? 'X' : String(ev.degree);

        // Stacked chord tones (bottom = root), each with its own accidental & octave dots
        if (!percussion && ev.type === 'note' && ev.chordTones && ev.chordTones.length > 1) {
          ev.chordTones.forEach((tone, tIdx) => {
            const ty = baseY - tIdx * STACK_STEP;
            const acc = accidentalGlyph(tone.accidental);
            if (acc) {
              parts.push(
                `<text x="${slot.x - 9}" y="${ty - 5}" text-anchor="end" font-size="10" font-weight="700" fill="#111827">${acc}</text>`
              );
            }
            parts.push(
              `<text x="${slot.x}" y="${ty}" text-anchor="middle" font-size="15" font-weight="${tIdx === 0 ? 700 : 600}" fill="#111827">${tone.degree}</text>`
            );
            for (let o = 0; o < Math.abs(tone.octaveOffset); o++) {
              const dy = tone.octaveOffset > 0 ? ty - 13 - o * 3.5 : ty + 3.5 + o * 3.5;
              parts.push(`<circle cx="${slot.x}" cy="${dy}" r="1.5" fill="#111827"/>`);
            }
          });
          continue;
        }

        // Accidental to top-left of digit
        if (!percussion && ev.type === 'note' && ev.accidental) {
          parts.push(
            `<text x="${slot.x - 8}" y="${baseY - 10}" text-anchor="end" font-size="11" font-weight="700" fill="#111827">${accidentalGlyph(ev.accidental)}</text>`
          );
        }

        // Main digit
        parts.push(
          `<text x="${slot.x}" y="${baseY}" text-anchor="middle" font-size="20" font-weight="600" fill="#111827">${digitText}</text>`
        );

        // Augmentation dot (for quarter, eighth, sixteenth dotted notes; half dotted uses "- -")
        if (ev.dotted && ev.duration !== 'half') {
          parts.push(
            `<circle cx="${slot.x + 10.5}" cy="${baseY - 5}" r="1.9" fill="#111827"/>`
          );
        }

        // Octave dots above
        if (!percussion && ev.type === 'note' && ev.octaveOffset > 0) {
          for (let o = 0; o < ev.octaveOffset; o++) {
            parts.push(
              `<circle cx="${slot.x}" cy="${baseY - 21 - o * 5.5}" r="1.8" fill="#111827"/>`
            );
          }
        }

        // Octave dots below (positioned below any underlines)
        const uCount = underlineCount(ev.duration);
        if (!percussion && ev.type === 'note' && ev.octaveOffset < 0) {
          const baseDotY = baseY + 8 + uCount * 4.5;
          for (let o = 0; o < -ev.octaveOffset; o++) {
            parts.push(
              `<circle cx="${slot.x}" cy="${baseDotY + o * 5.5}" r="1.8" fill="#111827"/>`
            );
          }
        }

        // Slurs / Ties
        if (ev.slurStart || ev.tieStart) {
          slurStarts.push(slot.x);
        }
        if ((ev.slurEnd || ev.tieEnd) && slurStarts.length > 0) {
          const sx = slurStarts.pop()!;
          const ex = slot.x;
          const midX = (sx + ex) / 2;
          const arcY = baseY - 26;
          parts.push(
            `<path d="M ${sx} ${baseY - 20} Q ${midX} ${arcY - 8} ${ex} ${baseY - 20}" fill="none" stroke="#111827" stroke-width="1.3"/>`
          );
        }

        // Lyric below note
        if (ev.lyric) {
          parts.push(
            `<text x="${slot.x}" y="${baseY + 34}" text-anchor="middle" font-size="13" fill="#374151">${escapeHtml(
              ev.lyric
            )}</text>`
          );
        }
      }

      // Draw connected underlines (level 1 = 8th, level 2 = 16th, level 3 = 32nd)
      for (let level = 1; level <= 3; level++) {
        const lineY = baseY + 4 + (level - 1) * 4.2;
        let runStart = -1;

        for (let sIdx = 0; sIdx <= slots.length; sIdx++) {
          const slot = slots[sIdx];
          const active =
            slot &&
            slot.kind === 'event' &&
            slot.event &&
            underlineCount(slot.event.duration) >= level;

          if (active && runStart === -1) {
            runStart = sIdx;
          } else if (!active && runStart !== -1) {
            const x1 = slots[runStart].x - 7;
            const x2 = slots[sIdx - 1].x + 7;
            parts.push(
              `<line x1="${x1}" y1="${lineY}" x2="${x2}" y2="${lineY}" stroke="#111827" stroke-width="1.4"/>`
            );
            runStart = -1;
          }
        }
      }

      // Right barline
      drawBarline(parts, mxEnd, baseY, measure.barlineRight || 'single');
      parts.push(...hits);
    }));
  });

  parts.push('</svg>');
  return parts.join('\n');
}

function drawBarline(
  parts: string[],
  x: number,
  baseY: number,
  type: 'single' | 'double' | 'final' | 'repeat-start' | 'repeat-end'
): void {
  const y1 = baseY - 19;
  const y2 = baseY + 7;

  if (type === 'single') {
    parts.push(`<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#1f2937" stroke-width="1.3"/>`);
  } else if (type === 'double') {
    parts.push(`<line x1="${x - 3}" y1="${y1}" x2="${x - 3}" y2="${y2}" stroke="#1f2937" stroke-width="1.3"/>`);
    parts.push(`<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#1f2937" stroke-width="1.3"/>`);
  } else if (type === 'final') {
    parts.push(`<line x1="${x - 5}" y1="${y1}" x2="${x - 5}" y2="${y2}" stroke="#111827" stroke-width="1.2"/>`);
    parts.push(`<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#111827" stroke-width="3.2"/>`);
  } else if (type === 'repeat-start') {
    parts.push(`<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#111827" stroke-width="3"/>`);
    parts.push(`<line x1="${x + 5}" y1="${y1}" x2="${x + 5}" y2="${y2}" stroke="#111827" stroke-width="1.2"/>`);
    parts.push(`<circle cx="${x + 9}" cy="${baseY - 10}" r="1.6" fill="#111827"/>`);
    parts.push(`<circle cx="${x + 9}" cy="${baseY - 2}" r="1.6" fill="#111827"/>`);
  } else if (type === 'repeat-end') {
    parts.push(`<circle cx="${x - 9}" cy="${baseY - 10}" r="1.6" fill="#111827"/>`);
    parts.push(`<circle cx="${x - 9}" cy="${baseY - 2}" r="1.6" fill="#111827"/>`);
    parts.push(`<line x1="${x - 5}" y1="${y1}" x2="${x - 5}" y2="${y2}" stroke="#111827" stroke-width="1.2"/>`);
    parts.push(`<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#111827" stroke-width="3"/>`);
  }
}
