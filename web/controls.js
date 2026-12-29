import { createMixer } from './game-audio.js';

const mapping = { ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D',
  Enter: '\n', Escape: '\x1b', Backspace: '\x7f' };

export function setupControls(output, send) {
  const get = id => document.getElementById(id);
  const pad = get('terminal-keys');
  const sources = new Map();
  const recording = get('record-input');
  const replay = get('play-input');
  const gamepad = get('gamepad');
  let active = false, playing = false, recordingNow = false, hidden = false;
  let audio, mixer, paused = false, tape = [], request;

  function playback({ item }) {
    if (item && recordingNow) {
      tape.push(item);
      if (tape.length === 12000) get('tape-status').textContent = '記録上限';
    } else if (!item) {
      playing = false;
      get('tape-status').textContent = '再生完了';
    }
  }

  // Several physical inputs can hold the same logical button.
  function press(source, key, repeat = false) {
    if (!active || playing || hidden || !key) return;
    if (sources.has(source)) {
      if (repeat) send({ key, repeat });
      return;
    }
    if (![...sources.values()].includes(key)) send({ key, down: true });
    sources.set(source, key);
  }
  function release(source) {
    const key = sources.get(source);
    sources.delete(source);
    if (key && ![...sources.values()].includes(key)) send({ key, down: false });
  }
  function reset() {
    sources.clear();
    if (active && !playing) send({ resetKeys: true });
  }

  output.addEventListener('keydown', event => {
    if (!active || event.metaKey || event.altKey || event.isComposing) return;
    const key = event.ctrlKey ? { c: '\x03', d: '\x04' }[event.key] :
      mapping[event.key] || (Array.from(event.key).length === 1 ? event.key : null);
    if (typeof key !== 'string') return;
    event.preventDefault();
    if (!event.repeat || sources.has(event.code || key)) press(event.code || key, key, event.repeat);
  });
  window.addEventListener('keyup', e => release(e.code || mapping[e.key] || e.key));
  window.addEventListener('blur', reset);
  output.addEventListener('blur', () => {
    for (const id of sources.keys()) if (typeof id === 'string') release(id);
  });

  for (const button of pad.querySelectorAll('button')) {
    const key = mapping[button.dataset.key] || button.dataset.key;
    button.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      output.focus({ preventScroll: true });
      press(e.pointerId, key);
      button.classList.add('held');
    };
    button.onlostpointercapture = button.onpointerup = button.onpointercancel = e => {
      release(e.pointerId);
      button.classList.remove('held');
    };
    button.onclick = e => {
      if (!e.detail) { press('click', key); release('click'); }
      output.focus({ preventScroll: true });
    };
  }

  function pollPad() {
    const data = gamepad.checked ? Array.from(navigator.getGamepads?.() || []).find(Boolean) : null;
    const axes = data?.axes || [];
    const values = [axes[0] < -.5, axes[0] > .5, axes[1] < -.5, axes[1] > .5];
    const keys = [mapping.ArrowLeft, mapping.ArrowRight, mapping.ArrowUp, mapping.ArrowDown,
      ' ', 'x', 'p', '\n'];
    [14, 15, 12, 13, 0, 1, 9, 8].forEach((index, i) => {
      if (values[i] || data?.buttons[index]?.pressed) press('pad' + i, keys[i]);
      else release('pad' + i);
    });
  }

  function step() {
    if (!active || hidden) return;
    if (!playing && document.activeElement === output) {
      try { pollPad(); } catch { gamepad.checked = false; }
    }
    request = requestAnimationFrame(step);
  }

  function freeze(value) {
    if (hidden === value) return;
    hidden = value;
    if (hidden) {
      reset();
      cancelAnimationFrame(request);
      audio?.suspend().catch(() => {});
    } else {
      if (active) {
        if (get('sound').checked) audio?.resume().catch(() => {});
        step();
      }
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    freeze(paused || document.hidden);
    send({ hidden: document.hidden });
  });

  function begin(assets = []) {
    const status = get('audio-status');
    status.textContent = '';
    paused = false;
    playing = replay.checked && tape.length > 0;
    recordingNow = recording.checked && !playing;
    if (recordingNow) tape = [];
    get('tape-status').textContent = playing ? '再生中' : recordingNow ? '● 記録中' : '';
    if (get('sound').checked && window.AudioContext) {
      try {
        audio ??= new AudioContext();
        audio.resume().catch(() => { get('sound').checked = false; });
        mixer = createMixer(audio, assets, status);
      } catch { get('sound').checked = false; }
    }
    active = true;
    hidden = false;
    step();
    return { record: recordingNow, tape: playing ? tape : [] };
  }

  function state(value) {
    if (!active) return;
    if (value === 'paused' || value === 'running') {
      paused = value === 'paused';
      freeze(paused || document.hidden);
      return;
    }
    cancelAnimationFrame(request);
    mixer?.close();
    mixer = null;
    sources.clear();
    active = playing = recordingNow = false;
    recording.checked = replay.checked = false;
    replay.disabled = !tape.length;
    get('tape-status').textContent = tape.length ? '記録あり' : '';
  }

  get('forget-input').onclick = forget;
  function forget() {
    tape = [];
    replay.checked = recording.checked = false;
    replay.disabled = true;
    get('tape-status').textContent = '';
  }
  recording.onchange = () => { replay.checked = false; };
  replay.onchange = () => { recording.checked = false; };

  function tone({ hz, ms }) {
    if (!audio || audio.state !== 'running' || !get('sound').checked) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = hz;
    gain.gain.value = .06;
    gain.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + ms / 1000);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + ms / 1000);
  }
  return { begin, state, tone, forget, playback, audio: event => mixer?.command(event) };
}
