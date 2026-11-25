// Subtle optional Web Audio API tactical sound synthesizer (zero external audio files, off by default, muted during video playback)

let audioCtx: AudioContext | null = null;
let soundEnabled = false;
let videoPlaying = false;

export function setSoundEnabled(enabled: boolean) {
  soundEnabled = enabled;
}

export function setVideoPlayingState(playing: boolean) {
  videoPlaying = playing;
}

function getCtx(): AudioContext | null {
  if (!soundEnabled || videoPlaying || typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx?.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playTone(kind: 'tick' | 'success' | 'milestone' | 'error') {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const playNote = (freq: number, startOffset: number, dur: number, vol = 0.04, type: OscillatorType = 'sine') => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(vol, now + startOffset + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + dur + 0.02);
  };

  if (kind === 'tick') {
    playNote(680, 0, 0.045, 0.025, 'triangle');
  } else if (kind === 'success') {
    playNote(523.25, 0, 0.11, 0.04, 'sine');
    playNote(659.25, 0.07, 0.15, 0.045, 'sine');
  } else if (kind === 'milestone') {
    playNote(523.25, 0, 0.12, 0.045, 'sine');
    playNote(659.25, 0.09, 0.14, 0.05, 'sine');
    playNote(783.99, 0.18, 0.25, 0.055, 'triangle');
  } else if (kind === 'error') {
    playNote(220, 0, 0.16, 0.04, 'sawtooth');
  }
}
