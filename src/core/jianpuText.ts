import {
  Accidental,
  BarlineType,
  getKeyInfoByTonic,
  Measure,
  nextNoteId,
  NoteDuration,
  NoteEvent,
  ScoreIR
} from './types';
import { trimChords } from './chords';

/**
 * Jianpu Text DSL Specification (matches standard Jianpu & Naver blog rules):
 *
 * Header lines (optional):
 *   Title: 相親相愛
 *   Composer: 陈耀川
 *   Key: 1=D
 *   Time: 4/4
 *   Tempo: 66
 *
 * Body lines:
 *   Notes: 1..7, Rest: 0
 *   Octave: ' (up 1), '' (up 2), , (down 1), ,, (down 2)
 *   Accidentals: #4, b7, n4
 *   Durations:
 *     - bare digit: quarter note (4분음표)
 *     - trailing "-" : adds 1 quarter beat each:
 *         "5 -" = half (2분음표)
 *         "5 - -" = dotted half (점2분음표)
 *         "5 - - -" = whole (온음표)
 *     - trailing "/" : eighth (밑줄 1줄, 8분음표)
 *     - trailing "//" : sixteenth (밑줄 2줄, 16분음표)
 *     - trailing "///" : thirty-second (밑줄 3줄, 32분음표)
 *     - trailing "." : dotted note (점음표, e.g. "6.", "3/.")
 *   Barlines: "|", "||:", ":||", "||"
 *   Slurs: wrap tokens in "(" and ")" e.g. "(3/ 5/)"
 *   Lyrics line right below a measure line: "L: 가 사 ..."
 */
export function parseJianpuText(text: string): ScoreIR {
  const lines = text.replace(/\r\n/g, '\n').split('\n');

  let title = '숫자 악보';
  let composer: string | undefined;
  let lyricist: string | undefined;
  let keyTonic = 'C';
  let beats = 4;
  let beatType = 4;
  let tempo = 80;

  const musicLines: Array<{ music: string; lyrics?: string; chords?: string }> = [];
  let pendingChords: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('//')) continue;

    if (/^title\s*:/i.test(raw)) {
      title = raw.replace(/^title\s*:/i, '').trim() || title;
      continue;
    }
    if (/^composer\s*:/i.test(raw)) {
      composer = raw.replace(/^composer\s*:/i, '').trim() || undefined;
      continue;
    }
    if (/^lyricist\s*:/i.test(raw)) {
      lyricist = raw.replace(/^lyricist\s*:/i, '').trim() || undefined;
      continue;
    }
    if (/^key\s*:/i.test(raw) || /^1\s*=\s*[A-G][#b♯♭]?/i.test(raw)) {
      const m = raw.match(/1\s*=\s*([A-G][#b♯♭]?)/i) || raw.match(/key\s*:\s*([A-G][#b♯♭]?)/i);
      if (m) keyTonic = m[1].replace('♯', '#').replace('♭', 'b');
      // Also check if time/tempo are on the same header line
      const tm = raw.match(/(\d+)\s*\/\s*(\d+)/);
      if (tm) {
        beats = parseInt(tm[1], 10) || 4;
        beatType = parseInt(tm[2], 10) || 4;
      }
      const bpm = raw.match(/(?:♩|tempo)\s*[:=]\s*(\d+)/i);
      if (bpm) tempo = parseInt(bpm[1], 10) || 80;
      continue;
    }
    if (/^time\s*:/i.test(raw)) {
      const tm = raw.match(/(\d+)\s*\/\s*(\d+)/);
      if (tm) {
        beats = parseInt(tm[1], 10) || 4;
        beatType = parseInt(tm[2], 10) || 4;
      }
      continue;
    }
    if (/^tempo\s*:/i.test(raw) || /^♩\s*=/i.test(raw)) {
      const bpm = raw.match(/(\d+)/);
      if (bpm) tempo = parseInt(bpm[1], 10) || 80;
      continue;
    }
    if (/^C\s*:/i.test(raw)) {
      pendingChords = raw.replace(/^C\s*:/i, '').trim();
      continue;
    }
    if (/^L\s*:/i.test(raw)) {
      if (musicLines.length > 0) {
        musicLines[musicLines.length - 1].lyrics = raw.replace(/^L\s*:/i, '').trim();
      }
      continue;
    }

    musicLines.push({ music: raw, chords: pendingChords });
    pendingChords = undefined;
  }

  const keyInfo = getKeyInfoByTonic(keyTonic);
  const measures: Measure[] = [];
  let measureNum = 1;

  for (const entry of musicLines) {
    const rawLine = entry.music;
    // "C: C _ G _ | Am" gives up to four chords per measure; without barlines, one each
    const chordTokens: string[][] = !entry.chords
      ? []
      : entry.chords.includes('|')
        ? entry.chords
            .replace(/\|\s*$/, '')
            .split('|')
            .map((segment) => segment.split(/\s+/).filter(Boolean))
        : entry.chords.split(/\s+/).filter(Boolean).map((token) => [token]);
    let chordIdx = 0;
    const lyricTokens = entry.lyrics
      ? entry.lyrics.split(/\s+/).filter(Boolean)
      : [];
    let lyricIdx = 0;

    // Split by barlines while keeping barline delimiters
    const tokens = tokenizeJianpuLine(rawLine);

    let currentEvents: NoteEvent[] = [];
    let pendingBarLeft: BarlineType | undefined;

    const flushMeasure = (barRight?: BarlineType) => {
      if (currentEvents.length > 0) {
        const slots = chordTokens[chordIdx++] ?? [];
        measures.push({
          number: measureNum++,
          events: currentEvents,
          barlineLeft: pendingBarLeft,
          barlineRight: barRight || 'single',
          chords: trimChords(slots.map((s) => (s === '_' || s === '-' ? '' : s)))
        });
        currentEvents = [];
        pendingBarLeft = undefined;
      } else if (barRight === 'repeat-start') {
        pendingBarLeft = 'repeat-start';
      }
    };

    for (let t = 0; t < tokens.length; t++) {
      const tok = tokens[t];

      if (tok === '||:' || tok === '|:') {
        if (currentEvents.length > 0) flushMeasure('single');
        pendingBarLeft = 'repeat-start';
        continue;
      }
      if (tok === ':||' || tok === ':|') {
        flushMeasure('repeat-end');
        continue;
      }
      if (tok === '||') {
        flushMeasure('final');
        continue;
      }
      if (tok === '|') {
        flushMeasure('single');
        continue;
      }

      if (tok === '-') {
        // Extend previous note
        const prev = currentEvents[currentEvents.length - 1];
        if (prev) {
          extendNoteByOneQuarter(prev);
        }
        continue;
      }

      const parsed = parseSingleNoteToken(tok);
      if (parsed) {
        if (parsed.type === 'note' && lyricIdx < lyricTokens.length) {
          const lyr = lyricTokens[lyricIdx++];
          if (lyr !== '_' && lyr !== '-') {
            parsed.lyric = lyr;
          }
        }
        currentEvents.push(parsed);
      }
    }

    if (currentEvents.length > 0) {
      flushMeasure('single');
    }
  }

  if (measures.length > 0 && measures[measures.length - 1].barlineRight === 'single') {
    measures[measures.length - 1].barlineRight = 'final';
  }

  return {
    title,
    composer,
    lyricist,
    keySignature: { tonic: keyInfo.tonic, fifths: keyInfo.fifths, mode: 'major' },
    timeSignature: { beats, beatType },
    tempo,
    clef: 'treble',
    measures,
    sourceFormat: 'jianpu-text'
  };
}

function tokenizeJianpuLine(line: string): string[] {
  // Normalize barlines and dashes with spaces around them
  const spaced = line
    .replace(/\|\|:/g, ' ||: ')
    .replace(/:\|\|/g, ' :|| ')
    .replace(/\|\|/g, ' || ')
    .replace(/(?<!\|)\|(?!\|)/g, ' | ')
    .replace(/(\s+)-(\s+|$)/g, ' - ')
    .replace(/([0-7'.,/])-(?=\s|-|$)/g, '$1 -');

  return spaced.split(/\s+/).filter(Boolean);
}

function parseToneToken(tok: string): {
  degree: number;
  accidental: Accidental;
  octaveOffset: number;
  slashes: string;
  dotted: boolean;
} | null {
  const m = tok.match(/^(##|bb|x|[#b♯♭n])?([0-7])(['’,]+)?(\/{1,3})?(\.)?$/);
  if (!m) return null;
  const accRaw = m[1];
  let accidental: Accidental = null;
  if (accRaw === '##' || accRaw === 'x') accidental = '##';
  else if (accRaw === 'bb') accidental = 'bb';
  else if (accRaw === '#' || accRaw === '♯') accidental = '#';
  else if (accRaw === 'b' || accRaw === '♭') accidental = 'b';
  else if (accRaw === 'n') accidental = 'n';

  let octaveOffset = 0;
  for (const ch of m[3] || '') {
    if (ch === "'" || ch === '’') octaveOffset += 1;
    else if (ch === ',') octaveOffset -= 1;
  }
  return {
    degree: parseInt(m[2], 10),
    accidental,
    octaveOffset,
    slashes: m[4] || '',
    dotted: m[5] === '.'
  };
}

function slashesToDuration(slashes: string): NoteDuration {
  if (slashes === '/') return 'eighth';
  if (slashes === '//') return 'sixteenth';
  if (slashes === '///') return 'thirty-second';
  return 'quarter';
}

function parseSingleNoteToken(rawTok: string): NoteEvent | null {
  let tok = rawTok;
  let slurStart = false;
  let slurEnd = false;

  if (tok.startsWith('(')) {
    slurStart = true;
    tok = tok.slice(1);
  }
  if (tok.endsWith(')')) {
    slurEnd = true;
    tok = tok.slice(0, -1);
  }

  // Chord token: [1,3,5,7]  [2,4,6]/  [7,2',4',b6']
  const chordMatch = tok.match(/^\[([^\]]+)\](\/{1,3})?(\.)?$/);
  if (chordMatch) {
    const tones = chordMatch[1]
      .split(',')
      .map((p) => parseToneToken(p.trim()))
      .filter((t): t is NonNullable<typeof t> => !!t && t.degree > 0)
      .map((t) => ({ degree: t.degree, accidental: t.accidental, octaveOffset: t.octaveOffset }));
    if (tones.length === 0) return null;
    return {
      id: nextNoteId(),
      type: 'note',
      degree: tones[0].degree,
      accidental: tones[0].accidental,
      octaveOffset: tones[0].octaveOffset,
      duration: slashesToDuration(chordMatch[2] || ''),
      dotted: chordMatch[3] === '.',
      chordTones: tones.length > 1 ? tones : undefined,
      slurStart: slurStart || undefined,
      slurEnd: slurEnd || undefined
    };
  }

  const t = parseToneToken(tok);
  if (!t) return null;
  const digit = t.degree;

  return {
    id: nextNoteId(),
    type: digit === 0 ? 'rest' : 'note',
    degree: digit,
    accidental: digit === 0 ? null : t.accidental,
    octaveOffset: digit === 0 ? 0 : t.octaveOffset,
    duration: slashesToDuration(t.slashes),
    dotted: t.dotted,
    slurStart: slurStart || undefined,
    slurEnd: slurEnd || undefined
  };
}

function extendNoteByOneQuarter(ev: NoteEvent): void {
  if (ev.duration === 'quarter' && !ev.dotted) {
    ev.duration = 'half';
  } else if (ev.duration === 'half' && !ev.dotted) {
    ev.duration = 'half';
    ev.dotted = true;
  } else if (ev.duration === 'half' && ev.dotted) {
    ev.duration = 'whole';
    ev.dotted = false;
  }
}

/**
 * Serialize ScoreIR back into readable Jianpu Text DSL.
 */
export function exportScoreToJianpuText(score: ScoreIR): string {
  const header: string[] = [
    `Title: ${score.title}`,
    score.composer ? `Composer: ${score.composer}` : '',
    `Key: 1=${score.keySignature.tonic}`,
    `Time: ${score.timeSignature.beats}/${score.timeSignature.beatType}`,
    `Tempo: ${score.tempo}`,
    ''
  ].filter((line, idx, arr) => line !== '' || idx === arr.length - 1);

  const measuresPerLine = 4;
  for (let i = 0; i < score.measures.length; i += measuresPerLine) {
    const chunk = score.measures.slice(i, i + measuresPerLine);
    const parts: string[] = [];
    const lyricParts: string[] = [];
    const chordParts: string[] = [];
    let hasLyrics = false;
    let hasChords = false;

    for (const m of chunk) {
      if (m.chords?.length) {
        hasChords = true;
        chordParts.push(m.chords.map((c) => c || '_').join(' '));
      } else {
        chordParts.push('_');
      }
      const mTokens: string[] = [];
      if (m.barlineLeft === 'repeat-start') mTokens.push('||:');

      for (const ev of m.events) {
        mTokens.push(formatEventToJianpuToken(ev));
        if (ev.type === 'note') {
          if (ev.lyric) {
            hasLyrics = true;
            lyricParts.push(ev.lyric);
          } else {
            lyricParts.push('_');
          }
        }
      }

      if (m.barlineRight === 'repeat-end') mTokens.push(':||');
      else if (m.barlineRight === 'final') mTokens.push('||');
      else mTokens.push('|');

      parts.push(mTokens.join(' '));
    }

    if (hasChords) {
      header.push(`C: ${chordParts.join(' | ')} |`);
    }
    header.push(parts.join(' '));
    if (hasLyrics) {
      header.push(`L: ${lyricParts.join(' ')}`);
    }
  }

  return header.join('\n');
}

function formatTone(t: { degree: number; accidental: Accidental; octaveOffset: number }): string {
  let s = t.accidental && t.accidental !== null ? t.accidental : '';
  s += String(t.degree);
  if (t.octaveOffset > 0) s += "'".repeat(t.octaveOffset);
  else if (t.octaveOffset < 0) s += ','.repeat(-t.octaveOffset);
  return s;
}

function formatEventToJianpuToken(ev: NoteEvent): string {
  if (ev.type === 'rest') {
    if (ev.duration === 'eighth') return ev.dotted ? '0/.' : '0/';
    if (ev.duration === 'sixteenth') return '0//';
    if (ev.duration === 'thirty-second') return '0///';
    if (ev.duration === 'half') return ev.dotted ? '0 0 0' : '0 0';
    if (ev.duration === 'whole') return '0 0 0 0';
    return ev.dotted ? '0.' : '0';
  }

  let s =
    ev.chordTones && ev.chordTones.length > 1
      ? `[${ev.chordTones.map(formatTone).join(',')}]`
      : formatTone(ev);

  if (ev.duration === 'eighth') s += '/';
  else if (ev.duration === 'sixteenth') s += '//';
  else if (ev.duration === 'thirty-second') s += '///';

  if (ev.dotted && ev.duration !== 'half') s += '.';

  if (ev.slurStart) s = `(${s}`;
  if (ev.slurEnd) s = `${s})`;

  if (ev.duration === 'half' && !ev.dotted) s += ' -';
  else if (ev.duration === 'half' && ev.dotted) s += ' - -';
  else if (ev.duration === 'whole') s += ' - - -';

  return s;
}

export const SAMPLE_SCORES: Array<{ id: string; label: string; jianpu: string }> = [
  {
    id: 'xiangqin',
    label: '相親相愛 (블로그 예제 · 1=D · 4/4)',
    jianpu: `Title: 相親相愛 (상친상애)
Composer: 陈耀川
Key: 1=D
Time: 4/4
Tempo: 66

5 - - 1/ 2/ | 3 3/ 2/ 3/ 0/ 3/ 2// 1// | 5/ 5/ 5/ 5/ 5/ 3/ 6/ 6/ | 5 0/ 3/ 6. 5/ | 3 2/ 1/ 2 - |
||: 3 3/ 2/ 3/ 0/ 3/ 2// 1// | 5/ 5/ 5/ 5/ 5/ 3/ 6/ 6/ | 6, 1/ 1/ 2/ 3/ 2/ 1/ | 2 - 0/ 1/ 2/ 3/ | 3 2/ 1/ 1 - :||`
  },
  {
    id: 'arirang',
    label: '아리랑 (1=G · 3/4)',
    jianpu: `Title: 아리랑 (Arirang)
Composer: 한국 민요
Key: 1=G
Time: 3/4
Tempo: 84

5. 6/ 5 | 5. 6/ 5 | 5 6 1' | 2' 1'/ 2'/ 3' |
L: 아 리 랑 아 리 랑 아 라 리 요 _ _
2' 1' 6 | 5 6 1' | 5 6/ 5/ 3 | 2 - - |
L: 아 리 랑 고 개 로 넘 어 _ 간 다
1' - 1' | 1' - 1' | 2' 1' 6 | 5 - - |
L: 나 를 버 리 고 가 시 는 님 은
5 6 1' | 2' 1' 6 | 5 6/ 5/ 3 | 2 - - ||
L: 십 리 도 못 가 서 발 병 _ 난 다`
  },
  {
    id: 'twinkle',
    label: '작은 별 (1=C · 4/4)',
    jianpu: `Title: 작은 별 (Twinkle Twinkle Little Star)
Composer: Traditional
Key: 1=C
Time: 4/4
Tempo: 100

1 1 5 5 | 6 6 5 - | 4 4 3 3 | 2 2 1 - |
L: 반 짝 반 짝 작 은 별 아 름 답 게 비 치 네
5 5 4 4 | 3 3 2 - | 5 5 4 4 | 3 3 2 - |
L: 동 쪽 하 늘 에 서 도 서 쪽 하 늘 에 서 도
1 1 5 5 | 6 6 5 - | 4 4 3 3 | 2 2 1 - ||
L: 반 짝 반 짝 작 은 별 아 름 답 게 비 치 네`
  }
];
