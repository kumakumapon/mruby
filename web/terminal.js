import { createScreen } from './screen.js';
import { setupControls } from './controls.js';

const get = id => document.getElementById(id);
const clamp = (n, min, max, fallback) => Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : fallback;

export function terminalSettings(value) {
  const v = value || {};
  return {
    enabled: v.enabled === true && v.graphics !== true,
    graphics: v.graphics === true,
    columns: clamp(v.columns, 10, 200, 80),
    rows: clamp(v.rows, 5, 100, 25),
    font: clamp(v.font, 8, 36, 13),
    fit: v.fit === true,
    split: clamp(v.split, 28, 70, 48),
    theme: ['paper', 'green'].includes(v.theme) ? v.theme : 'night'
  };
}

export function setupTerminal(output, send, changed) {
  const mode = get('terminal');
  const graphics = get('graphics');
  const canvas = get('canvas');
  const stage = get('stage');
  stage.onclick = () => output.focus({ preventScroll: true });
  const panel = output.closest('section');
  const controls = setupControls(output, send);
  const dialog = get('term-dialog');
  const history = get('history-dialog');
  const divider = get('divider');
  const full = get('term-full');
  let settings = terminalSettings();
  let screen;
  function clear() {
    screen = createScreen(output, settings.columns, settings.rows);
    output.replaceChildren();
    canvas.width = 640;
    canvas.height = 480;
    stage.classList.remove('painted');
  }

  function resize() {
    if (!mode.checked) return;
    const auto = Math.min((output.clientWidth - 24) / settings.columns / .61,
      (output.clientHeight - 24) / settings.rows / 1.35);
    output.style.fontSize = settings.fit ? Math.max(2, Math.min(36, Math.floor(auto))) + 'px' : settings.font + 'px';
  }
  new ResizeObserver(resize).observe(output);

  let mobileSplit;
  function split(percent) {
    const ratio = Math.max(28, Math.min(70, Math.round(percent)));
    if (mobileSplit != null) mobileSplit = ratio;
    else settings.split = ratio;
    divider.setAttribute('aria-valuenow', ratio);
    document.querySelector('main').style.setProperty('--pane', ratio + 'fr');
    document.querySelector('main').style.setProperty('--other', 100 - ratio + 'fr');
  }

  function fullscreen(value) {
    panel.classList.toggle('expanded', value);
    document.body.classList.toggle('expanded', value);
    full.textContent = value ? '元に戻す' : '全画面';
    full.setAttribute('aria-pressed', value);
    if (value) output.focus();
    else if (document.fullscreenElement === panel) document.exitFullscreen().catch(() => {});
  }
  full.onclick = () => {
    const expand = !panel.classList.contains('expanded');
    fullscreen(expand);
    // The fixed layout is also the fallback in embedded and mobile browsers.
    if (expand) panel.requestFullscreen?.().catch(() => {});
  };
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) fullscreen(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && panel.classList.contains('expanded') && !dialog.open && !history.open) fullscreen(false);
  });
  get('term-stop').onclick = () => get(get('stop').disabled ? 'run' : 'stop').click();
  divider.onpointerdown = e => divider.setPointerCapture(e.pointerId);
  divider.onpointermove = e => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const left = document.querySelector('.editor').getBoundingClientRect().left;
    split(100 * (e.clientX - left) / (panel.getBoundingClientRect().right - left));
  };
  divider.onlostpointercapture = changed;
  divider.onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    split((mobileSplit ?? settings.split) + (e.key === 'ArrowLeft' ? -2 : 2));
    changed();
  };

  function apply() {
    mode.checked = settings.enabled && !mode.disabled;
    graphics.checked = settings.graphics && !graphics.disabled;
    const interactive = mode.checked || graphics.checked;
    document.body.classList.toggle('interactive', interactive);
    document.body.classList.toggle('graphics', graphics.checked);
    stage.hidden = !graphics.checked;
    get('terminal-keys').hidden = get('terminal-tools').hidden = !interactive;
    get('limit').textContent = interactive ? '入力待ちの間は時間制限なし' : '制限時間 10 秒';
    if (!interactive) fullscreen(false);
    output.dataset.theme = settings.theme;
    output.style.fontSize = '';
    split(mobileSplit ?? settings.split);
    resize();
  }
  mode.onchange = graphics.onchange = ({ target }) => {
    settings.enabled = target === mode && mode.checked;
    settings.graphics = target === graphics && graphics.checked;
    apply();
    clear();
    changed();
  };
  get('term-settings').onclick = () => {
    get('columns').value = settings.columns;
    get('rows').value = settings.rows;
    get('preset').selectedIndex = settings.columns === 80 && [25, 40].includes(settings.rows)
      ? Number(settings.rows === 40) : 2;
    get('font-size').value = settings.font;
    get('fit').checked = settings.fit;
    get('theme').value = settings.theme;
    dialog.showModal();
  };
  get('preset').onchange = () => {
    const choice = get('preset').selectedIndex;
    if (choice < 2) {
      get('columns').value = 80;
      get('rows').value = choice ? 40 : 25;
    }
  };
  get('rows').oninput = get('columns').oninput = () => { get('preset').selectedIndex = 2; };
  dialog.querySelector('form').onsubmit = () => {
    const previous = settings;
    settings = terminalSettings({ ...settings, columns: get('columns').valueAsNumber,
      rows: get('rows').valueAsNumber, fit: get('fit').checked,
      font: get('font-size').valueAsNumber, theme: get('theme').value });
    if (previous.columns !== settings.columns || previous.rows !== settings.rows) clear();
    apply();
    changed();
  };

  get('term-history').onclick = () => {
    get('history-text').value = screen.transcript();
    get('copy-text').textContent = 'コピー';
    history.showModal();
  };
  get('close-history').onclick = () => history.close();
  get('copy-text').onclick = async () => {
    try {
      await navigator.clipboard.writeText(get('history-text').value);
      get('copy-text').textContent = 'コピー済み';
    } catch {
      get('history-text').select();
      get('copy-text').textContent = '選択済み · 手動でコピー';
    }
  };
  get('save-text').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([get('history-text').value], { type: 'text/plain;charset=utf-8' }));
    a.download = 'terminal.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };

  function restore(data) {
    settings = terminalSettings(data);
    controls.forget();
    apply();
    clear();
  }
  clear();
  return {
    setMobileSplit(value) {
      mobileSplit = value;
      split(value ?? settings.split);
    },
    clear, restore, settings: () => ({ ...settings }), begin: controls.begin, playback: controls.playback, tone: controls.tone, audio: controls.audio,
    paint(pixels) {
      if (canvas.width !== pixels.width) canvas.width = pixels.width;
      if (canvas.height !== pixels.height) canvas.height = pixels.height;
      canvas.getContext('2d').putImageData(pixels, 0, 0);
      stage.classList.add('painted');
    },
    state(value) {
      const busy = value === 'running' || value === 'paused';
      controls.state(value);
      get('term-settings').disabled = busy;
      get('term-stop').textContent = busy ? '停止' : '実行';
      if (value === 'paused') fullscreen(false);
    },
    write(text, stream) {
      screen.write(text, stream);
      screen.paint();
    }
  };
}
