// Run without a compiler or browser. In particular, a disappearing method
// must not be kept alive by a same-named example or a legacy VM.
import assert from 'node:assert/strict';
import { changes, observation } from '../api-drift.mjs';

const normal = { state: '成功', type: 'Integer', value: '1', stdout: '', stderr: '' };
const failure = { state: '例外', exception: 'NameError', message: 'missing #<Class:0xabc>' };
const sample = (source, result) => ({ source, result: observation(result, result) });
const before = {
  api: ['A', 'A#old'],
  samples: {
    'A#old normal': sample('a.old', normal),
    'A invalid': sample('bad', failure),
    'A normal': sample('a', normal)
  }
};
const after = {
  api: ['A', 'A#new'],
  samples: {
    'A#old normal': sample('a.old', failure),
    'A invalid': sample('bad', { ...failure, exception: 'TypeError' }),
    'A normal': sample('a + 1', { ...normal, value: '2' })
  }
};
assert.deepEqual(changes(before, before), { added: [], removed: [], behavior: [], inputs: [] });
const diff = changes(before, after);
assert.deepEqual(diff.added, ['A#new']);
assert.deepEqual(diff.removed, ['A#old']);
assert.deepEqual(diff.behavior.map(item => item.key), ['A invalid', 'A#old normal']);
assert.deepEqual(diff.inputs, [{ key: 'A normal', before: 'a', after: 'a + 1' }]);
for (const field of ['value', 'type', 'stdout', 'stderr']) {
  const changed = sample('a', { ...normal, [field]: 'other' });
  const result = changes(before, { ...before, samples: { ...before.samples, 'A normal': changed } });
  assert.equal(result.behavior.length, 1, field);
}
assert.deepEqual(observation(failure, failure), observation(failure, { ...failure, message: 'missing #<Class:0x123>' }));
assert.deepEqual(observation(normal, { ...normal, value: '2' }).value, { unstable: true });
console.log('PASS API inventory, behavior, inputs and unstable fields');
