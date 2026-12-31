const story = document.querySelector('#story-audio');
const music = document.querySelector('#music-audio');
const voiceToggle = document.querySelector('#voice-toggle');
const musicToggle = document.querySelector('#music-toggle');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const specialVoices = [...document.querySelectorAll('.special-voice')];
const voicePool = [...document.querySelectorAll('.random-voice')];
let voiceQueue = [], currentVoice = null;
function chooseVoice() {
  if (!voiceQueue.length) {
    voiceQueue = [...voicePool];
    for (let i = voiceQueue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [voiceQueue[i], voiceQueue[j]] = [voiceQueue[j], voiceQueue[i]];
    }
    if (voiceQueue.length > 1 && voiceQueue[voiceQueue.length - 1] === currentVoice) [voiceQueue[0], voiceQueue[voiceQueue.length - 1]] = [voiceQueue[voiceQueue.length - 1], voiceQueue[0]];
  }
  const voice = voiceQueue.pop();
  voice.currentTime = 0;
  return voice;
}
let voiceEnabled = true, musicEnabled = true, scrollTimer, cueTimer;
let voiceBlocked = false, musicBlocked = false;
let lastCueAt = 0, lastCueY = -10000, cueActive = false, cueToken = 0, activeSpecial = null;
const VOICE_MAX = 0.18;
const MAX_CUE_MS = 4500;
const FADE_OUT_MS = 900;
const FADE_IN_MS = 600;
voicePool.forEach(audio => {
  audio.muted = false;
  audio.volume = VOICE_MAX;
  audio.addEventListener('timeupdate', () => {
    if (!audio.paused && Number.isFinite(audio.duration) && audio.duration > 0) {
      const remMs = (audio.duration - audio.currentTime) * 1000;
      const targetFade = Math.min(FADE_OUT_MS, Math.round(audio.duration * 350));
      if (remMs <= targetFade + 80 && fadeTargets.get(audio) !== 0) {
        if (audio === currentVoice) {
          cueActive = false;
          clearTimeout(cueTimer);
          clearTimeout(scrollTimer);
        }
        fadeOut(audio, Math.max(150, remMs));
      }
    }
  });
});
const fadeJobs = new WeakMap();
const fadeTargets = new WeakMap();
music.volume = 0.035;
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
  const result = music.play();
  if (result && result.then) result.then(() => { musicBlocked = false; musicToggle.textContent = 'Music on'; }).catch(() => {
    musicBlocked = true; musicToggle.textContent = 'Tap for music';
  });
}
startMusic();
function retryBlockedSound(event) {
  if (event.target instanceof Element && event.target.closest('button,audio,video')) return;
  if (musicBlocked && musicEnabled) startMusic();
  if (voiceBlocked && voiceEnabled && currentVoice) {
    voiceBlocked = false;
    cueActive = true;
    const token = ++cueToken;
    fadeIn(currentVoice, token);
  }
}
['pointerdown','keydown','touchstart'].forEach(type => document.addEventListener(type, retryBlockedSound, {passive:true}));
function endVoiceCue(fadeMs = FADE_OUT_MS) {
  cueActive = false;
  cueToken++;
  clearTimeout(scrollTimer); clearTimeout(cueTimer);
  if (currentVoice) fadeOut(currentVoice, fadeMs);
}
window.addEventListener('scroll', () => {
  if (!voiceEnabled) return;
  if (!cueActive) {
    if (Date.now() - lastCueAt < 10000 || Math.abs(scrollY - lastCueY) < Math.max(700, innerHeight)) return;
    cueActive = true; lastCueAt = Date.now(); lastCueY = scrollY;
    const token = ++cueToken;
    const previous = currentVoice;
    currentVoice = chooseVoice();
    if (previous && previous !== currentVoice) fadeOut(previous, 400);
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
    music.dataset.second = 'true'; music.src = 'assets/personal/music-2-room.m4a';
    if (musicEnabled) startMusic();
  }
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
  function scheduleScriptUpdate() { if (!scheduled) { scheduled = true; requestAnimationFrame(updateScriptHighlights); } }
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
