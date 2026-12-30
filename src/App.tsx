import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall,
  ArrowLeftRight,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Globe,
  Music,
  Play,
  Square,
  Upload
} from 'lucide-react';
import { audioPlayer } from './core/audioPlayer';
import {
  applyChordsToExistingScore,
  buildChordToneScore,
  copyChords,
  trimChords,
  buildChordSheetScore,
  CHORD_QUALITIES,
  CHORD_ROOTS,
  refreshChordVoicings
} from './core/chords';
import {
  exportScoreToJianpuText,
  parseJianpuText,
  SAMPLE_SCORES
} from './core/jianpuText';
import { exportScoreToMusicXml, parseMusicXmlFile } from './core/musicxml';
import { readChordSymbols } from './core/omr/chordOcr';
import { autoDetectScoreType } from './core/omr/imageUtils';
import { recognizeJianpuCanvas } from './core/omr/jianpuOmr';
import { loadImageToCanvas, renderPdfPage } from './core/omr/pdfLoader';
import { OmrPart, recognizeStaffCanvas } from './core/omr/staffOmr';
import { changeNote, deleteNote, insertNoteAfter, neighbourNote, NoteChange, NoteRef } from './core/noteEdit';
import { ChordBar } from './components/ChordBar';
import { NoteBar } from './components/NoteBar';
import { useHistory } from './hooks/useHistory';
import { getKeyInfoByTonic, KEY_LIST, ScoreIR } from './core/types';
import { AppLang, TRANSLATIONS } from './i18n/translations';
import { renderJianpuSvg } from './renderers/jianpuSvg';
import { MAX_MEASURES_PER_SYSTEM, ViewOptions } from './renderers/viewOptions';
import { renderStaffToElement } from './renderers/staffSvg';

type ConvertMode = 'auto' | 'staff-to-jianpu' | 'jianpu-to-staff';

function loadInitialLang(): AppLang {
  try {
    const saved = localStorage.getItem('scorebridge_lang');
    if (saved === 'ko' || saved === 'zh-CN' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'ko';
}

// Saved files are laid out to a fixed page width, whatever the screen size
const EXPORT_WIDTH = 840;

const UI_SCALES = [0.9, 1, 1.15, 1.3, 1.5];

function loadUiScale(): number {
  try {
    const saved = Number(localStorage.getItem('scorebridge_ui_scale'));
    return UI_SCALES.includes(saved) ? saved : 1;
  } catch {
    return 1;
  }
}

function loadViewOptions(): Required<ViewOptions> {
  try {
    const saved = JSON.parse(localStorage.getItem('scorebridge_view') || '{}');
    return {
      zoom: Math.max(0.5, Math.min(2, Number(saved.zoom) || 1)),
      measuresPerSystem: Math.max(0, Math.min(MAX_MEASURES_PER_SYSTEM, Number(saved.measuresPerSystem) || 0))
    };
  } catch {
    return { zoom: 1, measuresPerSystem: 0 };
  }
}

export default function App() {
  const [lang, setLang] = useState<AppLang>(loadInitialLang);
  const t = TRANSLATIONS[lang];

  const [jianpuText, setJianpuText] = useState<string>(SAMPLE_SCORES[0].jianpu);
  const [score, setScore] = useState<ScoreIR>(() => parseJianpuText(SAMPLE_SCORES[0].jianpu));
  const [mode, setMode] = useState<ConvertMode>('auto');
  const [statusMsg, setStatusMsg] = useState<string>(() => TRANSLATIONS[loadInitialLang()].statusReady);
  const [busy, setBusy] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [sourceFileName, setSourceFileName] = useState<string | null>(null);
  const [pdfBuffer, setPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [pdfPage, setPdfPage] = useState<number>(1);
  const [pdfTotalPages, setPdfTotalPages] = useState<number>(0);

  // Chord Builder state
  const [chordRoot, setChordRoot] = useState<string>('C');
  const [chordProgInput, setChordProgInput] = useState<string>(
    'Cmaj7 | Am7 | Dm7 | Gsus4 | Em7 | Fm7b5 | Bdim7 | Cadd9'
  );

  // Staves of a full score (melody, piano, bass ...) found by the last staff OMR
  const [parts, setParts] = useState<OmrPart[]>([]);
  const [partIndex, setPartIndex] = useState<number>(0);

  // Text size of the interface (menus, buttons, hints); the sheets have their own size control
  const [uiScale, setUiScale] = useState<number>(loadUiScale);
  const changeUiScale = (next: number) => {
    setUiScale(next);
    try {
      localStorage.setItem('scorebridge_ui_scale', String(next));
    } catch {
      // ignore
    }
  };

  // Sheet view: notation size, line length, and whether every staff is shown together
  const [view, setView] = useState<Required<ViewOptions>>(loadViewOptions);
  const [showAllParts, setShowAllParts] = useState<boolean>(false);
  const changeView = (next: Partial<ViewOptions>) => {
    const merged = { ...view, ...next };
    setView(merged);
    try {
      localStorage.setItem('scorebridge_view', JSON.stringify(merged));
    } catch {
      // ignore
    }
  };

  // On screen the sheets are laid out to the pane's width, so 100% is natural size on any device
  const staffScrollRef = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(EXPORT_WIDTH);
  useEffect(() => {
    const pane = staffScrollRef.current;
    if (!pane) return;
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(pane);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      // 16 = the paper's own padding
      setPageWidth(Math.max(240, Math.floor(pane.clientWidth - padding - 16)));
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const staffContainerRef = useRef<HTMLDivElement | null>(null);

  const handleLangChange = (nextLang: AppLang) => {
    setLang(nextLang);
    try {
      localStorage.setItem('scorebridge_lang', nextLang);
    } catch {
      // ignore
    }
    setStatusMsg(TRANSLATIONS[nextLang].statusReady);
  };

  const recheckedCount = useMemo(
    () => score.measures.filter((m) => m.rechecked).length,
    [score]
  );

  const noteNameStyle = lang === 'ko' ? 'ko' : 'letter';
  // The measure whose chords are being edited, and the extra staff spelling them out
  const [chordMeasure, setChordMeasure] = useState(0);
  const [showChordStaff, setShowChordStaff] = useState(false);
  const chordIndex = Math.min(chordMeasure, Math.max(0, score.measures.length - 1));
  const fullView = showAllParts && parts.length > 1;

  // In full-score view the other parts follow the key, time and tempo of the one being edited
  const shownScores = useMemo(() => {
    const shown = !fullView
      ? [score]
      : parts.map((part, i) =>
          i === partIndex
            ? score
            : {
                ...copyChords(score, part.score),
                title: score.title,
                keySignature: score.keySignature,
                timeSignature: score.timeSignature,
                tempo: score.tempo
              }
        );
    return showChordStaff ? [...shown, buildChordToneScore(score)] : shown;
  }, [fullView, showChordStaff, parts, partIndex, score]);

  const jianpuSvg = useMemo(
    () => renderJianpuSvg(shownScores, pageWidth, noteNameStyle, view),
    [shownScores, pageWidth, noteNameStyle, view]
  );

  useEffect(() => {
    if (staffContainerRef.current) {
      renderStaffToElement(
        staffContainerRef.current,
        shownScores,
        pageWidth,
        noteNameStyle,
        view
      );
    }
  }, [shownScores, pageWidth, noteNameStyle, view]);

  useEffect(() => {
    return () => audioPlayer.stop();
  }, []);

  const handleJianpuEditorChange = (nextText: string) => {
    history.tag('typing');
    select(null);
    setJianpuText(nextText);
    try {
      const parsed = parseJianpuText(nextText);
      setScore(parsed);
    } catch {
      // keep previous valid score while typing
    }
  };

  // Undo / redo covers the score and the file it came from
  const history = useHistory(
    { score, jianpuText, parts, partIndex, sourcePreviewUrl, sourceFileName, pdfBuffer, pdfPage, pdfTotalPages },
    (s) => {
      setScore(s.score);
      setJianpuText(s.jianpuText);
      setParts(s.parts);
      setPartIndex(s.partIndex);
      setSourcePreviewUrl(s.sourcePreviewUrl);
      setSourceFileName(s.sourceFileName);
      setPdfBuffer(s.pdfBuffer);
      setPdfPage(s.pdfPage);
      setPdfTotalPages(s.pdfTotalPages);
      // stay on the note being corrected unless the step leaves this part or file
      if (s.partIndex !== partIndex || s.sourceFileName !== sourceFileName) setSelected(null);
      setTone(-1);
    },
    busy
  );

  // The note being corrected, in the current part; `tone` picks one note of a chord
  const [selected, setSelected] = useState<NoteRef | null>(null);
  const [tone, setTone] = useState(-1);
  const select = (ref: NoteRef | null) => {
    setSelected(ref);
    setTone(-1);
    if (ref) setChordMeasure(ref.measure);
  };

  const setMeasureChords = (slots: string[]) => {
    const next = {
      ...score,
      measures: score.measures.map((m, i) => (i === chordIndex ? { ...m, chords: trimChords(slots) } : m))
    };
    setScore(next);
    setJianpuText(exportScoreToJianpuText(next));
    // the other staves of a full score carry the same chords
    if (parts.length) setParts(parts.map((p) => ({ ...p, score: copyChords(next, p.score) })));
  };

  const editScore = (next: ScoreIR, ref: NoteRef) => {
    if (next === score) return;
    setScore(next);
    setJianpuText(exportScoreToJianpuText(next));
    setSelected(ref);
  };
  const handleNoteChange = (change: NoteChange) => {
    if (!selected) return;
    editScore(changeNote(score, selected, change, tone), selected);
    if (change.kind === 'removeTone' || change.kind === 'rest') setTone(-1);
  };
  const handleNoteInsert = () => {
    if (!selected) return;
    setTone(-1);
    editScore(insertNoteAfter(score, selected), { ...selected, event: selected.event + 1 });
  };
  const handleNoteDelete = () => {
    if (!selected) return;
    setTone(-1);
    const next = deleteNote(score, selected);
    const count = next.measures[selected.measure].events.length;
    editScore(next, { ...selected, event: Math.min(selected.event, count - 1) });
  };

  const handleSheetClick = (e: React.MouseEvent) => {
    const hit = (e.target as Element).closest('[data-note]');
    if (!hit) return;
    const [part, measure, event] = hit.getAttribute('data-note')!.split(':').map(Number);
    // The chord-tone staff is made from the symbols: pick its measure for the chord boxes
    if (showChordStaff && part === shownScores.length - 1) {
      select(null);
      setChordMeasure(measure);
      return;
    }
    // In the full score, clicking another staff switches to that part
    if (fullView && part !== partIndex) handlePartChange(part);
    select({ measure, event });
  };

  const handleKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    // Text fields and lists keep their own keys
    if (target.closest('input, textarea, select')) return;
    const command = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (command && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) history.redo();
      else history.undo();
      return;
    }
    if (command || e.altKey || !selected || !score.measures[selected.measure]?.events[selected.event]) return;
    const vertical = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (vertical) handleNoteChange({ kind: e.shiftKey ? 'octave' : 'step', delta: vertical });
    else if (e.key === 'ArrowLeft') select(neighbourNote(score, selected, -1));
    else if (e.key === 'ArrowRight') select(neighbourNote(score, selected, 1));
    else if (/^[0-7]$/.test(e.key)) handleNoteChange({ kind: 'degree', degree: Number(e.key) });
    else if (e.key === '.') handleNoteChange({ kind: 'dot' });
    else if (e.key === 'Delete' || e.key === 'Backspace') handleNoteDelete();
    else if (e.key === 'Escape') select(null);
    else return;
    e.preventDefault();
  };
  const keyHandler = useRef(handleKey);
  keyHandler.current = handleKey;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // Mark the selected note on both sheets (saved files are rendered separately, without it)
  useEffect(() => {
    const key = selected ? `${fullView ? partIndex : 0}:${selected.measure}:${selected.event}` : '';
    document.querySelectorAll('.sheet-paper .note-hit').forEach((el) => {
      el.classList.toggle('selected', el.getAttribute('data-note') === key);
    });
  });

  const applyScore = (nextScore: ScoreIR, message: string) => {
    setScore(nextScore);
    setJianpuText(exportScoreToJianpuText(nextScore));
    setStatusMsg(message);
  };

  const handlePartChange = (next: number) => {
    // keep edits made to the part being left
    history.tag('skip');
    select(null);
    const kept = parts.map((p, i) => (i === partIndex ? { ...p, score } : p));
    setParts(kept);
    setPartIndex(next);
    applyScore(kept[next].score, `${t.partLabel}: ${partName(kept[next], next)}`);
  };

  const clefName = (clef: ScoreIR['clef']) =>
    clef === 'bass' ? t.clefBass : clef === 'percussion' ? t.clefPercussion : t.clefTreble;
  const partName = (part: OmrPart, index: number) => `${index + 1} · ${clefName(part.clef)}`;

  const handleSampleChange = (sampleId: string) => {
    const found = SAMPLE_SCORES.find((s) => s.id === sampleId);
    if (!found) return;
    select(null);
    setParts([]);
    setSourcePreviewUrl(null);
    setSourceFileName(null);
    setPdfBuffer(null);
    setPdfTotalPages(0);
    setJianpuText(found.jianpu);
    setScore(parseJianpuText(found.jianpu));
    setStatusMsg(`${t.statusSampleLoaded}: ${found.label}`);
  };

  const handleKeyChange = (tonic: string) => {
    const ki = getKeyInfoByTonic(tonic);
    const updated: ScoreIR = refreshChordVoicings({
      ...score,
      keySignature: { ...score.keySignature, tonic: ki.tonic, fifths: ki.fifths }
    });
    applyScore(updated, `${t.statusKeyChanged}: 1=${ki.tonic}`);
  };

  const handleTimeChange = (value: string) => {
    const [b, bt] = value.split('/').map((n) => parseInt(n, 10));
    if (!b || !bt) return;
    const updated: ScoreIR = {
      ...score,
      timeSignature: { beats: b, beatType: bt }
    };
    applyScore(updated, `${t.statusTimeChanged}: ${b}/${bt}`);
  };

  const handleTempoChange = (val: number) => {
    history.tag('tempo');
    const clamped = Math.max(30, Math.min(240, val || 80));
    const updated: ScoreIR = { ...score, tempo: clamped };
    applyScore(updated, `${t.statusTempoChanged}: ♩ = ${clamped}`);
  };

  const handleClefChange = (clef: 'treble' | 'bass') => {
    const updated: ScoreIR = { ...score, clef };
    setScore(updated);
    setStatusMsg(
      `${t.statusClefChanged}: ${clef === 'treble' ? t.clefTreble : t.clefBass}`
    );
  };

  const handleAppendChordChip = (suffix: string) => {
    const sym = `${chordRoot}${suffix}`;
    setChordProgInput((prev) => {
      const trimmed = prev.trim();
      return trimmed ? `${trimmed} | ${sym}` : sym;
    });
  };

  const handleBuildChordSheet = () => {
    if (!chordProgInput.trim()) return;
    const next = buildChordSheetScore(chordProgInput, score);
    setScore(next);
    setJianpuText(exportScoreToJianpuText(next));
    setStatusMsg(`${t.chordSheetBuilt} (${next.measures.length}m)`);
  };

  const handleOverlayChords = () => {
    if (!chordProgInput.trim()) return;
    const next = applyChordsToExistingScore(chordProgInput, score);
    setScore(next);
    setJianpuText(exportScoreToJianpuText(next));
    setStatusMsg(t.chordOverlayApplied);
  };

  const runCanvasOmr = async (
    canvas: HTMLCanvasElement,
    fileName: string,
    isPdf: boolean,
    pdfTextTokens?: Awaited<ReturnType<typeof renderPdfPage>>['textTokens']
  ) => {
    let targetType: 'staff' | 'jianpu';
    if (mode === 'staff-to-jianpu') {
      targetType = 'staff';
    } else if (mode === 'jianpu-to-staff') {
      targetType = 'jianpu';
    } else {
      setStatusMsg(t.statusDetecting);
      const detected = autoDetectScoreType(canvas);
      targetType = detected.type;
    }

    const baseTitle = fileName.replace(/\.[^.]+$/, '');

    if (targetType === 'staff') {
      setStatusMsg(t.statusStaffOmr);
      const res = recognizeStaffCanvas(canvas, {
        title: baseTitle,
        keyTonic: score.keySignature.tonic,
        beats: score.timeSignature.beats,
        beatType: score.timeSignature.beatType,
        tempo: score.tempo,
        clef: score.clef === 'bass' ? 'bass' : 'treble',
        sourceFormat: isPdf ? 'pdf-staff' : 'image-staff'
      });
      const msg =
        res.detectedSystems === 0
          ? t.omrNoStaff
          : t.omrStaffDone(
              res.detectedSystems,
              res.score.measures.length,
              res.detectedNotes,
              res.recheckedMeasures || 0
            );
      // Chord symbols printed above the staves; the notes stand even if this fails
      let chords = new Map<number, string[]>();
      let note = '';
      if (res.layout && res.detectedSystems) {
        setStatusMsg(t.statusChordOcr);
        try {
          const bar = res.score.timeSignature.beats * (4 / res.score.timeSignature.beatType);
          chords = await readChordSymbols(res.layout, bar, pdfTextTokens);
          const count = [...chords.values()].flat().filter(Boolean).length;
          note = ` ${t.chordsRead(count)}`;
        } catch {
          note = ` ${t.chordsFailed}`;
        }
      }
      const withChords = (score: ScoreIR): ScoreIR => ({
        ...score,
        measures: score.measures.map((m, i) => ({ ...m, chords: chords.get(i) }))
      });
      setParts((res.parts ?? []).map((p) => ({ ...p, score: withChords(p.score) })));
      setPartIndex(0);
      applyScore(withChords(res.score), msg + note);
    } else {
      setStatusMsg(t.statusJianpuOmr);
      setParts([]);
      const res = await recognizeJianpuCanvas(canvas, {
        title: baseTitle,
        sourceFormat: isPdf ? 'pdf-jianpu' : 'image-jianpu',
        pdfTextTokens,
        onProgress: (st, pct) => {
          setStatusMsg(`${st} (${Math.round(pct * 100)}%)`);
        }
      });
      const msg = t.omrJianpuDone(
        res.detectedSystems,
        res.score.measures.length,
        res.detectedNotes,
        res.score.keySignature.tonic,
        `${res.score.timeSignature.beats}/${res.score.timeSignature.beatType}`
      );
      applyScore(res.score, msg);
    }
  };

  const handleFile = async (file: File) => {
    const name = file.name;
    const lower = name.toLowerCase();
    setBusy(true);
    select(null);
    setSourceFileName(name);
    setParts([]);

    try {
      if (lower.endsWith('.musicxml') || lower.endsWith('.xml') || lower.endsWith('.mxl')) {
        setSourcePreviewUrl(null);
        setPdfBuffer(null);
        setPdfTotalPages(0);
        const buf = await file.arrayBuffer();
        const parsed = await parseMusicXmlFile(name, buf);
        applyScore(
          parsed,
          `${t.statusMusicXmlDone}: "${parsed.title}" (${parsed.measures.length}m · 1=${parsed.keySignature.tonic} · ${parsed.timeSignature.beats}/${parsed.timeSignature.beatType})`
        );
      } else if (lower.endsWith('.txt') || lower.endsWith('.jianpu')) {
        setSourcePreviewUrl(null);
        setPdfBuffer(null);
        setPdfTotalPages(0);
        const txt = await file.text();
        const parsed = parseJianpuText(txt);
        setJianpuText(txt);
        setScore(parsed);
        setStatusMsg(`${t.statusJianpuTxtDone}: "${parsed.title}" (${parsed.measures.length}m)`);
      } else if (lower.endsWith('.pdf')) {
        setStatusMsg(t.statusPdfRender);
        const buf = await file.arrayBuffer();
        setPdfBuffer(buf);
        const rendered = await renderPdfPage(buf, 1, 2.0);
        setPdfPage(rendered.pageNumber);
        setPdfTotalPages(rendered.totalPages);
        setSourcePreviewUrl(rendered.dataUrl);
        await runCanvasOmr(rendered.canvas, name, true, rendered.textTokens);
      } else if (
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)
      ) {
        setPdfBuffer(null);
        setPdfTotalPages(0);
        setStatusMsg(t.statusImageLoad);
        const { canvas, dataUrl } = await loadImageToCanvas(file);
        setSourcePreviewUrl(dataUrl);
        await runCanvasOmr(canvas, name, false);
      } else {
        setStatusMsg(t.statusUnsupported);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg(`${t.statusErrorPrefix}: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePdfPageSwitch = async (nextPage: number) => {
    if (!pdfBuffer || !sourceFileName || nextPage < 1 || nextPage > pdfTotalPages) return;
    setBusy(true);
    select(null);
    try {
      setStatusMsg(`${t.statusPdfRender} (${nextPage}/${pdfTotalPages})`);
      const rendered = await renderPdfPage(pdfBuffer, nextPage, 2.0);
      setPdfPage(rendered.pageNumber);
      setSourcePreviewUrl(rendered.dataUrl);
      await runCanvasOmr(
        rendered.canvas,
        `${sourceFileName} (p.${nextPage})`,
        true,
        rendered.textTokens
      );
    } catch (err) {
      setStatusMsg(`${t.statusErrorPrefix}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const togglePlayback = () => {
    if (isPlaying) {
      audioPlayer.stop();
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
      audioPlayer.play(score, () => setIsPlaying(false));
    }
  };

  const downloadTextOrBinary = async (
    defaultName: string,
    ext: string,
    filterName: string,
    content: string | Uint8Array,
    mime: string
  ) => {
    if (window.scoreBridge) {
      const res = await window.scoreBridge.saveFile({
        defaultPath: defaultName,
        filters: [{ name: filterName, extensions: [ext] }],
        content,
        encoding: content instanceof Uint8Array ? 'binary' : 'utf8'
      });
      if (!res.canceled && res.filePath) {
        setStatusMsg(`${t.statusSaved}: ${res.filePath}`);
      }
      return;
    }

    const blob =
      content instanceof Uint8Array
        ? new Blob([new Uint8Array(content)], { type: mime })
        : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`${t.statusDownloaded}: ${defaultName}`);
  };

  const exportSvg = (which: 'jianpu' | 'staff'): string => {
    if (which === 'jianpu') return renderJianpuSvg(shownScores, EXPORT_WIDTH, noteNameStyle, view);
    // VexFlow measures text, so the container has to be in the document
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-10000px;top:0';
    document.body.appendChild(holder);
    try {
      return renderStaffToElement(holder, shownScores, EXPORT_WIDTH, noteNameStyle, view);
    } finally {
      holder.remove();
    }
  };

  const handleExportPdf = async (which: 'jianpu' | 'staff') => {
    const svg = exportSvg(which);
    const suffix = which === 'jianpu' ? 'jianpu' : 'staff';
    const fileName = `${score.title || 'score'}_${suffix}.pdf`;

    if (window.scoreBridge) {
      const res = await window.scoreBridge.exportPdf({
        defaultPath: fileName,
        svgMarkup: svg,
        title: `${score.title} (${suffix})`
      });
      if (!res.canceled && res.filePath) {
        setStatusMsg(`${t.statusPdfExported}: ${res.filePath}`);
      }
      return;
    }

    const w = window.open('', '_blank');
    if (w) {
      w.document.write(
        `<!doctype html><html><head><style>svg{width:100%;height:auto}</style></head><body style="margin:0;background:#fff">${svg}</body></html>`
      );
      w.document.close();
      w.print();
    }
  };

  const handleExportPng = async (which: 'jianpu' | 'staff') => {
    const svg = exportSvg(which);
    const suffix = which === 'jianpu' ? 'jianpu' : 'staff';
    const fileName = `${score.title || 'score'}_${suffix}.png`;

    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      // at least 1680px wide, also when the sheet was laid out for a phone
      const scale = Math.max(2, 1680 / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);

      const pngBlob = await new Promise<Blob | null>((res) =>
        canvas.toBlob((b) => res(b), 'image/png')
      );
      if (!pngBlob) return;
      const bytes = new Uint8Array(await pngBlob.arrayBuffer());
      await downloadTextOrBinary(fileName, 'png', 'PNG Image', bytes, 'image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handleExportMusicXml = async () => {
    const xml = exportScoreToMusicXml(score);
    await downloadTextOrBinary(
      `${score.title || 'score'}.musicxml`,
      'musicxml',
      'MusicXML Score',
      xml,
      'application/vnd.recordare.musicxml+xml'
    );
  };

  const handleExportJianpuTxt = async () => {
    await downloadTextOrBinary(
      `${score.title || 'score'}_jianpu.txt`,
      'txt',
      'Jianpu Text',
      jianpuText,
      'text/plain;charset=utf-8'
    );
  };

  return (
    <div className="app-shell"
      style={{ '--ui-scale': uiScale } as React.CSSProperties}>
      {/* Top Toolbar */}
      <header className={`topbar ${window.scoreBridge ? 'topbar-desktop' : ''}`}>
        <div className="topbar-left">
          <div className="brand">
            <Music size={18} color="#38bdf8" />
            <span>ScoreBridge</span>
          </div>
          <span className="badge-offline">{t.offlineBadge}</span>
        </div>

        <div className="topbar-center">
          <div className="mode-group">
            <button
              className={`mode-btn ${mode === 'auto' ? 'active' : ''}`}
              onClick={() => setMode('auto')}
            >
              {t.modeAuto}
            </button>
            <button
              className={`mode-btn ${mode === 'staff-to-jianpu' ? 'active' : ''}`}
              onClick={() => setMode('staff-to-jianpu')}
            >
              {t.modeStaffToJianpu}
            </button>
            <button
              className={`mode-btn ${mode === 'jianpu-to-staff' ? 'active' : ''}`}
              onClick={() => setMode('jianpu-to-staff')}
            >
              {t.modeJianpuToStaff}
            </button>
          </div>

          <select
            className="select-input"
            onChange={(e) => handleSampleChange(e.target.value)}
            defaultValue={SAMPLE_SCORES[0].id}
            title={t.sampleTitle}
          >
            {SAMPLE_SCORES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="topbar-right">
          <label className="ui-scale" title={t.textSize}>
            <ALargeSmall size={16} color="#94a3b8" />
            <select
              className="select-input"
              aria-label={t.textSize}
              value={uiScale}
              onChange={(e) => changeUiScale(Number(e.target.value))}
            >
              {UI_SCALES.map((v) => (
                <option key={v} value={v}>
                  {Math.round(v * 100)}%
                </option>
              ))}
            </select>
          </label>

          {/* Language Switcher: Korean / Simplified Chinese / English */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }} title={t.languageLabel}>
            <Globe size={14} color="#94a3b8" />
            <select
              className="select-input"
              value={lang}
              onChange={(e) => handleLangChange(e.target.value as AppLang)}
            >
              <option value="ko">한국어</option>
              <option value="zh-CN">简体中文</option>
              <option value="en">English</option>
            </select>
          </div>

          <button
            className={`btn btn-play ${isPlaying ? 'playing' : ''}`}
            onClick={togglePlayback}
          >
            {isPlaying ? <Square size={14} /> : <Play size={14} />}
            {isPlaying ? t.stop : t.play}
          </button>

          <button className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} />
            {t.openFile}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.musicxml,.xml,.mxl,.png,.jpg,.jpeg,.webp,.bmp,.txt,.jianpu"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      {/* Main Content */}
      <div className="workspace">
        {/* Left Sidebar */}
        <aside className="sidebar">
          <div
            className={`dropzone ${isDragging ? 'dragging' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
          >
            <Upload size={22} color="#38bdf8" />
            <div className="dropzone-title">{t.dropTitle}</div>
            <div className="dropzone-sub">
              {t.dropSubLine1}
              <br />
              {t.dropSubLine2}
            </div>
          </div>

          {sourcePreviewUrl && (
            <div className="card">
              <div className="card-title">
                <span>{t.originalPreview}</span>
                {pdfTotalPages > 1 && (
                  <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <button
                      className="btn btn-xs"
                      disabled={busy || pdfPage <= 1}
                      onClick={() => handlePdfPageSwitch(pdfPage - 1)}
                    >
                      ◀
                    </button>
                    <span>
                      {pdfPage}/{pdfTotalPages}
                    </span>
                    <button
                      className="btn btn-xs"
                      disabled={busy || pdfPage >= pdfTotalPages}
                      onClick={() => handlePdfPageSwitch(pdfPage + 1)}
                    >
                      ▶
                    </button>
                  </span>
                )}
              </div>
              <img src={sourcePreviewUrl} alt={t.originalPreview} className="source-preview-img" />
              <div className="editor-help" style={{ wordBreak: 'break-all' }}>
                {sourceFileName}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-title">{t.scoreSettings}</div>
            <div className="control-grid">
              {parts.length > 1 && (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>{t.partLabel}</label>
                  <select
                    className="select-input"
                    value={partIndex}
                    onChange={(e) => handlePartChange(Number(e.target.value))}
                  >
                    {parts.map((part, i) => (
                      <option key={part.staff} value={i}>
                        {partName(part, i)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="field">
                <label>{t.keyLabel}</label>
                <select
                  className="select-input"
                  value={score.keySignature.tonic}
                  onChange={(e) => handleKeyChange(e.target.value)}
                >
                  {KEY_LIST.map((k) => (
                    <option key={k.tonic} value={k.tonic}>
                      1={k.tonic} ({k.fifths === 0 ? t.keyNoAcc : k.fifths > 0 ? `# ${k.fifths}` : `♭ ${-k.fifths}`})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t.timeLabel}</label>
                <select
                  className="select-input"
                  value={`${score.timeSignature.beats}/${score.timeSignature.beatType}`}
                  onChange={(e) => handleTimeChange(e.target.value)}
                >
                  {['4/4', '3/4', '2/4', '2/2', '6/8', '3/8', '9/8', '12/8', '5/4', '6/4', '7/4', '3/2', '4/2', '4/8', '5/8', '7/8'].map(
                    (sig) => (
                      <option key={sig} value={sig}>
                        {sig}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="field">
                <label>{t.tempoLabel}</label>
                <input
                  type="number"
                  className="num-input"
                  min={30}
                  max={240}
                  value={score.tempo}
                  onChange={(e) => handleTempoChange(parseInt(e.target.value, 10))}
                />
              </div>
              <div className="field">
                <label>{t.clefLabel}</label>
                <select
                  className="select-input"
                  value={score.clef}
                  onChange={(e) => handleClefChange(e.target.value as 'treble' | 'bass')}
                >
                  <option value="treble">{t.clefTreble}</option>
                  <option value="bass">{t.clefBass}</option>
                  {score.clef === 'percussion' && <option value="percussion">{t.clefPercussion}</option>}
                </select>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <span>{t.chordCardTitle}</span>
              <button
                className="btn btn-xs"
                onClick={() => setChordProgInput('')}
              >
                {t.chordClear}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <select
                className="select-input"
                value={chordRoot}
                onChange={(e) => setChordRoot(e.target.value)}
                style={{ width: 64 }}
              >
                {CHORD_ROOTS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <div className="chord-chip-grid" style={{ flex: 1 }}>
                {CHORD_QUALITIES.map((q) => (
                  <button
                    key={q.id}
                    className="chord-chip"
                    onClick={() => handleAppendChordChip(q.suffix)}
                    title={`${chordRoot}${q.suffix}`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              className="chord-input"
              value={chordProgInput}
              onChange={(e) => setChordProgInput(e.target.value)}
              placeholder={t.chordPlaceholder}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-primary btn-xs"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={handleBuildChordSheet}
              >
                {t.chordBuildSheet}
              </button>
              <button
                className="btn btn-xs"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={handleOverlayChords}
              >
                {t.chordOverlay}
              </button>
            </div>
          </div>

          <div className="card" style={{ flex: 1 }}>
            <div className="card-title">
              <span>{t.liveEditorTitle}</span>
              <button className="btn btn-xs" onClick={handleExportJianpuTxt}>
                <FileText size={12} /> {t.saveTxt}
              </button>
            </div>
            <textarea
              className="editor-textarea"
              value={jianpuText}
              onChange={(e) => handleJianpuEditorChange(e.target.value)}
              spellCheck={false}
            />
            <div className="editor-help">
              <strong>{t.syntaxLabel}</strong> {t.syntaxHelp}
            </div>
          </div>
        </aside>

        {/* Right Dual Score View */}
        <main className="score-area">
          <div className="status-bar">
            <div className={busy ? 'progress-pill' : ''}>
              {busy ? '⏳ ' : ''}
              {statusMsg}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {recheckedCount > 0 && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(245, 158, 11, 0.18)',
                    color: '#fcd34d',
                    border: '1px solid rgba(245, 158, 11, 0.4)'
                  }}
                >
                  {t.recheckMeasureInfo(recheckedCount)}
                </span>
              )}
              <button className="btn btn-xs" onClick={handleExportMusicXml}>
                <FileCode2 size={12} /> {t.exportMusicXml}
              </button>
            </div>
          </div>

          <div className="view-bar">
            <label className="view-item">
              {t.zoomLabel}
              <input
                type="range"
                min={50}
                max={200}
                step={10}
                value={Math.round(view.zoom * 100)}
                onChange={(e) => changeView({ zoom: Number(e.target.value) / 100 })}
              />
              <span className="view-value">{Math.round(view.zoom * 100)}%</span>
            </label>
            <label className="view-item">
              {t.perSystemLabel}
              <select
                className="select-input"
                value={view.measuresPerSystem}
                onChange={(e) => changeView({ measuresPerSystem: Number(e.target.value) })}
              >
                <option value={0}>{t.perSystemAuto}</option>
                {Array.from({ length: MAX_MEASURES_PER_SYSTEM }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="view-item" title={parts.length > 1 ? undefined : t.showAllHint}>
              <input
                type="checkbox"
                checked={showAllParts && parts.length > 1}
                disabled={parts.length < 2}
                onChange={(e) => setShowAllParts(e.target.checked)}
              />
              {t.showAllParts}
            </label>
          </div>

          <NoteBar
            t={t}
            score={score}
            selected={selected}
            tone={tone}
            onTone={setTone}
            onChange={handleNoteChange}
            onInsert={handleNoteInsert}
            onDelete={handleNoteDelete}
            onClose={() => select(null)}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={history.undo}
            onRedo={history.redo}
          />

          {score.measures.length > 0 && (
            <ChordBar
              key={chordIndex}
              t={t}
              number={score.measures[chordIndex].number}
              chords={score.measures[chordIndex].chords ?? []}
              onStep={(delta) =>
                setChordMeasure(Math.max(0, Math.min(score.measures.length - 1, chordIndex + delta)))
              }
              onChange={setMeasureChords}
              chordStaff={showChordStaff}
              onToggleStaff={() => setShowChordStaff(!showChordStaff)}
            />
          )}

          <div className="score-split" onClick={handleSheetClick}>
            {/* Jianpu Pane */}
            <section className="sheet-pane">
              <div className="sheet-header">
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ArrowLeftRight size={14} color="#38bdf8" />
                  {t.jianpuPaneTitle}
                </span>
                <div className="sheet-actions">
                  <button className="btn btn-xs" onClick={() => handleExportPdf('jianpu')}>
                    <Download size={12} /> PDF
                  </button>
                  <button className="btn btn-xs" onClick={() => handleExportPng('jianpu')}>
                    <FileImage size={12} /> PNG
                  </button>
                  <button
                    className="btn btn-xs"
                    onClick={() =>
                      downloadTextOrBinary(
                        `${score.title || 'score'}_jianpu.svg`,
                        'svg',
                        'SVG Vector',
                        exportSvg('jianpu'),
                        'image/svg+xml'
                      )
                    }
                  >
                    SVG
                  </button>
                </div>
              </div>
              <div className="sheet-scroll">
                <div
                  className="sheet-paper"
                  dangerouslySetInnerHTML={{ __html: jianpuSvg }}
                />
              </div>
            </section>

            {/* Standard Staff Pane */}
            <section className="sheet-pane">
              <div className="sheet-header">
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Music size={14} color="#38bdf8" />
                  {t.staffPaneTitle}
                </span>
                <div className="sheet-actions">
                  <button className="btn btn-xs" onClick={() => handleExportPdf('staff')}>
                    <Download size={12} /> PDF
                  </button>
                  <button className="btn btn-xs" onClick={() => handleExportPng('staff')}>
                    <FileImage size={12} /> PNG
                  </button>
                  <button
                    className="btn btn-xs"
                    onClick={() =>
                      downloadTextOrBinary(
                        `${score.title || 'score'}_staff.svg`,
                        'svg',
                        'SVG Vector',
                        exportSvg('staff'),
                        'image/svg+xml'
                      )
                    }
                  >
                    SVG
                  </button>
                </div>
              </div>
              <div className="sheet-scroll" ref={staffScrollRef}>
                <div className="sheet-paper">
                  <div ref={staffContainerRef} />
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
