// Build-time editorial decisions for names without a dedicated example.
// Cross-references do not imply that the alias was tested on either VM.
const redirects = new Map([
  ['Complex#phase', 'Complex#arg'],
  ['Complex#quo', 'Complex#/'],
  ['Complex.rectangular', 'Complex.rect'],
  ['Data#to_s', 'Data#inspect'],
  ['Enumerator::Lazy#enum_for', 'Enumerator::Lazy#to_enum'],
  ['Float#quo', 'Float#/'],
  ['Kernel.iterator?', 'Kernel.block_given?'],
  ['Proc#to_s', 'Proc#inspect'],
  ['Rational#quo', 'Rational#/'],
  ['Set#to_s', 'Set#inspect'],
  ['String#dedup', 'String#-@'],
  ['Struct#to_s', 'Struct#inspect'],
  ['Time#ctime', 'Time#asctime']
]);

const internal = new Set([
  'Enumerable::NONE', 'Random#initialize', 'Struct#initialize',
  'Enumerator::Generator', 'Enumerator::Generator#each',
  'Enumerator::Yielder', 'Enumerator::Yielder#<<', 'Enumerator::Yielder#yield'
]);
const restricted = new Set([
  'NoMemoryError', 'SystemStackError', 'Kernel#`', 'Regexp#encoding',
  'Module#autoload', 'Module#autoload?', 'Kernel.srand', 'Random.srand'
]);

export function classifyGaps(names, examples) {
  const gaps = {};
  for (const name of names) {
    if (examples.has(name)) continue;
    let target = redirects.get(name);
    if (/^Fixnum[.#]/.test(name)) target = name.replace(/^Fixnum/, 'Integer');
    if (name.startsWith('Kernel#')) target = name.replace('Kernel#', 'Object#');
    if (name.startsWith('Kernel.') && !target) target = name.replace('Kernel.', 'Kernel#');

    if (target && examples.has(target)) gaps[name] = { kind: 'shared', target };
    else if (internal.has(name)) gaps[name] = { kind: 'internal' };
    else if (restricted.has(name) || name.startsWith('GC.')) gaps[name] = { kind: 'restricted' };
    else if (!/[.#]/.test(name)) gaps[name] = { kind: 'namespace' };
    else gaps[name] = { kind: 'candidate' };
  }
  return gaps;
}
