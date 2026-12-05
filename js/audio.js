/* =========================================================
   WOS Battle Planner — Tactical Audio & Voice Callouts
   (Zero external files — Web Audio API + SpeechSynthesis)
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});

  let audioCtx = null;
  let masterCompressor = null;

  function ensureContext() {
    if (!audioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        masterCompressor = audioCtx.createDynamicsCompressor();
        masterCompressor.threshold.setValueAtTime(-12, audioCtx.currentTime);
        masterCompressor.knee.setValueAtTime(10, audioCtx.currentTime);
        masterCompressor.ratio.setValueAtTime(8, audioCtx.currentTime);
        masterCompressor.attack.setValueAtTime(0.003, audioCtx.currentTime);
        masterCompressor.release.setValueAtTime(0.15, audioCtx.currentTime);
        masterCompressor.connect(audioCtx.destination);
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function getOutputNode(ctx) {
    return masterCompressor || ctx.destination;
  }

  function playTone(freq, durationSec, type = 'sine', gainPeak = 0.2, delaySec = 0) {
    const ctx = ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.setValueAtTime(gainPeak, Math.max(now + 0.012, now + durationSec - 0.03));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(getOutputNode(ctx));

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  function playCountdownBeep(secondsLeft) {
    // Crisp, short staccato radar ticks so the LAUNCH horn stands out dramatically
    if (secondsLeft === 3) {
      playTone(480, 0.1, 'triangle', 0.2);
    } else if (secondsLeft === 2) {
      playTone(560, 0.1, 'triangle', 0.22);
    } else if (secondsLeft === 1) {
      playTone(640, 0.11, 'triangle', 0.25);
    } else if (secondsLeft <= 5 && secondsLeft > 3) {
      playTone(400, 0.07, 'sine', 0.1);
    }
  }

  function playHornBurst(ctx, startOffsetSec, durationSec, baseFreq, peakGain) {
    const now = ctx.currentTime + startOffsetSec;
    // Layered detuned sawtooth + square oscillators for an unmistakable, obnoxious airhorn/klaxon blast
    const layers = [
      { mult: 1.0, detune: 0, type: 'sawtooth', vol: 0.45 },
      { mult: 1.0, detune: 14, type: 'sawtooth', vol: 0.4 },
      { mult: 1.0, detune: -14, type: 'square', vol: 0.35 },
      { mult: 1.5, detune: 6, type: 'sawtooth', vol: 0.32 },
      { mult: 2.0, detune: -5, type: 'square', vol: 0.25 }
    ];

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(peakGain, now + 0.012);
    masterGain.gain.setValueAtTime(peakGain, Math.max(now + 0.02, now + durationSec - 0.04));
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    masterGain.connect(getOutputNode(ctx));

    layers.forEach((layer) => {
      const osc = ctx.createOscillator();
      const subGain = ctx.createGain();
      osc.type = layer.type;
      osc.frequency.setValueAtTime(baseFreq * layer.mult, now);
      osc.detune.setValueAtTime(layer.detune, now);
      subGain.gain.setValueAtTime(layer.vol, now);

      osc.connect(subGain);
      subGain.connect(masterGain);

      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    });
  }

  function playLaunchChime() {
    const ctx = ensureContext();
    if (!ctx) return;

    // Obnoxious triple-blast tactical airhorn: BAP! BAP! BAAAAAAAAAP!
    playHornBurst(ctx, 0.0, 0.11, 587.33, 0.52);   // D5 punch
    playHornBurst(ctx, 0.14, 0.11, 783.99, 0.56);  // G5 punch
    playHornBurst(ctx, 0.28, 0.48, 932.33, 0.62);  // Bb5 loud sustained klaxon
  }

  function playImpactChime() {
    playTone(659.25, 0.14, 'square', 0.22, 0);
    playTone(987.77, 0.32, 'sawtooth', 0.25, 0.12);
  }

  function speak(text) {
    if (!('speechSynthesis' in global)) return;
    try {
      global.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.15;
      utter.pitch = 1.05;
      utter.volume = 1.0;
      global.speechSynthesis.speak(utter);
    } catch (_) {
      // Ignore speech synthesis errors on restricted browsers
    }
  }

  function testSound(voiceEnabled) {
    ensureContext();
    playCountdownBeep(3);
    setTimeout(() => playCountdownBeep(2), 450);
    setTimeout(() => playCountdownBeep(1), 900);
    setTimeout(() => {
      playLaunchChime();
      if (voiceEnabled) speak('Launch now!');
    }, 1350);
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
