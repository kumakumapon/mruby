// This file only runs at build time. The reviewed snapshot is never shipped.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const baseline = new URL('./api-baseline.json', import.meta.url);
const report = new URL('../build/web/api-diff.json', import.meta.url);

// Anonymous classes and modules in exception details contain VM addresses.
export function observation(first, second) {
  const result = {};
  for (const field of ['state', 'type', 'value', 'stdout', 'stderr', 'exception', 'message']) {
    const normalize = item => field === 'message'
      ? item[field]?.replace(/(#<(?:Class|Module)):0x[0-9a-f]+/gi, '$1:<address>')
      : item[field];
    const value = normalize(first);
    if (value !== normalize(second)) result[field] = { unstable: true };
    else if (value !== undefined && !(value === '' && ['stdout', 'stderr'].includes(field))) result[field] = value;
  }
  return result;
}

export function changes(previous, current) {
  const before = new Set(previous.api);
  const after = new Set(current.api);
  const added = current.api.filter(id => !before.has(id));
  const removed = previous.api.filter(id => !after.has(id));
  const behavior = [], inputs = [];
  const keys = new Set([...Object.keys(previous.samples), ...Object.keys(current.samples)]);
  for (const key of [...keys].sort()) {
    const from = previous.samples[key], to = current.samples[key];
    if (from?.source !== to?.source) {
      inputs.push({ key, before: from?.source ?? null, after: to?.source ?? null });
    } else if (!isDeepStrictEqual(from.result, to.result)) {
      behavior.push({ key, before: from.result, after: to.result });
    }
  }
  return { added, removed, behavior, inputs };
}

export function checkSnapshot(snapshot, update) {
  // A missing baseline must not silently approve the current VM in CI.
  const previous = JSON.parse(readFileSync(baseline, 'utf8'));
  const diff = changes(previous, snapshot);
  writeFileSync(report, JSON.stringify(diff, null, 2) + '\n');
  const headings = { added: '追加', removed: '削除', behavior: '挙動変更', inputs: '検証入力の変更' };
  const lines = [];
  for (const [kind, items] of Object.entries(diff)) {
    lines.push(headings[kind] + ' ' + items.length);
    for (const item of items) lines.push('  ' + JSON.stringify(item));
  }
  const text = lines.join('\n');
  console.log('Playground API diff (build/web/api-diff.json)\n' + text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const escaped = text.slice(0, 32000).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Playground API diff\n<pre>' + escaped +
      (text.length > 32000 ? '\n… see build log' : '') + '</pre>\n');
  }
  if (!update && Object.values(diff).some(items => items.length)) {
    throw Error('Review build/web/api-diff.json before running node web/api-index.mjs --update-baseline');
  }
}

export function saveSnapshot({ api, samples }) {
  // One line per name/probe keeps a baseline refresh reviewable in Git.
  const rows = Object.keys(samples).sort().map(key => '    ' + JSON.stringify(key) + ': ' + JSON.stringify(samples[key]));
  writeFileSync(baseline, '{\n  "api": [\n    ' + api.map(id => JSON.stringify(id)).join(',\n    ') +
    '\n  ],\n  "samples": {\n' + rows.join(',\n') + '\n  }\n}\n');
}
