"""Publish a single, content-addressed bundle below the Pages entry point."""

from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess

web = Path(__file__).resolve().parent
build = web.parent / 'build/web'
linked = build / 'linked'
site = build / 'site'
# Recheck examples on every package, including documentation-only edits.
subprocess.run(['python3', '-B', 'web/tests/github_commit_test.py'], cwd=web.parent, check=True)
subprocess.run(['node', 'web/tests/api-drift.mjs'], cwd=web.parent, check=True)
subprocess.run(['node', 'web/api-index.mjs'], cwd=web.parent, check=True)
subprocess.run(['node', 'web/check-course.mjs'], cwd=web.parent, check=True)
html = (web / 'index.html').read_bytes()
assets = [*web.glob('*.js'), *web.glob('*.css'), web / 'playground.webmanifest', web / 'gem.svg', web / 'github_commit.py']
assets.extend(linked / name for name in (
    'api-table.js', 'gems.js', 'run.mjs', 'run.wasm', 'debug.mjs', 'debug.wasm', 'legacy.mjs', 'legacy.wasm', 'LICENSES.txt'))

# Include generated files so even rebuilding the same commit with a changed
# toolchain or uncommitted edits cannot reuse a URL for different bytes.
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=web, text=True).strip()
digest = sha256(html)
for asset in sorted(assets):
    digest.update(asset.name.encode())
    digest.update(sha256(asset.read_bytes()).digest())
version = f'{commit[:12]}-{digest.hexdigest()[:16]}'

bundle = site / 'assets' / version
bundle.mkdir(parents=True, exist_ok=True)
for asset in assets:
    shutil.copyfile(asset, bundle / asset.name)
(site / 'index.html').write_bytes(html.replace(b'@VERSION@', version.encode()))
(site / 'version.json').write_text(json.dumps({'version': version}) + '\n', encoding='utf-8')
print(f'Playground build {version}')
names = sorted(asset.name for asset in assets) + ['entry.html']
shutil.copyfile(site / 'index.html', bundle / 'entry.html')
(bundle / 'files.json').write_text(json.dumps(names), encoding='utf-8')
worker = (web / 'offline.js.in').read_text(encoding='utf-8')
(site / 'offline.js').write_text(worker.replace('@VERSION@', version).replace(
    '@FILES@', json.dumps(names + ['files.json'])), encoding='utf-8')
