/** Offline staff-OMR accuracy benchmark: render known scores -> rasterize -> recognize -> compare. */
import { makeTemplates, testTimeSignatures } from './timesig';
import { renderStaffToElement } from '../src/renderers/staffSvg';
import { loadImageToCanvas } from '../src/core/omr/pdfLoader';
import { readChordSymbols } from '../src/core/omr/chordOcr';
import { recognizeStaffCanvas } from '../src/core/omr/staffOmr';
import { binarizeAdaptive, binarizeCanvas, detectStaffSystems } from '../src/core/omr/imageUtils';
import { durationToBeats, getKeyInfoByTonic, Measure, NoteDuration, NoteEvent, ScoreIR } from '../src/core/types';

// Deterministic PRNG so every run sees identical sheets
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Cell = Array<[NoteDuration, boolean]>; // rhythm cell
const q: [NoteDuration, boolean] = ['quarter', false];
const h: [NoteDuration, boolean] = ['half', false];
const e: [NoteDuration, boolean] = ['eighth', false];
const s: [NoteDuration, boolean] = ['sixteenth', false];

interface Suite {
  name: string; beats: number; beatType: number; key: string;
  cells: Cell[]; rests: number; accidentals: number; lo: number; hi: number;
}

const SIMPLE: Cell[] = [[q], [q], [h]];
const MIXED: Cell[] = [[q], [q], [h], [e, e], [e, e], [['quarter', true], e]];
const FAST: Cell[] = [[q], [e, e], [s, s, s, s], [e, s, s], [['eighth', true], s]];

// lo/hi are diatonic steps relative to middle C (C4 = 0)
const SUITES: Suite[] = [
  { name: 'simple 4/4 (q,h,w)', beats: 4, beatType: 4, key: 'C', cells: [...SIMPLE, [['whole', false]]], rests: 0, accidentals: 0, lo: 2, hi: 9 },
  { name: 'mixed 4/4 (8ths, dots)', beats: 4, beatType: 4, key: 'C', cells: MIXED, rests: 0, accidentals: 0, lo: 1, hi: 11 },
  { name: 'rests 4/4', beats: 4, beatType: 4, key: 'C', cells: MIXED, rests: 0.2, accidentals: 0, lo: 2, hi: 10 },
  { name: '3/4 key G', beats: 3, beatType: 4, key: 'G', cells: [...MIXED, [['half', true]]], rests: 0.05, accidentals: 0, lo: 1, hi: 11 },
  { name: '6/8 key F', beats: 6, beatType: 8, key: 'F', cells: [[e, e, e], [q, e], [['quarter', true]]], rests: 0, accidentals: 0, lo: 2, hi: 10 },
  { name: '16ths 4/4', beats: 4, beatType: 4, key: 'C', cells: FAST, rests: 0, accidentals: 0, lo: 2, hi: 10 },
  { name: 'accidentals key D', beats: 4, beatType: 4, key: 'D', cells: MIXED, rests: 0, accidentals: 0.18, lo: 2, hi: 10 },
  { name: 'ledger lines', beats: 4, beatType: 4, key: 'C', cells: MIXED, rests: 0, accidentals: 0, lo: -3, hi: 15 }
];

function makeScore(suite: Suite, seed: number): ScoreIR {
  const rand = rng(seed);
  const keyInfo = getKeyInfoByTonic(suite.key);
  const total = suite.beats * (4 / suite.beatType);
  const measures: Measure[] = [];
  let pos = Math.round((suite.lo + suite.hi) / 2);
  for (let m = 0; m < 8; m++) {
    const events: NoteEvent[] = [];
    let left = total;
    const held = new Map<number, '#' | 'b'>();
    while (left > 0.001) {
      const fits = suite.cells.filter((c) => c.reduce((a, [d, dot]) => a + durationToBeats(d, dot), 0) <= left + 0.001);
      const cell: Cell = fits.length ? fits[Math.floor(rand() * fits.length)] : [e];
      for (const [duration, dotted] of cell) {
        const isRest = !dotted && rand() < suite.rests;
        pos += Math.floor(rand() * 7) - 3;
        if (pos < suite.lo) pos = suite.lo + 1;
        if (pos > suite.hi) pos = suite.hi - 1;
        const rel = pos - (keyInfo.tonicStep + (keyInfo.baseOctave - 4) * 7);
        const fresh = !isRest && rand() < suite.accidentals ? (rand() < 0.5 ? '#' : 'b') : null;
        if (fresh) held.set(pos, fresh);
        const acc = isRest ? null : held.get(pos) ?? null;
        events.push({
          id: `t${m}_${events.length}`,
          type: isRest ? 'rest' : 'note',
          degree: isRest ? 0 : (((rel % 7) + 7) % 7) + 1,
          accidental: acc,
          octaveOffset: isRest ? 0 : Math.floor(rel / 7),
          duration,
          dotted
        });
        left -= durationToBeats(duration, dotted);
      }
    }
    measures.push({ number: m + 1, events, barlineRight: m === 7 ? 'final' : 'single' });
  }
  return {
    title: suite.name,
    keySignature: { tonic: keyInfo.tonic, fifths: keyInfo.fifths, mode: 'major' },
    timeSignature: { beats: suite.beats, beatType: suite.beatType },
    tempo: 90, clef: 'treble', measures
  };
}

interface Degrade { name: string; scale: number; rotate: number; noise: number; blur: number; shade: number }
const CONDITIONS: Degrade[] = [
  { name: 'clean', scale: 2, rotate: 0, noise: 0, blur: 0, shade: 0 },
  { name: 'lowres', scale: 1.4, rotate: 0, noise: 0, blur: 0, shade: 0 },
  { name: 'scan', scale: 2, rotate: 0.8, noise: 18, blur: 0.8, shade: 0 },
  { name: 'photo', scale: 2, rotate: -0.5, noise: 10, blur: 0.6, shade: 0.5 }
];

async function rasterize(score: ScoreIR, d: Degrade, seed: number): Promise<HTMLCanvasElement> {
  const stage = document.getElementById('stage') as HTMLDivElement;
  renderStaffToElement(stage, score);
  const svg = stage.querySelector('svg')!;
  const w = Number(svg.getAttribute('width'));
  const hgt = Number(svg.getAttribute('height'));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * d.scale);
  canvas.height = Math.round(hgt * d.scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((d.rotate * Math.PI) / 180);
  ctx.translate(-canvas.width / 2, -canvas.height / 2);
  if (d.blur) ctx.filter = `blur(${d.blur}px)`;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';
  URL.revokeObjectURL(url);
  if (d.noise || d.shade) {
    const rand = rng(seed + 7);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.data.length; i += 4) {
      const x = (i / 4) % canvas.width;
      const light = 1 - d.shade * (x / canvas.width);
      const n = (rand() - 0.5) * 2 * d.noise;
      for (let c = 0; c < 3; c++) data.data[i + c] = data.data[i + c] * light + n;
    }
    ctx.putImageData(data, 0, 0);
  }
  return canvas;
}

const pitchKey = (n: NoteEvent) => `${n.degree}${n.accidental ?? ''}@${n.octaveOffset}`;
const durKey = (n: NoteEvent) => `${n.duration}${n.dotted ? '.' : ''}`;

/** Needleman-Wunsch alignment of truth vs predicted events */
function align(a: NoteEvent[], b: NoteEvent[]): Array<[NoteEvent, NoteEvent]> {
  const sim = (x: NoteEvent, y: NoteEvent) =>
    x.type !== y.type ? -1 : 1 + (pitchKey(x) === pitchKey(y) ? 2 : 0) + (durKey(x) === durKey(y) ? 1 : 0);
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1] + sim(a[i - 1], b[j - 1]));
  const pairs: Array<[NoteEvent, NoteEvent]> = [];
  for (let i = n, j = m; i > 0 && j > 0; ) {
    if (dp[i][j] === dp[i - 1][j - 1] + sim(a[i - 1], b[j - 1]) && a[i - 1].type === b[j - 1].type) {
      pairs.push([a[i - 1], b[j - 1]]); i--; j--;
    } else if (dp[i][j] === dp[i - 1][j]) i--;
    else j--;
  }
  return pairs;
}

interface Tally { notes: number; pitch: number; events: number; dur: number; measures: number; beatOk: number; exact: number; extra: number }
const empty = (): Tally => ({ notes: 0, pitch: 0, events: 0, dur: 0, measures: 0, beatOk: 0, exact: 0, extra: 0 });

function score(truth: ScoreIR, got: ScoreIR, t: Tally) {
  const a = truth.measures.flatMap((m) => m.events);
  const b = got.measures.flatMap((m) => m.events);
  const pairs = align(a, b);
  t.events += a.length;
  t.notes += a.filter((x) => x.type === 'note').length;
  for (const [x, y] of pairs) {
    if (x.type === 'note' && pitchKey(x) === pitchKey(y)) t.pitch++;
    if (durKey(x) === durKey(y)) t.dur++;
  }
  t.extra += b.length - pairs.length;
  const total = truth.timeSignature.beats * (4 / truth.timeSignature.beatType);
  const sig = (m?: Measure) => (m ? m.events.map((n) => `${n.type}:${n.type === 'note' ? pitchKey(n) : ''}:${durKey(n)}`).join(' ') : '');
  truth.measures.forEach((m, i) => {
    t.measures++;
    const g = got.measures[i];
    if (g && Math.abs(g.events.reduce((s2, n) => s2 + durationToBeats(n.duration, n.dotted), 0) - total) < 0.01) t.beatOk++;
    if (sig(m) === sig(g)) t.exact++;
  });
}

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : '-').padStart(6);
const row = (name: string, t: Tally) =>
  `${name.padEnd(26)} pitch ${pct(t.pitch, t.notes)}  dur ${pct(t.dur, t.events)}  beats ${pct(t.beatOk, t.measures)}  exact ${pct(t.exact, t.measures)}  extra ${t.extra}`;

async function main() {
  if (location.hash === '#image') {
    const url: string = (window as any).__imageUrl ?? (await new Promise<string>((done) => ((window as any).__setImage = done)));
    const { canvas } = await loadImageToCanvas(await (await fetch(url)).blob());
    const img = canvas;
    const bin = binarizeAdaptive(canvas);
    const systems = detectStaffSystems(bin);
    const res = recognizeStaffCanvas(canvas, {});
    const names = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
    const txt = (m: Measure) => m.events.map((n) => (n.type === 'rest' ? 'r' : (n.chordTones ?? [n]).map((t) => `${t.degree}${t.accidental ?? ''}@${t.octaveOffset}`).join('+')) + ':' + durKey(n)).join(' ');
    const read = await readChordSymbols(res.layout!, 4);
    const chordLine = [...read.entries()].sort((a, b) => a[0] - b[0]).map(([m, c]) => `${m + 1}=${c.join(',')}`).join(' ');
    (window as any).__result = `chords ${chordLine}\n${img.width}x${img.height} staves=${systems.length} space=${systems.map((y) => y.staffSpace.toFixed(1))}\n${res.score.timeSignature.beats}/${res.score.timeSignature.beatType} 1=${res.score.keySignature.tonic}\n${res.parts!.map((p) => `== staff ${p.staff} ${p.clef} (${p.score.measures.length} measures)\n` + p.score.measures.map((m) => m.number + ': ' + txt(m)).join('\n')).join('\n')}`;
    return;
  }
  if (location.hash === '#chords') {
    // Printed chords of many kinds, at different beats, read back from the page
    const symbols = ['C', 'Am', 'F', 'G7', 'Dm7', 'Em', 'Bb', 'F#m', 'Cmaj7', 'Gsus4', 'Bdim', 'Eb', 'A7', 'D/F#', 'G/B', 'Fm6', 'Cadd9', 'Ab', 'Bm7b5', 'E7'];
    const patterns = [[0], [0, 2], [0], [0, 1, 2, 3], [0], [0, 2]];
    const lines: string[] = [];
    let total = 0;
    let right = 0;
    let extra = 0;
    for (const [si, seed] of [[0, 1000], [1, 1010], [2, 1020]] as const) {
      const truth = makeScore(SUITES[si], seed);
      let n = si * 5;
      truth.measures = truth.measures.map((m, i) => {
        const chords: string[] = [];
        for (const slot of patterns[(i + si) % patterns.length]) chords[slot] = symbols[n++ % symbols.length];
        return { ...m, chords: Array.from(chords, (c) => c ?? '') };
      });
      for (const [ci, cond] of CONDITIONS.entries()) {
        const canvas = await rasterize(truth, cond, seed);
        const res = recognizeStaffCanvas(canvas, {});
        const bar = res.score.timeSignature.beats * (4 / res.score.timeSignature.beatType);
        const read = await readChordSymbols(res.layout!, bar);
        let ok = 0;
        let all = 0;
        truth.measures.forEach((m, i) => {
          m.chords!.forEach((c, slot) => {
            if (!c) return;
            all++;
            if (read.get(i)?.[slot] === c) ok++;
          });
          extra += (read.get(i) ?? []).filter((c, slot) => c && !m.chords![slot]).length;
        });
        total += all;
        right += ok;
        lines.push(`suite ${si} condition ${ci}: ${ok}/${all}  e.g. ${[0, 1, 3].map((i) => `${(truth.measures[i].chords ?? []).join(',')} -> ${(read.get(i) ?? []).join(',')}`).join(' ; ')}`);
      }
    }
    (window as any).__result = `${lines.join('\n')}\nCHORDS right symbol in right slot ${right}/${total}, spurious ${extra}`;
    return;
  }
  if (location.hash === '#templates') {
    (window as any).__result = await makeTemplates();
    return;
  }
  if (location.hash.startsWith('#dump')) {
    const [, si, ci] = location.hash.split('-');
    const truth = makeScore(SUITES[Number(si)], 1000 + Number(si) * 10);
    const canvas = await rasterize(truth, CONDITIONS[Number(ci)], 1000 + Number(si) * 10);
    const bin = binarizeCanvas(canvas);
    const res = recognizeStaffCanvas(canvas, { keyTonic: SUITES[Number(si)].key, beats: SUITES[Number(si)].beats, beatType: SUITES[Number(si)].beatType });
    const txt = (m: Measure) => m.events.map((n) => (n.type === 'rest' ? 'r' : pitchKey(n)) + ':' + durKey(n)).join(' ');
    (window as any).__dump = canvas.toDataURL('image/png');
    (window as any).__result = JSON.stringify(detectStaffSystems(bin).map((y) => ({ ...y, lines: y.lines.map(Math.round) }))) +
      '\nTRUTH\n' + truth.measures.map(txt).join('\n') + '\nGOT\n' + res.score.measures.map(txt).join('\n');
    return;
  }
  const out: string[] = [];
  const all = empty();
  const byCond = new Map(CONDITIONS.map((c) => [c.name, empty()]));
  const bySuite = new Map(SUITES.map((c) => [c.name, empty()]));
  for (let si = 0; si < SUITES.length; si++) {
    for (const cond of CONDITIONS) {
      for (let v = 0; v < 2; v++) {
        const seed = 1000 + si * 10 + v;
        const truth = makeScore(SUITES[si], seed);
        const canvas = await rasterize(truth, cond, seed);
        const res = recognizeStaffCanvas(canvas, {
          keyTonic: 'E', beats: 4, beatType: 4, clef: 'treble'
        });
        for (const t of [all, byCond.get(cond.name)!, bySuite.get(SUITES[si].name)!]) score(truth, res.score, t);
      }
    }
  }
  out.push('--- by suite');
  bySuite.forEach((t, n) => out.push(row(n, t)));
  out.push('--- by condition');
  byCond.forEach((t, n) => out.push(row(n, t)));
  out.push('--- overall', row('ALL', all));
  out.push('--- time signature (Times / Georgia are not in the templates)', await testTimeSignatures());
  (window as any).__result = out.join('\n');
}

main().catch((err) => ((window as any).__result = 'BENCH ERROR: ' + (err?.stack || err)));
