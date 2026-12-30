// Attribute elapsed time to the innermost user method. The worker is isolated,
// so waits and time spent in the debugger must be subtracted explicitly.
export function createProfiler(files, options, evaluate, progress) {
  const trace = options && timeline(options, evaluate, progress);
  const totals = new Map();
  let current, start, suspended = false;
  function sample() {
    const now = performance.now();
    if (current && !suspended) current.ms += now - start;
    if (!suspended) trace?.charge(now - start);
    start = now;
  }
  return {
    clock: trace?.clock,
    visit(...args) {
      sample();
      const result = trace.visit(...args, current?.name);
      start = performance.now();
      return result;
    },
    enter(index, name) {
      sample();
      const file = files[index].path;
      const key = file + ':' + name;
      if (!totals.has(key) && totals.size < 64) totals.set(key, { file, name, ms: 0 });
      current = totals.get(key);
    },
    suspend(value) {
      sample();
      suspended = value;
    },
    stats(memory, allocated, live, phase, growth, collections) {
      sample();
      return { collections, trace: trace?.drain(), memory, allocated, live, phase: ['ROOT', 'MARK', 'SWEEP'][phase], growth,
        methods: [...totals.values()].sort((a, b) => b.ms - a.ms) };
    }
  };
}

// Visits happen before the first instruction of each user line. No Ruby
// callbacks are invoked while the VM's fetch hook is active.
function timeline(options, evaluate, progress) {
  const rows = [], waits = [], totals = new Map(), scopes = new Map();
  let count = 0, time = 0, turn = 0, size = 0, warning = '', current;
  let replay = options.replay;
  const clock = {
    elapsed: () => time,
    next(ms, sleepOnly, frame) {
      if (!replay) return;
      const wait = replay.waits[turn];
      if (!wait || ms !== wait.ms || frame !== wait.frame || sleepOnly !== wait.sleepOnly) {
        throw new Error('入力待ちが記録と異なります。再現を中止しました。');
      }
      clock.save(wait);
      return wait;
    },
    save(wait) {
      turn++;
      time += wait.frame ? 1000 / wait.ms : wait.result == null ? Math.max(0, wait.ms) : 0;
      if (turn <= 2048 && (size += JSON.stringify(wait).length) <= 65536) waits.push(wait);
      else warning = '入力の記録上限を超えました。以降は再現できません。';
    }
  };
  function visit({ file, line, locals }, depth, allocated, collections, method) {
    if (++count > 4096) {
      warning = '4096 行で記録・データ監視・ログを終了しました。';
      current = null;
      return 0;
    }
    const key = file + ':' + line;
    if (!totals.has(key) && totals.size < 512) totals.set(key, { key, ms: 0, hits: 0 });
    current = totals.get(key);
    if (current) current.hits++;
    const scope = file + ':' + depth + ':' + method;
    const prev = scopes.get(scope);
    const values = new Map();
    const changes = [];
    let partial = false;
    function walk(nodes, prefix) {
      for (const item of nodes) {
        if (values.size >= 64) { partial = true; break; }
        const path = prefix + item.name;
        const value = item.value + (item.ref ? ' #' + item.ref : '');
        values.set(path, value);
        if (prev?.values.get(path) !== value) changes.push(path + '=' + value);
        if (item.partial) partial = true;
        if (item.children) walk(item.children, path + (item.value.startsWith('Array(') ? '' : '.'));
      }
    }
    walk(locals, '');
    function read(expr) {
      try { return evaluate(expr, locals); }
      catch (error) { return '⚠ ' + error.message; }
    }
    const watch = options.watch && read(options.watch);
    const changed = watch && prev && watch !== prev.watch && !watch.startsWith('⚠') && !prev.watch.startsWith('⚠');
    if (scopes.size >= 64 && !prev) scopes.delete(scopes.keys().next().value);
    scopes.set(scope, { values, watch });
    const log = options.point === key ? (options.expr ? read(options.expr) : '通過') : '';
    const delta = changes.join('  ');
    const text = delta.slice(0, 384) + (partial || delta.length > 384 ? ' …' : '');
    const row = { key, depth, turn, text, watch, log, allocated, collections };
    rows.push(row);
    if (replay) {
      const expected = replay.rows[count - 1];
      if (['key', 'depth', 'turn', 'text', 'watch', 'log'].some(k => row[k] !== expected[k])) {
        replay = null;
        return 7;
      }
      if (count < replay.rows.length) return -1;
      replay = null;
      return 6;
    }
    // Keep a bounded prefix even if Stop terminates the Worker mid-loop.
    if (count === 1 || count % 64 === 0) progress(drain());
    return changed ? 5 : 0;
  }
  function drain() {
    return { rows: rows.splice(0), waits: waits.splice(0), warning,
      hot: [...totals.values()].sort((a, b) => b.ms - a.ms).slice(0, 8) };
  }
  return { clock, visit, drain, charge(ms) { if (current) current.ms += ms; } };
}
