"""Measure a deployed Playground. Only built-in fixed programs, fresh browser contexts."""
import argparse
from datetime import datetime, timezone
import json
import os
import re
from statistics import median
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright


LOOP = "i = 0\nwhile i < 10000\n  i += 1\nend\nputs i"

# DOMContentLoaded follows the app's module setup. Use the browser clock for both
# navigation and execution so protocol round trips don't inflate timings.
TIMING = """
window.measureRun = mode => new Promise((resolve, reject) => {
  const start = performance.now();
  const get = id => document.getElementById(id);
  let stops = 0;
  const observer = new MutationObserver(() => {
    const state = document.body.dataset.state;
    if (state === 'paused' && mode === 'debug' && ++stops === 1) {
      get('continue').click();
      return;
    }
    if (state === 'running') return;
    observer.disconnect();
    clearTimeout(timer);
    if (state !== 'done' || stops !== Number(mode === 'debug')) {
      reject(Error(state + ' ' + get('console').textContent));
      return;
    }
    resolve({start, end: performance.now(), output: get('console').textContent.trim()});
  });
  observer.observe(document.body, {attributes: true, attributeFilter: ['data-state']});
  const timer = setTimeout(() => {
    observer.disconnect();
    reject(Error('Execution timed out: ' + mode));
  }, 30000);
  get(mode).click();
});
window.addEventListener('DOMContentLoaded', () => {
  window.firstRun = window.measureRun('run');
}, {once: true});
"""


def wasm_sizes(url, version):
    # Independent HTTP GETs, no browser cache or automatic decompression.
    result = {}
    for name in ('run', 'debug', 'legacy'):
        request = Request(f'{url}assets/{version}/{name}.wasm', headers={'Accept-Encoding': 'gzip'})
        with urlopen(request, timeout=45) as response:
            assert response.headers.get_content_type() == 'application/wasm'
            result[name] = {'encoding': response.headers.get('Content-Encoding', 'identity'),
                            'body_bytes': len(response.read())}
    return result


def sample(browser, url, version, fallback=False):
    context = browser.new_context(service_workers="block")
    try:
        page = context.new_page()
        if fallback:
            page.add_init_script("delete WebAssembly.Suspending; delete WebAssembly.promising;")
        page.add_init_script(TIMING)
        response = page.goto(url, timeout=60000)
        assert response.ok
        loc = page.locator
        assert loc("#app").get_attribute("src") == f"./assets/{version}/app.js"
        first = page.evaluate("window.firstRun")
        assert first["output"] == "42", first
        debug = loc("#debug").is_enabled()
        result = {"ready_ms": first["start"], "first_output_ms": first["end"], "debug": debug}
        if fallback:
            assert not debug
        if not debug:
            expect(loc("#unsupported")).to_be_visible()
        else:
            loc('#gutter button[data-line="3"]').click()
            loc("#debug").click()
            expect(loc("body")).to_have_attribute("data-state", "paused", timeout=30000)
            expect(loc("#location")).to_contain_text("main.rb:3")
            expect(loc("#console")).to_be_empty()
            expect(loc("#locals")).to_contain_text("42")
            loc("#continue").click()
            expect(loc("body")).to_have_attribute("data-state", "done")
            expect(loc("#console")).to_have_text("42")
            loc('#gutter button[data-line="3"]').click()

        loc("#source").fill(LOOP)
        expect(loc("#source")).to_have_value(LOOP)
        for mode in (["run", "debug"] if debug else ["run"]):
            timing = page.evaluate("mode => window.measureRun(mode)", mode)
            assert timing["output"] == "10000", timing
            result[mode + "_ms"] = timing["end"] - timing["start"]
        return result
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="https://kumakumapon.github.io/mruby/")
    parser.add_argument("--browser", choices=["chromium", "firefox", "webkit"], required=True)
    parser.add_argument("--executable-path")
    parser.add_argument("--samples", type=int, default=3)
    parser.add_argument("--commit", help="Require this commit (first 12 hex characters)")
    args = parser.parse_args()
    if args.samples < 1 or not args.url.endswith("/"):
        parser.error("Use a positive sample count and a URL ending with /")
    with urlopen(args.url + "version.json", timeout=30) as response:
        version = json.load(response)["version"]
    assert re.fullmatch("[0-9a-f]{12}-[0-9a-f]{16}", version)
    if args.commit:
        assert version.startswith(args.commit[:12] + "-"), version
    report = {"url": args.url, "version": version, "utc": datetime.now(timezone.utc).isoformat(),
              "browser": args.browser, "wasm": wasm_sizes(args.url, version)}
    proxy = os.getenv("PLAYWRIGHT_PROXY")
    with sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable_path,
                                                   proxy={"server": proxy} if proxy else None)
        report["browser_version"] = browser.version
        samples = [sample(browser, args.url, version) for _ in range(args.samples)]
        assert all(item.keys() == samples[0].keys() for item in samples)
        report["samples"] = samples
        report["median"] = {k: round(median(row[k] for row in samples), 1)
                            for k in samples[0] if k.endswith("_ms")}
        report["simulated_no_jspi"] = sample(browser, args.url, version, fallback=True)
        browser.close()
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
