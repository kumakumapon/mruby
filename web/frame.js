// Worker-side input and clock. VM execution is suspended at a read or frame
// boundary. A busy loop without a boundary still hits the page watchdog.
export function frameController(send, { record, tape = [] } = {}, flush, resetBudget, clock) {
  const keys = [];
  const held = new Set();
  const pressed = new Set();
  const released = new Set();
  let wake, timer, deadline, suspended, nextFrame, lastTone = -Infinity;
  let origin = performance.now();
  const elapsed = () => (suspended ?? performance.now()) - origin;

  function reset() {
    held.clear();
    pressed.clear();
    released.clear();
    keys.length = 0;
  }

  // Record the VM wait boundary, not the page's startup time. Replay events
  // for a frame before resolving that frame, even if browser timers run late.
  let turn = 0, since = 0, index = 0, recorded = 0;
  function schedule() {
    if (!wake || suspended != null) return;
    const item = tape[index];
    if (item && item.turn <= turn) {
      const due = Math.min(deadline ?? Infinity, since + item.offset);
      timer = setTimeout(() => {
        index++;
        apply(item.event);
        if (index === tape.length) send({ type: 'playback' });
        if (wake) schedule();
      }, Math.max(0, due - elapsed()));
    } else if (wake.read && keys.length) timer = setTimeout(() => wake?.finish(true), 0);
    else if (deadline != null) timer = setTimeout(() => wake?.finish(false), Math.max(0, deadline - elapsed()));
  }

  function suspend(hidden) {
    reset();
    if (hidden && suspended == null) {
      suspended = performance.now();
      clearTimeout(timer);
    } else if (!hidden && suspended != null) {
      origin += performance.now() - suspended;
      suspended = null;
      schedule();
    }
  }

  function input({ key, down, repeat, hidden, resetKeys }) {
    if (hidden != null) return suspend(hidden);
    if (index < tape.length || suspended != null) return;
    const event = { key, down, repeat, resetKeys };
    if (record && recorded++ < 12000) {
      send({ type: 'playback', item: { turn: turn || 1, offset: turn ? elapsed() - since : 0, event } });
    }
    apply(event);
  }

  function apply({ key, down, repeat, resetKeys }) {
    if (resetKeys) return reset();
    if (suspended != null || !key) return;
    if (down === false) {
      if (held.delete(key)) released.add(key);
      return;
    }
    if (!repeat && !held.has(key)) pressed.add(key);
    held.add(key);
    if (keys.length < 128) keys.push(key);
    if (wake?.read) wake.finish(true);
  }

  const aliases = { up: '\x1b[A', down: '\x1b[B', left: '\x1b[D', right: '\x1b[C',
    space: ' ', enter: '\n', escape: '\x1b', backspace: '\x7f' };
  function keyState(name, kind) {
    const key = Object.hasOwn(aliases, name) ? aliases[name] : name;
    return Number([held, pressed, released][kind]?.has(key));
  }

  let remaining;
  function waitKey(ms, sleepOnly, frame) {
    flush();
    send({ type: 'waiting' });
    pressed.clear();
    released.clear();
    if (turn && index === tape.length && tape.length) {
      // A recording can end while a key is still held.
      held.clear();
      tape = [];
      index = 0;
    }
    const recordedWait = clock?.next(ms, sleepOnly, frame);
    if (recordedWait) {
      reset();
      for (const [set, values] of [[held, recordedWait.held], [pressed, recordedWait.pressed], [released, recordedWait.released]]) {
        for (const key of values) set.add(key);
      }
      resetBudget();
      send({ type: 'awake' });
      return Promise.resolve(recordedWait.result);
    }
    const now = elapsed();
    since = now;
    turn++;
    if (frame) {
      const period = 1000 / ms;
      nextFrame = Math.max(now, (nextFrame ?? now) + period);
      deadline = nextFrame;
      keys.length = 0;
    } else {
      deadline = ms < 0 ? null : now + (remaining ?? ms);
      remaining = undefined;
      nextFrame = null;
    }
    return new Promise(resolve => {
      wake = {
        read: !sleepOnly,
        finish(consume, interrupted = false) {
          if (interrupted && !frame && deadline != null) remaining = Math.max(0, deadline - elapsed());
          clearTimeout(timer);
          wake = null;
          resetBudget();
          send({ type: 'awake' });
          const result = interrupted ? false : consume ? keys.shift() : null;
          if (clock) clock.save({ ms, sleepOnly, frame, result,
            held: [...held], pressed: [...pressed], released: [...released] });
          resolve(result);
        }
      };
      schedule();
    });
  }

  function beep(hz, ms) {
    if (elapsed() - lastTone < 35) return;
    lastTone = elapsed();
    send({ type: 'tone', hz, ms });
  }
  function interrupt() {
    if (wake) wake.finish(false, true);
  }
  return { input, suspend, interrupt, api: { waitKey, keyState, beep, elapsed: clock ? clock.elapsed : elapsed } };
}
