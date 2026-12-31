import { validatePath, validateProject } from './runtime.js';
import { differences, renderDiff } from './revisions.js';
import { rubyZip } from './zip.js';

const get = id => document.getElementById(id);
const repoPattern = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const branchPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
const looksLikeSha = name => /^[a-f0-9]{40}$/i.test(name);
const validBranch = name => branchPattern.test(name) && !name.includes('..') &&
  !/\.$|\.lock$/.test(name) && !looksLikeSha(name);

// Store only a public repository, pinned paths and sources. No arbitrary URLs.
export function githubOrigin(value) {
  if (!value) return;
  const { repo, branch, sha, entry, files } = value;
  if (typeof repo !== 'string' || !repoPattern.test(repo) ||
      typeof branch !== 'string' || !validBranch(branch) ||
      typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha) ||
      (entry !== 'main.rb' && validatePath(entry)) || validateProject(files, '') ||
      files.slice(0, -1).some(f => f.path === entry)) return;
  return { repo, branch, sha, entry, files: files.map(({ path, source }) => ({ path, source })) };
}

async function head(repo, branch) {
  const response = await fetch('https://api.github.com/repos/' + repo + '/git/ref/heads/' + branch,
    { cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error('GitHub のブランチを確認できません。公開設定・通信・API 制限を確認してください。');
  const { object } = await response.json();
  if (object?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(object.sha)) throw Error('コミットを確認できません。');
  return object.sha;
}

export async function pin(files) {
  const { repo, branch } = files.at(-1);
  if (!repoPattern.test(repo) || !validBranch(branch) ||
      !files.every(f => f.repo === repo && f.branch === branch)) return;
  // Rate limits and tags must not break the existing read-only importer.
  try { return await head(repo, branch); }
  catch { return; }
}

export function setupGitHub(editor, download) {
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
      get('project-error').textContent = '同じ公開リポジトリ・ブランチの .rb を「GitHub から読込」で開いてください。タグ・SHA 指定や API 制限時は読込専用です。';
      get('project-error').scrollIntoView({ block: 'nearest' });
      return;
    }
    const { repo, branch, sha, entry } = origin;
    get('github-target').textContent = repo + ' · ' + branch + ' @ ' + sha + ' · main.rb → ' + entry;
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
          '新規ブランチ名（英数字・_・-・.）、コミット文、PR タイトル、対象ファイルを確認してください。';
        return;
      }
      get('github-fields').disabled = true;
      error.textContent = '';
      try {
        if (await head(repo, branch) !== sha) throw Error('読込後にブランチが更新されました。再読込して差分を確認してください。');
        const response = await fetch(new URL('./github_commit.py', import.meta.url));
        if (!response.ok) throw Error('送信用ツールを取得できません。');
        const script = await response.text();
        if (!dialog.open || request !== revision) return;
        const plan = { repo, branch, sha, name, message, title, body, files };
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
