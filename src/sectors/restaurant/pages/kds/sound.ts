/**
 * Kitchen display chimes, synthesised with the Web Audio API (no audio files).
 *
 * Browsers keep an `AudioContext` silent until the user has touched the page,
 * so the context is only created inside a tap or key press (`unlockAudio`).
 * `useAudioStatus` tells the screen whether a chime can be heard right now.
 */
import { useSyncExternalStore } from 'react';

/** `new`: a ticket arrived. `delayed`: a ticket ran past its target time. */
export type ChimeKind = 'new' | 'delayed';

/** `unsupported`: no Web Audio. `idle`: not started yet (needs a tap). `running`: chimes are audible. */
export type AudioStatus = 'unsupported' | 'idle' | 'running';

interface Note {
  /** Seconds after the chime starts. */
  at: number;
  frequency: number;
  duration: number;
}

interface Chime {
  wave: OscillatorType;
  gain: number;
  notes: readonly Note[];
}

/** Two bright rising notes for an arrival; four low alternating notes for a delay — told apart without looking. */
export const CHIMES: Record<ChimeKind, Chime> = {
  new: {
    wave: 'sine',
    gain: 0.3,
    notes: [
      { at: 0, frequency: 880, duration: 0.24 },
      { at: 0.2, frequency: 1174.66, duration: 0.42 },
    ],
  },
  delayed: {
    wave: 'triangle',
    gain: 0.34,
    notes: [
      { at: 0, frequency: 523.25, duration: 0.17 },
      { at: 0.2, frequency: 392, duration: 0.17 },
      { at: 0.4, frequency: 523.25, duration: 0.17 },
      { at: 0.6, frequency: 392, duration: 0.34 },
    ],
  },
};

/** Seconds a chime takes to play. */
export const chimeLength = (kind: ChimeKind): number => CHIMES[kind].notes.reduce((end, note) => Math.max(end, note.at + note.duration), 0);

type AudioContextCtor = typeof AudioContext;

function contextCtor(): AudioContextCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
}

let context: AudioContext | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function audioStatus(): AudioStatus {
  if (!contextCtor()) return 'unsupported';
  return context?.state === 'running' ? 'running' : 'idle';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reactive {@link audioStatus}. */
export function useAudioStatus(): AudioStatus {
  return useSyncExternalStore(subscribe, audioStatus, () => 'idle');
}

/**
 * Start (or wake) the audio output. Call it from a tap or key handler: that
 * is the only moment a browser lets a page begin to make sound. Resolves to
 * whether chimes are audible now.
 */
export async function unlockAudio(): Promise<boolean> {
  const Ctor = contextCtor();
  if (!Ctor) return false;
  try {
    if (!context) {
      context = new Ctor();
      context.addEventListener('statechange', notify);
    }
    if (context.state !== 'running') await context.resume();
  } catch {
    /* the browser refused: the status stays `idle` and the screen keeps asking for a tap */
  }
  notify();
  return context?.state === 'running';
}

function playNote(output: AudioContext, start: number, chime: Chime, note: Note): void {
  const oscillator = output.createOscillator();
  const envelope = output.createGain();
  oscillator.type = chime.wave;
  oscillator.frequency.setValueAtTime(note.frequency, start);
  // A fast attack and an exponential tail: a struck bell rather than a buzzer, and no click at either end.
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(chime.gain, start + 0.015);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
  oscillator.connect(envelope);
  envelope.connect(output.destination);
  oscillator.start(start);
  oscillator.stop(start + note.duration + 0.03);
}

/**
 * Play a chime, `delay` seconds from now. Returns false (and plays nothing)
 * while the audio output has not been started by a tap.
 */
export function playChime(kind: ChimeKind, delay = 0): boolean {
  if (!context || context.state !== 'running') return false;
  const chime = CHIMES[kind];
  const start = context.currentTime + 0.02 + Math.max(0, delay);
  for (const note of chime.notes) playNote(context, start + note.at, chime, note);
  return true;
}
