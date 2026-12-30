import { createWorker, PSM } from 'tesseract.js';
import { CHORD_SLOTS, parseChordSymbol, trimChords } from '../chords';
import { binarizeAdaptive, BinaryImage, BoundingBox, findConnectedComponents } from './imageUtils';
import { PdfTextToken } from './pdfLoader';
import { OmrLayout, SystemLayout } from './staffOmr';

/** A piece of text above a system: left edge in page pixels. */
interface Word {
  text: string;
  x: number;
}

/**
 * A printed chord symbol starts with a capital root. Lower-case or partial
 * matches are OCR noise from stems and beams, so they are rejected.
 */
function asChord(text: string): string | null {
  const clean = text.replace(/[|_.,:;'"‘’“”]+/g, '').trim();
  if (!/^[A-G]/.test(clean)) return null;
  const whole = parseChordSymbol(clean);
  if (whole) return whole.display;
  // Some charts print the chord tones right after the symbol ("C C·E·G"): accept
  // the symbol only when what follows spells exactly its own notes
  const letters = (text: string) => text.replace(/[^A-G]/g, '');
  for (let cut = clean.length - 1; cut > 0; cut--) {
    const chord = parseChordSymbol(clean.slice(0, cut));
    if (chord && letters(clean.slice(cut)) === chord.tones.map((t) => t.step).join('')) return chord.display;
  }
  return null;
}

/** The strip above a system where chord symbols are printed. */
function band(system: SystemLayout): { top: number; bottom: number } {
  const s = system.space;
  return {
    top: Math.max(0, Math.round(Math.max(system.above + s * 0.8, system.top - s * 6))),
    bottom: Math.round(system.top - s * 0.25)
  };
}

function wordsFromText(tokens: PdfTextToken[], scale: number, system: SystemLayout): Word[] {
  const { top, bottom } = band(system);
  return tokens
    .filter((t) => {
      const middle = (t.y + t.height / 2) * scale;
      return middle >= top && middle <= bottom;
    })
    .flatMap((t) => {
      // One text item may hold several symbols: spread them by character position
      const out: Word[] = [];
      for (const match of t.str.matchAll(/\S+/g)) {
        out.push({ text: match[0], x: (t.x + (t.width * (match.index ?? 0)) / t.str.length) * scale });
      }
      return out;
    });
}

/**
 * Letter-sized ink above a system, gathered into words. Stems, beams and note
 * heads reaching up from the staff are taller than text or touch the strip's
 * lower edge, and are left out.
 */
function findWords(bin: BinaryImage, system: SystemLayout): BoundingBox[] {
  const { top, bottom } = band(system);
  const s = system.space;
  if (bottom - top < s) return [];
  const glyphs = findConnectedComponents(bin, 0, top, bin.width, bottom - top, Math.max(3, Math.round(s * s * 0.03)))
    .filter((b) => b.h <= s * 2.6 && b.w <= s * 4 && b.y + b.h < bottom - 1)
    .sort((a, b) => a.x - b.x);

  const words: BoundingBox[] = [];
  for (const g of glyphs) {
    const word = words.find(
      (w) => g.x - (w.x + w.w) < s * 0.7 && g.y < w.y + w.h + s * 0.3 && g.y + g.h > w.y - s * 0.3
    );
    if (!word) {
      words.push({ ...g });
      continue;
    }
    const right = Math.max(word.x + word.w, g.x + g.w);
    const low = Math.max(word.y + word.h, g.y + g.h);
    word.x = Math.min(word.x, g.x);
    word.y = Math.min(word.y, g.y);
    word.w = right - word.x;
    word.h = low - word.y;
  }
  // a chord symbol is at least a capital letter tall
  return words.filter((w) => w.h >= s * 0.7 && w.w >= s * 0.4);
}

async function wordsFromImage(layout: OmrLayout): Promise<Word[][]> {
  const bin = binarizeAdaptive(layout.page);
  const worker = await createWorker('eng');
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
      tessedit_char_whitelist: 'ABCDEFGMabdgijmnsu#0123456789/+-()'
    });
    const out: Word[][] = [];
    for (const system of layout.systems) {
      const list: Word[] = [];
      for (const box of findWords(bin, system)) {
        // Each word is read alone, enlarged, with a white margin around it. A letter
        // on the edge of recognition is tried again at other sizes.
        const pad = Math.ceil(system.space * 0.25);
        const margin = 20;
        let text = '';
        for (const height of [40, 30, 56]) {
          const zoom = Math.max(1, Math.min(6, height / box.h));
          const crop = document.createElement('canvas');
          crop.width = Math.round((box.w + pad * 2) * zoom) + margin * 2;
          crop.height = Math.round((box.h + pad * 2) * zoom) + margin * 2;
          const ctx = crop.getContext('2d')!;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, crop.width, crop.height);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(
            layout.page,
            box.x - pad,
            box.y - pad,
            box.w + pad * 2,
            box.h + pad * 2,
            margin,
            margin,
            crop.width - margin * 2,
            crop.height - margin * 2
          );
          const { data } = await worker.recognize(crop);
          text = data.text.replace(/\s+/g, '');
          if (asChord(text)) break;
        }
        list.push({ text, x: box.x });
      }
      out.push(list);
    }
    return out;
  } finally {
    await worker.terminate();
  }
}

/** Beat under a position, interpolated between the notes of the measure. */
function beatAt(x: number, spot: SystemLayout['measures'][number], barBeats: number): number {
  const points = [...spot.points].sort((a, b) => a.x - b.x);
  if (!points.length) return ((x - spot.from) / (spot.to - spot.from)) * barBeats;
  points.push({ x: spot.to, beat: barBeats });
  const at = x;
  if (at <= points[0].x) return points[0].beat;
  const next = points.findIndex((p) => p.x > at);
  if (next < 0) return barBeats;
  const [a, b] = [points[next - 1], points[next]];
  return a.beat + ((b.beat - a.beat) * (at - a.x)) / Math.max(1, b.x - a.x);
}

/**
 * Chord symbols printed above each system, as four slots per measure. A PDF's
 * own text is used when it has any; otherwise the page is read with Tesseract
 * on this computer (no tokens; its language data downloads once).
 */
export async function readChordSymbols(
  layout: OmrLayout,
  barBeats: number,
  textTokens: PdfTextToken[] = []
): Promise<Map<number, string[]>> {
  let words = layout.systems.map((system) => wordsFromText(textTokens, layout.scale, system));
  if (!words.some((list) => list.some((w) => asChord(w.text)))) words = await wordsFromImage(layout);

  const found = new Map<number, string[]>();
  layout.systems.forEach((system, index) => {
    for (const word of words[index]) {
      const chord = asChord(word.text);
      if (!chord) continue;
      const s = system.space;
      // The first symbol of a line may sit left of the first note, above the clef
      const spot =
        system.measures.find((m) => word.x >= m.from - s && word.x < m.to - s) ??
        (system.measures[0] && word.x < system.measures[0].from ? system.measures[0] : undefined);
      if (!spot) continue;
      // the left edge of a symbol lines up with the left side of its note, half a space before the centre
      const beat = beatAt(word.x + s * 0.6, spot, barBeats);
      let slot = Math.max(0, Math.min(CHORD_SLOTS - 1, Math.round((beat / barBeats) * CHORD_SLOTS)));
      const slots = found.get(spot.measure) ?? [];
      while (slot < CHORD_SLOTS && slots[slot]) slot++;
      if (slot < CHORD_SLOTS) slots[slot] = chord;
      found.set(spot.measure, slots);
    }
  });

  for (const [measure, slots] of found) found.set(measure, trimChords(slots) ?? []);
  return found;
}
