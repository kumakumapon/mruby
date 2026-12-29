import { basics, objects } from './course-basics.js';
import { collections, algorithms } from './course-data.js';
import { debugging, games } from './course-practice.js';

// Published numbers are stable progress keys. Append new problems within each unit.
export const units = [
  ['basic', '基本文法', basics],
  ['object', 'クラス・オブジェクト指向', objects],
  ['data', '配列・ハッシュ・文字列', collections],
  ['algorithm', 'アルゴリズム', algorithms],
  ['debug', 'デバッグ演習', debugging],
  ['game', 'ゲーム制作', games]
];

export const format = 'mruby-lesson-v1';
export const maxFile = 128 * 1024;

export function validateLesson(value) {
  function field(s, max) {
    if (typeof s !== 'string' || !s.trim() || s.includes('\0') || s.length > max) {
      throw new Error('教材の各欄に上限内の文字列を入力してください。空欄や NUL 文字は使えません。');
    }
    return s;
  }
  const { title, problem, starter, solution, explanation, hints, cases } = value ?? {};
  if (!Array.isArray(hints) || hints.length !== 2 || !Array.isArray(cases) ||
      cases.length < 1 || cases.length > 10) throw new Error('ヒントは 2 件、テストは 1〜10 件必要です。');
  return {
    title: field(title, 80), problem: field(problem, 2048),
    starter: field(starter, 8192), solution: field(solution, 8192),
    explanation: field(explanation, 2048), hints: hints.map(s => field(s, 512)),
    cases: cases.map(pair => {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('テストの形式が不正です。');
      return pair.map(s => field(s, 512));
    })
  };
}
