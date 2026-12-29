# AGENTS.md — ScoreBridge Instructions for Codex & AI Agents

Start by reading `HANDOFF.md` for the full file map, completed features, and next priorities.

## Core Constraints
- **Zero API Tokens**: Do not add LLM / Vision / paid API calls. Free, token-less downloads over the internet are allowed. All OMR, PDF rendering (`pdfjs-dist`), OCR (`tesseract.js`), rendering (`vexflow` + SVG), and audio (Web Audio API) run locally.
- **No Enharmonic Confusion**: Keep letter-based chord and scale-degree spelling in `src/core/types.ts` and `src/core/chords.ts` (e.g. `Dm` = `D–F–A` / `레·파·라`, `Cmaj7` = `C–E–G–B` / `도·미·솔·시`).
- **Verify Every Change**: Always run `npx tsc --noEmit && npm run build` after edits. For OMR work (`src/core/omr/staffOmr.ts`), create and run a repeatable accuracy test script against rendered scores before and after edits.
- **Multilingual Sync**: Keep `ko`, `zh-CN`, and `en` keys in `src/i18n/translations.ts` synchronized.

## Commands
- `npx tsc --noEmit` — TypeScript check
- `npm run dev` — Run Web App locally
- `npm run build` — Build renderer (`dist/`) and Electron (`dist-electron/`)
- `npm start` — Launch Electron desktop app
- `npm run dist:all` — Build macOS (`.dmg`) & Windows (`.exe`) installers into `release/`
