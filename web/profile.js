// Attribute elapsed time to the innermost user method. The worker is isolated,
// so waits and time spent in the debugger must be subtracted explicitly.
export function createProfiler(files) {
  const totals = new Map();
  let current, start, suspended = false;
  function sample() {
    const now = performance.now();
    if (current && !suspended) current.ms += now - start;
    start = now;
  }
  return {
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
    stats(memory, allocated, live, phase, growth) {
      sample();
      return { memory, allocated, live, phase: ['ROOT', 'MARK', 'SWEEP'][phase], growth,
        methods: [...totals.values()].sort((a, b) => b.ms - a.ms) };
    }
  };
}
