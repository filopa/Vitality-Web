"use client";

/**
 * Generates subtle, pleasant call tones using Web Audio API (no external audio files).
 * Gracefully no-ops when the browser blocks autoplay before a user gesture.
 */
export function startCallTone(mode = "outgoing") {
  if (typeof window === "undefined") return () => {};
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return () => {};

  let ctx;
  let stopped = false;
  let timerId = null;

  try {
    ctx = new AudioCtx();
  } catch {
    return () => {};
  }

  function playBurst(freqA, freqB, durationSec, volume) {
    if (stopped || !ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
    gain.gain.setValueAtTime(volume, now + Math.max(0.05, durationSec - 0.04));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    gain.connect(ctx.destination);

    for (const freq of [freqA, freqB]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    }
  }

  function ringCycle() {
    if (stopped) return;
    if (mode === "incoming") {
      // Gentle double-chime for incoming calls
      playBurst(523.25, 659.25, 0.28, 0.07);
      setTimeout(() => {
        if (!stopped) playBurst(587.33, 783.99, 0.32, 0.07);
      }, 340);
    } else {
      // Subtle classic ringback pulse for outgoing calls
      playBurst(440, 480, 0.85, 0.045);
    }
  }

  ringCycle();
  timerId = window.setInterval(ringCycle, mode === "incoming" ? 2600 : 3400);

  return () => {
    stopped = true;
    if (timerId !== null) window.clearInterval(timerId);
    if (ctx && ctx.state !== "closed") {
      ctx.close().catch(() => {});
    }
  };
}
