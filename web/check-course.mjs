import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { units, validateLesson } from './course.js';
import { reference } from './reference.js';
import { guides } from './error-help.js';
import { createGrader } from './grading.js';

globalThis.self = globalThis;
globalThis.location = { href: import.meta.url };
const { default: createVM } = await import('../build/web/linked/run.mjs');
const wasmBinary = readFileSync('build/web/linked/run.wasm');
const grade = await createGrader(options => createVM({ ...options, wasmBinary }));
const counts = [50, 30, 50, 30, 30, 10];
const titles = new Set();
let total = 0;
for (const [i, [, name, lessons]] of units.entries()) {
  assert.equal(lessons.length, counts[i], name);
  for (const lesson of lessons) {
    const { title, starter, solution, cases } = validateLesson(lesson);
    assert(!titles.has(title), 'Duplicate title: ' + title);
    titles.add(title);
    assert(new Set(cases.map(([call]) => call)).size >= 2, title);
    const results = grade(solution, cases);
    assert(results.every(r => r.ok), title + ': ' + JSON.stringify(results));
    assert(grade(starter, cases).some(r => !r.ok), 'Starter passes: ' + title);
    total += cases.length;
  }
}
for (const entry of reference) {
  if (entry.errorType) assert(guides.has(entry.errorType), 'Missing guide: ' + entry.errorType);
}
for (const [kind, [, before, after]] of guides) {
  const cases = [['1', '1']];
  assert.equal(grade(before, cases)[0].error, kind);
  assert(grade(after, cases)[0].ok, kind);
}
console.log('Course:', titles.size, 'lessons,', total, 'cases,', guides.size, 'error guides verified');
