// Publications may reference project PNGs only, never remote resources or HTML.
const get = id => document.getElementById(id);
const fields = ['title', 'description', 'thumbnail', 'icon', 'splash'];

export function publication(value, assets) {
  if (!value) return;
  const data = {};
  for (const key of fields) {
    const text = value[key];
    if (typeof text !== 'string' || !text) continue;
    if (key === 'title' || key === 'description') data[key] = text.slice(0, key === 'title' ? 80 : 2000);
    else if (assets.some(a => a.name === text && /\.png$/i.test(text))) data[key] = text;
  }
  if (value.intro === true) data.intro = true;
  return Object.keys(data).length ? data : undefined;
}

function image(project, key) {
  const png = project.assets.find(a => a.name === project.publication?.[key]);
  return png ? 'data:image/png;base64,' + png.data : '';
}

export function setupPublication(editor) {
  const form = get('publication');
  const preview = get('cover-preview');
  function update() {
    const values = Object.fromEntries(fields.map(key => [key, get('work-' + key).value]));
    editor.setPublication({ ...values, intro: get('work-intro').checked });
    show(editor.current());
  }
  function show(project) {
    const url = image(project, 'thumbnail');
    preview.hidden = !url;
    if (url) preview.src = url;
    else preview.removeAttribute('src');
  }
  form.oninput = update;
  return () => {
    const project = editor.current();
    for (const key of fields) {
      const input = get('work-' + key);
      if (input.tagName === 'SELECT') {
        input.replaceChildren(new Option('なし', ''));
        for (const { name } of project.assets) {
          if (/\.png$/i.test(name)) input.add(new Option(name, name));
        }
      }
      input.value = project.publication?.[key] ?? '';
    }
    get('work-intro').checked = !!project.publication?.intro;
    show(project);
  };
}

export function presentation(project) {
  const data = project.publication;
  if (!data) return { splash: '', decorate: head => head, pages: [] };
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const title = '<title>' + escape(data.title || 'mruby Wasm Playground') + '</title>';
  const icon = image(project, 'icon');
  const head = title + (icon ? '<link rel="icon" href="' + icon + '"><link rel="apple-touch-icon" href="' + icon + '">' : '');
  const card = key => {
    const url = image(project, key);
    return (url ? '<img style="max-width:100%;max-height:40vh" alt="" src="' + url + '">' : '') +
      '<h1>' + escape(data.title || 'mruby') + '</h1><p style="white-space:pre-wrap">' +
      escape(data.description || '') + '</p>';
  };
  const style = 'background:#12151c;color:#eef5ff;text-align:center;padding:2rem;font-family:sans-serif;overflow-wrap:anywhere';
  const splash = data.intro || data.splash
    ? '<dialog id="launch-screen" style="' + style + ';width:min(90vw,36rem);max-height:90vh;overflow:auto">' +
      card(data.splash ? 'splash' : 'thumbnail') + '<form method="dialog"><button>実行画面へ</button></form></dialog>' : '';
  const about = '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    head + '<body style="' + style + '">' + card('thumbnail') +
    '<a style="color:#9ec8fc" href="./index.html">作品を開く →</a></body></html>';
  return { splash, decorate: start => start.replace(/<title>.*?<\/title>/, () => head),
    pages: [{ path: 'about.html', source: about }] };
}
