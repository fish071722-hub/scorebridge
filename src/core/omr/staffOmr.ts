import {
  durationToBeats,
  getKeyDefaultAlterForStep,
  getKeyInfoByFifths,
  getKeyInfoByTonic,
  Measure,
  nextNoteId,
  NoteDuration,
  NoteEvent,
  ScoreIR,
  STEP_NAMES,
  westernToJianpu
} from '../types';
import {
  binarizeAdaptive,
  BinaryImage,
  BoundingBox,
  detectStaffSystems,
  estimateSkewDegrees,
  findConnectedComponents,
  rotateCanvas,
  StaffSystem
} from './imageUtils';
import { readTimeSignature } from './timeSignature';

export interface StaffOmrOptions {
  title?: string;
  /** Used only when the page's clefs cannot be read */
  keyTonic?: string;
  /** beats / beatType are used only when no time signature can be read */
  beats?: number;
  beatType?: number;
  tempo?: number;
  clef?: 'treble' | 'bass';
  sourceFormat?: 'pdf-staff' | 'image-staff';
}

export interface OmrPart {
  /** Position of the staff inside each system, from the top (0-based) */
  staff: number;
  clef: ScoreIR['clef'];
  score: ScoreIR;
}

/** Where one measure sits on the page, to place text read from above it. */
export interface MeasureSpot {
  measure: number;
  from: number;
  to: number;
  /** Note positions and the beat (in quarters) each one falls on */
  points: Array<{ x: number; beat: number }>;
}

/** One system, in the coordinates of the processed page. */
export interface SystemLayout {
  /** Top line of the top staff, and its line spacing */
  top: number;
  space: number;
  /** Lowest line of the system above, or 0 */
  above: number;
  measures: MeasureSpot[];
}

export interface OmrLayout {
  page: HTMLCanvasElement;
  /** Processed page size relative to the input canvas */
  scale: number;
  systems: SystemLayout[];
}

export interface OmrResult {
  layout?: OmrLayout;
  /** The first pitched part */
  score: ScoreIR;
  /** Every staff of the system, percussion included */
  parts?: OmrPart[];
  summary: string;
  detectedSystems: number;
  detectedNotes: number;
  recheckedMeasures?: number;
}

type Alter = -1 | 0 | 1;

interface Head {
  x: number;
  y: number;
  box: BoundingBox;
  hollow: boolean;
  duration: NoteDuration;
  dotted: boolean;
  stemX: number | null;
  alter: Alter | null;
  /** Far end of the stem, where beams and flags live */
  tipY: number;
  /** Diatonic steps above the bottom staff line */
  step: number;
}

interface Symbol_ {
  x: number;
  duration: NoteDuration;
  dotted: boolean;
  /** Empty for a rest */
  heads: Head[];
  clef?: 'treble' | 'bass';
}

/**
 * Local zero-token OMR for Western 5-line staff notation (printed scores).
 *
 * Pipeline: paper-normalized binarization -> deskew -> staff detection -> line
 * removal -> noteheads (morphological opening, hollow heads hole-filled first)
 * -> stems / beams / flags / dots / accidentals -> rests -> barlines.
 * All distances are expressed in staff spaces so any resolution works.
 */
export function recognizeStaffCanvas(
  canvas: HTMLCanvasElement,
  options: StaffOmrOptions = {}
): OmrResult {
  let page = canvas;
  let bin = binarizeAdaptive(page);
  const skew = estimateSkewDegrees(bin);
  if (Math.abs(skew) >= 0.15) {
    page = rotateCanvas(page, -skew);
    bin = binarizeAdaptive(page);
  }
  let staves = detectStaffSystems(bin);
  // Small print (full scores on one page) is enlarged before symbols are read
  const space = staves.length ? staves.map((y) => y.staffSpace).sort((a, b) => a - b)[staves.length >> 1] : 0;
  if (space && space < 14) {
    page = scaleCanvas(page, Math.min(3, 20 / space));
    bin = binarizeAdaptive(page);
    staves = detectStaffSystems(bin);
  }

  const clef = options.clef || 'treble';
  const cleaned = staves.length ? removeStaffLines(bin, staves) : bin;
  const forHeads = staves.length ? removeStaffLines(bin, staves, 0) : bin;
  const systems = groupStaves(bin, staves);

  let detectedFifths = 0;
  let sawClef = false;
  let detectedTime: { beats: number; beatType: number } | null = null;
  /** Keyed by staff position within its system */
  const tracks = new Map<number, { clef: ScoreIR['clef']; measures: Symbol_[][] }>();
  let flat = 0;
  const layouts: SystemLayout[] = [];
  systems.forEach((system, systemIdx) => {
    const layout: SystemLayout = {
      top: system[0].lines[0],
      space: system[0].staffSpace,
      above: systemIdx ? systems[systemIdx - 1][systems[systemIdx - 1].length - 1].lines[4] : 0,
      measures: []
    };
    layouts.push(layout);
    system.forEach((sys, staffIdx) => {
      const s = sys.staffSpace;
      const i = flat++;
      // Never reach into the neighbouring staff
      const prevBottom = i > 0 ? staves[i - 1].lines[4] : -Infinity;
      const nextTop = i + 1 < staves.length ? staves[i + 1].lines[0] : Infinity;
      const top = Math.max(0, Math.round(Math.max(sys.lines[0] - s * 4.5, (prevBottom + sys.lines[0]) / 2)));
      const bottom = Math.min(
        bin.height,
        Math.round(Math.min(sys.lines[4] + s * 4.5, (nextTop + sys.lines[4]) / 2))
      );
      // Ledger-line notes may reach past the midpoint; ownership is decided by the ledger lines
      const reach: [number, number] = [
        Math.max(0, Math.round(Math.max(sys.lines[0] - s * 4.5, prevBottom + s * 0.6))),
        Math.min(bin.height, Math.round(Math.min(sys.lines[4] + s * 4.5, nextTop - s * 0.6)))
      ];
      const read = readSystem(bin, cleaned, forHeads, sys, top, bottom, reach, systemIdx === 0, system.length > 1);
      if (read.clef && read.clef !== 'percussion') sawClef = true;
      if (read.fifths !== 0 && detectedFifths === 0) detectedFifths = read.fifths;
      if (read.time && !detectedTime) detectedTime = read.time;
      const track = tracks.get(staffIdx) ?? { clef: read.clef ?? clef, measures: [] };
      const staffClef = read.clef ?? track.clef;
      // percussion notes sit where the same letters sit on a treble staff
      const pitchClef = staffClef === 'bass' ? 'bass' : 'treble';
      read.measures.forEach((measure, n) => {
        for (const sym of measure) sym.clef = pitchClef;
        // Measures are numbered by the top staff; the others only add note positions
        if (staffIdx === 0) {
          layout.measures.push({ measure: track.measures.length, ...read.spans[n], points: [] });
        }
        const spot = layout.measures[n];
        let beat = 0;
        for (const sym of measure) {
          spot?.points.push({ x: sym.x, beat });
          beat += durationToBeats(sym.duration, sym.dotted);
        }
        track.measures.push(measure);
      });
      tracks.set(staffIdx, track);
    });
  });

  const time = detectedTime as { beats: number; beatType: number } | null;
  const beats = time?.beats ?? (options.beats || 4);
  const beatType = time?.beatType ?? (options.beatType || 4);
  const expected = beats * (4 / beatType);
  const keyInfo = detectedFifths
    ? getKeyInfoByFifths(detectedFifths)
    : // a readable clef with nothing after it means there is no key signature
      getKeyInfoByTonic(sawClef ? 'C' : options.keyTonic || 'C');
  const keySignature = { tonic: keyInfo.tonic, fifths: keyInfo.fifths, mode: 'major' as const };

  const buildScore = (track: { clef: ScoreIR['clef']; measures: Symbol_[][] }) => {
    let notes = 0;
    let mismatched = 0;
    const measures: Measure[] = track.measures.map((symbols, index) => {
      // An accidental holds for the same pitch until the barline
      const carried = new Map<number, Alter>();
      const events = symbols.map((sym) => symbolToEvent(sym, keySignature, carried));
      notes += events.length;
      const sum = events.reduce((a, e) => a + durationToBeats(e.duration, e.dotted), 0);
      const off = Math.abs(sum - expected) > 0.01;
      if (off) mismatched++;
      return { number: index + 1, events, barlineRight: 'single', rechecked: off };
    });
    if (measures.length === 0) {
      measures.push({
        number: 1,
        events: [
          {
            id: nextNoteId(),
            type: 'rest',
            degree: 0,
            accidental: null,
            octaveOffset: 0,
            duration: 'whole',
            dotted: false
          }
        ]
      });
    }
    measures[measures.length - 1].barlineRight = 'final';
    const score: ScoreIR = {
      title: options.title || '오선보 변환 악보',
      keySignature,
      timeSignature: { beats, beatType },
      tempo: options.tempo || 84,
      clef: track.clef,
      measures,
      sourceFormat: options.sourceFormat || 'image-staff'
    };
    return { score, notes, mismatched };
  };

  const built = [...tracks.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([staff, track]) => ({ staff, clef: track.clef, ...buildScore(track) }));
  const main = built.find((b) => b.clef !== 'percussion') ?? built[0] ?? buildScore({ clef, measures: [] });

  return {
    layout: { page, scale: page.width / canvas.width, systems: layouts },
    score: main.score,
    parts: built.map(({ staff, clef: partClef, score }) => ({ staff, clef: partClef, score })),
    summary: staves.length
      ? `오선보 로컬 OMR 완료: ${staves.length}개 단, ${main.score.measures.length}마디, 총 ${main.notes}개 음표/쉼표 인식 (박자 확인 필요 ${main.mismatched}마디).`
      : '이미지에서 5선 오선보를 찾지 못했습니다.',
    detectedSystems: staves.length,
    detectedNotes: main.notes,
    recheckedMeasures: main.mismatched
  };
}

function scaleCanvas(canvas: HTMLCanvasElement, factor: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.round(canvas.width * factor);
  out.height = Math.round(canvas.height * factor);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}

/** Staves joined by the line at their left edge are played together (one system). */
function groupStaves(bin: BinaryImage, staves: StaffSystem[]): StaffSystem[][] {
  const groups: StaffSystem[][] = [];
  staves.forEach((staff, i) => {
    const prev = staves[i - 1];
    let joined = false;
    if (prev) {
      const s = staff.staffSpace;
      const from = Math.round(prev.lines[4]);
      const to = Math.round(staff.lines[0]);
      for (let x = Math.max(1, Math.round(staff.xStart - s)); x <= staff.xStart + s && !joined; x++) {
        const [, end] = verticalRun(bin, x, from);
        joined = end >= to;
      }
    }
    if (joined) groups[groups.length - 1].push(staff);
    else groups.push([staff]);
  });
  return groups;
}

type ClefKind = 'treble' | 'bass' | 'percussion';

function findClef(parts: BoundingBox[], sys: StaffSystem): { kind: ClefKind; right: number } | null {
  const s = sys.staffSpace;
  const near = parts.filter((b) => b.x < sys.xStart + s * 4 && b.w >= s * 0.3);
  const bars = near.filter(
    (b) =>
      b.w >= s * 0.3 && b.w <= s * 0.9 && b.h >= s * 1.5 && b.h <= s * 2.5 &&
      b.area / (b.w * b.h) > 0.75 && Math.abs(b.y + b.h / 2 - sys.lines[2]) < s * 0.4
  );
  if (bars.length >= 2) return { kind: 'percussion', right: Math.max(...bars.map((b) => b.x + b.w)) };
  const big = near.find((b) => b.h >= s * 2.5 && b.w >= s * 1.4);
  if (!big) return null;
  // The treble clef reaches beyond the staff; the bass clef hangs from the top line
  const bass = big.h < s * 4.2 && big.y > sys.lines[0] - s * 0.5 && big.y + big.h < sys.lines[4];
  return { kind: bass ? 'bass' : 'treble', right: big.x + big.w };
}

/** Erase thin horizontal staff lines while keeping symbols that cross them. */
export function removeStaffLines(bin: BinaryImage, systems: StaffSystem[], slack = 1): BinaryImage {
  const out = new Uint8Array(bin.data);
  const { width, height, data } = bin;

  for (const sys of systems) {
    const maxRun = Math.max(1, Math.round(sys.lineThickness) + slack);
    const reach = Math.max(1, Math.round(sys.staffSpace * 0.12));
    for (const lineY of sys.lines) {
      const center = Math.round(lineY);
      for (let x = sys.xStart; x <= sys.xEnd; x++) {
        // Find ink at (or right next to) the expected line row
        let seed = -1;
        for (let d = 0; d <= reach && seed < 0; d++) {
          if (center - d >= 0 && data[(center - d) * width + x]) seed = center - d;
          else if (center + d < height && data[(center + d) * width + x]) seed = center + d;
        }
        if (seed < 0) continue;
        let top = seed;
        while (top > 0 && data[(top - 1) * width + x]) top--;
        let bot = seed;
        while (bot + 1 < height && data[(bot + 1) * width + x]) bot++;
        if (bot - top + 1 <= maxRun) {
          for (let y = top; y <= bot; y++) out[y * width + x] = 0;
        }
      }
    }
  }
  return { width, height, data: out };
}

/** Vertical ink run through (x, y), tolerating a 1px horizontal wobble. */
function verticalRun(bin: BinaryImage, x: number, y: number): [number, number] {
  const { width, height, data } = bin;
  const ink = (yy: number) =>
    data[yy * width + x] || data[yy * width + x - 1] || data[yy * width + x + 1];
  if (!ink(y)) return [y, y - 1];
  let top = y;
  let bot = y;
  while (top > 0 && ink(top - 1)) top--;
  while (bot + 1 < height && ink(bot + 1)) bot++;
  return [top, bot];
}

/** Binary opening with an ellipse: keeps only blobs as thick as a notehead. */
function openWithEllipse(src: BinaryImage, rx: number, ry: number): BinaryImage {
  const { width, height, data } = src;
  const span: number[] = [];
  for (let dy = -ry; dy <= ry; dy++) {
    span.push(Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5))))));
  }
  const prefix = new Int32Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      prefix[y * (width + 1) + x + 1] = prefix[y * (width + 1) + x] + data[y * width + x];
    }
  }
  const out = new Uint8Array(width * height);
  for (let y = ry; y < height - ry; y++) {
    for (let x = rx; x < width - rx; x++) {
      if (!data[y * width + x]) continue;
      let fits = true;
      for (let dy = -ry; dy <= ry && fits; dy++) {
        const half = span[dy + ry];
        const row = (y + dy) * (width + 1);
        fits = prefix[row + x + half + 1] - prefix[row + x - half] === half * 2 + 1;
      }
      if (!fits) continue;
      for (let dy = -ry; dy <= ry; dy++) {
        const half = span[dy + ry];
        out.fill(1, (y + dy) * width + x - half, (y + dy) * width + x + half + 1);
      }
    }
  }
  return { width, height, data: out };
}

/** Copy of the region with small enclosed white areas (hollow noteheads) painted in. */
function fillSmallHoles(
  region: BinaryImage,
  s: number
): { filled: BinaryImage; holes: BoundingBox[] } {
  const { width, height, data } = region;
  const inverted = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) inverted[i] = data[i] ? 0 : 1;
  const whites = findConnectedComponents(
    { width, height, data: inverted },
    0,
    0,
    width,
    height,
    Math.max(3, Math.round(s * s * 0.03)),
    Math.round(s * s * 1.3)
  );
  const holes = whites.filter(
    (h) =>
      h.x > 0 && h.y > 0 && h.x + h.w < width && h.y + h.h < height && h.w <= s * 1.4 && h.h <= s * 1.1 &&
      // long thin slits are the gaps between double beams, not notehead interiors
      !(h.w > s * 0.85 && h.h < s * 0.42)
  );
  const filled = new Uint8Array(data);
  for (const hole of holes) {
    // Scanline fill between the ink that bounds the hole
    for (let y = hole.y; y < hole.y + hole.h; y++) {
      let first = -1;
      let last = -1;
      for (let x = hole.x; x < hole.x + hole.w; x++) {
        if (!data[y * width + x]) {
          if (first < 0) first = x;
          last = x;
        }
      }
      if (first >= 0) filled.fill(1, y * width + first, y * width + last + 1);
    }
  }
  return { filled: { width, height, data: filled }, holes };
}

function crop(bin: BinaryImage, top: number, bottom: number): BinaryImage {
  return {
    width: bin.width,
    height: bottom - top,
    data: bin.data.slice(top * bin.width, bottom * bin.width)
  };
}

interface Accidental_ {
  box: BoundingBox;
  alter: Alter;
  /** Pitch row the sign belongs to */
  y: number;
}

/** Sharp / flat / natural are told apart by their long vertical strokes. */
function classifyAccidental(bin: BinaryImage, box: BoundingBox, s: number): Accidental_ | null {
  if (box.w < s * 0.4 || box.w > s * 1.35 || box.h < s * 1.7 || box.h > s * 3.7) return null;
  const strokes: Array<{ x: number; top: number; bot: number }> = [];
  for (let x = box.x; x < box.x + box.w; x++) {
    let best = 0;
    let bestTop = 0;
    let run = 0;
    for (let y = box.y; y < box.y + box.h; y++) {
      run = bin.data[y * bin.width + x] ? run + 1 : 0;
      if (run > best) {
        best = run;
        bestTop = y - run + 1;
      }
    }
    if (best < box.h * 0.62) continue;
    const prev = strokes[strokes.length - 1];
    if (prev && x - prev.x <= 2) {
      prev.x = x;
      prev.top = Math.min(prev.top, bestTop);
      prev.bot = Math.max(prev.bot, bestTop + best);
    } else {
      strokes.push({ x, top: bestTop, bot: bestTop + best });
    }
  }
  if (strokes.length === 1 && strokes[0].x - box.x < box.w * 0.45 && box.h < s * 3) {
    // Flat: the bowl (pitch row) sits about half a space above the bottom
    return { box, alter: -1, y: box.y + box.h - s * 0.55 };
  }
  if (strokes.length === 2) {
    const a = strokes[0];
    const b = strokes[1];
    const natural = b.top - a.top > s * 0.35 && b.bot - a.bot > s * 0.35;
    return { box, alter: natural ? 0 : 1, y: box.y + box.h / 2 };
  }
  return null;
}

function findHeads(
  cleaned: BinaryImage,
  raw: BinaryImage,
  sys: StaffSystem,
  top: number,
  bottom: number,
  xFrom: number
): Head[] {
  const s = sys.staffSpace;
  const region = crop(cleaned, top, bottom);
  const { filled, holes } = fillSmallHoles(region, s);
  // In a stacked whole-note chord a head lying against a staff line can lose its rim
  // with the line; before removal it is still closed. Only holes above or below an
  // already confirmed one qualify, so gaps between stems and lines are never used.
  const confirmed = holes.filter((o) => o.w >= s * 0.3 && o.h >= s * 0.2);
  for (const h of fillSmallHoles(crop(raw, top, bottom), s).holes) {
    if (h.w < s * 0.3 || h.w > s * 0.9 || h.h < s * 0.45) continue;
    if (holes.some((o) => Math.abs(o.x - h.x) < s * 0.5 && Math.abs(o.y - h.y) < s * 0.5)) continue;
    if (!confirmed.some((o) => Math.abs(o.x - h.x) < s * 0.25 && Math.abs(o.y - h.y) < s * 3.2)) continue;
    holes.push(h);
    for (let y = h.y; y < h.y + h.h; y++) {
      filled.data.fill(1, y * filled.width + h.x, y * filled.width + h.x + h.w);
    }
  }
  const rx = Math.max(2, Math.round(s * 0.34));
  const ry = Math.max(2, Math.round(s * 0.31));
  const blobs = findConnectedComponents(
    openWithEllipse(filled, rx, ry),
    xFrom,
    0,
    sys.xEnd - s * 0.9 - xFrom,
    region.height,
    Math.round(s * s * 0.5),
    Math.round(s * s * 8)
  );

  const heads: Head[] = [];
  for (const blob of blobs) {
    if (blob.w < s * 0.85 || blob.w > s * 2.2 || blob.h < s * 0.8) continue;
    // A tall narrow slab is the thick final barline, not a stack of heads
    if (blob.h > s * 4.5 && blob.w < s * 1.3) continue;
    // Vertically merged heads (chords in thirds) are split per staff space
    const count = Math.max(1, Math.round(blob.h / s));
    for (let i = 0; i < count; i++) {
      const h = blob.h / count;
      const box = { ...blob, y: blob.y + top + i * h, h, cy: blob.y + top + (i + 0.5) * h };
      const inside = holes.filter(
        (o) =>
          Math.abs(o.x + o.w / 2 - blob.cx) < s * 0.4 &&
          Math.abs(o.y + o.h / 2 + top - box.cy) < s * 0.45
      );
      const holeArea = inside.reduce((acc, o) => acc + o.area, 0);
      heads.push({
        x: blob.cx,
        y: count === 1 ? blob.cy + top : box.cy,
        box,
        hollow: holeArea > s * s * 0.12,
        duration: 'quarter',
        dotted: false,
        stemX: null,
        tipY: 0,
        alter: null,
        step: 0
      });
      const added = heads[heads.length - 1];
      added.step = Math.round((sys.lines[4] - added.y) / (s / 2));
    }
  }
  return heads;
}

/** A beam thick enough to survive the opening runs far wider than any notehead. */
function isBeamSlab(cleaned: BinaryImage, head: Head, s: number): boolean {
  if (head.hollow) return false;
  const cx = Math.round(head.x);
  const runs: number[] = [];
  for (const dy of [-0.2, 0, 0.2]) {
    const row = Math.round(head.y + dy * s) * cleaned.width;
    let left = cx;
    let right = cx;
    while (left > 0 && cleaned.data[row + left - 1]) left--;
    while (right < cleaned.width - 1 && cleaned.data[row + right + 1]) right++;
    runs.push(right - left);
  }
  // median of three rows: a slanted beam leaves one of them short
  return runs.sort((a, b) => a - b)[1] > s * 2.4;
}

/** Locate the stem of a head and count beams/flags at its far end. */
function readStem(cleaned: BinaryImage, head: Head, heads: Head[], s: number): void {
  const { box } = head;
  let best: { x: number; top: number; bot: number; up: boolean } | null = null;
  const edges = [
    { from: box.x + box.w - s * 0.35, to: box.x + box.w + s * 0.3, up: true },
    { from: box.x - s * 0.3, to: box.x + s * 0.35, up: false }
  ];
  for (const edge of edges) {
    for (let x = Math.round(edge.from); x <= Math.round(edge.to); x++) {
      if (x < 1 || x >= cleaned.width - 1) continue;
      const probe = Math.round(head.y + (edge.up ? -s * 0.75 : s * 0.75));
      const [top, bot] = verticalRun(cleaned, x, probe);
      const reach = edge.up ? head.y - top : bot - head.y;
      // Stacked chord heads also form a tall column: a stem must show bare beyond the heads
      let bare = 0;
      for (let y = top; y <= bot; y++) {
        const beyond = edge.up ? y < head.y : y > head.y;
        if (beyond && !heads.some((h) => Math.abs(h.x - head.x) < s && y >= h.box.y - 1 && y <= h.box.y + h.box.h + 1)) bare++;
      }
      if (reach >= s * 2.3 && bare >= s * 1.3 && (!best || reach > Math.abs((best.up ? best.top : best.bot) - head.y))) {
        best = { x, top, bot, up: edge.up };
      }
    }
  }

  if (!best) {
    head.duration = 'whole';
    return;
  }
  head.stemX = best.x;
  head.tipY = best.up ? best.top : best.bot;
  if (head.hollow) {
    head.duration = 'half';
    return;
  }

  // Count thick bands crossing a probe column beside the stem, away from the head
  const tip = best.up ? best.top : best.bot;
  const stop = head.y + (best.up ? -s * 0.9 : s * 0.9);
  const from = Math.max(0, Math.round(Math.min(tip, stop) - 1));
  const to = Math.min(cleaned.height - 1, Math.round(Math.max(tip, stop)));
  let bands = 0;
  for (const dx of [-0.5, 0.5, 0.8]) {
    const x = Math.round(best.x + dx * s);
    if (x < 0 || x >= cleaned.width) continue;
    let count = 0;
    let run = 0;
    for (let y = from; y <= to + 1; y++) {
      const inHead = heads.some(
        (h) => x >= h.box.x - 1 && x <= h.box.x + h.box.w && y >= h.box.y - 1 && y <= h.box.y + h.box.h
      );
      if (y <= to && !inHead && cleaned.data[y * cleaned.width + x]) run++;
      else {
        if (run >= s * 0.22) count += run > s * 1.05 ? 2 : 1;
        run = 0;
      }
    }
    bands = Math.max(bands, count);
  }
  head.duration =
    bands === 0 ? 'quarter' : bands === 1 ? 'eighth' : bands === 2 ? 'sixteenth' : 'thirty-second';
}

/** A round speck just right of a note or rest. */
function hasDot(cleaned: BinaryImage, rightX: number, y: number, s: number): boolean {
  const x0 = Math.floor(rightX + s * 0.1);
  const y0 = Math.floor(y - s * 0.85);
  const size = Math.ceil(s * 1.3);
  return findConnectedComponents(
    cleaned,
    x0,
    y0,
    size,
    size,
    Math.max(3, Math.round(s * s * 0.06)),
    Math.round(s * s * 0.4)
    // a blob cut off by the search window is a piece of something larger
  ).some((b) => b.x > x0 && b.y > y0 && b.x + b.w < x0 + size && b.y + b.h < y0 + size && b.w >= s * 0.25 && b.w <= s * 0.62 && b.h >= s * 0.25 && b.h <= s * 0.62 && Math.abs(b.w - b.h) <= s * 0.18 + 1);
}

function classifyRest(
  box: BoundingBox,
  cleaned: BinaryImage,
  sys: StaffSystem
): NoteDuration | null {
  const s = sys.staffSpace;
  const w = box.w / s;
  const h = box.h / s;
  const fill = box.area / (box.w * box.h);
  const midY = box.y + box.h / 2;
  if (w >= 0.85 && w <= 1.7 && h >= 0.3 && h <= 0.8 && fill >= 0.75) {
    if (Math.abs(box.y - sys.lines[1]) < s * 0.4) return 'whole';
    if (Math.abs(box.y + box.h - sys.lines[2]) < s * 0.4) return 'half';
    return null;
  }
  if (w < 0.6 || w > 1.6 || fill > 0.7 || Math.abs(midY - sys.lines[2]) > s * 1.1) return null;
  // Width of the lowest part: the quarter rest ends in a hook, flag rests in a thin tail
  let widest = 0;
  for (let y = Math.round(box.y + box.h - s * 0.6); y < box.y + box.h; y++) {
    let ink = 0;
    for (let x = box.x; x < box.x + box.w; x++) ink += cleaned.data[y * cleaned.width + x];
    widest = Math.max(widest, ink);
  }
  if (h >= 2.5 && h <= 3.4) return widest > s * 0.42 ? 'quarter' : 'sixteenth';
  if (h >= 1.4 && h < 2.3) return 'eighth';
  return null;
}

function readSystem(
  bin: BinaryImage,
  cleaned: BinaryImage,
  forHeads: BinaryImage,
  sys: StaffSystem,
  top: number,
  bottom: number,
  reach: [number, number],
  isFirst: boolean,
  joined: boolean
): {
  measures: Symbol_[][];
  /** Left and right edge of each entry in `measures` */
  spans: Array<{ from: number; to: number }>;
  fifths: number;
  time: { beats: number; beatType: number } | null;
  clef: ClefKind | null;
} {
  const s = sys.staffSpace;
  const parts = findConnectedComponents(
    cleaned,
    sys.xStart,
    top,
    sys.xEnd - sys.xStart + 1,
    bottom - top,
    Math.max(4, Math.round(s * s * 0.08)),
    Math.round(s * s * 80)
  ).sort((a, b) => a.x - b.x);

  const clef = findClef(parts, sys);
  let musicStart = clef ? clef.right : sys.xStart + s * 3;

  // Key signature: accidentals following the clef that are not glued to a note
  let fifths = 0;
  const after = parts.filter((b) => b.x >= musicStart && b.h >= s * 1.4);
  const signs: Accidental_[] = [];
  for (const b of after) {
    const acc = classifyAccidental(cleaned, b, s);
    if (!acc || acc.alter === 0 || b.x - musicStart > s * 1.5) break;
    signs.push(acc);
    musicStart = b.x + b.w;
  }
  if (signs.length) {
    const last = signs[signs.length - 1];
    const next = after.find((b) => b.x >= last.box.x + last.box.w);
    // A sign hugging the next glyph belongs to that note, not to the signature
    const isNoteAccidental =
      next && next.x - (last.box.x + last.box.w) < s * 0.55 && next.h > s * 2.8 && next.w > s;
    if (isNoteAccidental) signs.pop();
    fifths = signs.length ? signs[0].alter * signs.length : 0;
    musicStart = signs.length ? signs[signs.length - 1].box.x + signs[signs.length - 1].box.w : musicStart;
  }

  // Time signature (first system only): digits stacked in both halves of the staff
  const time = readTimeSignature(forHeads, sys, Math.round(musicStart));
  if (time) musicStart = time.endX;
  // Unreadable digits are still skipped so they are not mistaken for notes
  const digit = !isFirst || time ? undefined : parts.find(
    (b) =>
      b.x >= musicStart &&
      b.x - musicStart < s * 2.5 &&
      b.h >= s * 1.6 &&
      b.w >= s * 0.8 &&
      b.y >= sys.lines[0] - s * 0.35 &&
      b.y + b.h <= sys.lines[4] + s * 0.35 &&
      (b.h >= s * 3.6 || Math.abs(b.y + b.h - sys.lines[2]) < s * 0.4)
  );
  if (digit) musicStart = digit.x + digit.w;

  const accidentals = parts
    .filter((b) => b.x >= musicStart)
    .map((b) => classifyAccidental(cleaned, b, s))
    .filter((a): a is Accidental_ => a !== null);
  const heads = findHeads(forHeads, bin, sys, reach[0], reach[1], Math.round(musicStart)).filter(
    (h) => !isBeamSlab(cleaned, h, s) && !accidentals.some((a) => h.x >= a.box.x && h.x <= a.box.x + a.box.w && Math.abs(h.y - a.y) < s)
  );
  heads.forEach((h) => readStem(cleaned, h, heads, s));
  // A filled blob without a stem is not a note, and a blob sitting on another
  // note's stem tip is a piece of its beam
  const notes = heads.filter(
    (h) =>
      (h.stemX !== null || h.hollow) &&
      hasLedgerSupport(bin, sys, h) &&
      !heads.some(
        (o) =>
          o !== h &&
          o.stemX !== null &&
          Math.abs(h.y - o.tipY) < s * 0.8 &&
          Math.abs(h.x - o.stemX) < s * 1.3 &&
          Math.abs(h.y - o.y) > s * 2
      )
  );

  for (const head of notes) {
    head.dotted = hasDot(cleaned, head.box.x + head.box.w, head.y, s);
  }

  // Accidentals immediately left of a head
  const used = new Set<BoundingBox>();
  for (const acc of accidentals) {
    const b = acc.box;
    const owner = notes
      .filter((h) => {
        const gap = h.box.x - (b.x + b.w);
        return gap > -s * 0.15 && gap < s * 1.1 && Math.abs(h.y - acc.y) < s * 0.45;
      })
      .sort((a, c) => a.box.x - c.box.x)[0];
    if (owner) {
      owner.alter = acc.alter;
      used.add(b);
    }
  }

  const symbols: Symbol_[] = [];

  // Heads sharing a column form one chord
  for (const head of [...notes].sort((a, b) => a.x - b.x)) {
    const prev = symbols[symbols.length - 1];
    if (prev && prev.heads.length && Math.abs(head.x - prev.x) < s * 0.7) {
      prev.heads.push(head);
    } else {
      symbols.push({ x: head.x, duration: head.duration, dotted: head.dotted, heads: [head] });
    }
  }

  for (const b of parts) {
    if (b.x < musicStart || used.has(b)) continue;
    const touchesNote = notes.some(
      (h) => h.x > b.x - s * 0.5 && h.x < b.x + b.w + s * 0.5
    );
    if (touchesNote) continue;
    const duration = classifyRest(b, cleaned, sys);
    if (duration) {
      symbols.push({
        x: b.cx,
        duration,
        dotted: hasDot(cleaned, b.x + b.w, sys.lines[1] + s * 0.5, s),
        heads: []
      });
    }
  }
  symbols.sort((a, b) => a.x - b.x);

  // Barlines: full-staff vertical runs that are not a stem
  const barXs: number[] = [];
  const midY = Math.round((sys.lines[1] + sys.lines[2]) / 2);
  for (let x = Math.round(musicStart) + 1; x <= Math.min(sys.xEnd, bin.width - 2); x++) {
    const [t, b] = verticalRun(bin, x, midY);
    if (t > sys.lines[0] + s * 0.3 || b < sys.lines[4] - s * 0.3) continue;
    // In a multi-staff system barlines run on into the neighbouring staves
    if (!joined && (t < sys.lines[0] - s * 0.6 || b > sys.lines[4] + s * 0.6)) continue;
    if (notes.some((h) => h.stemX !== null && Math.abs(h.stemX - x) <= s * 0.35)) continue;
    if (notes.some((h) => x > h.box.x - s * 0.2 && x < h.box.x + h.box.w + s * 0.2)) continue;
    // A barline stands alone; a stem has a head or a beam hanging off one side
    const crowded = [-0.35, 0.35].some((dx) => {
      const side = Math.round(x + dx * s);
      if (side < 0 || side >= cleaned.width) return false;
      let ink = 0;
      for (let y = Math.round(sys.lines[0]); y <= sys.lines[4]; y++) ink += cleaned.data[y * cleaned.width + side];
      return ink > s * 0.25 && ink < (sys.lines[4] - sys.lines[0]) * 0.8;
    });
    if (crowded) continue;
    if (!barXs.length || x - barXs[barXs.length - 1] > s * 1.5) barXs.push(x);
  }

  const bounds = [...barXs, Infinity];
  const measures: Symbol_[][] = [];
  const spans: Array<{ from: number; to: number }> = [];
  let from = -Infinity;
  for (const bar of bounds) {
    const inside = symbols.filter((sym) => sym.x > from && sym.x <= bar);
    if (inside.length) {
      measures.push(inside);
      spans.push({ from: Math.max(from, musicStart), to: Math.min(bar, sys.xEnd) });
    }
    from = bar;
  }
  return {
    measures,
    spans,
    fifths,
    time: time && { beats: time.beats, beatType: time.beatType },
    clef: clef?.kind ?? null
  };
}

/** A notehead outside the staff is joined to it by a ledger line at every line position. */
function hasLedgerSupport(bin: BinaryImage, sys: StaffSystem, head: Head): boolean {
  const s = sys.staffSpace;
  const above = head.step > 8;
  const beyond = above ? head.step - 8 : -head.step;
  const slack = Math.max(2, Math.round(s * 0.15));
  for (let k = 1; k <= Math.floor(beyond / 2); k++) {
    const y = Math.round(above ? sys.lines[0] - s * k : sys.lines[4] + s * k);
    const found = [head.box.x - s * 0.2, head.box.x + head.box.w + s * 0.2].some((x) => {
      for (let dy = -slack; dy <= slack; dy++) {
        if (bin.data[(y + dy) * bin.width + Math.round(x)]) return true;
      }
      return false;
    });
    if (!found) return false;
  }
  return true;
}

function headToPitch(
  head: Head,
  clef: 'treble' | 'bass'
): { diatonic: number; stepIdx: number; octave: number } {
  const base = clef === 'bass' ? 2 * 7 + 4 : 4 * 7 + 2;
  const diatonic = Math.max(14, Math.min(48, base + head.step));
  return { diatonic, stepIdx: ((diatonic % 7) + 7) % 7, octave: Math.floor(diatonic / 7) };
}

function symbolToEvent(
  sym: Symbol_,
  keySignature: ScoreIR['keySignature'],
  carried: Map<number, Alter>
): NoteEvent {
  const base = { id: nextNoteId(), duration: sym.duration, dotted: sym.dotted };
  if (!sym.heads.length) {
    return { ...base, type: 'rest', degree: 0, accidental: null, octaveOffset: 0 };
  }
  const tones = [...sym.heads]
    .sort((a, b) => b.y - a.y)
    .map((head) => {
      const { diatonic, stepIdx, octave } = headToPitch(head, sym.clef ?? 'treble');
      if (head.alter !== null) carried.set(diatonic, head.alter);
      const alter = carried.get(diatonic) ?? getKeyDefaultAlterForStep(stepIdx, keySignature.fifths);
      return westernToJianpu(STEP_NAMES[stepIdx], alter, octave, keySignature);
    });
  return {
    ...base,
    type: 'note',
    ...tones[0],
    ...(tones.length > 1 ? { chordTones: tones } : {})
  };
}
