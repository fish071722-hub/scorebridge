import { CHORD_SLOTS, parseChordSymbol } from './chords';
import { durationToBeats, jianpuToWestern, ScoreIR } from './types';

class ScoreAudioPlayer {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private stopTimer: number | null = null;
  private activeOscillators: OscillatorNode[] = [];

  play(score: ScoreIR, onEnd?: () => void): void {
    this.stop();

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.isPlaying = true;

    const bpm = Math.max(30, Math.min(240, score.tempo || 80));
    const secPerBeat = 60 / bpm;
    let time = this.ctx.currentTime + 0.08;

    for (const measure of score.measures) {
      const measureStartTime = time;
      let measureDurSec = 0;

      for (const ev of measure.events) {
        const beats = durationToBeats(ev.duration, ev.dotted);
        const durSec = beats * secPerBeat;
        measureDurSec += durSec;

        if (ev.type === 'note') {
          if (ev.chordTones && ev.chordTones.length > 1) {
            const perVoiceGain = 0.22 / Math.sqrt(ev.chordTones.length);
            for (const ct of ev.chordTones) {
              const wp = jianpuToWestern(ct.degree, ct.accidental, ct.octaveOffset, score.keySignature);
              const freq = 440 * Math.pow(2, (wp.midi - 69) / 12);
              this.scheduleTone(freq, time, durSec * 0.92, perVoiceGain);
            }
          } else {
            const wp = jianpuToWestern(
              ev.degree,
              ev.accidental,
              ev.octaveOffset,
              score.keySignature
            );
            const freq = 440 * Math.pow(2, (wp.midi - 69) / 12);
            this.scheduleTone(freq, time, durSec * 0.92, 0.24);
          }
        }

        time += durSec;
      }

      // Chord symbols over a melody (not already voiced) play as soft accompaniment,
      // each from its quarter of the bar until the next one
      const alreadyVoiced = measure.events.some((e) => e.chordTones && e.chordTones.length > 1);
      if (measure.chords && !alreadyVoiced && measureDurSec > 0) {
        const starts = measure.chords
          .map((symbol, slot) => ({ symbol, at: (slot / CHORD_SLOTS) * measureDurSec }))
          .filter((c) => c.symbol);
        starts.forEach((chord, n) => {
          const length = (starts[n + 1]?.at ?? measureDurSec) - chord.at;
          for (const midi of parseChordSymbol(chord.symbol)?.midiNotes ?? []) {
            const freq = 440 * Math.pow(2, (midi - 12 - 69) / 12);
            this.scheduleTone(freq, measureStartTime + chord.at, length * 0.9, 0.06);
          }
        });
      }
    }

    const totalMs = Math.max(100, (time - this.ctx.currentTime) * 1000 + 150);
    this.stopTimer = window.setTimeout(() => {
      this.stop();
      onEnd?.();
    }, totalMs);
  }

  private scheduleTone(freq: number, startTime: number, duration: number, peakGain = 0.24): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    // Warm electric-piano timbre
    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.18, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(peakGain * 0.5, startTime + Math.min(0.18, duration * 0.5));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.max(0.05, duration));

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(startTime);
    osc2.start(startTime);
    osc.stop(startTime + duration + 0.03);
    osc2.stop(startTime + duration + 0.03);

    this.activeOscillators.push(osc, osc2);
  }

  stop(): void {
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    for (const osc of this.activeOscillators) {
      try {
        osc.stop();
      } catch {
        // already stopped
      }
    }
    this.activeOscillators = [];
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.isPlaying = false;
  }

  get playing(): boolean {
    return this.isPlaying;
  }
}

export const audioPlayer = new ScoreAudioPlayer();
