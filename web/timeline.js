const get = id => document.getElementById(id);

export function setupTimeline(restart) {
  const list = get('visits');
  const replay = get('replay-visit');
  const speed = get('auto-step');
  const message = get('trace-status');
  const chart = get('heap-trend');
  const rows = [], waits = [];
  let recording, timer, paused, busy, replaying, reached;

  function schedule() {
    clearTimeout(timer);
    if (paused && speed.value !== '0') {
      timer = setTimeout(() => get('step').click(), Number(speed.value));
    }
  }
  speed.onchange = schedule;

  function select() {
    const row = rows[Number(list.value)];
    replay.disabled = !recording || !row || row.turn > waits.length || (busy && !paused);
    get('visit-info').textContent = row ? [
      row.key + ' · 待機 ' + row.turn + ' 回 · GC ' + row.collections + ' 回',
      Math.round(row.allocated / 1024) + ' KiB', row.text || '変化なし',
      row.watch && '監視　' + row.watch, row.log && 'ログ　' + row.log
    ].filter(Boolean).join('\n') : '';
  }
  list.onchange = select;
  replay.onclick = () => {
    const end = Number(list.value) + 1;
    restart({ ...recording, exceptions: false,
      trace: { ...recording.trace, auto: false, replay: { rows: rows.slice(0, end), waits } } });
  };

  function begin(request) {
    reached = false;
    replaying = Boolean(request.trace?.replay);
    if (replaying) return;
    rows.length = waits.length = 0;
    list.replaceChildren();
    chart.hidden = true;
    for (const id of ['visit-info', 'heap-label', 'hot-lines', 'trace-status']) get(id).textContent = '';
    recording = null;
    if (!request.debug || !get('trace').checked) return;
    request.trace = {
      auto: speed.value !== '0', watch: get('data-watch').value.trim(),
      point: get('log-point').value.trim(), expr: get('log-expression').value.trim()
    };
    recording = request;
  }

  function plot() {
    chart.hidden = false;
    const ctx = chart.getContext('2d');
    const heap = rows.map(row => row.allocated);
    const min = Math.min(...heap);
    const span = Math.max(1, Math.max(...heap) - min);
    ctx.clearRect(0, 0, chart.width, chart.height);
    ctx.strokeStyle = '#7de0be';
    ctx.beginPath();
    heap.forEach((v, i) => {
      const x = i * (chart.width - 1) / Math.max(1, heap.length - 1);
      ctx.lineTo(x, 51 - (v - min) * 47 / span);
      if (i && rows[i].collections !== rows[i - 1].collections) {
        ctx.fillStyle = '#ffcf85';
        ctx.fillRect(x, 53, 2, 5);
      }
    });
    ctx.stroke();
    const tail = heap.slice(-8);
    const growing = tail.length === 8 && tail.every((v, i) => !i || v > tail[i - 1]);
    get('heap-label').textContent = 'ヒープ ' + Math.round(min / 1024) + '〜' +
      Math.round(Math.max(...heap) / 1024) + ' KiB · 黄は GC' + (growing ? ' · 8 点連続増加' : '');
  }

  function update(state, event) {
    paused = state === 'paused';
    busy = paused || state === 'running';
    for (const id of ['trace', 'data-watch', 'log-point', 'log-expression']) get(id).disabled = busy;
    if (state === 'idle') {
      if (recording) begin({});
      replay.disabled = true;
    }
    if (replaying) {
      if (!reached && (paused || !busy)) {
        reached = true;
        message.textContent = event.reason === 6 ? '選択した履歴と一致（表示範囲）' :
          '再現できませんでした。停止位置・入力・変数を確認してください。';
        if (paused) speed.value = '0';
      }
    } else if (recording && event.stats?.trace) {
      const data = event.stats.trace;
      waits.push(...data.waits);
      const fragment = document.createDocumentFragment();
      for (const row of data.rows) {
        const i = rows.push(row) - 1;
        const text = row.log ? 'ログ ' + row.log : row.text;
        fragment.append(new Option((i + 1) + '  ' + row.key + '  ' + text.slice(0, 80), i));
      }
      list.append(fragment);
      list.selectedIndex = rows.length - 1;
      if (rows.length) plot();
      get('hot-lines').textContent = data.hot.map(r =>
        r.ms.toFixed(2) + ' ms  ' + r.key + ' ×' + r.hits).join('\n');
      message.textContent = rows.length + ' 行 · ' + waits.length + ' 待機　' + data.warning;
    }
    if (paused && (event.reason !== 0 || !recording)) speed.value = '0';
    select();
    schedule();
  }
  return { begin, update, saving: () => !replaying };
}
