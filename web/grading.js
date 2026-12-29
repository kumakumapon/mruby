// Used by both the study worker and the build-time course checks.
// Each run_ruby opens a new VM. The answer and test have separate local scopes.
export async function createGrader(createVM) {
  const encode = new TextEncoder();
  const decode = new TextDecoder();
  const pack = value => encode.encode(value + '\0');
  let output, bytes, passed, line, error;
  function write(s) {
    bytes += encode.encode(s).length;
    if (bytes > 65536) throw new Error('採点中の出力の上限（64 KiB）を超えました。');
    output += s;
  }
  const vm = await createVM({
    writeBytes(buffer) { write(decode.decode(buffer)); },
    printErr(s) { write(s + '\n'); },
    syntaxError(path, row, column, reason) {
      if (path === 'answer.rb') line = row;
      error = 'SyntaxError';
      write(path + ':' + row + ':' + column + ' ' + reason + '\n');
    },
    // Never accept stdout as evidence of success.
    comparison(raised, type, value) {
      if (raised) error = type;
      passed = !raised && type === 'TrueClass' && value === 'true';
    }
  });
  return (source, cases) => {
    bytes = 0;
    return cases.map(([call, expected]) => {
      output = error = '';
      line = 0;
      passed = false;
      const test = 'want = (\n' + expected + '\n)\ngot = (\n' + call + '\n)\n' +
        'if want == got\n  true\nelse\n  puts "期待値 " + want.inspect + " / 実際 " + got.inspect\n  false\nend';
      const status = vm.ccall('run_ruby', 'number',
        ['number', 'array', 'array', 'array', 'array', 'number', 'number', 'number'],
        [2, pack('answer.rb\0main.rb'), pack(source + '\0' + test), pack(''), pack(''), 0, 0, 0]);
      if (status && !line) line = Number(output.match(/^answer\.rb:(\d+)/m)?.[1]) || 0;
      return { ok: !status && passed, output, line, error };
    });
  };
}
