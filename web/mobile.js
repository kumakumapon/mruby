const get = id => document.getElementById(id);

// These preferences belong to the device, never to a project or shared link.
export function setupMobile(editor, screen) {
  const source = get('source');
  const nav = get('mobile-layout');
  const keys = get('ruby-keys');
  const pad = get('pad-layout');
  const divider = get('divider');
  const player = document.body.classList.contains('player');
  const compact = matchMedia('(max-width: 660px), (pointer: coarse)');
  const portrait = matchMedia('(orientation: portrait)');
  const viewport = window.visualViewport;
  let storageKey, settings, composing = false;
  const layouts = ['edit', 'result', 'both'];

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(settings)); }
    catch { /* The layout still works for this session. */ }
  }

  function show(layout) {
    if (nav.hidden) return;
    document.body.dataset.pane = layout;
    for (const button of nav.children) button.setAttribute('aria-pressed', button.dataset.pane === layout);
    if (layout !== 'edit' && document.body.classList.contains('interactive') && !get('stop').disabled) {
      get('console').focus({ preventScroll: true });
    }
  }

  function restore() {
    // A keyboard can make a portrait viewport wider than it is tall.
    if (document.activeElement === source && viewport?.height < innerHeight * .8 && storageKey) {
      source.addEventListener('blur', restore, { once: true });
      return;
    }
    storageKey = 'mruby-playground:layout:' + (portrait.matches ? 'portrait' : 'landscape');
    let value;
    try { value = JSON.parse(localStorage.getItem(storageKey)); } catch { /* private browsing */ }
    const tablet = Math.min(innerWidth, innerHeight) >= 600 && innerWidth >= 700;
    settings = {
      pane: layouts.includes(value?.pane) ? value.pane : tablet ? 'both' : 'edit',
      ratio: Number.isInteger(value?.ratio) ? Math.max(28, Math.min(70, value.ratio)) : 50,
      pad: ['left', 'right', 'bottom'].includes(value?.pad) ? value.pad : 'left'
    };
    get('terminal-keys').dataset.layout = pad.value = settings.pad;
    nav.hidden = keys.hidden = !compact.matches || player;
    screen.setMobileSplit(nav.hidden ? null : settings.ratio);
    if (nav.hidden) delete document.body.dataset.pane;
    else show(settings.pane);
  }
  restore();
  portrait.addEventListener('change', restore);
  compact.addEventListener('change', restore);
  for (const button of nav.children) button.onclick = () => {
    settings.pane = button.dataset.pane;
    save();
    show(settings.pane);
    nav.scrollIntoView({ block: settings.pane === 'result' ? 'start' : 'nearest' });
  };
  function saveRatio() {
    if (nav.hidden) return;
    settings.ratio = Number(divider.getAttribute('aria-valuenow'));
    save();
  }
  divider.addEventListener('lostpointercapture', saveRatio);
  divider.addEventListener('keydown', saveRatio);
  get('term-dialog').addEventListener('submit', () => {
    get('terminal-keys').dataset.layout = settings.pad = pad.value;
    save();
  });
  get('term-settings').addEventListener('click', () => { pad.value = settings.pad; });

  // Do not persist automatic switches or replace an explicit split view.
  function switchTo(layout) {
    if (nav.hidden || document.body.dataset.pane === 'both') return;
    show(layout);
    nav.scrollIntoView({ block: 'start' });
  }
  for (const id of ['run', 'check']) get(id).addEventListener('click', () => switchTo('result'), true);
  get('debug').addEventListener('click', () => switchTo('edit'), true);
  get('console').addEventListener('click', event => {
    if (event.target.closest('.diagnostic')) switchTo('edit');
  }, true);

  function reveal() {
    if (keys.hidden || document.activeElement !== source || composing) return;
    const style = getComputedStyle(source);
    const height = parseFloat(style.lineHeight);
    const offset = source.selectionDirection === 'backward' ? source.selectionStart : source.selectionEnd;
    const y = (source.value.slice(0, offset).split('\n').length - 1) * height + parseFloat(style.paddingTop);
    if (y < source.scrollTop) source.scrollTop = y;
    if (y + height > source.scrollTop + source.clientHeight) source.scrollTop = y + height - source.clientHeight;
    const top = source.getBoundingClientRect().top + y - source.scrollTop;
    const start = (viewport?.offsetTop ?? 0) + 8;
    const end = start + (viewport?.height ?? innerHeight) - 16;
    if (top < start) window.scrollBy(0, top - start);
    else if (top + height > end) window.scrollBy(0, top + height - end);
  }
  let frame;
  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reveal);
  }
  viewport?.addEventListener('resize', refresh);
  window.addEventListener('resize', refresh);
  source.addEventListener('compositionstart', () => { composing = true; });
  source.addEventListener('compositionend', () => { composing = false; refresh(); });
  for (const event of ['focus', 'input', 'keyup', 'click']) source.addEventListener(event, refresh);
  for (const key of ['字下げ', 'def', 'end', '@', '()', '[]', '{}', ':', '|', '=>', 'do', 'if', '#']) {
    const button = document.createElement('button');
    button.textContent = key;
    // Cancel mouse focus only. WebKit cancels the tap if pointerdown is prevented.
    button.onmousedown = e => e.preventDefault();
    button.onclick = () => {
      if (source.readOnly || composing) return;
      const start = source.selectionStart;
      if (['()', '[]', '{}'].includes(key)) {
        const text = source.value.slice(start, source.selectionEnd);
        editor.insert(key[0] + text + key[1]);
        source.setSelectionRange(start + 1, start + 1 + text.length);
      } else {
        editor.insert(key === '字下げ' ? '  ' : ['def', 'if'].includes(key) ? key + ' ' : key);
      }
      refresh();
    };
    keys.append(button);
  }
}
