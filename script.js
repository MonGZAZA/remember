const music = document.querySelector('#music-audio');
const voiceToggle = document.querySelector('#voice-toggle');
const musicToggle = document.querySelector('#music-toggle');
const loadingScreen = document.querySelector('#loading-screen');
const loadingFill = document.querySelector('#loading-fill');
const loadingStatus = document.querySelector('#loading-status');
const loadingPrompt = document.querySelector('#loading-prompt');
const scrollCue = document.querySelector('#scroll-cue');
const albumSection = document.querySelector('#album');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const specialVoices = [...document.querySelectorAll('.special-voice')];
const voicePool = [...document.querySelectorAll('.random-voice')];
const voiceSrcs = voicePool.map(audio => audio.getAttribute('src')).filter(Boolean);

// Single shared audio element so one user gesture unlocks all scroll voice clips on mobile.
const voiceAudio = new Audio();
voiceAudio.preload = 'auto';
voiceAudio.playsInline = true;
voiceAudio.muted = false;

let voiceQueue = [], currentVoice = null, lastVoiceSrc = null;
let voiceUnlocked = false;
let voiceEnabled = true, musicEnabled = true, scrollTimer, cueTimer;
let voiceBlocked = false, musicBlocked = false;
let lastCueAt = 0, lastCueY = -10000, cueActive = false, cueToken = 0;
let loadingFinished = false;
let scrollCueTimer = null;
let scheduleScriptUpdate = null;

const VOICE_MAX = 0.18;
const MAX_CUE_MS = 4500;
const FADE_OUT_MS = 900;
const FADE_IN_MS = 600;
const MIN_MUSIC_BEFORE_VOICE_SEC = 5;
let musicReadyForVoice = false;
voiceAudio.volume = VOICE_MAX;
music.volume = 0.12;

music.addEventListener('timeupdate', () => {
  if (!musicReadyForVoice && (music.dataset.second === 'true' || music.currentTime > MIN_MUSIC_BEFORE_VOICE_SEC)) {
    musicReadyForVoice = true;
  }
});

function canPlayVoice() {
  return musicReadyForVoice || music.dataset.second === 'true' || music.currentTime > MIN_MUSIC_BEFORE_VOICE_SEC;
}

const fadeJobs = new WeakMap();
const fadeTargets = new WeakMap();

function chooseVoiceSrc() {
  if (!voiceSrcs.length) return null;
  if (!voiceQueue.length) {
    voiceQueue = [...voiceSrcs];
    for (let i = voiceQueue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [voiceQueue[i], voiceQueue[j]] = [voiceQueue[j], voiceQueue[i]];
    }
    if (voiceQueue.length > 1 && voiceQueue[voiceQueue.length - 1] === lastVoiceSrc) {
      [voiceQueue[0], voiceQueue[voiceQueue.length - 1]] = [voiceQueue[voiceQueue.length - 1], voiceQueue[0]];
    }
  }
  const src = voiceQueue.pop();
  lastVoiceSrc = src;
  return src;
}

function chooseVoice() {
  const src = chooseVoiceSrc();
  if (!src) return voiceAudio;
  voiceAudio.pause();
  voiceAudio.src = src;
  voiceAudio.currentTime = 0;
  return voiceAudio;
}

voiceAudio.addEventListener('timeupdate', () => {
  if (!voiceAudio.paused && Number.isFinite(voiceAudio.duration) && voiceAudio.duration > 0) {
    const remMs = (voiceAudio.duration - voiceAudio.currentTime) * 1000;
    const targetFade = Math.min(FADE_OUT_MS, Math.round(voiceAudio.duration * 350));
    if (remMs <= targetFade + 80 && fadeTargets.get(voiceAudio) !== 0) {
      if (voiceAudio === currentVoice) {
        cueActive = false;
        clearTimeout(cueTimer);
        clearTimeout(scrollTimer);
      }
      fadeOut(voiceAudio, Math.max(150, remMs));
    }
  }
});

function ramp(audio, target, duration, onComplete) {
  const prior = fadeJobs.get(audio); if (prior) cancelAnimationFrame(prior);
  fadeTargets.set(audio, target);
  const initial = audio.volume, start = performance.now();
  function step(now) {
    const amount = Math.min(1, (now - start) / duration);
    audio.volume = Math.max(0, Math.min(1, initial + (target - initial) * amount));
    if (amount < 1) fadeJobs.set(audio, requestAnimationFrame(step));
    else { fadeJobs.delete(audio); fadeTargets.delete(audio); if (onComplete) onComplete(); }
  }
  fadeJobs.set(audio, requestAnimationFrame(step));
}

function fadeIn(audio, token) {
  if (!audio.paused && (!fadeJobs.has(audio) || fadeTargets.get(audio) === VOICE_MAX)) return;
  if (audio.paused) audio.volume = 0;
  const promise = audio.play();
  if (promise && promise.then) promise.then(() => {
    if (token !== cueToken || !cueActive || currentVoice !== audio) {
      audio.pause();
      audio.currentTime = 0;
      return;
    }
    voiceUnlocked = true;
    voiceBlocked = false;
    voiceToggle.textContent = 'Voice on';
    const durMs = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.min(MAX_CUE_MS, audio.duration * 1000) : MAX_CUE_MS;
    const fadeMs = Math.min(FADE_OUT_MS, Math.round(durMs * 0.35));
    const holdMs = Math.max(200, durMs - fadeMs);
    ramp(audio, VOICE_MAX, Math.min(FADE_IN_MS, holdMs));
    clearTimeout(cueTimer);
    cueTimer = setTimeout(() => endVoiceCue(fadeMs), holdMs);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => endVoiceCue(fadeMs), Math.min(2200, holdMs));
  }).catch(() => {
    if (token !== cueToken) return;
    voiceBlocked = true;
    voiceToggle.textContent = 'Tap for voice';
    cueActive = false;
    lastCueAt = 0;
    lastCueY = -10000;
  });
}

function fadeOut(audio, duration=FADE_OUT_MS) {
  if (!audio || audio.paused) return;
  ramp(audio, 0, duration, () => audio.pause());
}

function startMusic() {
  if (!musicEnabled) return Promise.resolve(false);
  try {
    const result = music.play();
    if (result && result.then) {
      return result.then(() => {
        musicBlocked = false;
        musicToggle.textContent = 'Music on';
        return true;
      }).catch(() => {
        musicBlocked = true;
        musicToggle.textContent = 'Tap for music';
        return false;
      });
    }
    musicBlocked = false;
    musicToggle.textContent = 'Music on';
    return Promise.resolve(true);
  } catch (_) {
    musicBlocked = true;
    musicToggle.textContent = 'Tap for music';
    return Promise.resolve(false);
  }
}

function unlockAudio() {
  if (musicEnabled) startMusic();
  if (!voiceUnlocked && voiceSrcs.length && !cueActive) {
    voiceUnlocked = true;
    voiceAudio.muted = true;
    if (!voiceAudio.getAttribute('src')) voiceAudio.src = voiceSrcs[0];
    const p = voiceAudio.play();
    if (p && p.then) {
      p.then(() => {
        voiceAudio.pause();
        voiceAudio.currentTime = 0;
        voiceAudio.muted = false;
        voiceAudio.volume = VOICE_MAX;
        voiceBlocked = false;
        voiceToggle.textContent = 'Voice on';
      }).catch(() => {
        voiceAudio.muted = false;
        voiceAudio.volume = VOICE_MAX;
        voiceUnlocked = false;
      });
    } else {
      voiceAudio.pause();
      voiceAudio.currentTime = 0;
      voiceAudio.muted = false;
      voiceAudio.volume = VOICE_MAX;
    }
  }
}

function retryBlockedSound(event) {
  if (event.target instanceof Element && event.target.closest('button,audio,video')) return;
  if (musicBlocked && musicEnabled) startMusic();
  if (!voiceUnlocked && voiceEnabled) unlockAudio();
  if (voiceBlocked && voiceEnabled && currentVoice && canPlayVoice()) {
    voiceBlocked = false;
    cueActive = true;
    const token = ++cueToken;
    fadeIn(currentVoice, token);
  }
}
['keydown','touchend','click'].forEach(type => document.addEventListener(type, retryBlockedSound, {passive:true}));

function endVoiceCue(fadeMs = FADE_OUT_MS) {
  cueActive = false;
  cueToken++;
  clearTimeout(scrollTimer); clearTimeout(cueTimer);
  if (currentVoice) fadeOut(currentVoice, fadeMs);
}

window.addEventListener('scroll', () => {
  if (!loadingFinished) return;
  if (scrollCue && scrollCue.classList.contains('is-visible') && scrollY > 80) {
    scrollCue.classList.remove('is-visible');
    clearTimeout(scrollCueTimer);
  }
  if (!voiceEnabled) return;
  if (!cueActive) {
    if (albumSection && scrollY < albumSection.offsetTop - innerHeight * 0.35) return;
    if (!canPlayVoice()) return;
    if (Date.now() - lastCueAt < 10000 || Math.abs(scrollY - lastCueY) < Math.max(700, innerHeight)) return;
    cueActive = true; lastCueAt = Date.now(); lastCueY = scrollY;
    const token = ++cueToken;
    const previous = currentVoice;
    if (previous && previous !== voiceAudio) fadeOut(previous, 400);
    currentVoice = chooseVoice();
    fadeIn(currentVoice, token);
  } else if (currentVoice && !currentVoice.paused) {
    const durMs = Number.isFinite(currentVoice.duration) && currentVoice.duration > 0 ? Math.min(MAX_CUE_MS, currentVoice.duration * 1000) : MAX_CUE_MS;
    const fadeMs = Math.min(FADE_OUT_MS, Math.round(durMs * 0.35));
    const remBeforeFade = Math.max(0, durMs - fadeMs - currentVoice.currentTime * 1000);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => endVoiceCue(fadeMs), Math.min(2200, remBeforeFade));
  }
}, {passive:true});

voiceToggle.addEventListener('click', () => {
  if (voiceBlocked && voiceEnabled) {
    voiceBlocked = false;
    if (currentVoice) {
      cueActive = true;
      const token = ++cueToken;
      fadeIn(currentVoice, token);
    } else {
      unlockAudio();
    }
    return;
  }
  voiceEnabled = !voiceEnabled;
  voiceToggle.textContent = voiceEnabled ? 'Voice on' : 'Voice off';
  voiceToggle.setAttribute('aria-pressed', String(voiceEnabled));
  if (!voiceEnabled) endVoiceCue();
});
specialVoices.forEach(audio => {
  audio.addEventListener('play', () => {
    if (currentVoice && currentVoice !== audio) fadeOut(currentVoice, 400);
    currentVoice = audio;
    ramp(audio, VOICE_MAX, 700);
  });
});
musicToggle.addEventListener('click', () => {
  if (musicBlocked && musicEnabled) { startMusic(); return; }
  musicEnabled = !musicEnabled;
  musicToggle.textContent = musicEnabled ? 'Music on' : 'Music off';
  musicToggle.setAttribute('aria-pressed', String(musicEnabled));
  if (musicEnabled) startMusic(); else music.pause();
});
music.addEventListener('ended', () => {
  if (!music.dataset.second) {
    music.dataset.second = 'true';
    music.src = 'assets/personal/music-2-room.m4a';
  } else {
    delete music.dataset.second;
    music.src = 'assets/personal/music-1-room.m4a';
  }
  music.currentTime = 0;
  if (musicEnabled) startMusic();
});
const videos = document.querySelectorAll('.video-memory video');
function loadVideo(video) {
  const source = video.querySelector('source');
  if (!source.src) { source.src = source.dataset.src; video.load(); }
}
videos.forEach(video => {
  video.addEventListener('play', () => { if (!video.muted && currentVoice) fadeOut(currentVoice); });
  video.addEventListener('volumechange', () => { if (!video.muted && !video.paused && currentVoice) fadeOut(currentVoice); });
  video.addEventListener('pointerdown', () => loadVideo(video), {once:true});
  video.addEventListener('focus', () => loadVideo(video), {once:true});
});
if ('IntersectionObserver' in window) {
  const videoObserver = new IntersectionObserver(entries => entries.forEach(({target, isIntersecting}) => {
    if (isIntersecting) {
      loadVideo(target);
      if (!reduceMotion.matches) { target.muted = true; target.play().catch(() => {}); }
    } else { target.pause(); }
  }), {threshold: .35});
  videos.forEach(video => videoObserver.observe(video));
  if (!reduceMotion.matches) {
    document.documentElement.classList.add('js-motion');
    const reveal = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('is-visible'); reveal.unobserve(entry.target); }
    }), {threshold: .06, rootMargin: '0px 0px 60px 0px'});
    document.querySelectorAll('.memory,.chapter-heading,.personal-photo,.video-memory').forEach(el => reveal.observe(el));
  }
} else { videos.forEach(loadVideo); }

// Highlight the spoken Thai text as each part passes through the viewport.
const scriptBeats = [...document.querySelectorAll('.script-beat, .thai-quote')];
if (scriptBeats.length && !reduceMotion.matches && typeof Intl.Segmenter === 'function') {
  const segmenter = new Intl.Segmenter('th', {granularity:'word'});
  const scriptParts = scriptBeats.map(beat => {
    const paragraph = beat.matches('.script-beat') ? beat.querySelector('.script-words') : beat;
    if (!beat.matches('.script-beat')) paragraph.classList.add('script-words');
    const text = paragraph.textContent;
    const fragment = document.createDocumentFragment();
    const words = [];
    const marks = [];
    const isOpening = beat.matches('.script-beat');
    for (const part of segmenter.segment(text)) {
      if (part.isWordLike) {
        const span = document.createElement('span');
        span.className = 'script-word'; span.textContent = part.segment;
        fragment.appendChild(span); words.push(span);
      } else {
        const mark = document.createElement('span'); mark.className = 'script-mark'; mark.textContent = part.segment;
        fragment.appendChild(mark); marks.push({element:mark, after:words.length});
      }
    }
    paragraph.replaceChildren(fragment); paragraph.classList.add('segmented');
    return {beat, words, marks, isOpening};
  });
  let scheduled = false;
  function updateScriptHighlights() {
    scheduled = false;
    for (const {beat, words, marks, isOpening} of scriptParts) {
      const rect = beat.getBoundingClientRect();
      const distance = Math.max(1, rect.height - innerHeight);
      const progress = isOpening
        ? Math.max(0, Math.min(1, -rect.top / distance))
        : Math.max(0, Math.min(1, (innerHeight * .75 - rect.top) / (rect.height + innerHeight * .5)));
      const count = isOpening ? Math.min(words.length, 1 + Math.floor(progress * (words.length - 1))) : Math.floor(progress * words.length);
      words.forEach((word, i) => {
        word.classList.toggle('is-lit', i < count);
        word.classList.toggle('is-current', !isOpening && i === count && progress > 0 && progress < 1);
      });
      marks.forEach(mark => mark.element.classList.toggle('is-lit', count > 0 && count >= mark.after));
    }
  }
  scheduleScriptUpdate = function () { if (!scheduled) { scheduled = true; requestAnimationFrame(updateScriptHighlights); } };
  addEventListener('scroll', scheduleScriptUpdate, {passive:true});
  addEventListener('resize', scheduleScriptUpdate);
  scheduleScriptUpdate();
}

// Fit each mixed media item to its natural height without empty grid rows.
if ('ResizeObserver' in window) {
  const streams = [...document.querySelectorAll('.memory-stream')];
  const itemObserver = new ResizeObserver(entries => {
    for (const {target} of entries) {
      const grid = target.parentElement;
      const style = getComputedStyle(grid);
      const row = parseFloat(style.gridAutoRows);
      const gap = parseFloat(style.rowGap);
      if (!row || !Number.isFinite(gap)) continue;
      const span = Math.max(1, Math.ceil((target.getBoundingClientRect().height + gap) / (row + gap)));
      const value = `span ${span}`;
      if (target.style.gridRowEnd !== value) target.style.gridRowEnd = value;
    }
  });
  streams.forEach(grid => { grid.classList.add('is-grid'); grid.querySelectorAll(':scope > .stream-item').forEach(item => itemObserver.observe(item)); });
}

// Preload images, posters, fonts, and music before revealing the journey + 3s scroll cue.
function showScrollCue() {
  if (!scrollCue) return;
  scrollCue.classList.add('is-visible');
  clearTimeout(scrollCueTimer);
  scrollCueTimer = setTimeout(() => {
    scrollCue.classList.remove('is-visible');
  }, 3000);
}

function finishLoading() {
  if (loadingFinished) return;
  loadingFinished = true;
  if (loadingScreen) loadingScreen.classList.add('is-hidden');
  document.body.classList.remove('is-loading');
  try { window.scrollTo({top: 0, left: 0, behavior: 'instant'}); } catch (_) { window.scrollTo(0, 0); }
  if (typeof scheduleScriptUpdate === 'function') scheduleScriptUpdate();
  showScrollCue();
}

function waitForTapToBegin() {
  if (loadingStatus) loadingStatus.textContent = 'Ready';
  if (loadingPrompt) loadingPrompt.hidden = false;
  const onBegin = () => {
    ['click', 'touchend', 'keydown'].forEach(t => window.removeEventListener(t, onBegin, true));
    if (Number.isFinite(music.duration) && music.duration > 0 && (music.currentTime / music.duration) > 0.75) {
      music.currentTime = 5;
    }
    unlockAudio();
    finishLoading();
  };
  ['click', 'touchend', 'keydown'].forEach(t => window.addEventListener(t, onBegin, {capture: true, passive: true}));
}

function runPreloader() {
  if (!loadingScreen) {
    loadingFinished = true;
    startMusic();
    showScrollCue();
    return;
  }
  const urls = new Set();
  document.querySelectorAll('img[src]').forEach(img => {
    const u = img.getAttribute('src');
    if (u) urls.add(u);
  });
  document.querySelectorAll('video[poster]').forEach(v => {
    const u = v.getAttribute('poster');
    if (u) urls.add(u);
  });
  const total = urls.size + 2; // images/posters + fonts + music
  let done = 0;
  let settled = false;

  const updateProgress = () => {
    const pct = Math.min(100, Math.round((done / Math.max(1, total)) * 100));
    if (loadingFill) loadingFill.style.width = `${pct}%`;
    if (loadingStatus && !settled) loadingStatus.textContent = `Gathering memories… ${pct}%`;
  };
  const tick = () => { done = Math.min(total, done + 1); updateProgress(); };

  const imagePromises = [...urls].map(url => new Promise(resolve => {
    const img = new Image();
    img.onload = () => { tick(); resolve(); };
    img.onerror = () => { tick(); resolve(); };
    img.src = url;
  }));

  const fontsPromise = (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())
    .catch(() => {})
    .then(() => { tick(); });

  const musicPromise = new Promise(resolve => {
    if (music.readyState >= 2) {
      startMusic();
      tick();
      resolve();
      return;
    }
    let finished = false;
    const doneMusic = () => {
      if (finished) return;
      finished = true;
      music.removeEventListener('canplay', doneMusic);
      music.removeEventListener('loadeddata', doneMusic);
      music.removeEventListener('error', doneMusic);
      startMusic();
      tick();
      resolve();
    };
    music.addEventListener('canplay', doneMusic, {once: true});
    music.addEventListener('loadeddata', doneMusic, {once: true});
    music.addEventListener('error', doneMusic, {once: true});
    try { music.load(); } catch (_) {}
    setTimeout(doneMusic, 5000);
  });

  const allReady = Promise.all([...imagePromises, fontsPromise, musicPromise]);
  const safety = new Promise(resolve => setTimeout(resolve, 12000));

  Promise.race([allReady, safety]).then(() => {
    if (settled) return;
    settled = true;
    done = total;
    updateProgress();
    waitForTapToBegin();
  });
}

runPreloader();
