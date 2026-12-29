/** Offline time-signature reader: digit / common-time glyphs matched against small bitmaps. */
import { BinaryImage, findConnectedComponents, StaffSystem } from './imageUtils';
import { TIME_SIG_TEMPLATES } from './timeSigTemplates';

export const GRID_W = 10;
export const GRID_H = 14;

export interface GlyphShape {
  /** width / height of the tight bounding box */
  aspect: number;
  /** GRID_W x GRID_H ink coverage, 0..9 per cell */
  cells: number[];
}

export interface TimeSigTemplate extends GlyphShape {
  /** '0'..'9', 'C' (common time) or 'cut' */
  label: string;
}

export interface TimeSigGlyphs {
  /** Right edge of the signature on the page */
  endX: number;
  /** Stacked numerals, left to right */
  top: GlyphShape[];
  bottom: GlyphShape[];
  /** A single symbol centred on the staff (C or cut C) */
  whole: GlyphShape | null;
}

/** Tight-crop the ink inside a window and resample it to the matching grid. */
function shapeOf(bin: BinaryImage, x0: number, x1: number, y0: number, y1: number): (GlyphShape & { h: number }) | null {
  let minX = x1;
  let maxX = x0 - 1;
  let minY = y1;
  let maxY = y0 - 1;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!bin.data[y * bin.width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const cells: number[] = [];
  for (let gy = 0; gy < GRID_H; gy++) {
    const ya = minY + Math.floor((gy * h) / GRID_H);
    const yb = Math.max(ya + 1, minY + Math.floor(((gy + 1) * h) / GRID_H));
    for (let gx = 0; gx < GRID_W; gx++) {
      const xa = minX + Math.floor((gx * w) / GRID_W);
      const xb = Math.max(xa + 1, minX + Math.floor(((gx + 1) * w) / GRID_W));
      let ink = 0;
      for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) ink += bin.data[y * bin.width + x];
      cells.push(Math.round((9 * ink) / ((xb - xa) * (yb - ya))));
    }
  }
  return { aspect: Math.round((w / h) * 100) / 100, cells, h };
}

/** Side-by-side numerals (e.g. "12") separated by blank columns. */
function splitDigits(bin: BinaryImage, x0: number, x1: number, y0: number, y1: number, s: number): GlyphShape[] {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let x = x0; x <= x1; x++) {
    let ink = false;
    if (x < x1) for (let y = y0; y < y1 && !ink; y++) ink = bin.data[y * bin.width + x] === 1;
    if (ink && start < 0) start = x;
    if (!ink && start >= 0) {
      runs.push([start, x]);
      start = -1;
    }
  }
  // Pieces of one numeral (cut apart by line removal) are rejoined; numerals
  // that touch each other are separated at their thinnest column
  const pieces: Array<[number, number]> = [];
  for (const run of runs) {
    const prev = pieces[pieces.length - 1];
    if (prev && run[0] - prev[1] <= s * 0.2 && run[1] - prev[0] <= s * 1.9) prev[1] = run[1];
    else pieces.push(run);
  }
  for (let i = pieces.length - 1; i >= 0; i--) {
    const [a, b] = pieces[i];
    if (b - a <= s * 2.1) continue;
    let cut = a;
    let least = Infinity;
    for (let x = Math.round(a + (b - a) * 0.3); x < a + (b - a) * 0.7; x++) {
      let ink = 0;
      for (let y = y0; y < y1; y++) ink += bin.data[y * bin.width + x];
      if (ink < least) {
        least = ink;
        cut = x;
      }
    }
    pieces.splice(i, 1, [a, cut], [cut, b]);
  }
  const shapes: GlyphShape[] = [];
  for (const [a, b] of pieces) {
    if (b - a < s * 0.35) continue;
    const shape = shapeOf(bin, a, b, y0, y1);
    if (!shape || shape.h < s * 1.4 || shape.h > s * 2.3) return [];
    shapes.push({ aspect: shape.aspect, cells: shape.cells });
  }
  return shapes;
}

/** Cut out whatever stands where a time signature would be, right of `fromX`. */
export function extractTimeSignature(
  cleaned: BinaryImage,
  sys: StaffSystem,
  fromX: number
): TimeSigGlyphs | null {
  const s = sys.staffSpace;
  const y0 = Math.max(0, Math.round(sys.lines[0] - s * 0.25));
  const y1 = Math.min(cleaned.height, Math.round(sys.lines[4] + s * 0.25) + 1);
  const parts = findConnectedComponents(
    cleaned,
    fromX,
    y0,
    s * 7,
    y1 - y0,
    Math.max(3, Math.round(s * s * 0.06))
  )
    .filter((b) => b.x > fromX) // anything touching the edge belongs to the clef or key
    .sort((a, b) => a.x - b.x);

  const first = parts.findIndex((b) => b.w >= s * 0.4 && b.h >= s * 0.6);
  if (first < 0 || parts[first].x - fromX > s * 2.5) return null;

  const left = parts[first].x;
  let right = left + parts[first].w;
  let top = parts[first].y;
  let bottom = top + parts[first].h;
  for (const b of parts.slice(first + 1)) {
    if (b.x - right > s * 0.3) break;
    right = Math.max(right, b.x + b.w);
    top = Math.min(top, b.y);
    bottom = Math.max(bottom, b.y + b.h);
  }
  const width = right - left;
  const height = bottom - top;
  if (width > s * 4 || width < s * 0.7 || height < s * 1.6) return null;

  const mid = Math.round(sys.lines[2]);
  if (height >= s * 3.5) {
    return {
      endX: right,
      top: splitDigits(cleaned, left, right, top, mid, s),
      bottom: splitDigits(cleaned, left, right, mid + 1, bottom, s),
      whole: null
    };
  }
  if (Math.abs((top + bottom) / 2 - sys.lines[2]) > s * 0.45) return null;
  const shape = shapeOf(cleaned, left, right, top, bottom);
  return { endX: right, top: [], bottom: [], whole: shape && { aspect: shape.aspect, cells: shape.cells } };
}

const COMMON_SIGNATURES = [
  '2/2', '3/2', '4/2',
  '2/4', '3/4', '4/4', '5/4', '6/4', '7/4',
  '3/8', '4/8', '5/8', '6/8', '7/8', '9/8', '12/8'
];

function bestLabel(shape: GlyphShape, labels: (label: string) => boolean, minScore: number): string | null {
  let best: string | null = null;
  let bestScore = minScore;
  for (const t of TIME_SIG_TEMPLATES) {
    if (!labels(t.label)) continue;
    let diff = 0;
    for (let i = 0; i < t.cells.length; i++) diff += Math.abs(t.cells[i] - shape.cells[i]);
    const score = 1 - diff / (9 * t.cells.length) - 0.25 * Math.abs(t.aspect - shape.aspect);
    if (score > bestScore) {
      bestScore = score;
      best = t.label;
    }
  }
  return best;
}

export function readTimeSignature(
  cleaned: BinaryImage,
  sys: StaffSystem,
  fromX: number
): { beats: number; beatType: number; endX: number } | null {
  const glyphs = extractTimeSignature(cleaned, sys, fromX);
  if (!glyphs) return null;
  if (glyphs.whole) {
    const symbol = bestLabel(glyphs.whole, (l) => l === 'C' || l === 'cut', 0.8);
    if (!symbol) return null;
    return { beats: symbol === 'C' ? 4 : 2, beatType: symbol === 'C' ? 4 : 2, endX: glyphs.endX };
  }
  const number = (shapes: GlyphShape[]) => {
    const digits = shapes.map((g) => bestLabel(g, (l) => l >= '0' && l <= '9' && l.length === 1, 0.68));
    return digits.length && digits.every((d) => d !== null) ? Number(digits.join('')) : NaN;
  };
  const beats = number(glyphs.top);
  const beatType = number(glyphs.bottom);
  // Only signatures that occur in practice: a misread digit should not invent "8/4"
  if (!COMMON_SIGNATURES.includes(`${beats}/${beatType}`)) return null;
  return { beats, beatType, endX: glyphs.endX };
}
