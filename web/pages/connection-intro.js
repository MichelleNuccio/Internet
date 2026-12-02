const intro = document.querySelector('#connection-intro');
const viewer = document.querySelector('#viewer');
const connect = document.querySelector('#connect');
const scene = document.querySelector('#connection-scene');
const title = document.querySelector('#connection-title');
const prefix = document.querySelector('#connection-prefix');
const prefixText = document.querySelector('#connection-prefix-text');
const suffix = document.querySelector('#connection-suffix');
const skip = document.querySelector('#skip-connection');
const sound = document.querySelector('#dial-up');
const modemPosition = document.querySelector('#modem-position');
const modemTime = document.querySelector('#modem-time');
const modemToggle = document.querySelector('#modem-toggle');

const original = 'internet';
const replacement = 'hyper';
const ending = 'net';
const prefixLength = 'inter'.length;
const typingStarts = 6;
const letterInterval = .17;
const selectionStarts = typingStarts + original.length * letterInterval;
const replacementStarts = selectionStarts + .3;
// Cue times are measured from the start of the recording, in seconds.
const cues = [
  ...Array.from(original, (_, index) => ({
    time: typingStarts + index * letterInterval,
    text: original.slice(0, index + 1),
  })),
  {time: selectionStarts, text: original, selected: true},
  ...Array.from(replacement, (_, index) => ({
    time: replacementStarts + index * letterInterval,
    text: replacement.slice(0, index + 1) + ending,
    replacing: true,
  })),
];

let animationFrame;
let nextCue = 0;
let opening = false;
let titleHold;
let titleComplete = false;

function updateTitle({text, selected = false, replacing = false}) {
  scene.hidden = false;
  const split = replacing ? text.length - ending.length : prefixLength;
  prefixText.textContent = text.slice(0, split);
  suffix.textContent = text.slice(split);
  prefix.classList.toggle('is-selected', selected);
  prefix.classList.toggle('is-replacing', replacing);
}

function trackSound() {
  if (sound.paused || opening || titleComplete) return;
  while (nextCue < cues.length && sound.currentTime >= cues[nextCue].time) {
    updateTitle(cues[nextCue++]);
  }
  if (nextCue === cues.length) {
    finishTitle();
    return;
  }
  animationFrame = requestAnimationFrame(trackSound);
}

function formatTime(seconds) {
  const whole = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function updateTimer() {
  const hasDuration = Number.isFinite(sound.duration) && sound.duration > 0;
  modemPosition.disabled = !hasDuration;
  if (hasDuration) modemPosition.max = String(sound.duration);
  modemPosition.value = String(sound.currentTime);
  modemTime.value = `${formatTime(sound.currentTime)} / ${formatTime(sound.duration)}`;
  modemPosition.setAttribute('aria-valuetext', modemTime.value);
  modemToggle.textContent = sound.paused ? 'Play' : 'Pause';
}

function finishTitle() {
  if (opening || titleComplete) return;
  titleComplete = true;
  cancelAnimationFrame(animationFrame);
  scene.hidden = false;
  title.textContent = replacement + ending;
  title.removeAttribute('aria-hidden');
  titleHold = setTimeout(() => openField(true), 350);
}

function openField(animate, focusField = true) {
  if (opening) return;
  opening = true;
  clearTimeout(titleHold);
  cancelAnimationFrame(animationFrame);
  if (!animate) sound.pause();
  if (focusField) {
    const instant = !animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (viewer.dataset.ready === 'true') {
      viewer.dispatchEvent(new CustomEvent('cube-arrival', {detail: {instant}}));
    } else {
      viewer.dataset.pendingArrival = instant ? 'instant' : 'animated';
    }
  }
  intro.hidden = true;
  viewer.inert = false;
  if (focusField) viewer.querySelector('#field').focus({preventScroll: true});
}

connect.addEventListener('click', () => {
  connect.hidden = true;
  skip.focus();
  sound.play().catch(finishTitle);
});

sound.addEventListener('play', () => {
  updateTimer();
  cancelAnimationFrame(animationFrame);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    animationFrame = requestAnimationFrame(trackSound);
  }
});

for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'pause', 'ended']) {
  sound.addEventListener(event, updateTimer);
}
modemPosition.addEventListener('input', () => {
  sound.currentTime = Number(modemPosition.value);
  if (!titleComplete && !opening) {
    nextCue = 0;
    scene.hidden = true;
  }
  updateTimer();
});
modemToggle.addEventListener('click', () => {
  if (!sound.paused) sound.pause();
  else if (!connect.hidden && !opening) connect.click();
  else sound.play().catch(finishTitle);
});

sound.addEventListener('ended', finishTitle);
sound.addEventListener('error', () => {
  if (connect.hidden) finishTitle();
});
skip.addEventListener('click', () => openField(false));
document.querySelector('#construction-position').addEventListener('input', () => openField(false, false));
intro.hidden = false;
viewer.inert = true;
updateTimer();
