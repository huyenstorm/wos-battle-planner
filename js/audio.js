/* =========================================================
   WOS Battle Planner — Tactical Audio & Voice Callouts
   (Zero external files — Web Audio API + SpeechSynthesis)
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});

  let audioCtx = null;

  function ensureContext() {
    if (!audioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, durationSec, type = 'sine', gainPeak = 0.18, delaySec = 0) {
    const ctx = ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  function playCountdownBeep(secondsLeft) {
    // 3, 2, 1 ascending pitch tension
    if (secondsLeft === 3) {
      playTone(520, 0.14, 'triangle', 0.16);
    } else if (secondsLeft === 2) {
      playTone(620, 0.14, 'triangle', 0.19);
    } else if (secondsLeft === 1) {
      playTone(740, 0.18, 'triangle', 0.22);
    } else if (secondsLeft <= 5 && secondsLeft > 3) {
      playTone(420, 0.08, 'sine', 0.09);
    }
  }

  function playLaunchChime() {
    // Crisp high-energy tactical launch double chime
    playTone(880, 0.16, 'triangle', 0.24, 0);
    playTone(1174.66, 0.32, 'triangle', 0.26, 0.11);
  }

  function playImpactChime() {
    playTone(659.25, 0.14, 'sine', 0.16, 0);
    playTone(987.77, 0.28, 'sine', 0.18, 0.12);
  }

  function speak(text) {
    if (!('speechSynthesis' in global)) return;
    try {
      global.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.12;
      utter.pitch = 1.0;
      utter.volume = 1.0;
      global.speechSynthesis.speak(utter);
    } catch (_) {
      // Ignore speech synthesis errors on restricted browsers
    }
  }

  function testSound(voiceEnabled) {
    ensureContext();
    playCountdownBeep(3);
    setTimeout(() => playCountdownBeep(2), 380);
    setTimeout(() => playCountdownBeep(1), 760);
    setTimeout(() => {
      playLaunchChime();
      if (voiceEnabled) speak('Launch now!');
    }, 1140);
  }

  WOS.audio = {
    unlock: ensureContext,
    playCountdownBeep,
    playLaunchChime,
    playImpactChime,
    speak,
    testSound
  };
})(window);
