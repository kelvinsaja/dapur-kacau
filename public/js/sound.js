const MUSIC_MUTE_KEY = "dapur-kacau:music-muted";
const SFX_MUTE_KEY = "dapur-kacau:sfx-muted";
const MUSIC_GAIN_ON = 0.13;
const SFX_GAIN_ON = 0.28;

const TEMPO_BPM = 124;
const STEP_SECONDS = 60 / TEMPO_BPM / 2;
const LOOKAHEAD_SECONDS = 0.12;
const SCHEDULER_INTERVAL_MS = 25;

const NOTE = {
  G2: 98.0,
  C3: 130.81,
  D3: 146.83,
  F2: 87.31,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5
};

const MELODY_STEPS = [
  NOTE.C5, 0, NOTE.E5, NOTE.G5, NOTE.E5, 0, NOTE.G4, NOTE.C5,
  NOTE.F5, 0, NOTE.A4, NOTE.C5, NOTE.F5, NOTE.E5, NOTE.D5, NOTE.C5,
  NOTE.D5, 0, NOTE.B4, NOTE.G4, NOTE.D5, 0, NOTE.F5, NOTE.D5,
  NOTE.E5, 0, NOTE.C5, NOTE.G4, NOTE.E5, NOTE.D5, NOTE.C5, 0
];

const BASS_STEPS = [
  NOTE.C3, 0, 0, 0, NOTE.G2, 0, NOTE.C3, 0,
  NOTE.F2, 0, 0, 0, NOTE.C3, 0, NOTE.F2, 0,
  NOTE.G2, 0, 0, 0, NOTE.D3, 0, NOTE.G2, 0,
  NOTE.C3, 0, 0, 0, NOTE.G2, 0, NOTE.C3, 0
];

function readMutedFlag(key) {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeMutedFlag(key, muted) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, muted ? "1" : "0");
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function getAudioContextCtor() {
  if (typeof window === "undefined") return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function isDocumentHidden() {
  return typeof document !== "undefined" && Boolean(document.hidden);
}

export function createSoundEngine() {
  let ctx = null;
  let musicGain = null;
  let musicFilter = null;
  let sfxGain = null;
  let noiseBuffer = null;

  let musicMuted = readMutedFlag(MUSIC_MUTE_KEY);
  let sfxMuted = readMutedFlag(SFX_MUTE_KEY);
  let schedulerTimer = null;
  let nextStepTime = 0;
  let currentStep = 0;
  let visibilityBound = false;

  function rampGain(gainNode, target, duration = 0.06) {
    if (!ctx || !gainNode) return;
    const now = ctx.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(gainNode.gain.value, now);
    gainNode.gain.linearRampToValueAtTime(target, now + duration);
  }

  function createNoiseBuffer(audioCtx) {
    const length = Math.floor(audioCtx.sampleRate * 0.08);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  function scheduleMarimba(freq, time, duration = 0.2, volume = 0.24) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const env = ctx.createGain();

    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 2, time);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(0.18, time);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc1.connect(env);
    osc2.connect(harmonicGain);
    harmonicGain.connect(env);
    env.connect(musicFilter);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + duration + 0.02);
    osc2.stop(time + duration + 0.02);
  }

  function scheduleBass(freq, time, duration = 0.22, volume = 0.28) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(env);
    env.connect(musicFilter);

    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  function scheduleShaker(time, accent) {
    if (!noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(4200, time);

    const env = ctx.createGain();
    const peak = accent ? 0.055 : 0.025;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.032);

    src.connect(filter);
    filter.connect(env);
    env.connect(musicGain);

    src.start(time);
    src.stop(time + 0.04);
  }

  function scheduleStep(stepIndex, time) {
    const melodyFreq = MELODY_STEPS[stepIndex];
    if (melodyFreq > 0) {
      scheduleMarimba(melodyFreq, time, 0.2, stepIndex % 4 === 0 ? 0.25 : 0.2);
    }

    const bassFreq = BASS_STEPS[stepIndex];
    if (bassFreq > 0) {
      const isBounce = stepIndex % 8 === 6;
      scheduleBass(bassFreq, time, isBounce ? 0.14 : 0.22, isBounce ? 0.2 : 0.28);
    }

    if (stepIndex % 2 === 1) {
      scheduleShaker(time, stepIndex % 4 === 3);
    }
  }

  function runScheduler() {
    if (!ctx || musicMuted || isDocumentHidden()) return;
    while (nextStepTime < ctx.currentTime + LOOKAHEAD_SECONDS) {
      scheduleStep(currentStep, nextStepTime);
      nextStepTime += STEP_SECONDS;
      currentStep = (currentStep + 1) % MELODY_STEPS.length;
    }
  }

  function startScheduler() {
    if (!ctx || musicMuted || isDocumentHidden() || schedulerTimer !== null) return;
    nextStepTime = ctx.currentTime + 0.05;
    schedulerTimer = setInterval(runScheduler, SCHEDULER_INTERVAL_MS);
  }

  function stopScheduler() {
    if (schedulerTimer !== null) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function handleVisibilityChange() {
    if (!ctx) return;
    if (isDocumentHidden()) {
      stopScheduler();
      rampGain(musicGain, 0, 0.05);
    } else if (!musicMuted) {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      rampGain(musicGain, MUSIC_GAIN_ON, 0.08);
      startScheduler();
    }
  }

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
    } catch {
      return false;
    }

    musicGain = ctx.createGain();
    musicGain.gain.value = musicMuted || isDocumentHidden() ? 0 : MUSIC_GAIN_ON;

    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = "lowpass";
    musicFilter.frequency.value = 1800;
    musicFilter.Q.value = 0.7;

    musicFilter.connect(musicGain);
    musicGain.connect(ctx.destination);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = sfxMuted ? 0 : SFX_GAIN_ON;
    sfxGain.connect(ctx.destination);

    noiseBuffer = createNoiseBuffer(ctx);

    if (!visibilityBound && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      visibilityBound = true;
    }

    return true;
  }

  function canPlaySfx() {
    if (sfxMuted || !ctx || ctx.state === "closed") return false;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return true;
  }

  function unlock() {
    if (!ensureContext()) return false;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!musicMuted && !isDocumentHidden()) {
      rampGain(musicGain, MUSIC_GAIN_ON, 0.08);
      startScheduler();
    }
    return true;
  }

  function toggleMusic() {
    musicMuted = !musicMuted;
    writeMutedFlag(MUSIC_MUTE_KEY, musicMuted);

    if (ctx) {
      if (musicMuted) {
        stopScheduler();
        rampGain(musicGain, 0, 0.06);
      } else {
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        if (!isDocumentHidden()) {
          rampGain(musicGain, MUSIC_GAIN_ON, 0.08);
          startScheduler();
        }
      }
    }

    return musicMuted;
  }

  function toggleSfx() {
    sfxMuted = !sfxMuted;
    writeMutedFlag(SFX_MUTE_KEY, sfxMuted);

    if (ctx) {
      rampGain(sfxGain, sfxMuted ? 0 : SFX_GAIN_ON, 0.05);
    }

    return sfxMuted;
  }

  function playTone({
    type = "sine",
    freqStart,
    freqEnd,
    startOffset = 0,
    duration = 0.1,
    volume = 0.5
  }) {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== undefined && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(sfxGain);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playClick() {
    if (!canPlaySfx()) return;
    playTone({
      type: "triangle",
      freqStart: 620,
      freqEnd: 260,
      duration: 0.045,
      volume: 0.45
    });
  }

  function playPop() {
    if (!canPlaySfx()) return;
    playTone({
      type: "sine",
      freqStart: 310,
      freqEnd: 740,
      duration: 0.085,
      volume: 0.5
    });
  }

  function playSplash() {
    if (!canPlaySfx()) return;
    playTone({
      type: "sine",
      freqStart: 270,
      freqEnd: 520,
      startOffset: 0,
      duration: 0.08,
      volume: 0.42
    });
    playTone({
      type: "sine",
      freqStart: 360,
      freqEnd: 680,
      startOffset: 0.045,
      duration: 0.09,
      volume: 0.36
    });
  }

  function playSuccess() {
    if (!canPlaySfx()) return;
    playTone({
      type: "triangle",
      freqStart: NOTE.C5,
      freqEnd: NOTE.C5,
      startOffset: 0,
      duration: 0.14,
      volume: 0.45
    });
    playTone({
      type: "triangle",
      freqStart: NOTE.G5,
      freqEnd: NOTE.G5,
      startOffset: 0.09,
      duration: 0.24,
      volume: 0.5
    });
  }

  function playOrderBell() {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime;
    const partials = [
      { freq: 1568, gain: 0.42, decay: 0.65 },
      { freq: 3136, gain: 0.22, decay: 0.45 },
      { freq: 4320, gain: 0.12, decay: 0.28 }
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(p.gain, now + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

      osc.connect(env);
      env.connect(sfxGain);

      osc.start(now);
      osc.stop(now + p.decay + 0.03);
    }
  }

  function playTick() {
    if (!canPlaySfx()) return;
    playTone({
      type: "triangle",
      freqStart: 880,
      freqEnd: 640,
      duration: 0.045,
      volume: 0.4
    });
  }

  function playFanfare() {
    if (!canPlaySfx()) return;
    const notes = [
      { freq: NOTE.C5, offset: 0, duration: 0.14, volume: 0.42 },
      { freq: NOTE.E5, offset: 0.09, duration: 0.14, volume: 0.44 },
      { freq: NOTE.G5, offset: 0.18, duration: 0.16, volume: 0.46 },
      { freq: NOTE.C6, offset: 0.28, duration: 0.42, volume: 0.52 },
      { freq: NOTE.E5, offset: 0.28, duration: 0.38, volume: 0.24 },
      { freq: NOTE.G5, offset: 0.28, duration: 0.38, volume: 0.24 }
    ];

    for (const n of notes) {
      playTone({
        type: "triangle",
        freqStart: n.freq,
        freqEnd: n.freq,
        startOffset: n.offset,
        duration: n.duration,
        volume: n.volume
      });
    }
  }

  return {
    unlock,
    isMusicMuted: () => musicMuted,
    isSfxMuted: () => sfxMuted,
    toggleMusic,
    toggleSfx,
    playClick,
    playPop,
    playSplash,
    playSuccess,
    playOrderBell,
    playTick,
    playFanfare
  };
}
