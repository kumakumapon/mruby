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
html = (web / 'index.html').read_bytes()
assets = [*web.glob('*.js'), *web.glob('*.css')]
assets.extend(linked / name for name in (
    'gems.js', 'run.mjs', 'run.wasm', 'debug.mjs', 'debug.wasm', 'LICENSES.txt'))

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
