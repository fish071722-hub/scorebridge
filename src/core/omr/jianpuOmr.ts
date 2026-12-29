import { createWorker } from 'tesseract.js';
import {
  getKeyInfoByTonic,
  Measure,
  nextNoteId,
  NoteDuration,
  NoteEvent,
  ScoreIR
} from '../types';
import { binarizeCanvas, BinaryImage, findConnectedComponents } from './imageUtils';
import { PdfTextToken } from './pdfLoader';
import { OmrResult } from './staffOmr';

export interface JianpuOmrOptions {
  title?: string;
  keyTonic?: string;
  beats?: number;
  beatType?: number;
  tempo?: number;
  sourceFormat?: 'pdf-jianpu' | 'image-jianpu';
  pdfTextTokens?: PdfTextToken[];
  onProgress?: (status: string, progress: number) => void;
}

interface RawSymbol {
  char: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Pure local zero-token Jianpu (숫자보) OMR engine.
 * Combines:
 *  - Digital PDF text extraction (when available) OR Tesseract.js WASM OCR (downloads its data on first use)
 *  - Canvas pixel-level geometry scan around each digit for:
 *      • Octave dots above/below (·)
 *      • Underlines below (1 line = 8th, 2 lines = 16th, 3 lines = 32nd)
 *      • Augmentation dots (.) and extension dashes (-)
 */
export async function recognizeJianpuCanvas(
  canvas: HTMLCanvasElement,
  options: JianpuOmrOptions = {}
): Promise<OmrResult> {
  const bin = binarizeCanvas(canvas);
  let detectedKey = options.keyTonic || '';
  let detectedBeats = options.beats || 0;
  let detectedBeatType = options.beatType || 0;
  let detectedTempo = options.tempo || 0;

  let symbols: RawSymbol[] = [];

  // Strategy 1: If this came from a digital PDF with rich embedded text, extract directly
  const pdfDigits = (options.pdfTextTokens || []).filter((t) =>
    /[0-7]/.test(t.str)
  );
  if (pdfDigits.length >= 6) {
    options.onProgress?.('PDF 텍스트 레이어에서 숫자보 분석 중...', 0.35);
    const fullText = (options.pdfTextTokens || []).map((t) => t.str).join(' ');
    const meta = extractHeaderMeta(fullText);
    if (!detectedKey && meta.key) detectedKey = meta.key;
    if (!detectedBeats && meta.beats) detectedBeats = meta.beats;
    if (!detectedBeatType && meta.beatType) detectedBeatType = meta.beatType;
    if (!detectedTempo && meta.tempo) detectedTempo = meta.tempo;

    for (const tok of options.pdfTextTokens || []) {
      const clean = tok.str.trim();
      if (!clean) continue;
      // Split multi-char tokens like "3323" evenly across width
      const chars = Array.from(clean);
      const cw = tok.width / Math.max(1, chars.length);
      chars.forEach((ch, idx) => {
        if (/^[0-7|\-]$/.test(ch)) {
          symbols.push({
            char: ch,
            x: tok.x + idx * cw,
            y: tok.y,
            w: Math.max(6, cw),
            h: Math.max(10, tok.height)
          });
        }
      });
    }
  } else {
    // Strategy 2: Tesseract.js OCR, run locally on the canvas
    options.onProgress?.('로컬 OCR 엔진(Tesseract) 초기화 중...', 0.15);
    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          options.onProgress?.('숫자보 기호 인식 중 (토큰 0)...', 0.2 + m.progress * 0.6);
        }
      }
    });

    try {
      const { data } = await worker.recognize(canvas);
      const meta = extractHeaderMeta(data.text || '');
      if (!detectedKey && meta.key) detectedKey = meta.key;
      if (!detectedBeats && meta.beats) detectedBeats = meta.beats;
      if (!detectedBeatType && meta.beatType) detectedBeatType = meta.beatType;
      if (!detectedTempo && meta.tempo) detectedTempo = meta.tempo;

      const ocrSymbols = data.symbols || [];
      for (const sym of ocrSymbols) {
        const ch = (sym.text || '').trim();
        if (!ch) continue;
        // Map common OCR confusions for Jianpu barlines & dashes
        let normalized = ch;
        if (ch === 'I' || ch === 'l' || ch === ']' || ch === '[') normalized = '|';
        else if (ch === '—' || ch === '–' || ch === '_') normalized = '-';
        else if (ch === 'O' || ch === 'o') normalized = '0';

        if (/^[0-7|\-]$/.test(normalized)) {
          const bb = sym.bbox;
          const w = bb.x1 - bb.x0;
          const h = bb.y1 - bb.y0;
          if (w >= 2 && h >= 6) {
            symbols.push({
              char: normalized,
              x: bb.x0,
              y: bb.y0,
              w,
              h
            });
          }
        }
      }
    } finally {
      await worker.terminate();
    }
  }

  options.onProgress?.('옥타브 점 및 박자 밑줄 분석 중...', 0.85);

  const keyInfo = getKeyInfoByTonic(detectedKey || 'C');
  const keySignature = { tonic: keyInfo.tonic, fifths: keyInfo.fifths, mode: 'major' as const };
  const beats = detectedBeats || 4;
  const beatType = detectedBeatType || 4;
  const tempo = detectedTempo || 80;

  // Group symbols into horizontal rows (music systems)
  const rows = groupSymbolsIntoRows(symbols, canvas.height);

  // Filter out header row (very top of page with 1=D, 4/4, etc.) if there are multiple rows
  const musicRows = rows.filter((row, idx) => {
    const digitCount = row.filter((s) => /^[0-7]$/.test(s.char)).length;
    if (idx === 0 && digitCount <= 3 && rows.length > 1) return false;
    return digitCount >= 2;
  });

  const measures: Measure[] = [];
  let measureNum = 1;
  let totalNotes = 0;

  for (const row of musicRows) {
    row.sort((a, b) => a.x - b.x);
    let currentEvents: NoteEvent[] = [];

    for (const sym of row) {
      if (sym.char === '|') {
        if (currentEvents.length > 0) {
          measures.push({
            number: measureNum++,
            events: currentEvents,
            barlineRight: 'single'
          });
          currentEvents = [];
        }
        continue;
      }

      if (sym.char === '-') {
        const prev = currentEvents[currentEvents.length - 1];
        if (prev) {
          if (prev.duration === 'quarter' && !prev.dotted) {
            prev.duration = 'half';
          } else if (prev.duration === 'half' && !prev.dotted) {
            prev.dotted = true;
          } else if (prev.duration === 'half' && prev.dotted) {
            prev.duration = 'whole';
            prev.dotted = false;
          }
        }
        continue;
      }

      if (/^[0-7]$/.test(sym.char)) {
        const digit = parseInt(sym.char, 10);
        const geom = inspectDigitGeometry(bin, sym);
        totalNotes++;

        currentEvents.push({
          id: nextNoteId(),
          type: digit === 0 ? 'rest' : 'note',
          degree: digit,
          accidental: null,
          octaveOffset: digit === 0 ? 0 : geom.octaveOffset,
          duration: geom.duration,
          dotted: geom.dotted
        });
      }
    }

    if (currentEvents.length > 0) {
      measures.push({
        number: measureNum++,
        events: currentEvents,
        barlineRight: 'single'
      });
    }
  }

  if (measures.length > 0) {
    measures[measures.length - 1].barlineRight = 'final';
  } else {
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
      ],
      barlineRight: 'final'
    });
  }

  options.onProgress?.('완료', 1);

  return {
    score: {
      title: options.title || '숫자보 변환 악보',
      keySignature,
      timeSignature: { beats, beatType },
      tempo,
      clef: 'treble',
      measures,
      sourceFormat: options.sourceFormat || 'image-jianpu'
    },
    summary: `로컬 숫자보 OMR 완료: ${musicRows.length}개 줄, ${measures.length}마디, 총 ${totalNotes}개 음표/쉼표 인식 (조표 1=${keyInfo.tonic}, ${beats}/${beatType}, 토큰 0 사용).`,
    detectedSystems: musicRows.length,
    detectedNotes: totalNotes
  };
}

function extractHeaderMeta(text: string): {
  key?: string;
  beats?: number;
  beatType?: number;
  tempo?: number;
} {
  const keyMatch = text.match(/1\s*=\s*([A-G][#b♯♭]?)/);
  const timeMatch = text.match(/\b([23469]|12)\s*\/\s*([248])\b/);
  const tempoMatch = text.match(/(?:♩|J|d|=)\s*=?\s*(\d{2,3})\b/);

  let tempo: number | undefined;
  if (tempoMatch) {
    const val = parseInt(tempoMatch[1], 10);
    if (val >= 40 && val <= 220) tempo = val;
  }

  return {
    key: keyMatch ? keyMatch[1].replace('♯', '#').replace('♭', 'b') : undefined,
    beats: timeMatch ? parseInt(timeMatch[1], 10) : undefined,
    beatType: timeMatch ? parseInt(timeMatch[2], 10) : undefined,
    tempo
  };
}

function groupSymbolsIntoRows(symbols: RawSymbol[], pageHeight: number): RawSymbol[][] {
  if (symbols.length === 0) return [];
  const sorted = [...symbols].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));

  // Estimate median digit height
  const heights = sorted
    .filter((s) => /^[0-7]$/.test(s.char))
    .map((s) => s.h)
    .sort((a, b) => a - b);
  const medianH = heights.length > 0 ? heights[Math.floor(heights.length / 2)] : Math.max(14, pageHeight * 0.018);
  const rowTol = Math.max(10, medianH * 0.9);

  const rows: RawSymbol[][] = [];
  for (const sym of sorted) {
    const cy = sym.y + sym.h / 2;
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([sym]);
    } else {
      const avgY =
        lastRow.reduce((sum, s) => sum + s.y + s.h / 2, 0) / lastRow.length;
      if (Math.abs(cy - avgY) <= rowTol) {
        lastRow.push(sym);
      } else {
        rows.push([sym]);
      }
    }
  }
  return rows;
}

/**
 * Pixel-level geometric analysis around a recognized Jianpu digit bounding box:
 *  - Detects 1..3 horizontal underlines below -> 8th / 16th / 32nd
 *  - Detects 1..2 small dots above -> +1 / +2 octave
 *  - Detects 1..2 small dots below underlines -> -1 / -2 octave
 *  - Detects 1 small dot to the right -> dotted note
 */
function inspectDigitGeometry(
  bin: BinaryImage,
  sym: RawSymbol
): {
  duration: NoteDuration;
  octaveOffset: number;
  dotted: boolean;
} {
  const { x, y, w, h } = sym;

  // 1. Scan below digit for horizontal underlines (1, 2, or 3 bands)
  const underY0 = Math.min(bin.height - 1, Math.round(y + h + 1));
  const underY1 = Math.min(bin.height - 1, Math.round(y + h + h * 0.85));
  const x0 = Math.max(0, Math.round(x));
  const x1 = Math.min(bin.width - 1, Math.round(x + w));
  const spanW = Math.max(1, x1 - x0 + 1);

  let underlineCount = 0;
  let lastUnderlineY = underY0;
  let inLine = false;
  let lineThickness = 0;

  for (let py = underY0; py <= underY1; py++) {
    let ink = 0;
    const row = py * bin.width;
    for (let px = x0; px <= x1; px++) {
      if (bin.data[row + px]) ink++;
    }
    const isLineRow = ink >= spanW * 0.65;
    if (isLineRow) {
      if (!inLine) {
        inLine = true;
        lineThickness = 1;
      } else {
        lineThickness++;
      }
    } else if (inLine) {
      if (lineThickness <= Math.max(5, h * 0.25)) {
        underlineCount++;
        lastUnderlineY = py;
      }
      inLine = false;
      lineThickness = 0;
    }
  }
  if (inLine && lineThickness <= Math.max(5, h * 0.25)) {
    underlineCount++;
    lastUnderlineY = underY1;
  }

  let duration: NoteDuration = 'quarter';
  if (underlineCount === 1) duration = 'eighth';
  else if (underlineCount === 2) duration = 'sixteenth';
  else if (underlineCount >= 3) duration = 'thirty-second';

  // 2. Scan above digit for high-octave dots
  const dotMaxSize = Math.max(4, h * 0.36);
  const aboveBoxes = findConnectedComponents(
    bin,
    x - w * 0.15,
    y - h * 0.85,
    w * 1.3,
    h * 0.78,
    2,
    Math.round(dotMaxSize * dotMaxSize * 1.4)
  ).filter((b) => b.w <= dotMaxSize && b.h <= dotMaxSize);

  // 3. Scan below underlines for low-octave dots
  const belowStartY = underlineCount > 0 ? lastUnderlineY + 1 : y + h + 2;
  const belowBoxes = findConnectedComponents(
    bin,
    x - w * 0.15,
    belowStartY,
    w * 1.3,
    h * 0.7,
    2,
    Math.round(dotMaxSize * dotMaxSize * 1.4)
  ).filter((b) => b.w <= dotMaxSize && b.h <= dotMaxSize);

  let octaveOffset = 0;
  if (aboveBoxes.length > 0 && belowBoxes.length === 0) {
    octaveOffset = Math.min(2, aboveBoxes.length);
  } else if (belowBoxes.length > 0 && aboveBoxes.length === 0) {
    octaveOffset = -Math.min(2, belowBoxes.length);
  }

  // 4. Scan immediately right of digit for augmentation dot (.)
  const rightBoxes = findConnectedComponents(
    bin,
    x + w + 1,
    y + h * 0.25,
    Math.max(4, w * 0.7),
    h * 0.6,
    2,
    Math.round(dotMaxSize * dotMaxSize * 1.2)
  ).filter((b) => b.w <= dotMaxSize && b.h <= dotMaxSize);

  return {
    duration,
    octaveOffset,
    dotted: rightBoxes.length > 0
  };
}
