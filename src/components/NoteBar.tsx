import { Redo2, Undo2 } from 'lucide-react';
import { measureBeats, NoteChange, NoteRef } from '../core/noteEdit';
import { Accidental, NoteDuration, ScoreIR } from '../core/types';
import { Translations } from '../i18n/translations';

const DURATIONS: NoteDuration[] = ['whole', 'half', 'quarter', 'eighth', 'sixteenth', 'thirty-second'];
const DURATION_LABELS = ['1', '1/2', '1/4', '1/8', '1/16', '1/32'];

interface Props {
  t: Translations;
  score: ScoreIR;
  selected: NoteRef | null;
  tone: number;
  onTone: (tone: number) => void;
  onChange: (change: NoteChange) => void;
  onInsert: () => void;
  onDelete: () => void;
  onClose: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

/** Undo / redo, and the controls for correcting the selected note. */
export function NoteBar(props: Props) {
  const { t, score, selected, tone, onChange } = props;
  const event = selected ? score.measures[selected.measure]?.events[selected.event] : undefined;
  const beats = selected && event ? measureBeats(score, selected.measure) : null;
  const tones = event?.chordTones ?? [];
  const accidental = event ? ((tone >= 0 ? tones[tone]?.accidental : event.accidental) ?? '') : '';

  const button = (label: string, title: string, onClick: () => void, active = false) => (
    <button className={`btn btn-xs ${active ? 'btn-primary' : ''}`} title={title} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div className={`note-bar ${event ? 'has-selection' : ''}`}>
      <div className="note-group">
        <button className="btn btn-xs" disabled={!props.canUndo} onClick={props.onUndo} title="⌘/Ctrl+Z">
          <Undo2 size={12} /> {t.undo}
        </button>
        <button className="btn btn-xs" disabled={!props.canRedo} onClick={props.onRedo} title="⌘/Ctrl+Shift+Z">
          <Redo2 size={12} /> {t.redo}
        </button>
      </div>

      {!event || !selected || !beats ? (
        <span className="note-hint">{t.editHint}</span>
      ) : (
        <>
          <strong>{t.editMeasure(score.measures[selected.measure].number)}</strong>
          {tones.length > 1 && (
            <select className="select-input" value={tone} onChange={(e) => props.onTone(Number(e.target.value))}>
              <option value={-1}>{t.editWholeChord}</option>
              {tones.map((c, i) => (
                <option key={i} value={i}>
                  {t.editChordTone(i + 1, c.degree)}
                </option>
              ))}
            </select>
          )}
          <div className="note-group">
            {button('▲', `${t.editPitchUp} (↑)`, () => onChange({ kind: 'step', delta: 1 }))}
            {button('▼', `${t.editPitchDown} (↓)`, () => onChange({ kind: 'step', delta: -1 }))}
            {button(`${t.editOctave} +`, 'Shift+↑', () => onChange({ kind: 'octave', delta: 1 }))}
            {button(`${t.editOctave} −`, 'Shift+↓', () => onChange({ kind: 'octave', delta: -1 }))}
          </div>
          <div className="note-group">
            {(
              [
                ['', '—'],
                ['#', '♯'],
                ['b', '♭'],
                ['n', '♮']
              ] as const
            ).map(([value, label]) => (
              <span key={label}>
                {button(
                  label,
                  t.editAccidental,
                  () => onChange({ kind: 'accidental', value: (value || null) as Accidental }),
                  accidental === value
                )}
              </span>
            ))}
          </div>
          <div className="note-group">
            <select
              className="select-input"
              title={t.editDuration}
              value={event.duration}
              onChange={(e) => onChange({ kind: 'duration', value: e.target.value as NoteDuration })}
            >
              {DURATIONS.map((d, i) => (
                <option key={d} value={d}>
                  {DURATION_LABELS[i]}
                </option>
              ))}
            </select>
            {button(t.editDot, t.editDot, () => onChange({ kind: 'dot' }), event.dotted)}
            {button(t.editRest, `${t.editRest} (0)`, () => onChange({ kind: 'rest' }), event.type === 'rest')}
          </div>
          <div className="note-group">
            {event.type === 'note' && button(t.editAddTone, t.editAddTone, () => onChange({ kind: 'addTone' }))}
            {tones.length > 1 && button(t.editRemoveTone, t.editRemoveTone, () => onChange({ kind: 'removeTone' }))}
            {button(t.editInsert, t.editInsert, props.onInsert)}
            {button(t.editDelete, `${t.editDelete} (Delete)`, props.onDelete)}
            {button(t.editClose, 'Esc', props.onClose)}
          </div>
          <span className={Math.abs(beats.have - beats.want) > 0.01 ? 'note-beats warn' : 'note-beats'}>
            {t.editBeats(beats.have, beats.want)}
          </span>
        </>
      )}
    </div>
  );
}
