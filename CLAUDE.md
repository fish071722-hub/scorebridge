# CLAUDE.md — ScoreBridge Project Instructions

Read `HANDOFF.md` first for the complete architecture, current status, and prioritized next tasks.

## Non-Negotiable Rules
1. **Zero Tokens**: Never introduce any cloud LLM, Vision API, or paid external service. An internet connection is allowed for free, token-less downloads (e.g. Tesseract language data). OMR, PDF parsing, MusicXML conversion, chord voicing, rendering, and audio playback run locally.
2. **Preserve Exact Pitch Spelling**: Never derive note letters or Jianpu scale degrees from raw MIDI semitones alone. Keep letter-based interval spelling in `src/core/types.ts` (`westernToJianpu`) and `src/core/chords.ts` (`parseChordSymbol`) so `Dm` always spells `D-F-A` (`레·파·라`), `Cmaj7` spells `C-E-G-B` (`도·미·솔·시`), etc.
3. **Measure OMR Before & After**: When improving `src/core/omr/staffOmr.ts` or `src/core/omr/jianpuOmr.ts`, build/run an automated accuracy benchmark (pitch %, duration %, measure beat accuracy %) on rendered test sheets so changes are verified quantitatively and never regress.
4. **Keep Web + Mac + Windows Parity**: Everything in `src/` must run cleanly in both standard browsers (`npm run dev`) and Electron (`npm start`, `npm run dist:all`), and keep all 3 UI languages (`ko`, `zh-CN`, `en`) in `src/i18n/translations.ts` in sync.

## Key Commands
- Typecheck: `npx tsc --noEmit`
- Build: `npm run build`
- Web Dev: `npm run dev`
- Desktop Run: `npm start`
- Package Mac + Win: `npm run dist:all`
