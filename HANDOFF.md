# ScoreBridge — Handoff & Continuation Guide (Claude Code / OpenAI Codex)

## 1. Project Goal & Hard Constraints
- **App Name**: `ScoreBridge` — Bidirectional **Standard Staff Notation (오선보) ↔ Numbered Musical Notation (숫자보 / 간보 / Jianpu)** desktop & web app.
- **Platforms**: **macOS** (`.app` / `.dmg` arm64 & x64), **Windows** (`.exe` NSIS installer & portable x64), and **Web App** (Vite SPA).
- **Hard Constraint — ZERO TOKENS**:
  - **NEVER** call external LLM / Vision APIs (no Gemini/OpenAI/Claude API tokens) or paid services.
  - Internet access is allowed for free, token-less downloads (e.g. Tesseract.js fetches its OCR data on first use).
  - PDF rendering, MusicXML parsing/export, OMR, chord voicing, SVG rendering, and audio playback run locally.

---

## 2. Architecture & File Map

```
/Volumes/DATA/Antigravity/Nuber Score convertor
├── CLAUDE.md                  # Auto-loaded instructions for Claude Code
├── AGENTS.md                  # Auto-loaded instructions for OpenAI Codex
├── HANDOFF.md                 # This file: full context, status & next tasks
├── README.md                  # User-facing overview & build commands
├── package.json               # Scripts & electron-builder config (Mac + Win)
├── index.html                 # Vite entry
├── vite.config.ts             # Vite build config (base: './')
├── tsconfig.json              # Renderer TypeScript config
├── tsconfig.electron.json     # Electron Main/Preload TypeScript config
├── electron/
│   ├── main.ts                # Electron BrowserWindow, native dialogs, printToPDF
│   └── preload.ts             # contextBridge -> window.scoreBridge
└── src/
    ├── main.tsx               # React root
    ├── App.tsx                # Main UI (dropzone, chord builder, live editor, dual SVG view)
    ├── styles.css             # Studio dark chrome + white sheet paper CSS
    ├── types/electron.d.ts    # Window.scoreBridge + vite/client types
    ├── i18n/
    │   └── translations.ts    # KO (`ko`), Simplified Chinese (`zh-CN`), English (`en`)
    ├── core/
    │   ├── types.ts           # Unified ScoreIR, spelling-preserving westernToJianpu & jianpuToWestern
    │   ├── chords.ts          # 12 chord qualities spelled by interval letters (Dm=레·파·라, Cmaj7=도·미·솔·시)
    │   ├── musicxml.ts        # Local .musicxml/.xml/.mxl (JSZip) parser & MusicXML 4.0 exporter
    │   ├── jianpuText.ts      # Jianpu Text DSL parser/serializer (supports C: chords, [1,3,5] stacks, L: lyrics)
    │   ├── audioPlayer.ts     # Local Web Audio API polyphonic synth
    │   └── omr/
    │       ├── pdfLoader.ts   # Local pdfjs-dist renderer & embedded PDF text extractor
    │       ├── imageUtils.ts  # Otsu binarization, 5-line staff detection, connected components
    │       ├── staffOmr.ts    # Local Western 5-line Staff OMR (PRIMARY IMPROVEMENT TARGET)
    │       └── jianpuOmr.ts   # Local Jianpu OMR (PDF text + Tesseract.js + dot/underline geometry)
    └── renderers/
        ├── jianpuSvg.ts       # Vector SVG Jianpu renderer (digits, dots, underlines, chords, lyrics)
        └── staffSvg.ts        # Vector SVG Western Staff renderer via VexFlow v4 (multi-note chords supported)
```

---

## 3. What Is Completed & Verified
1. **Spelling-Preserving Pitch & Chord Engine** ([src/core/types.ts](src/core/types.ts), [src/core/chords.ts](src/core/chords.ts)):
   - `westernToJianpu()` maps by **letter name** relative to key tonic (no enharmonic semitone confusion).
   - Supports `#`, `b`, `n`, `##`, `bb` across types, Jianpu text DSL, Jianpu SVG, VexFlow Staff SVG, and MusicXML export.
   - All 12 requested chord qualities (`Major`, `m`, `maj7`, `m7`, `7`, `sus4`, `dim`, `aug`, `m7b5`, `dim7`, `add9`, `b5`) are spelled strictly by interval letter distance (`Dm` = `D–F–A` / `레·파·라`, `Cmaj7` = `C–E–G–B` / `도·미·솔·시`, `Bdim7` = `B–D–F–A♭`).
   - `buildChordSheetScore()` defaults to `1=C` so chord sheets read cleanly as fixed solfege/degrees (`Dm` → `2 4 6`), and displays spelled tone names (`레·파·라` in Korean mode, `D·F·A` in EN/ZH mode) beside each chord symbol on **both** Jianpu and Staff SVGs.
   - Changing key signature calls `refreshChordVoicings()` so chords stay consistent with the new key.
2. **Multilingual UI (`ko` / `zh-CN` / `en`)** ([src/i18n/translations.ts](src/i18n/translations.ts)):
   - Persisted in `localStorage` (`scorebridge_lang`).
3. **Desktop + Web Build Pipeline**:
   - `npx tsc --noEmit` & `npm run build` pass with 0 errors.
   - Local Electron binary restored (`node_modules/electron/dist` + `path.txt`), so `npm start` works directly.
   - `npm run dist:mac` and `npm run dist:win` both succeed on macOS (`release/` folder).

---

## 4. Priority Next Tasks for Claude / Codex

### Staff OMR (rewritten 2026-12-30) — `npm run bench:omr`
Benchmark = 8 synthetic suites × 4 conditions (clean / lowres / scan / photo) rendered with VexFlow.
Before: pitch 6.7% · duration 3.0% · measure beats 19.3% (gray staff lines were lost in binarization).
After: pitch 95.0% · duration 94.1% · measure beats 86.9% · exact measures 84.2%.
Only printed, VexFlow-engraved pages are measured; real publisher PDFs and phone photos are NOT yet verified.
Debug one sheet: `BENCH_DUMP="<suite>-<condition>:/abs/out.png" npm run bench:omr`.

Full scores (added 2026-12-30): staves joined at the left are one system; treble / bass clefs are
detected, percussion staves skipped, each remaining staff is a selectable part.
Real-page check: `node bench/four-steps.cjs` (samples/four-steps.webp, melody/piano/bass 48/48 measures).
Chord symbols printed above the staff are not read.

View options (2026-12-30): size (50–200%), measures per system (auto / 1–8) and "show all staves"
apply to both renderers (`renderers/viewOptions.ts`). Full-score view comes from staff OMR parts only;
percussion is shown as X in Jianpu. MusicXML export and playback still use the selected part.
Note correction: click a note on either sheet (`core/noteEdit.ts`, `components/NoteBar.tsx`);
undo/redo is `hooks/useHistory.ts`. Pitches move by scale degree, never by semitone.
Sheets on screen are laid out to the pane width; saved files are re-rendered at 840.

Chords: `Measure.chords` holds up to four symbols, one per quarter of the bar; text format
`C: C _ G/B _ | Am |`. The chord-tone staff is derived on the fly (`buildChordToneScore`).
MusicXML export/import carries them as <harmony> elements.
Printed chords are read by `core/omr/chordOcr.ts` (PDF text, else Tesseract per word).
Measure with `node bench/four-steps.cjs` (16/16) and
`BENCH_CHORDS=1 npx electron bench/run.cjs` (165/176 on 2026-12-30; '#' can be lost in small print).
The PDF-text path is untested.

Web deployment: https://fish071722-hub.github.io/scorebridge/ (repo fish071722-hub/scorebridge).
Every push to `main` redeploys through `.github/workflows/deploy-pages.yml`.

Remaining gaps:
- Time signature is read from the first system (`timeSignature.ts`, templates via `npm run omr:templates`):
  98–100% on Bravura / Leland / Gonville, but only 19–48% on plain text-font digits (Times / Georgia);
  unreadable ones fall back to the dropdown. Time changes mid-piece are not supported.
- Dense 16th-note passages (measure beats ≈53%), especially on noisy scans.
- Double sharp / double flat, triplets, ties, bass clef auto-detection, mid-line key changes.

### Priority 2: Polish Chord & Export Features
- Export chord symbols (`<harmony>`) and multi-note `<chord/>` elements in `src/core/musicxml.ts`.
- Add optional one-click client-side PDF export (`jspdf` / `svg2pdf.js`) for the Web App so users don't have to go through browser Print dialog.
- Repackage macOS & Windows installers (`npm run dist:all`) after OMR improvements are verified.

---

## 5. Useful Commands

```bash
# Typecheck
npx tsc --noEmit

# Web dev server (HMR at http://localhost:5173)
npm run dev

# Build web (dist/) + Electron (dist-electron/)
npm run build

# Run Electron desktop app locally
npm start

# Package macOS (.dmg arm64 + x64)
npm run dist:mac

# Package Windows (.exe NSIS + portable x64)
npm run dist:win

# Package both macOS & Windows
npm run dist:all
```
