import { validatePath, validateProject, maxFiles } from './runtime.js';
import { differences, renderDiff } from './revisions.js';
import { rubyZip } from './zip.js';

const get = id => document.getElementById(id);
const repoPattern = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const looksLikeSha = name => /^[a-f0-9]{40}$/i.test(name);
const validBranch = name => typeof name === 'string' && name.length <= 100 &&
  !name.startsWith('refs/') && !looksLikeSha(name) && !name.includes('..') &&
  name.split('/').every(part => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part) && !/\.$|\.lock$/.test(part));

// Keep pinned paths and sources, never credentials or arbitrary URLs.
export function githubOrigin(value) {
  if (!value) return;
  const { repo, branch, sha, entry, files, repoId } = value;
  if (typeof repo !== 'string' || !repoPattern.test(repo) || !validBranch(branch) ||
      typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha) ||
      (entry !== 'main.rb' && validatePath(entry)) || validateProject(files, '') ||
      files.slice(0, -1).some(f => f.path.normalize() === entry.normalize())) return;
  const origin = { repo, branch, sha, entry, files: files.map(({ path, source }) => ({ path, source })) };
  if (value.private !== undefined || repoId !== undefined) {
    if (value.private !== true || !Number.isSafeInteger(repoId) || repoId <= 0) return;
    return { ...origin, private: true, repoId };
  }
  return origin;
}

// Only the dedicated local picker accepts the CLI format. Discard extra fields.
export function privateProject(data) {
  const invalid = new Error('非公開 GitHub 用の github-private.json を確認してください。');
  if (data?.format !== 'mruby-github-private-v1' || !Array.isArray(data.files) ||
      !data.files.length || data.files.length > maxFiles) throw invalid;
  const { repo, branch, sha, repoId } = data;
  const files = data.files.map(file => {
    if (typeof file?.source !== 'string') throw invalid;
    return { path: file.path, source: file.source.replace(/\r\n?/g, '\n') };
  });
  const { path: entry, source } = files.shift();
  files.push({ path: 'main.rb', source });
  const github = githubOrigin({ repo, branch, sha, entry, files, private: true, repoId });
  if (!github) throw invalid;
  return { files, github };
}

function refs(repo, path) {
  return fetch('https://api.github.com/repos/' + repo + '/git/' + path,
    { cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000) });
}

async function head(repo, branch, allowMissing = false) {
  const response = await refs(repo, 'ref/heads/' + branch);
  if (allowMissing && response.status === 404) return;
  if (!response.ok) throw Error('GitHub のブランチを確認できません。公開設定・通信・API 制限を確認してください。');
  const { object } = await response.json();
  if (object?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(object.sha)) throw Error('コミットを確認できません。');
  return object.sha;
}

export async function pin(files) {
  const { repo, branch } = files.at(-1);
  if (!repoPattern.test(repo) || !validBranch(branch) ||
      !files.every(f => f.repo === repo && f.branch === branch)) return;
  // A blob URL has no delimiter between a branch and its path. A Git ref
  // cannot also be a parent of another ref, so an exact match is sufficient.
  let matches;
  try {
    const sha = await head(repo, branch, true);
    if (sha) return { branch, sha };
    if (!files.some(f => f.original.includes('/'))) return;
    const response = await refs(repo, 'matching-refs/heads/' + branch + '/');
    if (!response.ok) return;
    matches = await response.json();
  } catch { return; } // Preserve read-only imports for tags or API limits.
  const prefix = 'refs/heads/';
  const candidates = matches.filter(item => item.ref.startsWith(prefix + branch + '/'))
    .map(item => item.ref.slice(prefix.length)).filter(validBranch);
  const paths = files.map(f => branch + '/' + f.original);
  const resolved = paths.map(path => candidates.find(name => path.startsWith(name + '/')));
  if (!resolved.some(Boolean)) return;
  if (!resolved.every(name => name === resolved[0])) throw Error('同じ GitHub ブランチの URL を指定してください。');
  return { branch: resolved[0], sha: await head(repo, resolved[0]) };
}

async function helper() {
  const response = await fetch(new URL('./github_commit.py', import.meta.url));
  if (!response.ok) throw Error('GitHub 用ツールを取得できません。');
  return response.text();
}

export function setupGitHub(editor, download) {
  get('github-tool').onclick = async () => {
    try { download('github_commit.py', new Blob([await helper()], { type: 'application/octet-stream' })); }
    catch (e) { get('project-error').textContent = e.message; }
  };
  const dialog = get('github-dialog');
  const error = get('github-error');
  const submit = get('github-export');
  const list = get('github-changes');
  let revision = 0;
  dialog.onclose = () => { revision++; };
  get('github-review').onclick = () => {
    const project = editor.current();
    const origin = project.github;
    if (!origin) {
      get('project-error').textContent = '公開 GitHub の同じブランチの .rb または非公開用 JSON を読み込んでください。タグ・SHA 指定や API 制限時は読込専用です。';
      get('project-error').scrollIntoView({ block: 'nearest' });
      return;
    }
    const { repo, branch, sha, entry } = origin;
    submit.textContent = origin.private ? '非公開用の送信 ZIP を保存（送信時に照合）' : '最新版と照合して送信用 ZIP を保存';
    get('github-target').textContent = (origin.private ? '非公開 · ' : '') + repo + ' · ' + branch + ' @ ' + sha + ' · main.rb → ' + entry;
    get('github-branch').value = 'playground-' + Date.now();
    get('github-title').value = 'Update ' + entry;
    get('github-message').value = 'Update ' + entry;
    get('github-body').value = '';
    list.replaceChildren();
    error.textContent = '';
    dialog.showModal();
    const problem = validateProject(project.files, '');
    if (problem || project.files.slice(0, -1).some(f => f.path === entry)) {
      error.textContent = problem || '元のファイル名と追加ファイルが重複しています。';
      submit.disabled = true;
      return;
    }
    const changes = differences(origin, project);
    const selections = new Map();
    const selected = () => [...selections.values()].filter(item => item.box.checked);
    for (const { path } of changes) {
      if (selections.has(path)) continue;
      const before = origin.files.find(f => f.path === path)?.source ?? null;
      const after = project.files.find(f => f.path === path)?.source ?? null;
      const remote = path === 'main.rb' ? entry : path;
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.onchange = () => { submit.disabled = !selected().length; };
      label.append(box, ' ' + (before === null ? '追加' : after === null ? '削除' : '変更') + ' · ' + remote);
      list.append(label);
      selections.set(path, { box, file: { path: remote, before, after } });
    }
    const preview = document.createElement('section');
    list.append(preview);
    renderDiff(preview, changes.map(c => ({ ...c, path: selections.get(c.path).file.path })));
    submit.disabled = true;
    submit.onclick = async () => {
      const request = ++revision;
      const name = get('github-branch').value.trim();
      const message = get('github-message').value.trim();
      const title = get('github-title').value.trim();
      const body = get('github-body').value.trim();
      const files = selected().map(item => item.file);
      if (!validBranch(name) || name === branch || !message || !title || !files.length) {
        error.textContent = looksLikeSha(name) ? '40 桁の 16 進数はブランチ名に使えません。' :
          '新規ブランチ名（例 feature/demo）、コミット文、PR タイトル、対象ファイルを確認してください。';
        return;
      }
      get('github-fields').disabled = true;
      error.textContent = '';
      try {
        if (!origin.private && await head(repo, branch) !== sha) throw Error('読込後にブランチが更新されました。再読込して差分を確認してください。');
        const script = await helper();
        if (!dialog.open || request !== revision) return;
        const plan = { repo, branch, sha, name, message, title, body, files };
        if (origin.private) Object.assign(plan, { private: true, repoId: origin.repoId });
        download('github-review.zip', rubyZip([
          { path: 'changes.json', source: JSON.stringify(plan, null, 2) },
          { path: 'github_commit.py', source: script }
        ]));
      } catch (e) { if (request === revision) error.textContent = e.message; }
      finally { if (request === revision) get('github-fields').disabled = false; }
    };
    get('github-fields').disabled = false;
  };
}
