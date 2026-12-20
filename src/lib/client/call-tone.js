"use client";

/**
 * Generates subtle, pleasant call tones using Web Audio API (no external audio files).
 * Resumes automatically on the first user gesture when the browser initially suspends autoplay.
 */
export function startCallTone(mode = "outgoing") {
  if (typeof window === "undefined") return () => {};
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return () => {};

  let ctx;
  let stopped = false;
  let timerId = null;
  let subTimerId = null;

  try {
    ctx = new AudioCtx();
  } catch {
    return () => {};
  }

  const unlockAudio = () => {
    if (stopped || !ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  };
  window.addEventListener("pointerdown", unlockAudio, { passive: true });
  window.addEventListener("keydown", unlockAudio, { passive: true });

  function playBurst(freqA, freqB, durationSec, volume) {
    if (stopped || !ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
      return;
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
      playBurst(523.25, 659.25, 0.28, 0.07);
      subTimerId = window.setTimeout(() => {
        subTimerId = null;
        if (!stopped) playBurst(587.33, 783.99, 0.32, 0.07);
      }, 340);
    } else {
      playBurst(440, 480, 0.85, 0.045);
    }
  }

  ringCycle();
  timerId = window.setInterval(ringCycle, mode === "incoming" ? 2600 : 3400);

  return () => {
    stopped = true;
    window.removeEventListener("pointerdown", unlockAudio);
    window.removeEventListener("keydown", unlockAudio);
    if (timerId !== null) window.clearInterval(timerId);
    if (subTimerId !== null) window.clearTimeout(subTimerId);
    if (ctx && ctx.state !== "closed") {
      ctx.close().catch(() => {});
    }
  };
}
