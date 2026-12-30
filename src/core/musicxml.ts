import { CHORD_QUALITIES, CHORD_SLOTS, parseChordSymbol, trimChords } from './chords';
import JSZip from 'jszip';
import {
  Accidental,
  BarlineType,
  beatsToDuration,
  durationToBeats,
  getKeyInfoByFifths,
  getKeyInfoByTonic,
  jianpuToWestern,
  Measure,
  nextNoteId,
  NoteDuration,
  NoteEvent,
  ScoreIR,
  westernToJianpu
} from './types';

/**
 * Parse a MusicXML (.musicxml / .xml) string or compressed .mxl ArrayBuffer into ScoreIR.
 */
export async function parseMusicXmlFile(
  fileName: string,
  buffer: ArrayBuffer
): Promise<ScoreIR> {
  const lower = fileName.toLowerCase();
  let xmlText = '';

  if (lower.endsWith('.mxl')) {
    const zip = await JSZip.loadAsync(buffer);
    let rootPath: string | null = null;

    const containerFile = zip.file('META-INF/container.xml');
    if (containerFile) {
      const containerXml = await containerFile.async('text');
      const doc = new DOMParser().parseFromString(containerXml, 'application/xml');
      const rootfile = doc.querySelector('rootfile');
      rootPath = rootfile?.getAttribute('full-path') || null;
    }

    if (rootPath && zip.file(rootPath)) {
      xmlText = await zip.file(rootPath)!.async('text');
    } else {
      const fallback = Object.keys(zip.files).find(
        (name) =>
          (name.endsWith('.xml') || name.endsWith('.musicxml')) &&
          !name.startsWith('META-INF/')
      );
      if (!fallback) {
        throw new Error('MXL 파일 내부에서 MusicXML 문서를 찾을 수 없습니다.');
      }
      xmlText = await zip.file(fallback)!.async('text');
    }
  } else {
    xmlText = new TextDecoder('utf-8').decode(buffer);
  }

  return parseMusicXmlString(xmlText, fileName);
}

export function parseMusicXmlString(xmlText: string, fallbackTitle = 'Untitled Score'): ScoreIR {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('올바른 MusicXML 파일 형식이 아닙니다.');
  }

  const title =
    doc.querySelector('work > work-title')?.textContent?.trim() ||
    doc.querySelector('movement-title')?.textContent?.trim() ||
    fallbackTitle.replace(/\.(musicxml|xml|mxl)$/i, '');

  let composer = '';
  let lyricist = '';
  doc.querySelectorAll('identification > creator').forEach((el) => {
    const type = el.getAttribute('type');
    if (type === 'composer') composer = el.textContent?.trim() || '';
    if (type === 'lyricist') lyricist = el.textContent?.trim() || '';
  });

  // Use first part (melody / primary voice)
  const part = doc.querySelector('part');
  if (!part) {
    throw new Error('MusicXML 파일에 악보 파트(<part>)가 없습니다.');
  }

  let divisions = 1;
  let fifths = 0;
  let mode: 'major' | 'minor' = 'major';
  let beats = 4;
  let beatType = 4;
  let tempo = 90;
  let clef: 'treble' | 'bass' = 'treble';

  // First pass to read initial attributes & tempo
  const firstMeasure = part.querySelector('measure');
  if (firstMeasure) {
    const divEl = firstMeasure.querySelector('attributes > divisions');
    if (divEl?.textContent) divisions = Math.max(1, parseInt(divEl.textContent, 10) || 1);

    const fifthsEl = firstMeasure.querySelector('attributes > key > fifths');
    if (fifthsEl?.textContent) fifths = parseInt(fifthsEl.textContent, 10) || 0;

    const modeEl = firstMeasure.querySelector('attributes > key > mode');
    if (modeEl?.textContent?.toLowerCase() === 'minor') mode = 'minor';

    const beatsEl = firstMeasure.querySelector('attributes > time > beats');
    const beatTypeEl = firstMeasure.querySelector('attributes > time > beat-type');
    if (beatsEl?.textContent) beats = parseInt(beatsEl.textContent, 10) || 4;
    if (beatTypeEl?.textContent) beatType = parseInt(beatTypeEl.textContent, 10) || 4;

    const clefSign = firstMeasure.querySelector('attributes > clef > sign')?.textContent?.trim();
    if (clefSign === 'F') clef = 'bass';

    const soundTempo = doc.querySelector('sound[tempo]')?.getAttribute('tempo');
    const perMinute = doc.querySelector('metronome > per-minute')?.textContent;
    if (soundTempo) tempo = Math.round(parseFloat(soundTempo)) || 90;
    else if (perMinute) tempo = Math.round(parseFloat(perMinute)) || 90;
  }

  const keyInfo = getKeyInfoByFifths(fifths);
  const keySignature = { tonic: keyInfo.tonic, fifths: keyInfo.fifths, mode };

  const measures: Measure[] = [];
  const measureNodes = Array.from(part.querySelectorAll(':scope > measure'));

  measureNodes.forEach((mNode, idx) => {
    const divEl = mNode.querySelector('attributes > divisions');
    if (divEl?.textContent) divisions = Math.max(1, parseInt(divEl.textContent, 10) || divisions);

    const events: NoteEvent[] = [];
    let barlineLeft: BarlineType | undefined;
    let barlineRight: BarlineType | undefined;
    let ending: string | undefined;

    mNode.querySelectorAll(':scope > barline').forEach((bl) => {
      const loc = bl.getAttribute('location') || 'right';
      const style = bl.querySelector('bar-style')?.textContent?.trim();
      const repeatDir = bl.querySelector('repeat')?.getAttribute('direction');
      const endingEl = bl.querySelector('ending');
      if (endingEl?.getAttribute('number')) {
        ending = `${endingEl.getAttribute('number')}.`;
      }

      let mapped: BarlineType = 'single';
      if (repeatDir === 'forward') mapped = 'repeat-start';
      else if (repeatDir === 'backward') mapped = 'repeat-end';
      else if (style === 'light-heavy') mapped = 'final';
      else if (style === 'light-light') mapped = 'double';

      if (loc === 'left') barlineLeft = mapped;
      else barlineRight = mapped;
    });

    const noteNodes = Array.from(mNode.querySelectorAll(':scope > note'));
    let primaryVoice: string | null = null;

    for (const nNode of noteNodes) {
      // Skip chord secondary notes and grace notes to keep clean single melody line
      if (nNode.querySelector('chord') || nNode.querySelector('grace')) continue;

      const voice = nNode.querySelector('voice')?.textContent?.trim() || '1';
      if (primaryVoice === null) primaryVoice = voice;
      if (voice !== primaryVoice) continue;

      const isRest = !!nNode.querySelector('rest');
      const durText = nNode.querySelector('duration')?.textContent;
      const typeText = nNode.querySelector('type')?.textContent?.trim();
      const hasDot = !!nNode.querySelector('dot');

      let duration: NoteDuration = 'quarter';
      let dotted = hasDot;

      if (typeText) {
        duration = mapMusicXmlType(typeText);
      } else if (durText) {
        const beatLen = (parseInt(durText, 10) || divisions) / divisions;
        const mapped = beatsToDuration(beatLen);
        duration = mapped.duration;
        dotted = mapped.dotted;
      }

      const tieNodes = Array.from(nNode.querySelectorAll('tie, notations > tied'));
      const tieStart = tieNodes.some((t) => t.getAttribute('type') === 'start');
      const tieEnd = tieNodes.some((t) => t.getAttribute('type') === 'stop');

      const slurNodes = Array.from(nNode.querySelectorAll('notations > slur'));
      const slurStart = slurNodes.some((s) => s.getAttribute('type') === 'start');
      const slurEnd = slurNodes.some((s) => s.getAttribute('type') === 'stop');

      const lyric = nNode.querySelector('lyric > text')?.textContent?.trim();

      if (isRest) {
        events.push({
          id: nextNoteId(),
          type: 'rest',
          degree: 0,
          accidental: null,
          octaveOffset: 0,
          duration,
          dotted,
          lyric
        });
      } else {
        const step = nNode.querySelector('pitch > step')?.textContent?.trim() || 'C';
        const alter = parseInt(nNode.querySelector('pitch > alter')?.textContent || '0', 10) || 0;
        const octave = parseInt(nNode.querySelector('pitch > octave')?.textContent || '4', 10) || 4;

        const jianpu = westernToJianpu(step, alter, octave, keySignature);
        events.push({
          id: nextNoteId(),
          type: 'note',
          degree: jianpu.degree,
          accidental: jianpu.accidental,
          octaveOffset: jianpu.octaveOffset,
          duration,
          dotted,
          tieStart,
          tieEnd,
          slurStart,
          slurEnd,
          lyric
        });
      }
    }

    measures.push({
      number: idx + 1,
      events,
      barlineLeft,
      barlineRight,
      ending,
      chords: readHarmonies(mNode, divisions, beats * (4 / beatType))
    });
  });

  if (measures.length > 0 && !measures[measures.length - 1].barlineRight) {
    measures[measures.length - 1].barlineRight = 'final';
  }

  return {
    title,
    composer: composer || undefined,
    lyricist: lyricist || undefined,
    keySignature,
    timeSignature: { beats, beatType },
    tempo,
    clef,
    measures,
    sourceFormat: 'musicxml'
  };
}

function mapMusicXmlType(typeText: string): NoteDuration {
  switch (typeText) {
    case 'whole':
      return 'whole';
    case 'half':
      return 'half';
    case 'quarter':
      return 'quarter';
    case 'eighth':
      return 'eighth';
    case '16th':
      return 'sixteenth';
    case '32nd':
      return 'thirty-second';
    default:
      return 'quarter';
  }
}

function durationToMusicXmlType(duration: NoteDuration): string {
  switch (duration) {
    case 'whole':
      return 'whole';
    case 'half':
      return 'half';
    case 'quarter':
      return 'quarter';
    case 'eighth':
      return 'eighth';
    case 'sixteenth':
      return '16th';
    case 'thirty-second':
      return '32nd';
  }
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** MusicXML <kind> for each chord quality; `add` / `alter` are extra <degree> elements. */
const HARMONY_KINDS: Record<string, { kind: string; add?: [number, number]; alter?: [number, number] }> = {
  maj: { kind: 'major' },
  min: { kind: 'minor' },
  maj7: { kind: 'major-seventh' },
  m7: { kind: 'minor-seventh' },
  '7': { kind: 'dominant' },
  sus4: { kind: 'suspended-fourth' },
  dim: { kind: 'diminished' },
  aug: { kind: 'augmented' },
  m7b5: { kind: 'half-diminished' },
  dim7: { kind: 'diminished-seventh' },
  add9: { kind: 'major', add: [9, 0] },
  b5: { kind: 'major', alter: [5, -1] },
  '6': { kind: 'major-sixth' },
  m6: { kind: 'minor-sixth' },
  sus2: { kind: 'suspended-second' },
  '7sus4': { kind: 'suspended-fourth', add: [7, 0] },
  '9': { kind: 'dominant-ninth' },
  maj9: { kind: 'major-ninth' },
  m9: { kind: 'minor-ninth' },
  mmaj7: { kind: 'major-minor' }
};

function harmonyXml(symbol: string, offset: number): string[] {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return [];
  const { kind, add, alter } = HARMONY_KINDS[parsed.quality.id];
  const pitch = (tag: 'root' | 'bass', name: string) => {
    const shift = name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0;
    return [
      `        <${tag}>`,
      `          <${tag}-step>${name[0]}</${tag}-step>`,
      ...(shift ? [`          <${tag}-alter>${shift}</${tag}-alter>`] : []),
      `        </${tag}>`
    ];
  };
  const degree = (value: number, shift: number, type: 'add' | 'alter') => [
    '        <degree>',
    `          <degree-value>${value}</degree-value>`,
    `          <degree-alter>${shift}</degree-alter>`,
    `          <degree-type>${type}</degree-type>`,
    '        </degree>'
  ];
  const bass = parsed.display.split('/')[1];
  return [
    '      <harmony>',
    ...pitch('root', parsed.root),
    `        <kind text="${escapeXml(parsed.quality.suffix)}">${kind}</kind>`,
    ...(bass ? pitch('bass', bass) : []),
    ...(add ? degree(add[0], add[1], 'add') : []),
    ...(alter ? degree(alter[0], alter[1], 'alter') : []),
    ...(offset ? [`        <offset>${offset}</offset>`] : []),
    '      </harmony>'
  ];
}

/** The chord symbol a <harmony> element stands for, or null when unsupported. */
function harmonySymbol(node: Element): string | null {
  const text = (selector: string) => node.querySelector(selector)?.textContent?.trim();
  const name = (tag: 'root' | 'bass') => {
    const step = text(`${tag} > ${tag}-step`);
    if (!step) return '';
    const alter = Number(text(`${tag} > ${tag}-alter`) || 0);
    return step + (alter > 0 ? '#' : alter < 0 ? 'b' : '');
  };
  const root = name('root');
  const kind = text(':scope > kind');
  if (!root || !kind || kind === 'none') return null;
  const bass = name('bass');
  const slash = bass ? `/${bass}` : '';
  // The printed suffix is the most exact description when we understand it
  const written = node.querySelector(':scope > kind')?.getAttribute('text');
  const fromText = written === null || written === undefined ? null : parseChordSymbol(root + written + slash);
  const degree = text('degree > degree-value');
  const found = Object.entries(HARMONY_KINDS).find(
    ([, k]) => k.kind === kind && String(k.add?.[0] ?? k.alter?.[0] ?? '') === (degree ?? '')
  ) ?? Object.entries(HARMONY_KINDS).find(([, k]) => k.kind === kind && !k.add && !k.alter);
  const quality = found && CHORD_QUALITIES.find((q) => q.id === found[0]);
  return fromText?.display ?? (quality ? parseChordSymbol(root + quality.suffix + slash)?.display ?? null : null);
}

/** Chord symbols of one measure, placed in the quarter of the bar where they sound. */
function readHarmonies(measure: Element, divisions: number, barBeats: number): string[] | undefined {
  const slots: string[] = [];
  let position = 0;
  for (const node of Array.from(measure.children)) {
    const duration = Number(node.querySelector(':scope > duration')?.textContent || 0);
    if (node.tagName === 'note') {
      if (!node.querySelector('chord') && !node.querySelector('grace')) position += duration;
    } else if (node.tagName === 'backup') position -= duration;
    else if (node.tagName === 'forward') position += duration;
    else if (node.tagName === 'harmony') {
      const symbol = harmonySymbol(node);
      if (!symbol) continue;
      const offset = Number(node.querySelector(':scope > offset')?.textContent || 0);
      const beat = (position + offset) / divisions;
      let slot = Math.max(0, Math.min(CHORD_SLOTS - 1, Math.round((beat / barBeats) * CHORD_SLOTS)));
      while (slot < CHORD_SLOTS && slots[slot]) slot++;
      if (slot < CHORD_SLOTS) slots[slot] = symbol;
    }
  }
  return trimChords(slots);
}

/**
 * Export ScoreIR to a clean, standards-compliant MusicXML 4.0 document.
 */
export function exportScoreToMusicXml(score: ScoreIR): string {
  const divisions = 8; // 8 divisions per quarter note supports up to 32nd notes cleanly
  const keyInfo = getKeyInfoByTonic(score.keySignature.tonic);
  const clefSign = score.clef === 'bass' ? 'F' : 'G';
  const clefLine = score.clef === 'bass' ? 4 : 2;

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    '  <work>',
    `    <work-title>${escapeXml(score.title || 'Untitled Score')}</work-title>`,
    '  </work>',
    '  <identification>',
    score.composer
      ? `    <creator type="composer">${escapeXml(score.composer)}</creator>`
      : '',
    score.lyricist
      ? `    <creator type="lyricist">${escapeXml(score.lyricist)}</creator>`
      : '',
    '    <encoding>',
    '      <software>ScoreBridge (Sheet Music / Jianpu Converter)</software>',
    '    </encoding>',
    '  </identification>',
    '  <part-list>',
    '    <score-part id="P1">',
    '      <part-name>Melody</part-name>',
    '    </score-part>',
    '  </part-list>',
    '  <part id="P1">'
  ].filter(Boolean);

  score.measures.forEach((measure, idx) => {
    lines.push(`    <measure number="${idx + 1}">`);

    if (idx === 0) {
      lines.push('      <attributes>');
      lines.push(`        <divisions>${divisions}</divisions>`);
      lines.push('        <key>');
      lines.push(`          <fifths>${keyInfo.fifths}</fifths>`);
      lines.push(`          <mode>${score.keySignature.mode}</mode>`);
      lines.push('        </key>');
      lines.push('        <time>');
      lines.push(`          <beats>${score.timeSignature.beats}</beats>`);
      lines.push(`          <beat-type>${score.timeSignature.beatType}</beat-type>`);
      lines.push('        </time>');
      lines.push('        <clef>');
      lines.push(`          <sign>${clefSign}</sign>`);
      lines.push(`          <line>${clefLine}</line>`);
      lines.push('        </clef>');
      lines.push('      </attributes>');
      lines.push('      <direction placement="above">');
      lines.push('        <direction-type>');
      lines.push('          <metronome>');
      lines.push('            <beat-unit>quarter</beat-unit>');
      lines.push(`            <per-minute>${score.tempo || 80}</per-minute>`);
      lines.push('          </metronome>');
      lines.push('        </direction-type>');
      lines.push(`        <sound tempo="${score.tempo || 80}"/>`);
      lines.push('      </direction>');
    }

    if (measure.barlineLeft === 'repeat-start') {
      lines.push('      <barline location="left">');
      lines.push('        <bar-style>heavy-light</bar-style>');
      lines.push('        <repeat direction="forward"/>');
      lines.push('      </barline>');
    }

    // Chord symbols: each sits `offset` divisions after the start of the bar
    const barUnits = score.timeSignature.beats * (4 / score.timeSignature.beatType) * divisions;
    measure.chords?.forEach((symbol, slot) => {
      if (symbol) lines.push(...harmonyXml(symbol, Math.round((slot / CHORD_SLOTS) * barUnits)));
    });

    for (const ev of measure.events) {
      const durUnits = Math.max(1, Math.round(durationToBeats(ev.duration, ev.dotted) * divisions));
      lines.push('      <note>');
      if (ev.type === 'rest') {
        lines.push('        <rest/>');
      } else {
        const pitch = jianpuToWestern(ev.degree, ev.accidental, ev.octaveOffset, score.keySignature);
        lines.push('        <pitch>');
        lines.push(`          <step>${pitch.step}</step>`);
        if (pitch.alter !== 0) {
          lines.push(`          <alter>${pitch.alter}</alter>`);
        }
        lines.push(`          <octave>${pitch.octave}</octave>`);
        lines.push('        </pitch>');
      }
      lines.push(`        <duration>${durUnits}</duration>`);
      lines.push('        <voice>1</voice>');
      lines.push(`        <type>${durationToMusicXmlType(ev.duration)}</type>`);
      if (ev.dotted) {
        lines.push('        <dot/>');
      }
      if (ev.type === 'note') {
        const pitch = jianpuToWestern(ev.degree, ev.accidental, ev.octaveOffset, score.keySignature);
        if (pitch.explicitAccidental === '#') lines.push('        <accidental>sharp</accidental>');
        else if (pitch.explicitAccidental === 'b') lines.push('        <accidental>flat</accidental>');
        else if (pitch.explicitAccidental === 'n') lines.push('        <accidental>natural</accidental>');
        else if (pitch.explicitAccidental === '##') lines.push('        <accidental>double-sharp</accidental>');
        else if (pitch.explicitAccidental === 'bb') lines.push('        <accidental>flat-flat</accidental>');
      }
      if (ev.tieStart) lines.push('        <tie type="start"/>');
      if (ev.tieEnd) lines.push('        <tie type="stop"/>');

      if (ev.tieStart || ev.tieEnd || ev.slurStart || ev.slurEnd) {
        lines.push('        <notations>');
        if (ev.tieStart) lines.push('          <tied type="start"/>');
        if (ev.tieEnd) lines.push('          <tied type="stop"/>');
        if (ev.slurStart) lines.push('          <slur type="start" number="1"/>');
        if (ev.slurEnd) lines.push('          <slur type="stop" number="1"/>');
        lines.push('        </notations>');
      }
      if (ev.lyric) {
        lines.push('        <lyric number="1">');
        lines.push('          <syllabic>single</syllabic>');
        lines.push(`          <text>${escapeXml(ev.lyric)}</text>`);
        lines.push('        </lyric>');
      }
      lines.push('      </note>');
    }

    if (measure.barlineRight && measure.barlineRight !== 'single') {
      lines.push('      <barline location="right">');
      if (measure.barlineRight === 'repeat-end') {
        lines.push('        <bar-style>light-heavy</bar-style>');
        lines.push('        <repeat direction="backward"/>');
      } else if (measure.barlineRight === 'final') {
        lines.push('        <bar-style>light-heavy</bar-style>');
      } else if (measure.barlineRight === 'double') {
        lines.push('        <bar-style>light-light</bar-style>');
      }
      lines.push('      </barline>');
    }

    lines.push('    </measure>');
  });

  lines.push('  </part>');
  lines.push('</score-partwise>');
  return lines.join('\n');
}
