import { useState } from 'react';
import { CHORD_QUALITIES, CHORD_ROOTS, CHORD_SLOTS, parseChordSymbol } from '../core/chords';
import { Translations } from '../i18n/translations';

interface Props {
  t: Translations;
  /** Number printed on the measure being edited */
  number: number;
  chords: string[];
  onStep: (delta: 1 | -1) => void;
  /** The four slots of the measure after a change */
  onChange: (slots: string[]) => void;
  chordStaff: boolean;
  onToggleStaff: () => void;
}

/** Four chord slots for one measure: type a symbol, or pick a root and kind. */
export function ChordBar({ t, number, chords, onStep, onChange, chordStaff, onToggleStaff }: Props) {
  const slots = Array.from({ length: CHORD_SLOTS }, (_, i) => chords[i] || '');
  const [active, setActive] = useState(0);
  // Text being typed; null shows the stored chord
  const [drafts, setDrafts] = useState<(string | null)[]>(() => slots.map(() => null));
  const [root, setRoot] = useState<string>('C');
  const [suffix, setSuffix] = useState<string>('');

  const setDraft = (slot: number, value: string | null) =>
    setDrafts((prev) => prev.map((d, i) => (i === slot ? value : d)));

  const put = (slot: number, value: string) => {
    setDraft(slot, null);
    if (value !== slots[slot]) onChange(slots.map((c, i) => (i === slot ? value : c)));
  };

  /** An unrecognised symbol stays in the box, marked, and is not stored. */
  const commit = (slot: number) => {
    const text = drafts[slot];
    if (text === null) return;
    if (!text.trim()) return put(slot, '');
    const parsed = parseChordSymbol(text);
    if (parsed) put(slot, parsed.display);
  };

  const invalid = drafts.find((d) => d !== null && d.trim() && !parseChordSymbol(d));

  return (
    <div className="chord-bar">
      <strong>{t.chordBarLabel}</strong>
      <div className="note-group">
        <button className="btn btn-xs" onClick={() => onStep(-1)} aria-label={t.chordPrev} title={t.chordPrev}>
          ◀
        </button>
        <span className="chord-measure">{t.editMeasure(number)}</span>
        <button className="btn btn-xs" onClick={() => onStep(1)} aria-label={t.chordNext} title={t.chordNext}>
          ▶
        </button>
      </div>

      <div className="chord-slots">
        {slots.map((chord, i) => {
          const text = drafts[i] ?? chord;
          const bad = drafts[i] !== null && !!text.trim() && !parseChordSymbol(text);
          return (
            <input
              key={i}
              className={`chord-slot ${i === active ? 'active' : ''} ${bad ? 'invalid' : ''}`}
              aria-label={t.chordSlot(i + 1)}
              placeholder={String(i + 1)}
              value={text}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onFocus={(e) => {
                setActive(i);
                e.target.select(); // typing replaces what is there
              }}
              onMouseUp={(e) => e.preventDefault()}
              onChange={(e) => setDraft(i, e.target.value)}
              onBlur={() => commit(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit(i);
                if (e.key === 'Escape') setDraft(i, null);
              }}
            />
          );
        })}
      </div>

      <div className="note-group">
        <select className="select-input" value={root} onChange={(e) => setRoot(e.target.value)}>
          {CHORD_ROOTS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select className="select-input" value={suffix} onChange={(e) => setSuffix(e.target.value)}>
          {CHORD_QUALITIES.map((q) => (
            <option key={q.id} value={q.suffix}>
              {q.label}
            </option>
          ))}
        </select>
        <button
          className="btn btn-xs btn-primary"
          onClick={() => {
            put(active, `${root}${suffix}`);
            setActive((active + 1) % CHORD_SLOTS);
          }}
        >
          {t.chordPut(active + 1)}
        </button>
        <button
          className="btn btn-xs"
          onClick={() => {
            setDrafts(slots.map(() => null));
            if (chords.length) onChange([]);
          }}
        >
          {t.chordClearMeasure}
        </button>
      </div>

      <button className={`btn btn-xs ${chordStaff ? 'btn-primary' : ''}`} aria-pressed={chordStaff} onClick={onToggleStaff}>
        {chordStaff ? t.chordStaffHide : t.chordStaffShow}
      </button>

      {invalid && <span className="chord-error">{t.chordUnknown(invalid)}</span>}
    </div>
  );
}
