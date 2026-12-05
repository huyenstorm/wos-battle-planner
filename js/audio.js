/* =========================================================
   WOS Battle Planner — Mario Kart Style Race-Start Audio
   (3: A4 · 2: A4 · 1: A4 · GO!: A5 Full-Octave Blast!)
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
        masterCompressor.threshold.setValueAtTime(-10, audioCtx.currentTime);
        masterCompressor.knee.setValueAtTime(8, audioCtx.currentTime);
        masterCompressor.ratio.setValueAtTime(8, audioCtx.currentTime);
        masterCompressor.attack.setValueAtTime(0.002, audioCtx.currentTime);
        masterCompressor.release.setValueAtTime(0.12, audioCtx.currentTime);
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

  /**
   * Plays a crisp, punchy retro-arcade race-start light tone.
   */
  function playRaceTone(baseFreq, durationSec, peakGain, isGoLight) {
    const ctx = ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const end = now + durationSec;

    // Gentle low-pass to keep the square/sawtooth bright & iconic without ear-piercing harshness
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isGoLight ? 4600 : 2800, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peakGain, now + 0.01);
    env.gain.setValueAtTime(peakGain, Math.max(now + 0.02, end - (isGoLight ? 0.14 : 0.045)));
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    filter.connect(env);
    env.connect(getOutputNode(ctx));

    // Layered pure fundamental + bright arcade square/sawtooth harmonics
    const voices = isGoLight
      ? [
          { freq: baseFreq, detune: 0, type: 'triangle', vol: 0.55 },
          { freq: baseFreq, detune: 5, type: 'sawtooth', vol: 0.34 },
          { freq: baseFreq, detune: -5, type: 'square', vol: 0.24 },
          { freq: baseFreq * 2, detune: 0, type: 'sine', vol: 0.22 }
        ]
      : [
          { freq: baseFreq, detune: 0, type: 'triangle', vol: 0.6 },
          { freq: baseFreq, detune: 3, type: 'square', vol: 0.26 },
          { freq: baseFreq * 2, detune: 0, type: 'sine', vol: 0.14 }
        ];

    voices.forEach((v) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq, now);
      osc.detune.setValueAtTime(v.detune, now);
      g.gain.setValueAtTime(v.vol, now);

      osc.connect(g);
      g.connect(filter);

      osc.start(now);
      osc.stop(end + 0.02);
    });
  }

  function playCountdownBeep(secondsLeft) {
    // Classic Mario Kart red lights: 3, 2, 1 all play the SAME crisp A4 (440 Hz) tone!
    if (secondsLeft === 3 || secondsLeft === 2 || secondsLeft === 1) {
      playRaceTone(440, 0.24, 0.42, false);
    }
  }

  function playLaunchChime() {
    // Classic Mario Kart GREEN LIGHT (GO!): ONE FULL OCTAVE UP (A5 = 880 Hz), long & loud!
    playRaceTone(880, 0.78, 0.62, true);
  }

  function playImpactChime() {
    playRaceTone(659.25, 0.16, 0.3, false);
    setTimeout(() => playRaceTone(987.77, 0.32, 0.38, true), 140);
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
    setTimeout(() => playCountdownBeep(2), 750);
    setTimeout(() => playCountdownBeep(1), 1500);
    setTimeout(() => {
      playLaunchChime();
      if (voiceEnabled) speak('Go!');
    }, 2250);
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
