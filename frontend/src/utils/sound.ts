export const SOUND_STORAGE_KEY = 'kma_sound_enabled';

let audioCtx: AudioContext | null = null;

export function isSoundEnabled(): boolean {
  try {
    const saved = localStorage.getItem(SOUND_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(
  startFreq: number,
  endFreq: number,
  durationMs: number,
  volume = 0.055,
  type: OscillatorType = 'sine',
  delayMs = 0,
): void {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + delayMs / 1000;
    const duration = durationMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // ignore audio playback restrictions
  }
}

export function playLikeSound(): void {
  playTone(500, 820, 75, 0.05, 'sine');
}

export function playRepostSound(): void {
  playTone(420, 560, 70, 0.04, 'triangle');
  playTone(560, 700, 85, 0.04, 'triangle', 55);
}

export function playMessageSound(): void {
  playTone(523.25, 587.33, 85, 0.05, 'sine');
  playTone(659.25, 659.25, 110, 0.055, 'sine', 70);
}

export function playNotificationSound(): void {
  playTone(659.25, 783.99, 95, 0.06, 'sine');
  playTone(880, 987.77, 130, 0.06, 'sine', 85);
}
