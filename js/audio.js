/* =========================================================
   WOS Battle Planner — Tactical Audio & Stadium Airhorn
   (Zero external files — Web Audio API + SpeechSynthesis)
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});

  let audioCtx = null;
  let masterCompressor = null;
  let brassDriveCurve = null;

  function makeDistortionCurve(amount) {
    const samples = 1024;
    const curve = new Float32Array(samples);
    const deg = Math.PI / 180;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  function ensureContext() {
    if (!audioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        masterCompressor = audioCtx.createDynamicsCompressor();
        masterCompressor.threshold.setValueAtTime(-10, audioCtx.currentTime);
        masterCompressor.knee.setValueAtTime(8, audioCtx.currentTime);
        masterCompressor.ratio.setValueAtTime(10, audioCtx.currentTime);
        masterCompressor.attack.setValueAtTime(0.002, audioCtx.currentTime);
        masterCompressor.release.setValueAtTime(0.12, audioCtx.currentTime);
        masterCompressor.connect(audioCtx.destination);
        brassDriveCurve = makeDistortionCurve(32);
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
    gain.gain.setValueAtTime(gainPeak, Math.max(now + 0.012, now + durationSec - 0.025));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(getOutputNode(ctx));

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  function playCountdownBeep(secondsLeft) {
    // Short, crisp ticks so the stadium airhorn is 100% unmistakable
    if (secondsLeft === 3) {
      playTone(480, 0.09, 'triangle', 0.2);
    } else if (secondsLeft === 2) {
      playTone(560, 0.09, 'triangle', 0.22);
    } else if (secondsLeft === 1) {
      playTone(640, 0.1, 'triangle', 0.25);
    } else if (secondsLeft <= 5 && secondsLeft > 3) {
      playTone(400, 0.07, 'sine', 0.1);
    }
  }

  /**
   * Synthesizes one raw stadium / canned airhorn blast using detuned reeds,
   * attack pitch scoop, brass waveshaper grit, and horn-bell formant boost.
   */
  function playAirhornBlast(ctx, startOffsetSec, durationSec, peakGain, dropTail) {
    const now = ctx.currentTime + startOffsetSec;
    const end = now + durationSec;

    // Horn-bell nasal/brassy formant filter
    const hornPeak = ctx.createBiquadFilter();
    hornPeak.type = 'peaking';
    hornPeak.frequency.setValueAtTime(1650, now);
    hornPeak.Q.setValueAtTime(2.6, now);
    hornPeak.gain.setValueAtTime(11, now);

    const highCut = ctx.createBiquadFilter();
    highCut.type = 'lowpass';
    highCut.frequency.setValueAtTime(3800, now);

    const shaper = ctx.createWaveShaper();
    shaper.curve = brassDriveCurve;
    shaper.oversample = '2x';

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
    env.gain.setValueAtTime(peakGain, Math.max(now + 0.025, end - 0.045));
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    shaper.connect(hornPeak);
    hornPeak.connect(highCut);
    highCut.connect(env);
    env.connect(getOutputNode(ctx));

    // Classic canned airhorn dual-reed frequencies (harsh minor-second/tritone buzz + fundamental ~475Hz)
    const reeds = [
      { f: 472, detune: 0, type: 'sawtooth', vol: 0.42 },
      { f: 472, detune: 22, type: 'sawtooth', vol: 0.36 },
      { f: 472, detune: -19, type: 'square', vol: 0.28 },
      { f: 595, detune: 11, type: 'sawtooth', vol: 0.34 }, // classic airhorn upper reed clash!
      { f: 944, detune: -9, type: 'sawtooth', vol: 0.26 },
      { f: 1190, detune: 15, type: 'sawtooth', vol: 0.2 }
    ];

    reeds.forEach((reed) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = reed.type;
      // Signature stadium airhorn pitch scoop on attack!
      osc.frequency.setValueAtTime(reed.f * 0.91, now);
      osc.frequency.exponentialRampToValueAtTime(reed.f, now + 0.038);
      if (dropTail && durationSec > 0.25) {
        osc.frequency.setValueAtTime(reed.f, end - 0.14);
        osc.frequency.exponentialRampToValueAtTime(reed.f * 0.96, end);
      }
      osc.detune.setValueAtTime(reed.detune, now);
      g.gain.setValueAtTime(reed.vol, now);

      osc.connect(g);
      g.connect(shaper);

      osc.start(now);
      osc.stop(end + 0.02);
    });
  }

  function playLaunchChime() {
    const ctx = ensureContext();
    if (!ctx) return;

    // Iconic obnoxious stadium airhorn: BWAAH! BWAAH! BWAAAAAAAAH!!
    playAirhornBlast(ctx, 0.0, 0.13, 0.65, false);
    playAirhornBlast(ctx, 0.16, 0.13, 0.68, false);
    playAirhornBlast(ctx, 0.32, 0.58, 0.74, true);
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
