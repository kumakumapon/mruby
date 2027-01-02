"""Exercise the built mruby playground under its Pages subpath, or pass --url."""

import argparse
from contextlib import contextmanager, nullcontext
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory
from threading import Thread
from time import perf_counter
from urllib.parse import urlsplit
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

from playwright.sync_api import expect, sync_playwright


SITE = Path(__file__).resolve().parents[2] / "build/web/site"


class SiteServer(ThreadingHTTPServer):
    # Module imports and both comparison VMs can open connections together.
    request_queue_size = 64


class SiteHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        # The simulated releases can have identical lengths and timestamps
        # within HTTP's one-second resolution. Never issue a stale 304.
        if urlsplit(self.path).path.endswith(("/", "/index.html", "/offline.js", "/version.json")):
            del self.headers["If-Modified-Since"]
        return super().send_head()

    def do_GET(self):
        # check_offline takes down the origin by moving its document root.
        # Close the connection without sending an HTTP response, even to a
        # service worker that can still reach the network in browser emulation.
        if not Path(self.directory).is_dir():
            self.close_connection = True
            return
        super().do_GET()

    def translate_path(self, path):
        path = urlsplit(path).path
        if not path.startswith("/mruby/"):
            return str(Path(self.directory) / ".missing")
        return super().translate_path(path[len("/mruby"):])

    def log_message(self, *args):
        pass


@contextmanager
def serve(site=SITE):
    if not (site / "index.html").is_file():
        raise FileNotFoundError(f"Build {site} before testing.")
    if site == SITE:
        version = json.loads((site / "version.json").read_text())["version"]
        for wasm in (site / "assets" / version).glob("*.wasm"):
            print(f"{wasm.name}: {wasm.stat().st_size:,} bytes")

    def handler(*args):
        return SiteHandler(*args, directory=str(site))

    with SiteServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/mruby/"
        finally:
            server.shutdown()


def click(page, button, state):
    page.locator("#" + button).click()
    expect(page.locator("body")).to_have_attribute("data-state", state, timeout=15_000)


def check_updates(browser, debug):
    # Serve the previous release, then deploy the real bundle while a tab is open.
    current = json.loads((SITE / "version.json").read_text())["version"]
    old = "000000000000-0000000000000000"
    html = (SITE / "index.html").read_text(encoding="utf-8")
    cached = html.replace(current, old)
    with TemporaryDirectory() as directory:
        root = Path(directory)
        assets = root / "assets"
        for version in (old, current):
            shutil.copytree(SITE / "assets" / current, assets / version)
        (root / "index.html").write_text(cached, encoding="utf-8")
        (root / "version.json").write_text(json.dumps({"version": old}), encoding="utf-8")
        with serve(root) as url:
            context = browser.new_context()
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            requests = []
            context.on("request", lambda r: requests.append(r.url))
            with page.expect_response("**/version.json?*"):
                page.goto(url)
            notice = page.locator("#update-notice")
            apply = page.locator("#apply-update")
            source = page.locator("#source")
            expect(notice).not_to_be_visible()
            source.fill('puts "before"')
            if debug:
                page.locator('#gutter button[data-line="1"]').click()
                click(page, "debug", "paused")

            (root / "index.html").write_text(html, encoding="utf-8")
            (root / "version.json").write_bytes((SITE / "version.json").read_bytes())
            page.evaluate("window.dispatchEvent(new Event('focus'))")
            expect(notice).to_be_visible()
            if debug:
                expect(apply).to_be_disabled()
                expect(page.locator("body")).to_have_attribute("data-state", "paused")
                click(page, "continue", "done")
            page.locator("#later").click()
            expect(notice).not_to_be_visible()
            expect(page.locator("#show-update")).to_be_visible()
            # An old tab must request only its own Worker and VM, even after a deploy.
            click(page, "run", "done")
            expect(page.locator("#console")).to_have_text("before")
            assert not any("/assets/" + current + "/" in target for target in requests)
            page.locator("#show-update").click()
            expect(apply).to_be_enabled()

            # A failed flush must leave the live editor and its draft intact.
            page.evaluate("""() => {
                window.originalSetItem = Storage.prototype.setItem;
                Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
            }""")
            source.fill('puts "unsaved"')
            apply.click()
            expect(notice).to_contain_text("更新を中止")
            expect(source).to_have_value('puts "unsaved"')
            page.evaluate("() => { Storage.prototype.setItem = window.originalSetItem; }")
            # Exercise the update click within the normal autosave debounce window.
            requests.clear()
            with page.expect_navigation():
                page.evaluate("""() => {
                    const editor = document.getElementById('source');
                    editor.value = 'puts "restored"';
                    editor.dispatchEvent(new Event('input'));
                    document.getElementById('apply-update').click();
                }""")
            expect(source).to_have_value('puts "restored"')
            expect(notice).not_to_be_visible()
            expect(page.locator("#console")).to_be_empty()
            assert url + "?refresh=" + current in requests
            assert not any("/assets/" + old + "/" in target for target in requests)
            assert page.url == url
            click(page, "run", "done")
            expect(page.locator("#console")).to_have_text("restored")
            assert not errors, errors
            context.close()

            # Remove the old release while another editor is open. Starting the
            # VM must offer the update instead of falling back to a different VM.
            page = browser.new_page()
            page.route(url, lambda route: route.fulfill(content_type="text/html", body=cached))
            page.goto(url)
            page.locator("#later").click()
            (assets / old / "worker.js").rename(root / "removed-worker.js")
            click(page, "run", "error")
            expect(page.locator("#update-notice")).to_contain_text("実行環境")
            page.close()

            # Pages may evict the old bundle before a cached index.html expires.
            page = browser.new_page()
            stale = cached.replace(old, "111111111111-1111111111111111")
            page.route(url, lambda route: route.fulfill(content_type="text/html", body=stale))
            page.goto(url, wait_until="commit")
            expect(page.locator("#run")).to_be_enabled(timeout=10_000)
            assert current in page.locator("#app").get_attribute("src")
            page.close()
    print("PASS version isolation, update notification, save guard and stale entry recovery")


def check_enhanced_terminal(browser, url):
    page = browser.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    mode = page.locator("#terminal")
    mode.check()
    config = page.locator("#term-settings")
    apply = page.locator('#term-dialog button[value="save"]')
    source = page.locator("#source")
    out = page.locator("#console")
    divider = page.locator("#divider")
    divider.press("ArrowRight")
    expect(divider).to_have_attribute("aria-valuenow", "50")
    config.click()
    page.locator("#preset").select_option(label="80×40")
    expect(page.locator("#rows")).to_have_value("40")
    page.locator("#columns").fill("30")
    page.locator("#rows").fill("8")
    page.locator("#theme").select_option("green")
    page.locator("#font-size").fill("16")
    apply.click()
    page.reload()
    expect(mode).to_be_checked()
    expect(out).to_have_css("font-size", "16px")
    expect(out).to_have_attribute("data-theme", "green")
    expect(divider).to_have_attribute("aria-valuenow", "50")
    source.fill(r'''print "日ｶé👩‍💻X\e[7G\e[38;5;196;48;2;1;2;3mY\e[0m"
print "\e[s\e[3;4HA\e[1DB\e[u!"''')
    click(page, "run", "done")
    assert out.text_content() == "日ｶé👩‍💻Y!\n\n   B", out.text_content()
    color = out.locator("span").filter(has_text="Y")
    expect(color).to_have_css("color", "rgb(255, 0, 0)")
    expect(color).to_have_css("background-color", "rgb(1, 2, 3)")
    source.fill("15.times { |n| puts n }")
    click(page, "run", "done")
    assert out.text_content().startswith("8\n")
    page.locator("#term-history").click()
    log = page.locator("#history-text").input_value()
    assert log.startswith("0\n1\n") and log.endswith("14\n")
    with page.expect_download() as save:
        page.locator("#save-text").click()
    assert Path(save.value.path()).read_text() == log
    page.locator("#close-history").click()
    page.locator("#term-full").click()
    expect(page.locator(".output")).to_have_class("output expanded")
    page.locator("#term-full").click()
    expect(page.locator(".output")).to_have_class("output")

    # Exercise both edges of a chord, and replay the recorded input.
    config.click()
    page.locator("#record-input").check()
    page.locator("#fit").check()
    apply.click()
    source.fill('''Terminal.clear
Terminal.draw(0, 0, "ready", :green)
Terminal.refresh
loop do
  Terminal.wait_frame(60)
  puts "chord" if Terminal.key_down?(:left) && Terminal.key_pressed?("x")
  break if Terminal.key_released?(:left)
end
puts "done"''')
    click(page, "run", "running")
    expect(out).to_contain_text("ready")
    page.keyboard.down("ArrowLeft")
    page.keyboard.down("x")
    expect(out).to_contain_text("chord")
    page.keyboard.up("x")
    page.keyboard.up("ArrowLeft")
    expect(out).to_contain_text("done")
    config.click()
    page.locator("#play-input").check()
    apply.click()
    click(page, "run", "running")
    expect(out).to_contain_text("done")
    expect(out).to_contain_text("chord")

    # Substitute the physical controller and audio destination in headless CI.
    page.evaluate("""() => {
        window.pressed = [];
        window.notes = [];
        Object.defineProperty(navigator, 'getGamepads', {
            value: () => [{ axes: [0, 0], buttons: pressed.map(i => ({pressed: i})) }]
        });
        window.AudioContext = class {
            state = 'running';
            resume() { return Promise.resolve(); }
            suspend() { return Promise.resolve(); }
            createGain() { return { gain: { exponentialRampToValueAtTime() {} }, connect() {} }; }
            createOscillator() {
                return { frequency: {}, connect(v) { return v; },
                         start() { notes.push(this.frequency.value); }, stop() {} };
            }
        };
    }""")
    config.click()
    page.locator("#sound").check()
    page.locator("#gamepad").check()
    apply.click()
    source.fill('''print "ready"
loop do
  Terminal.wait_frame(30)
  break if Terminal.key_down?(:space) && Terminal.key_down?("x")
end
Terminal.beep(660, 80)
puts "sound"''')
    click(page, "run", "running")
    expect(out).to_contain_text("ready")
    page.evaluate("window.pressed = [true, true]")
    expect(out).to_contain_text("sound")
    assert page.evaluate("notes") == [660]
    page.evaluate("window.pressed = []")

    # Simulate visibility changes in an isolated tab without OS focus races.
    page.evaluate("""() => {
        window.hide = hidden => {
            Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        };
    }""")
    source.fill('''loop do
  Terminal.wait_frame(30)
  print "\\e[H", Terminal.millis, " ", Terminal.key_down?(:right), "\\e[K"
end''')
    click(page, "run", "running")
    page.keyboard.down("ArrowRight")
    expect(out).to_contain_text("true")
    page.evaluate("hide(true)")
    page.wait_for_timeout(100)
    frozen = out.inner_text()
    page.wait_for_timeout(350)
    assert out.inner_text() == frozen
    page.evaluate("hide(false)")
    expect(out).to_contain_text("false")
    assert int(out.inner_text().split()[0]) - int(frozen.split()[0]) < 350
    page.keyboard.up("ArrowRight")
    click(page, "stop", "stopped")

    page.locator("#project-menu").click()
    page.locator("#import-files").set_input_files(
        {"name": "main.rb", "mimeType": "text/plain", "buffer": b"puts 1"})
    expect(mode).not_to_be_checked()
    page.locator("#projects").select_option("0")
    expect(mode).to_be_checked()
    config.click()
    expect(page.locator("#play-input")).to_be_disabled()
    expect(page.locator("#fit")).to_be_checked()
    expect(page.locator("#rows")).to_have_value("8")
    assert not errors, errors
    page.close()
    print("PASS terminal settings, history, glyphs, colors, frame input, replay and visibility")


def check_editing(browser, url):
    page = browser.new_page()
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    source = page.locator("#source")
    menu = page.locator("#project-menu")
    picker = page.locator("#import-files")
    saved = page.locator("#save-status")
    live = page.locator("#live-check")
    projects = page.locator("#projects")
    source.fill("def add(x)")
    source.press("End")
    source.press("Enter")
    expect(source).to_have_value("def add(x)\n  ")
    source.fill("Screen.cir")
    source.press("End")
    page.locator("#complete").click()
    page.locator("#completions button").filter(has_text="Screen.circle").click()
    expect(source).to_have_value("Screen.circle")
    source.fill("Integer.sq")
    source.press("End")
    page.locator("#complete").click()
    page.locator("#completions button").filter(has_text="Integer.sqrt").click()
    expect(source).to_have_value("Integer.sqrt")
    source.fill('def f(x)\nputs "end" # end\nend')
    page.locator("#format").click()
    expect(source).to_have_value('def f(x)\n  puts "end" # end\nend')
    source.press("Control+Home")
    expect(page.locator("#colors .paired")).to_have_text(["def", "end"])
    source.evaluate("el => {el.focus(); el.setSelectionRange(6,6)}")
    expect(page.locator("#colors .paired")).to_have_text(["(", ")"])
    source.press("Control+a")
    page.locator("#comment").click()
    expect(source).to_have_value('# def f(x)\n  # puts "end" # end\n# end')
    page.locator("#comment").click()
    expect(source).to_have_value('def f(x)\n  puts "end" # end\nend')
    source.fill('puts "do not run"\nwhat = )')
    expect(live).to_contain_text("main.rb", timeout=15000)
    live.click()
    assert source.evaluate("el => el.selectionStart") > 16
    source.fill('puts "do not run"')
    expect(live).to_have_text("構文 OK", timeout=15000)
    expect(page.locator("#console")).to_be_empty()
    expect(saved).to_contain_text("保存済み")

    def upload_zip(entries, compression=ZIP_DEFLATED, corrupt=False, undersize=False):
        data = BytesIO()
        with ZipFile(data, "w", compression=compression) as archive:
            for name, content in entries:
                archive.writestr(name, content)
        raw = data.getvalue()
        if undersize:
            # Both headers agree on one byte, but the stream expands beyond the budget.
            raw = bytearray(raw)
            directory = raw.index(b"PK\x01\x02")
            for offset in (22, directory + 24):
                raw[offset:offset + 4] = (1).to_bytes(4, "little")
            raw = bytes(raw)
        if corrupt:
            raw = raw.replace(b"ORIGINAL", b"MODIFIED")
        picker.set_input_files({"name": "project.zip", "mimeType": "application/zip", "buffer": raw})

    menu.click()
    original = page.evaluate("localStorage.getItem('mruby-playground:workspaces')")
    for batch in [[("../escape.rb", "")], [("/invalid.rb", "")], [("lib/../file.rb", "")],
                  [("lib/é.rb", "one"), ("lib/e\u0301.rb", "two")],
                  [("huge.rb", "x" * 131073)], [("x.rb", bytes([255]))],
                  [(f"lib/{i}.rb", "") for i in range(32)]]:
        upload_zip(batch)
        expect(picker).to_be_enabled()
        expect(page.locator("#project-error")).not_to_be_empty()
        expect(source).to_have_value('puts "do not run"')
        assert page.evaluate("localStorage.getItem('mruby-playground:workspaces')") == original
    upload_zip([("main.rb", "z" * 131073)], undersize=True)
    expect(picker).to_be_enabled()
    expect(page.locator("#project-error")).to_contain_text("展開")
    upload_zip([("main.rb", "ORIGINAL")], ZIP_STORED, True)
    expect(picker).to_be_enabled()
    expect(page.locator("#project-error")).not_to_be_empty()
    expect(projects.locator("option")).to_have_count(1)
    lib = "lib/計算/math.rb"
    upload_zip([("main.rb", "puts twice(4)"), ("lib/", ""), ("lib/計算/", ""),
                (lib, "def twice(x)\n  x * 2\nend")])
    expect(projects).to_have_value("1")
    expect(source).to_have_value("puts twice(4)")
    expect(page.locator("#console")).to_be_empty()
    click(page, "run", "done")
    expect(page.locator("#console")).to_have_text("8")
    page.locator("#split").click()
    expect(page.locator("#reference-path")).to_have_value(lib)
    expect(page.locator("#reference-text")).to_have_value("def twice(x)\n  x * 2\nend")
    source.evaluate("el => el.setSelectionRange(7,7)")
    page.locator("#definition").click()
    expect(page.locator('#tabs [aria-selected="true"]')).to_have_attribute("data-path", lib)
    assert source.evaluate("el => el.value.slice(el.selectionStart, el.selectionEnd)") == "twice"
    page.locator("#find").click()
    expect(page.locator("#matches button")).to_have_count(2)
    page.locator("#replacement").fill("double_it")
    page.once("dialog", lambda d: d.accept())
    page.locator("#replace-all").click()
    expect(page.locator("#reference-text")).to_have_value("def double_it(x)\n  x * 2\nend")
    click(page, "run", "done")
    expect(page.locator("#console")).to_have_text("8")
    menu.click()
    with page.expect_download() as download:
        page.locator("#export-zip").click()
    path = download.value.path()
    with ZipFile(path) as archive:
        assert archive.namelist() == [lib, "main.rb"]
        assert archive.read("main.rb") == b"puts double_it(4)"
    picker.set_input_files({"name": "stored.zip", "mimeType": "application/zip", "buffer": path.read_bytes()})
    expect(projects).to_have_value("2")
    expect(source).to_have_value("puts double_it(4)")
    expect(page.locator("#reference")).not_to_be_visible()

    def manage():
        menu.click()
        page.locator("#manage-projects").click()

    manage()
    row = page.locator("#workspace-list > div").nth(2)
    row.locator("input").fill("計算")
    row.get_by_text("改名").click()
    expect(projects.locator("option").nth(2)).to_have_text("計算")
    row.get_by_text("複製").click()
    expect(projects).to_have_value("3")
    source.fill('puts "revision one"')
    expect(saved).to_contain_text("保存済み")
    source.fill('puts "revision two"')
    expect(saved).to_contain_text("保存済み")
    page.reload()
    expect(source).to_have_value('puts "revision two"')
    manage()
    first = page.locator("#revisions > div").first
    first.locator("summary").click()
    expect(first.locator("pre")).to_contain_text("revision one")
    first.get_by_text("全体を復元").click()
    expect(projects).to_have_value("4")
    expect(source).to_have_value('puts "revision one"')
    projects.select_option("3")
    expect(source).to_have_value('puts "revision two"')
    manage()
    page.once("dialog", lambda d: d.accept())
    page.locator("#workspace-list > div").last.get_by_text("削除").click()
    expect(projects.locator("option")).to_have_count(4)
    expect(source).to_have_value('puts "revision two"')
    page.once("dialog", lambda d: d.accept())
    page.locator("#clear-revisions").click()
    expect(page.locator("#history-status")).to_contain_text("まだありません")
    assert not errors, errors
    page.close()
    # A pre-Phase-5 local snapshot remains readable with history unavailable.
    page = browser.new_page()
    page.add_init_script("""
        Object.defineProperty(window, 'indexedDB', {get() { throw new Error('disabled'); }});
        const key = 'mruby-playground:workspaces';
        if (!localStorage.getItem(key)) {
            localStorage.setItem(key, JSON.stringify({
                format: 'mruby-playground', version: 1, selected: 0,
                projects: [{label:'old', files:[{path:'main.rb',source:'old code'}]}]
            }));
        }
    """)
    page.goto(url)
    expect(page.locator("#source")).to_have_value("old code")
    page.locator("#source").fill("new code")
    expect(page.locator("#save-status")).to_contain_text("保存済み")
    page.locator("#project-menu").click()
    page.locator("#manage-projects").click()
    expect(page.locator("#history-status")).to_contain_text("利用できません")
    page.reload()
    expect(page.locator("#source")).to_have_value("new code")
    page.close()
    print("PASS editing, syntax, nested ZIP, search, workspaces and revision recovery")


def check_timeline(browser, url):
    page = browser.new_page(viewport={"width": 1360, "height": 940})
    loc = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc("#timeline summary").click()
    loc("#trace").check()
    loc("#data-watch").fill("n")
    loc("#log-point").fill("main.rb:5")
    loc("#log-expression").fill("n * 2")
    source = loc("#source")
    source.fill("a = [rand(100)]\nb = a\nn = 1\nn += 2\nputs n\nputs Time.now.to_i")
    click(page, "debug", "paused")
    expect(loc("#debug-reason")).to_have_text("データ変更")
    expect(loc("#location")).to_have_text("main.rb:4")
    expect(loc("#locals")).to_contain_text("Array(1) #1")
    expect(loc("#references")).to_contain_text("a · b → #1")
    click(page, "continue", "paused")
    expect(loc("#visit-info")).to_contain_text("ログ　6")
    click(page, "continue", "done")
    expect(loc("#console")).to_have_text("3\n1704067200\n")
    expect(loc("#heap-trend")).to_be_visible()
    expect(loc("#hot-lines")).to_contain_text("main.rb:")
    loc("#visits").select_option("3")
    click(page, "replay-visit", "paused")
    expect(loc("#debug-reason")).to_have_text("履歴を再現")
    expect(loc("#location")).to_have_text("main.rb:4")
    expect(loc("#locals")).to_contain_text("n  1")
    click(page, "stop", "stopped")
    loc("#data-watch").fill("")
    loc("#auto-step").select_option("500")
    source.fill('n = 1\nn += 1\nputs n')
    click(page, "debug", "paused")
    expect(loc("body")).to_have_attribute("data-state", "done", timeout=12000)
    expect(loc("#console")).to_have_text("2")
    loc('#gutter button[data-line="2"]').click()
    click(page, "debug", "paused")
    expect(loc("#debug-reason")).to_have_text("ブレークポイント")
    expect(loc("#auto-step")).to_have_value("0")
    click(page, "stop", "stopped")
    loc('#gutter button[data-line="2"]').click()
    loc("#terminal").check()
    source.fill('puts "ready"\nkey = Terminal.read_key\nTerminal.wait_frame(30)\n' +
                'value = [rand(1000), key, Terminal.millis, Time.now.to_i]\np value\nputs "end"')
    click(page, "debug", "running")
    expect(loc("#console")).to_contain_text("ready")
    page.keyboard.press("j")
    expect(loc("body")).to_have_attribute("data-state", "done")
    expected = loc("#console").text_content().split("end")[0].strip()
    assert '"j", 33, 1704067200' in expected, expected
    click(page, "replay-visit", "paused")
    expect(loc("#debug-reason")).to_have_text("履歴を再現")
    expect(loc("#console")).to_contain_text(expected)
    click(page, "stop", "stopped")
    loc("#graphics").check()
    source.fill('GameSave.write("one")\nputs GameSave.read\nGameSave.write("two")')
    click(page, "debug", "done")
    expect(loc("#save-status")).to_contain_text("保存済み")
    loc("#visits").select_option("1")
    click(page, "replay-visit", "paused")
    click(page, "stop", "stopped")
    source.fill("puts GameSave.read")
    expect(loc("#replay-visit")).to_be_disabled()
    click(page, "run", "done")
    expect(loc("#console")).to_contain_text("two")
    loc("#graphics").uncheck()
    source.fill("n = 0\nwhile n < 2200\n  n += 1\nend\nputs n")
    click(page, "debug", "done")
    expect(loc("#trace-status")).to_contain_text("4096 行で記録")
    expect(loc("#visits option")).to_have_count(4096)
    expect(loc("#console")).to_have_text("2200")
    assert not errors, errors
    page.close()
    print("PASS timeline, log and data points, heap, auto-step, deterministic replay and limits")


def check_inspector(browser, url):
    page = browser.new_page(viewport={"width": 1440, "height": 990})
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    source = page.locator("#source")
    out = page.locator("#console")
    watch = page.locator("#watch")
    values = page.locator("#watch-results dd")
    pauses = page.locator("#debug-reason")

    def point(line):
        page.locator(f'#gutter button[data-line="{line}"]').click()

    source.fill("""class Player
  def initialize
    @hp = 12
  end
  def play
    board = [[1, 2], [3, 4]]
    score = {points: 8}
    looped = []
    looped << looped
    4.times do |i|
      puts i
    end
  end
end
player = Player.new
player.play
puts "done" """)
    point(11)
    cond = page.locator("#breakpoints input")
    cond.fill('i == 2 && board[1][0] == 3')
    watch.fill('i + @hp\nscore[:points]\nboard[0][1]\nboard.length')
    page.reload()
    expect(cond).to_have_value("i == 2 && board[1][0] == 3")
    click(page, "debug", "paused")
    expect(out).to_have_text("0\n1")
    expect(values).to_have_text(["14", "8", "2", "2"])
    expect(page.locator("#locals")).to_contain_text("@hp")
    page.locator("#locals summary").filter(has_text="board").first.click()
    expect(page.locator("#locals table td")).to_have_text(["1", "2", "3", "4"])
    page.locator("#locals summary").filter(has_text="looped").first.click()
    expect(page.locator("#locals")).to_contain_text("↩")
    watch.fill('i = 42\nscore.clear\nboard[0][1] + 2 * 5\nfalse && missing')
    expect(values.nth(0)).to_have_class("stderr")
    expect(values.nth(1)).to_have_class("stderr")
    expect(values.nth(2)).to_have_text("12")
    expect(values.nth(3)).to_have_text("false")
    click(page, "next", "paused")
    expect(page.get_by_role("table", name="board の二次元配列")).to_be_visible()
    click(page, "continue", "done")
    expect(out).to_have_text("0\n1\n2\n3\ndone")
    page.locator("#profile summary").click()
    metrics = page.locator("#metrics")
    for text in ("play", "ms", "MiB", "ヒープ使用量", "GC"):
        expect(metrics).to_contain_text(text)

    cond.fill("i = 9")
    click(page, "debug", "paused")
    expect(pauses).to_contain_text("停止条件のエラー")
    click(page, "stop", "stopped")
    point(11)
    source.fill("def twice(x)\n  x * 2\nend\nn = twice(3)\nputs n")
    point(2)
    click(page, "debug", "paused")
    click(page, "out", "paused")
    expect(page.locator("#location")).to_have_text("main.rb:5")
    click(page, "continue", "done")
    expect(out).to_have_text("6")
    point(2)

    page.locator("#exceptions").check()
    source.fill("begin\n  a = 1\n  raise 'oops'\nrescue\n  puts a\nend")
    click(page, "debug", "paused")
    click(page, "continue", "paused")
    expect(pauses).to_contain_text("oops")
    expect(page.locator("#location")).to_have_text("main.rb:3")
    click(page, "continue", "done")
    expect(out).to_have_text("1")
    source.fill("n = 0\nputs 3 / n")
    click(page, "debug", "paused")
    click(page, "continue", "paused")
    expect(pauses).to_contain_text("例外発生")
    click(page, "continue", "error")
    expect(out).to_contain_text("ZeroDivisionError")
    page.locator("#exceptions").uncheck()

    source.fill("i = 0\nwhile true\n  i += 1\nend")
    click(page, "debug", "paused")
    click(page, "continue", "running")
    click(page, "pause", "paused")
    expect(pauses).to_have_text("手動で一時停止")
    click(page, "stop", "stopped")
    page.locator("#terminal").check()
    source.fill('print "ready"\nputs Terminal.read_key')
    click(page, "debug", "paused")
    click(page, "continue", "running")
    expect(out).to_have_text("ready")
    click(page, "pause", "paused")
    expect(pauses).to_have_text("手動で一時停止")
    click(page, "continue", "running")
    page.keyboard.press("z")
    expect(out).to_have_text("readyz")
    page.locator("#graphics").check()
    source.fill("""Screen.open(48, 48)
n = 0
Screen.loop do
  n += 1
  Screen.clear(n == 1 ? :red : :blue)
  break if n == 3
end""")
    watch.fill("n")
    click(page, "debug", "paused")
    for frame, rgb in [(1, [255, 0, 0]), (2, [0, 0, 255])]:
        click(page, "frame", "paused")
        expect(pauses).to_have_text("フレーム境界")
        expect(values).to_have_text(str(frame))
        assert page.locator("#canvas").evaluate(
            "el => Array.from(el.getContext('2d').getImageData(0,0,1,1).data)") == rgb + [255]
    click(page, "continue", "done")
    assert not errors, errors
    page.close()
    print("PASS watches, conditions, trees, step out, exceptions, pause, frames and profiling")


def check_graphics(browser, url):
    page = browser.new_page()
    errors, requests = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append(r.url))
    page.goto(url)
    source = page.locator("#source")
    out = page.locator("#console")
    mode = page.locator("#graphics")
    canvas = page.locator("#canvas")

    def pixel(x, y, color):
        page.wait_for_function("""([x, y, rgb]) => {
            const canvas = document.getElementById('canvas');
            const data = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
            return rgb.every((v, i) => data[i] === v) && data[3] === 255;
        }""", arg=[x, y, color], timeout=10000)

    def example(name):
        page.locator("#examples").click()
        page.locator("#example-search").fill("Canvas")
        page.locator(f'#example-list [data-example="{name}"]').click()
        page.locator("#example-open").click()
        expect(mode).to_be_checked()
        expect(page.locator("#terminal")).not_to_be_checked()
        expect(canvas).to_be_visible()

    example("orbit")
    # Exercise a completed autosave, independent of WebKit's pagehide timing.
    orbit = source.input_value()
    assert orbit.startswith("Screen.open(480, 300)")
    stop = page.locator('#gutter button[data-line="4"]')
    expect(stop).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#save-status")).to_contain_text("保存済み")
    page.reload()
    expect(source).to_have_value(orbit)
    expect(mode).to_be_checked()
    expect(stop).to_have_attribute("aria-pressed", "true")
    click(page, "debug", "paused")
    expect(page.locator("#location")).to_contain_text("main.rb:4")
    expect(page.locator("#locals")).to_contain_text("240")
    click(page, "continue", "running")
    pixel(240, 150, [87, 226, 203])
    page.keyboard.press("x")
    pixel(240, 150, [255, 149, 107])
    page.keyboard.down("ArrowRight")
    pixel(240, 150, [30, 48, 72])
    page.keyboard.up("ArrowRight")
    page.keyboard.press("q")
    expect(page.locator("body")).to_have_attribute("data-state", "done")
    example("maze")
    click(page, "run", "running")
    pixel(335, 235, [255, 211, 86])
    pixel(48, 48, [87, 226, 203])
    page.locator('[data-key="ArrowRight"]').click()
    pixel(80, 48, [87, 226, 203])
    click(page, "stop", "stopped")
    pixel(80, 48, [87, 226, 203])
    example("waves")
    click(page, "run", "done")
    expect(canvas).to_have_attribute("width", "560")
    pixel(0, 0, [16, 24, 43])
    # Check text, both curves and the grid, independently of font rasterization.
    assert canvas.evaluate("""el => {
        const ctx = el.getContext('2d');
        function count(y, h, matches) {
            const pixels = ctx.getImageData(0, y, el.width, h).data;
            let n = 0;
            for (let i = 0; i < pixels.length; i += 4)
                if (matches(pixels[i], pixels[i+1], pixels[i+2])) n++;
            return n;
        }
        return count(0, 44, (r,g) => g > 100) > 30 &&
            count(50, 230, (r,g) => g > 110) > 100 &&
            count(50, 230, r => r > 110) > 100 &&
            count(50, 230, (r,g,b) => b > 58) > 1800;
    }""")
    source.fill('Screen.open(40, 30)\nScreen.clear(:red)\nScreen.clear(:blue)\nputs "ok"')
    page.locator('#gutter [aria-pressed="true"]').click()
    page.locator('#gutter [data-line="3"]').click()
    click(page, "debug", "paused")
    pixel(2, 2, [255, 0, 0])
    click(page, "next", "paused")
    pixel(2, 2, [0, 0, 255])
    click(page, "continue", "done")
    expect(out).to_contain_text("ok")
    for invalid in ['Screen.open(2049, 1)', 'Screen.circle(0,0,-1,:red)',
                    'Screen.image(0,0,"https://example.invalid/a.png")']:
        source.fill(invalid)
        click(page, "run", "error")
        expect(out).to_contain_text("ArgumentError")
    source.fill('4097.times { Screen.rect(0,0,1,1,:red) }')
    click(page, "run", "error")
    expect(out).to_contain_text("4096")
    page.locator("#terminal").check()
    expect(mode).not_to_be_checked()
    expect(canvas).not_to_be_visible()
    page.locator("#terminal").uncheck()
    source.fill('puts Object.const_defined?(:Screen)')
    click(page, "run", "done")
    expect(out).to_have_text("false")
    # WebKit reports createImageBitmap's in-memory PNG as a same-origin blob.
    origin = urlsplit(url)
    blob = f"blob:{origin.scheme}://{origin.netloc}/"
    unexpected = [r for r in requests if not r.startswith((url, blob))]
    assert not unexpected, unexpected
    assert not errors, errors
    page.close()
    print("PASS Canvas examples, PNG, controls, debug, limits, recovery and isolation")


def check_game_tools(browser, url):
    context = browser.new_context()
    page = context.new_page()
    loc = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    source = loc("#source")
    out = loc("#console")
    # A real PNG from the editor. Painting, erasing and undo must all survive export.
    loc("#assets-open").click()
    loc("#pixel-new").click()
    loc("#pixel-width").fill("2")
    loc("#pixel-height").fill("1")
    loc("#pixel-resize").click()
    canvas = loc("#pixel-canvas")
    canvas.click(position={"x": 10, "y": 10})
    loc("#pixel-erase").click()
    canvas.click(position={"x": 10, "y": 10})
    loc("#pixel-undo").click()
    loc("#pixel-save").click()
    loc("#sound-new").click()
    loc("#sound-ms").fill("40")
    loc("#sound-save").click()
    expect(loc("#asset-list code")).to_have_text(["player.png", "coin.wav"])
    with page.expect_download() as wav:
        loc("#asset-list button").filter(has_text="保存").last.click()
    clip = Path(wav.value.path()).read_bytes()
    assert clip[:4] == b"RIFF" and clip[8:12] == b"WAVE" and len(clip) > 44

    def upload(name, data):
        return {"name": name, "mimeType": "application/octet-stream", "buffer": data}

    picker = loc("#asset-files")
    picker.set_input_files([upload("audio.wav", clip), upload("COIN.WAV", clip)])
    expect(loc("#asset-status")).to_contain_text("重複")
    expect(loc("#asset-list code")).to_have_count(2)
    picker.set_input_files(upload("bad.png", b"bad"))
    expect(loc("#asset-status")).to_contain_text("形式")
    picker.set_input_files(upload("large.wav", bytes(1024 * 1024 + 1)))
    expect(loc("#asset-status")).to_contain_text("1 MiB")
    picker.set_input_files(upload("audio.wav", clip))
    expect(loc("#asset-list code")).to_have_count(3)
    page.keyboard.press("Escape")
    loc("#graphics").check()
    source.fill('''Screen.open(160, 96)
Screen.clear(:black)
a = Sprite.new("player.png", 1, 1)
a.scale = 8
a.x = 14
a.y = 20
a.layer = 2
a.animate([0,1], 1)
a.vx = 2
a.update
raise unless a.frame == 1
a.update
raise unless a.frame == 0 && a.x == 18
b = Sprite.new("player.png")
b.x, b.y = 26, 20
raise if a.hit?(b)
b.x -= 1
raise unless a.hit?(b)
Camera.move(4, 0)
Camera.scroll(2, 0)
a.draw
Screen.rect(12, 20, 8, 8, :green)
a.x = 50
a.alpha = 0.5
a.draw
b.x, b.y, b.angle, b.scale = 86, 20, 180, 8
b.draw
tiles = Tilemap.new("player.png", 1, 1, [[0, nil, 1]])
tiles.x, tiles.y = 30, 40
tiles.draw
raise unless tiles.tile_at(30, 40) == 0 && tiles.tile_at(29, 40).nil?
dust = Particles.new.emit(70, 70, 2, :cyan, 0, 2)
dust.update.draw
dust.update
raise unless dust.size == 0
GameSave.write("星 42")
puts GameSave.read''')
    click(page, "run", "done")
    expect(out).to_contain_text("星 42")
    actual = loc("#canvas").evaluate("""c => [[14,21],[46,22],[82,21],[92,21],[24,40],[64,70]].map(
        ([x,y]) => [...c.getContext('2d').getImageData(x,y,1,1).data].slice(0,3))""")
    pink = [255, 101, 123]
    assert actual[0] == pink and 126 <= actual[1][0] <= 129, actual
    assert actual[2:] == [[0, 0, 0], pink, pink, [0, 255, 255]], actual
    expect(loc("#save-status")).to_contain_text("保存済み")
    page.reload()
    expect(loc("#graphics")).to_be_checked()
    source.fill('''Screen.open(160, 96)
Screen.clear
Screen.debug = true
s = Sprite.new("player.png")
s.y = 40
s.scale = 8
s.draw
puts GameSave.read''')
    click(page, "run", "done")
    expect(out).to_contain_text("星 42")
    assert loc("#canvas").evaluate("""c => {
        const ctx = c.getContext('2d');
        return ctx.getImageData(0,0,80,16).data.some((v,i)=> i%4!==3 && v>100)
            && ctx.getImageData(12,40,1,1).data[0]>200;
    }""")

    # Fake only the audio device. Exercise the actual worker and mixer, including fades.
    page.evaluate("""() => {
      window.sounds = [];
      window.AudioContext = class {
        state = 'running';
        currentTime = 1;
        async resume() {}
        async suspend() {}
        async decodeAudioData(bytes) { sounds.push(['decode',bytes.byteLength]); return {}; }
        createGain() { return {connect(){}, disconnect(){}, gain: {
          cancelScheduledValues(){}, setValueAtTime(){},
          linearRampToValueAtTime(v,t){ sounds.push(['fade', v, t]); }
        }}; }
        createBufferSource() { return {connect(v){return v;}, disconnect(){},
          start(){sounds.push(['start', this.loop]);}, stop(t){sounds.push(['stop', t]);}
        }; }
      };
    }""")
    loc("#term-settings").click()
    loc("#sound").check()
    loc('#term-dialog button[value="save"]').click()
    source.fill('''raise unless Sound.available?("audio.wav")
Music.play("audio.wav", 0.5, true, 100)
Sound.play("coin.wav")
Terminal.sleep(100)
Music.volume(0.25, 200)
Music.stop(300)
Terminal.sleep(50)''')
    click(page, "run", "done")
    notes = page.evaluate("sounds")
    assert ["decode", len(clip)] in notes and ["start", True] in notes and ["start", False] in notes, notes
    assert ["fade", 0.5, 1.1] in notes and ["fade", 0.25, 1.2] in notes and ["stop", 1.3] in notes, notes
    loc("#term-settings").click()
    loc("#sound").uncheck()
    loc('#term-dialog button[value="save"]').click()
    for code in ['Sprite.new("missing.png")', 'Sound.play("player.png")', 'Music.play("audio.wav", 2)',
                 'GameSave.write("a"*16385)', 'Particles.new.emit(0,0,513)']:
        source.fill(code)
        click(page, "run", "error")
        expect(out).to_contain_text("ArgumentError")

    source.fill('Sprite.new("player.png").draw\nputs GameSave.read || "fresh"')
    loc("#project-menu").click()

    def download(selector):
        with page.expect_download(timeout=30000) as file:
            loc(selector).click()
        return Path(file.value.path())

    project = download("#export-project").read_bytes()
    assert json.loads(project)["gameState"] == "星 42"
    archive = download("#export-zip").read_bytes()
    with ZipFile(BytesIO(archive)) as files:
        assert files.namelist() == ["main.rb", "assets/player.png", "assets/coin.wav", "assets/audio.wav"]
        assert files.read("assets/coin.wav") == clip
    loc("#publish").click()
    loc("#make-run").click()
    link = loc("#share-url").input_value()
    assert link.startswith(url + "#run=")
    with TemporaryDirectory() as tmp:
        with ZipFile(download("#make-pages")) as bundle:
            bundle.extractall(tmp)
        targets = [nullcontext(link), serve(Path(tmp))]
        if browser.browser_type.name != "chromium":
            targets.append(nullcontext((Path(tmp) / "index.html").as_uri()))
        for target in targets:
            player = page.context.new_page()
            with target as address:
                player.goto(address)
                expect(player.locator("#graphics")).to_be_checked()
                click(player, "run", "done")
                expect(player.locator("#console")).to_contain_text("fresh")
            player.close()
    page.keyboard.press("Escape")
    for name, data, value in [("game.zip", archive, "fresh"), ("game.json", project, "星 42")]:
        loc("#import-files").set_input_files(upload(name, data))
        expect(loc("#project-dialog")).to_be_hidden()
        if name.endswith(".zip"):
            loc("#graphics").check()
        click(page, "run", "done")
        expect(out).to_contain_text(value)
        if name.endswith(".zip"):
            loc("#project-menu").click()
    source.fill("GameSave.clear\np GameSave.read")
    click(page, "run", "done")
    expect(out).to_contain_text("nil")
    loc("#examples").click()
    loc('[data-example="star-route"]').click()
    loc("#example-open").click()
    click(page, "run", "running")
    expect(loc("#stage")).to_have_class(re.compile("painted"))
    page.keyboard.down("ArrowRight")
    page.wait_for_function("""() => {
        const data = JSON.parse(localStorage.getItem('mruby-playground:workspaces'));
        return data.projects[data.selected].gameState === '1';
    }""", timeout=12000)
    page.keyboard.up("ArrowRight")
    page.keyboard.press("q")
    expect(loc("body")).to_have_attribute("data-state", "done")
    assert not errors, errors
    context.close()
    print("PASS game assets, sprites, animation, collisions, layers, camera, particles, audio, saves and distribution")


def check_terminal(page):
    mode = page.locator("#terminal")
    source = page.locator("#source")
    out = page.locator("#console")
    mode.check()
    source.fill('print "name? "; puts gets.chomp.upcase')
    click(page, "run", "running")
    expect(out).to_be_focused()
    expect(out).to_contain_text("name?")
    page.keyboard.type("abc")
    page.keyboard.press("Backspace")
    page.keyboard.press("Enter")
    expect(out).to_contain_text("AB")
    expect(mode).to_be_enabled()

    source.fill(r'''print "old\e[2J\e[H\e[92mREADY\e[0m"
if IO.select([STDIN], nil, nil, 2)
  a = STDIN.sysread(1)
  b = STDIN.sysread(2)
  print "\e[H#{b}\e[K" if a == "\e"
end''')
    click(page, "run", "running")
    expect(out).to_have_text("READY")
    expect(out.locator("span").first).to_have_css("color", "rgb(80, 239, 150)")
    page.keyboard.press("ArrowLeft")
    expect(out).to_have_text("[D")
    expect(mode).to_be_enabled()

    source.fill('print "key"\nk = Terminal.read_key\nputs k\nputs "finished"')
    point = page.locator('#gutter button[data-line="3"]')
    point.click()
    click(page, "debug", "running")
    expect(out).to_have_text("key")
    page.keyboard.press("z")
    expect(page.locator("body")).to_have_attribute("data-state", "paused")
    expect(page.locator("#locals")).to_contain_text("z")
    click(page, "continue", "done")
    expect(out).to_contain_text("finished")
    point.click()

    # Exceed both regular limits while yielding to the browser each frame.
    source.fill(r'''110.times do |i|
  print "\e[H", "a" * 650, "\n", i
  Terminal.sleep(100)
end
print "\e[2Jcomplete"
Terminal.read_key''')
    click(page, "run", "running")
    expect(out).to_have_text("complete", timeout=20000)
    click(page, "stop", "stopped")
    source.fill("Terminal.read_key(5); loop {}")
    click(page, "run", "error")
    expect(out).to_contain_text("10 秒")
    mode.uncheck()
    source.fill('puts "normal"')
    click(page, "run", "done")
    expect(out).to_have_text("normal")
    print("PASS terminal input, ANSI, debugger, frame limits, stop and recovery")


def check_projects(page, debug):
    key = "mruby-playground:workspaces"

    def saved():
        return page.evaluate("key => localStorage.getItem(key)", key)

    def upload(name, data):
        return {"name": name, "mimeType": "application/octet-stream", "buffer": data}

    def download(button):
        with page.expect_download() as pending:
            page.locator(button).click()
        return Path(pending.value.path())

    menu = page.locator("#project-menu")
    dialog = page.locator("#project-dialog")
    picker = page.locator("#import-files")
    source = page.locator("#source")
    stdin = page.locator("#stdin")
    status = page.locator("#save-status")
    projects = page.locator("#projects")
    first_line = page.locator('#gutter button[data-line="1"]')
    source.fill("# draft")
    stdin.fill("original")
    menu.click()
    picker.set_input_files([
        upload("main.rb", b"puts gets.chomp"),
        upload("z.rb", b'print "Z"'),
        upload("あ.rb", 'print "あ"\r\n'.encode()),
    ])
    expect(dialog).not_to_be_visible()
    expect(source).to_have_value("puts gets.chomp")
    expect(stdin).to_have_value("")
    stdin.fill("test\n")
    page.locator('#tabs [data-path="lib/あ.rb"]').click()
    page.locator("#move-left").click()
    if debug:
        first_line.click()
    # Reload without waiting for the debounce interval.
    source.fill('print "い"\n')
    page.reload()
    expect(projects).to_have_value("1")
    expect(source).to_have_value('print "い"\n')
    expect(stdin).to_have_value("test\n")
    if debug:
        expect(first_line).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#console")).to_be_empty()
    expect(page.locator("body")).to_have_attribute("data-state", "idle")
    click(page, "run", "done")
    expect(page.locator("#console")).to_have_text("いZtest")
    menu.click()
    raw = download("#export-project").read_bytes()
    data = json.loads(raw)
    assert data["active"] == "lib/あ.rb" and data["stdin"] == "test\n"
    assert data["files"][0]["breakpoints"] == ([1] if debug else [])
    with ZipFile(download("#export-zip")) as archive:
        assert archive.namelist() == ["lib/あ.rb", "lib/z.rb", "main.rb"]
        assert [archive.read(path).decode() for path in archive.namelist()] == [
            'print "い"\n', 'print "Z"', "puts gets.chomp"]
    page.locator("#project-dialog summary").filter(has_text="Ruby ファイルを個別").click()
    assert download("#ruby-files button >> nth=0").read_bytes() == 'print "い"\n'.encode()

    # Reopen an exported project independently of the original.
    picker.set_input_files(upload("project.json", raw))
    expect(dialog).not_to_be_visible()
    expect(projects).to_have_value("2")
    expect(source).to_have_value('print "い"\n')
    expect(stdin).to_have_value("test\n")
    if debug:
        expect(first_line).to_have_attribute("aria-pressed", "true")
    source.fill("# separate")
    projects.select_option("1")
    expect(source).to_have_value('print "い"\n')
    projects.select_option("0")
    expect(source).to_have_value("# draft")
    expect(stdin).to_have_value("original")
    menu.click()
    before = saved()
    data["files"][0]["path"] = "../outside.rb"
    for batch in [
        [upload("invalid.json", b"{")],
        [upload("invalid.json", json.dumps(data).encode())],
        [upload("bad.rb", b"\xff")],
        [upload("one.rb", b""), upload("one.rb", b"duplicate")],
        [upload("big.rb", b"x" * 131073)],
    ]:
        picker.set_input_files(batch)
        expect(picker).to_be_enabled()
        expect(page.locator("#project-error")).not_to_be_empty()
        expect(page.locator("#projects option")).to_have_count(3)
        expect(source).to_have_value("# draft")
        assert saved() == before
    picker.set_input_files(upload("only.rb", b"# lib"))
    expect(dialog).not_to_be_visible()
    expect(source).to_have_value("# lib")
    page.locator('#tabs [data-path="main.rb"]').click()
    expect(source).to_have_value("")
    menu.click()
    page.once("dialog", lambda d: d.accept())
    page.locator("#close-project").click()
    expect(page.locator("#projects option")).to_have_count(3)
    expect(source).to_have_value("# draft")
    expect(status).to_contain_text("保存済み")

    # An older tab must not silently overwrite changes made elsewhere.
    other = page.context.new_page()
    other.goto(page.url)
    other.locator("#source").fill("# newer")
    expect(other.locator("#save-status")).to_contain_text("保存済み")
    other.close()
    source.fill("# stale")
    expect(status).to_contain_text("別タブ")
    page.reload()
    expect(source).to_have_value("# newer")

    # Corrupt storage and quota errors must leave the existing value intact.
    page.evaluate("key => localStorage.setItem(key, '{')", key)
    page.reload()
    expect(status).to_contain_text("復元できません")
    source.fill('puts "working"')
    menu.click()
    assert saved() == "{"
    page.once("dialog", lambda d: d.accept())
    page.locator("#retry-save").click()
    expect(status).to_contain_text("保存済み")
    before = saved()
    page.keyboard.press("Escape")
    page.evaluate("""() => {
        Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
    }""")
    source.fill('puts "still working"')
    expect(status).to_contain_text("未保存")
    assert saved() == before
    click(page, "run", "done")
    expect(page.locator("#console")).to_have_text("still working")
    menu.click()
    page.once("dialog", lambda d: d.accept())
    page.locator("#erase-save").click()
    page.reload()
    assert saved() is None
    expect(source).not_to_have_value('puts "still working"')
    print("PASS workspace recovery, imports, downloads and storage errors")


def check_ui(page, debug):
    output = page.locator("#console")
    page.locator("#source").fill('puts "こんにちは、" + gets.chomp')
    page.locator("#stdin").fill("世界\n")
    start = perf_counter()
    click(page, "run", "done")
    expect(output).to_have_text("こんにちは、世界")
    print(f"First Run (click to output): {(perf_counter() - start) * 1000:.0f} ms")

    # An unbounded program must not block the main thread or poison the next VM.
    page.locator("#source").fill("loop do\nend")
    click(page, "run", "running")
    click(page, "stop", "stopped")
    page.locator("#source").fill('puts "again"')
    click(page, "run", "done")
    expect(output).to_have_text("again")
    click(page, "check", "done")
    expect(page.locator("#status")).to_have_text("構文 OK")
    expect(output).to_be_empty()

    if not debug:
        expect(page.locator("#unsupported")).to_be_visible()
        expect(page.locator("#debug")).to_be_disabled()
        return

    page.locator("#source").fill("def calc(x)\n  y = x * 2\n  puts y\nend\ncalc(21)")
    breakpoint = page.locator('#gutter button[data-line="3"]')
    breakpoint.click()
    expect(breakpoint).to_have_attribute("aria-pressed", "true")
    click(page, "debug", "paused")
    expect(output).to_be_empty()
    expect(page.locator("#locals")).to_contain_text("42")
    expect(page.locator("#stack")).to_contain_text("calc")
    expect(page.locator("#stack")).to_contain_text("main.rb:3")
    click(page, "continue", "done")
    expect(output).to_have_text("42")

    # Reaching the breakpoint cannot depend on finishing the program first.
    page.locator("#source").fill("n = 0\nwhile true\n  n += 1\nend")
    click(page, "debug", "paused")
    expect(page.locator("#location")).to_have_text("main.rb:3")
    click(page, "stop", "stopped")
    expect(output).to_be_empty()


def check_examples_ui(page, debug):
    page.reload()
    source = page.locator("#source")
    output = page.locator("#console")
    search = page.locator("#example-search")
    preview = page.locator("#example-code")
    source.fill("# before\n# after")
    source.evaluate("el => el.setSelectionRange(9, 9)")
    page.locator("#examples").click()
    search.fill("条件分岐")
    page.locator('#example-list [data-example="if"]').click()
    assert "if " in preview.input_value() and preview.input_value().endswith("end")
    search.fill("Math.sqrt")
    page.locator('#example-list [data-example="math"]').click()
    assert "Math.sqrt(" in preview.input_value()
    expect(page.locator("#example-expected")).to_be_visible()
    expect(page.locator("#example-pause")).to_be_visible()
    snippet = "puts Math.sqrt(25)\n"
    preview.fill(snippet + "raise")
    preview.evaluate("(el, n) => el.setSelectionRange(0, n)", len(snippet))
    page.locator("#example-insert").click()
    edited = "# before\n" + snippet + "# after"
    expect(source).to_have_value(edited)
    expect(output).to_be_empty()
    click(page, "run", "done")
    expect(output).to_have_text("5.0")

    page.locator("#clear").click()
    page.locator("#examples").click()
    search.fill("require_relative")
    page.locator('#example-list [data-example="require_relative"]').click()
    expect(page.locator("#example-unavailable")).to_be_visible()
    page.locator('[data-alternative="geometry"]').click()
    page.locator("#example-open").click()
    expect(output).to_be_empty()
    expect(page.locator("#projects")).to_have_value("1")
    if debug:
        click(page, "debug", "paused")
        expect(page.locator('#tabs [aria-selected="true"]')).to_have_attribute(
            "data-path", "lib/geometry.rb")
        expect(output).to_be_empty()
        expect(source).not_to_be_editable()
        expect(page.locator("#delete-file")).to_be_disabled()
        page.locator("#stack li button").filter(has_text="main.rb:3").first.click()
        expect(page.locator('#tabs [aria-selected="true"]')).to_have_attribute("data-path", "main.rb")
        click(page, "continue", "paused")
        expect(output).to_have_text("5.0")
        click(page, "continue", "done")
    else:
        click(page, "run", "done")
    expect(output).to_have_text("5.0\n13.0")
    page.locator("#projects").select_option("0")
    expect(source).to_have_value(edited)


def check_files_ui(page, debug):
    def name_file(action, path):
        page.locator("#" + action).click()
        page.locator("#file-name").fill(path)
        page.locator("#save-file").click()

    source = page.locator("#source")
    output = page.locator("#console")
    first_line = page.locator('#gutter button[data-line="1"]')
    source.fill('print "C"')
    name_file("add-file", "lib/a.rb")
    source.fill('print "A"')
    name_file("add-file", "lib/a.rb")
    expect(page.locator("#file-error")).to_be_visible()
    page.locator("#cancel-file").click()
    name_file("add-file", "lib/b.rb")
    source.fill('puts "日本語" + )')
    page.locator('#tabs [data-path="main.rb"]').click()
    click(page, "check", "error")
    expect(page.locator("#diagnostic")).to_contain_text("lib/b.rb:1:14")
    expect(output).to_contain_text("SyntaxError")
    page.locator('#tabs [data-path="main.rb"]').click()
    page.locator("#diagnostic").click()
    expect(source).to_have_value('puts "日本語" + )')
    assert source.evaluate("el => el.selectionStart") == 13

    source.fill('print "B"')
    page.locator("#move-left").click()
    click(page, "run", "done")
    expect(output).to_have_text("BAC")
    page.locator('#tabs [data-path="lib/b.rb"]').click()
    if debug:
        first_line.click()
    name_file("rename-file", "lib/new.rb")
    if debug:
        expect(first_line).to_have_attribute("aria-pressed", "true")
        click(page, "debug", "paused")
        expect(page.locator("#location")).to_have_text("lib/new.rb:1")
        click(page, "continue", "done")
        expect(output).to_have_text("BAC")
    page.locator('#tabs [data-path="lib/new.rb"]').click()
    page.locator("#delete-file").click()
    page.locator("#confirm-delete").click()
    expect(page.locator('#tabs [data-path="lib/new.rb"]')).to_have_count(0)
    name_file("add-file", "lib/new.rb")
    expect(first_line).to_have_attribute("aria-pressed", "false")
    expect(page.locator("#breakpoints button")).to_have_count(0)
    source.fill('def fail_here\n  raise "oops"\nend')
    page.locator('#tabs [data-path="main.rb"]').click()
    source.fill("fail_here")
    click(page, "run", "error")
    expect(page.locator("#diagnostic")).to_have_text("lib/new.rb:2")
    expect(output).to_contain_text("oops")
    page.locator('#tabs [data-path="main.rb"]').click()
    page.locator("#diagnostic").click()
    expect(page.locator('#tabs [aria-selected="true"]')).to_have_attribute("data-path", "lib/new.rb")
    expect(page.locator('#gutter [aria-current="line"]')).to_have_attribute("data-line", "2")


class Session:
    """Keep a worker on the page, exchanging one debugger command at a time."""

    def __init__(self, page):
        self.page = page
        page.evaluate("""async () => {
            const {createSession} = await import(new URL('./runtime.js', document.getElementById('app').src));
            window.session = createSession(event => {
                if (event.type === 'output') window.output += event.text;
                else window.result = event;
            });
        }""")

    def command(self, action, arg, expected):
        self.page.evaluate("""([action, arg]) => {
            window.result = null;
            if (action === 'start') window.output = '';
            window.session[action](arg);
        }""", [action, arg])
        self.page.wait_for_function("() => window.result !== null", timeout=15_000)
        result, self.output = self.page.evaluate("[window.result, window.output]")
        if isinstance(expected, int):
            assert result["type"] == "paused" and result["line"] == expected, result
        else:
            assert result["type"] == expected, result
        return result

    def start(self, source, expected="done", *, stdin="", debug=False, breaks=()):
        options = dict(source=source, stdin=stdin, debug=debug, breakpoints=breaks)
        return self.command("start", options, expected)

    def resume(self, action, expected="done"):
        return self.command("resume", action, expected)

    def project(self, files, expected="done", **options):
        return self.command("start", dict(files=files, **options), expected)


def ruby(path, source, *breakpoints):
    return dict(path=path, source=source, breakpoints=breakpoints)


def check_files(vm):
    main = ruby("main.rb", "puts Counter.n")
    one = ruby("lib/先.rb", 'print "1"\nclass Counter; def self.n; 7; end; end\nsecret = 42')
    two = ruby("lib/two.rb", 'print "2"')
    for libs, order in [([one, two], "12"), ([two, one], "21")]:
        vm.project([*libs, main])
        assert vm.output == order + "7\n", vm.output
    # The class survives across files, but a top-level local must not.
    unbound = [one, ruby("main.rb", "puts secret")]
    assert vm.project(unbound, checkOnly=True)["checkOnly"] and not vm.output
    error = vm.project(unbound, "error")
    assert error["file"] == "main.rb" and "secret" in error["message"], error

    bad = ruby("lib/bad.rb", '# 😀\nputs "日本語" + )')
    for check in (True, False):
        error = vm.project([one, bad, ruby("main.rb", "x = )")], "error", checkOnly=check)
        assert not vm.output, "The first library ran before all files compiled"
        assert [(d["file"], d["line"]) for d in error["diagnostics"]] == [
            ("lib/bad.rb", 2), ("main.rb", 1)], error
        # Column is 1-based in characters. Offset counts UTF-16 units including the emoji.
        assert (error["file"], error["line"], error["column"], error["offset"]) == (
            "lib/bad.rb", 2, 14, 18), error
    broken = ruby("lib/problem.rb", 'def problem\n  raise "failure"\nend')
    error = vm.project([broken, ruby("main.rb", "problem")], "error")
    assert (error["file"], error["line"]) == ("lib/problem.rb", 2), error
    assert "failure" in error["message"], error

    for path in ("/lib/f.rb", "lib/../f.rb", "https://example.invalid/f.rb", "lib/先.rb"):
        vm.project([one, ruby(path, ""), main], "error")
        assert not vm.output, path
    for files in [
        [ruby("lib/a.rb", "#" * 65536), ruby("main.rb", "#" * 65537)],
        [ruby("lib/a.rb", "\n" * 65535), main],
        [ruby(f"lib/f{i}.rb", "") for i in range(32)] + [main],
    ]:
        error = vm.project(files, "error")
        assert "上限" in error["message"], error


def check_examples(vm, debug):
    examples = vm.page.evaluate("""async () => {
        const {examples} = await import(new URL('./examples.js', document.getElementById('app').src));
        return examples.filter(item => item.available && !item.graphics);
    }""")
    assert {item["category"] for item in examples} == {"文法", "ライブラリ"}
    for item in examples:
        vm.project(item["files"])
        assert vm.output == item["expected"], (item["id"], vm.output)
        if debug:
            [(path, line)] = [(f["path"], n) for f in item["files"] for n in f["breakpoints"]]
            pause = vm.project(item["files"], line, debug=True)
            assert pause["file"] == path, (item["id"], pause)
            names = {v["name"] for v in pause["locals"]}
            assert set(item["variables"]) <= names, (item["id"], names)
            vm.command("stop", None, "stopped")
    print(f"{len(examples)} console examples matched Wasm output")
    if debug:
        geometry = next(item for item in examples if item["id"] == "geometry")
        check_geometry(vm, geometry["files"])


def check_geometry(vm, files):
    lib, main = files
    pause = vm.project(files, 4, debug=True)
    for x, y, squared, output in [(3, 4, 25, ""), (5, 12, 169, "5.0\n")]:
        if output:
            pause = vm.resume("continue", 4)
        assert pause["file"] == "lib/geometry.rb" and vm.output == output, pause
        values = {v["name"]: v["value"] for v in pause["locals"]}
        assert [values[k] for k in ("x", "y", "squared")] == list(map(str, (x, y, squared)))
        stack = [(f["file"], f["line"]) for f in pause["stack"]]
        assert stack[:2] == [("lib/geometry.rb", 4), ("main.rb", 3)], stack
    vm.resume("continue")
    assert vm.output == "5.0\n13.0\n", vm.output

    caller = [dict(lib, breakpoints=[]), dict(main, breakpoints=[3])]
    for command, path, line in [("step", "lib/geometry.rb", 3), ("next", "main.rb", 4)]:
        assert vm.project(caller, 3, debug=True)["file"] == "main.rb"
        assert vm.resume(command, line)["file"] == path
        assert not vm.output
        vm.command("stop", None, "stopped")


def check_run(vm):
    vm.start('print gets; print gets; warn "注意" if gets.nil?', stdin="one\ntwo\n")
    assert vm.output == "one\ntwo\n注意\n", vm.output
    vm.start("$secret = 123")
    vm.start("p $secret")
    assert vm.output == "nil\n", vm.output
    for source, message in [('def problem\n  raise "broken"\nend\nproblem', "broken"),
                            ("a = 1\nx = )", "syntax")]:
        error = vm.start(source, "error")
        assert message in error["message"].lower() and error["line"] == 2, error
    for source, stdin in [("#" + "あ" * 44000, ""), ("puts gets", "x" * 131073),
                          ('puts "a" * 65537', "")]:
        error = vm.start(source, "error", stdin=stdin)
        assert "上限" in error["message"], error
        assert len(vm.output.encode()) <= 65536


def check_debug(vm):
    source = "def twice(x)\n  x * 2\nend\nn = twice(3)\nputs n"
    vm.start(source, 1, debug=True)
    vm.resume("step", 4)
    inner = vm.resume("step", 2)
    assert any(v["name"] == "x" and v["value"] == "3" for v in inner["locals"]), inner
    assert len(inner["stack"]) >= 2 and "twice" in inner["stack"][0]["name"], inner
    vm.resume("continue")
    assert vm.output == "6\n", vm.output

    vm.start(source, 4, debug=True, breaks=[4])
    vm.resume("next", 5)
    assert vm.output == ""
    vm.resume("continue")
    assert vm.output == "6\n"

    # Repeated visits to the same breakpoint must expose live, changing state.
    vm.start("i = 0\nwhile i < 2\n  puts i\n  i += 1\nend", 3, debug=True, breaks=[3])
    assert vm.output == ""
    second = vm.resume("continue", 3)
    assert vm.output == "0\n" and {"name": "i", "value": "1"} in second["locals"], second
    vm.resume("continue")
    assert vm.output == "0\n1\n"

    recursive = "def rec(n)\n  if n == 0\n    puts n\n    return\n  end\n  rec(n - 1)\nend\nrec(3)"
    pause = vm.start(recursive, 3, debug=True, breaks=[3])
    assert sum("rec" in f["name"] for f in pause["stack"]) == 4, pause
    vm.resume("continue")
    assert vm.output == "0\n"

    unwind = """loop do
  begin
    raise 'boom'
  rescue
    puts 'rescued'
    break
  ensure
    puts 'ensured'
  end
end
puts 'after'"""
    vm.start(unwind, 5, debug=True, breaks=[5, 8])
    vm.resume("continue", 8)
    assert vm.output == "rescued\n", vm.output
    vm.resume("continue")
    assert vm.output == "rescued\nensured\nafter\n", vm.output

    # Indicative timings, including new Worker startup and the debugger round trip.
    for mode in ("Run", "Debug"):
        start = perf_counter()
        program = "i = 0\nwhile i < 10000\n  i += 1\nend\nputs i"
        if mode == "Debug":
            vm.start(program, 1, debug=True, breaks=[1])
            vm.resume("continue")
        else:
            vm.start(program)
        assert vm.output == "10000\n", vm.output
        print(f"{mode} (10k iterations): {(perf_counter() - start) * 1000:.0f} ms")


def check_timeout(vm, debug):
    # Let a separate VM exhaust its entire budget while a breakpoint is paused.
    if debug:
        vm.start("puts 42", 1, debug=True)
    timer = vm.page.evaluate("""async () => {
        const {createSession} = await import(new URL('./runtime.js', document.getElementById('app').src));
        return new Promise((resolve, reject) => {
            const guard = setTimeout(() => reject(Error('Worker deadline missed')), 15000);
            const start = performance.now();
            createSession(event => {
                clearTimeout(guard);
                resolve({...event, elapsed: performance.now() - start});
            }).start({source: 'while true; end'});
        });
    }""")
    assert timer["type"] == "error" and "実行時間" in timer["message"], timer
    assert 9900 <= timer["elapsed"] <= 15000, timer
    if debug:
        vm.resume("continue")
        assert vm.output == "42\n"


def check_github_review(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = page.locator
    sha = "a" * 40
    ref = "https://api.github.com/repos/a/r/git/ref/heads/main"
    page.route(ref, lambda r: r.fulfill(json={"object": {"type": "commit", "sha": sha}}))
    raw = "https://raw.githubusercontent.com/a/r/" + sha + "/"
    page.route(raw + "src/start.rb", lambda r: r.fulfill(body="puts A"))
    page.route(raw + "lib/a.rb", lambda r: r.fulfill(body="A = 42"))
    root = "https://github.com/a/r/blob/main/"
    loc("#project-menu").click()
    loc("#github-url").fill(root + "src/start.rb\n" + root + "lib/a.rb")
    loc("#github-load").click()
    expect(loc("#source")).to_have_value("puts A")
    loc("#source").fill('puts "<b>new</b>"')
    loc("#stdin").fill("private-stdin")
    loc('#tabs [data-path="lib/a.rb"]').click()
    loc("#delete-file").click()
    loc("#confirm-delete").click()
    loc("#add-file").click()
    loc("#file-name").fill("lib/new.rb")
    loc("#save-file").click()
    loc("#source").fill("B = 12")
    expect(loc("#save-status")).to_contain_text("保存済み")
    expect(loc("#live-check")).to_be_visible(timeout=15000)
    page.reload()
    loc("#project-menu").click()
    loc("#github-review").click()
    expect(loc("#github-target")).to_contain_text("main.rb → src/start.rb")
    expect(loc("#github-changes b")).to_have_count(0)
    expect(loc("#github-changes .diff-block")).to_have_count(3)
    expect(loc("#github-export")).to_be_disabled()
    loc("#github-changes label").filter(has_text="変更").locator("input").check()
    loc("#github-changes label").filter(has_text="追加").locator("input").check()
    loc("#github-title").fill("Change example")
    loc("#github-body").fill("PR details")
    loc("#github-branch").fill("main")
    loc("#github-export").click()
    expect(loc("#github-error")).to_contain_text("新規ブランチ")
    loc("#github-branch").fill("AB12" * 10)
    loc("#github-export").click()
    expect(loc("#github-error")).to_contain_text("40 桁")
    loc("#github-branch").fill("test-review")
    sha = "b" * 40
    loc("#github-export").click()
    expect(loc("#github-error")).to_contain_text("更新")
    sha = "a" * 40
    with page.expect_download() as download:
        loc("#github-export").click()
    with ZipFile(download.value.path()) as archive:
        assert set(archive.namelist()) == {"changes.json", "github_commit.py"}
        plan = json.loads(archive.read("changes.json"))
        assert plan["sha"] == sha and plan["title"] == "Change example" and plan["body"] == "PR details"
        assert "private-stdin" not in str(plan)
        assert plan["files"] == [
            {"path": "src/start.rb", "before": "puts A", "after": 'puts "<b>new</b>"'},
            {"path": "lib/new.rb", "before": None, "after": "B = 12"}]
        assert archive.read("github_commit.py") == (SITE.parents[2] / "web/github_commit.py").read_bytes()
    assert not errors, errors
    page.close()
    print("PASS GitHub pinned import, stale ref, source-only review and selected paths")


def check_github_private(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = page.locator
    sha = "a" * 40
    helper = (SITE.parents[2] / "web/github_commit.py").read_bytes()
    git = "https://api.github.com/repos/a/r/git/"
    raw = "https://raw.githubusercontent.com/a/r/" + sha + "/"
    branch = {"ref": "refs/heads/feature/ui", "object": {"type": "commit", "sha": sha}}
    unexpected = []

    def reject(route):
        unexpected.append(route.request.url)
        route.abort()

    # Only the public project may use GitHub's API and raw content hosts.
    github_hosts = re.compile(r"^https://(api\.github\.com|raw\.githubusercontent\.com)/")
    page.route(github_hosts, reject)
    page.route(git + "ref/heads/feature", lambda r: r.fulfill(status=404))
    page.route(git + "matching-refs/heads/feature/", lambda r: r.fulfill(json=[branch]))
    page.route(git + "ref/heads/feature/ui", lambda r: r.fulfill(json=branch))
    page.route(raw + "src/start.rb", lambda r: r.fulfill(body="puts A"))
    page.route(raw + "lib/a.rb", lambda r: r.fulfill(body="A = 42"))

    def export():
        loc("#github-branch").fill("verify/test")
        with page.expect_download() as download:
            loc("#github-export").click()
        with ZipFile(download.value.path()) as archive:
            assert archive.read("github_commit.py") == helper
            return json.loads(archive.read("changes.json"))

    root = "https://github.com/a/r/blob/feature/ui/"
    loc("#project-menu").click()
    loc("#github-url").fill(root + "src/start.rb\n" + root + "lib/a.rb")
    loc("#github-load").click()
    expect(loc("#source")).to_have_value("puts A")
    loc('#tabs [data-path="lib/a.rb"]').click()
    expect(loc("#source")).to_have_value("A = 42")
    loc("#source").fill("A = 43")
    loc("#project-menu").click()
    expect(loc("#publish")).to_be_enabled()
    loc("#github-review").click()
    expect(loc("#github-target")).to_contain_text("main.rb → src/start.rb")
    loc("#github-changes label input").check()
    plan = export()
    assert plan["branch"] == "feature/ui" and plan["name"] == "verify/test" and plan["sha"] == sha
    assert plan["files"] == [{"path": "lib/a.rb", "before": "A = 42", "after": "A = 43"}]
    assert not plan.get("private") and "repoId" not in plan
    page.keyboard.press("Escape")
    page.route(github_hosts, reject)
    loc("#github-private > summary").click()
    with page.expect_download() as download:
        loc("#github-tool").click()
    assert download.value.path().read_bytes() == helper

    def upload(data):
        loc("#github-private-file").set_input_files({
            "name": "github-private.json", "mimeType": "application/json", "buffer": json.dumps(data).encode()})

    data = {"format": "mruby-github-private-v1", "repo": "private/sample", "repoId": 123,
            "branch": "feature/private", "sha": sha, "files": [
                {"path": "src/start.rb", "source": "puts B"}, {"path": "lib/b.rb", "source": "B = 12"}]}
    upload({**data, "repoId": None})
    expect(loc("#project-error")).not_to_have_text("")
    expect(loc("#source")).to_have_value("A = 43")
    upload(data)
    expect(loc("#source")).to_have_value("puts B")
    loc("#source").fill("puts B + 1")
    expect(loc("#save-status")).to_contain_text("保存済み")
    expect(loc("#live-check")).to_have_text("構文 OK", timeout=15000)
    page.reload()
    expect(loc("#source")).to_have_value("puts B + 1")
    loc("#project-menu").click()
    expect(loc("#publish")).to_be_disabled()
    expect(loc("#ruby-files button")).to_have_text(["lib/b.rb", "main.rb"])
    loc("#github-review").click()
    expect(loc("#github-target")).to_contain_text("非公開")
    loc("#github-changes label input").check()
    loc("#github-branch").fill("verify//test")
    loc("#github-export").click()
    expect(loc("#github-error")).not_to_have_text("")
    plan = export()
    assert plan["private"] is True and plan["repoId"] == 123 and plan["repo"] == "private/sample"
    assert plan["branch"] == "feature/private" and plan["name"] == "verify/test" and plan["sha"] == sha
    assert plan["files"] == [{"path": "src/start.rb", "before": "puts B", "after": "puts B + 1"}]

    # A comparison must not allow applying private edits to the public workspace.
    page.keyboard.press("Escape")
    loc("#manage-projects").click()
    loc("#snapshot-name").fill("private-checkpoint")
    loc("#save-snapshot").click()
    expect(loc("#revisions")).to_contain_text("private-checkpoint")
    page.keyboard.press("Escape")
    loc("#projects").select_option("1")
    expect(loc("#source")).to_have_value("A = 43")
    loc("#project-menu").click()
    expect(loc("#publish")).to_be_enabled()
    loc("#manage-projects").click()
    row = loc("#revisions > div").filter(has_text="private-checkpoint")
    row.locator("summary").first.click()
    expect(row).to_contain_text("部分復元できません")
    expect(row.get_by_text("選択部分を復元")).to_have_count(0)
    assert not unexpected, unexpected
    assert not errors, errors
    page.close()
    print("PASS nested GitHub branches and private import, persistence, download and network isolation")


def check_revisions(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = page.locator
    menu = loc("#project-menu")
    source = loc("#source")

    def wait_for_syntax():
        # Navigation during the syntax Worker's module import can surface as
        # a WebKit page error. Check completion before leaving the editor.
        expect(loc("#live-check")).to_be_visible(timeout=15000)
        expect(loc("#live-check")).to_have_text("構文 OK")

    def manage():
        menu.click()
        loc("#manage-projects").click()

    menu.click()
    loc("#template").select_option("library")
    loc("#create-template").click()
    expect(source).to_have_value('puts greet("mruby")\n')
    source.fill("old\nkeep\nbefore")
    manage()
    expect(loc("#revisions")).to_contain_text("自動バックアップ")
    loc("#snapshot-name").fill("release-1")
    loc("#save-snapshot").click()
    expect(loc("#revisions")).to_contain_text("release-1")
    page.keyboard.press("Escape")
    source.fill("new\nkeep\nafter")
    expect(loc("#save-status")).to_contain_text("保存済み")
    wait_for_syntax()
    page.reload()
    manage()
    row = loc("#revisions > div").filter(has_text="release-1").first
    row.locator("summary").first.click()
    expect(row.locator("pre")).to_contain_text("- new")
    expect(row.locator("pre")).to_contain_text("+ old")
    row.locator("select").select_option(index=1)
    expect(row.locator("pre")).to_contain_text("差分なし")
    row.locator("select").select_option(index=0)
    expect(row.locator("pre")).to_have_class("source-diff split")
    expect(row.locator(".diff-before").first).to_contain_text("1 - new", use_inner_text=True)
    expect(row.locator(".diff-after").last).to_contain_text("3 + before", use_inner_text=True)
    row.locator("input").first.check()
    row.get_by_text("上下に表示").click()
    expect(row.locator("pre")).to_have_class("source-diff")
    expect(row.locator("input").first).to_be_checked()
    row.get_by_text("選択部分を復元").click()
    expect(source).to_have_value("old\nkeep\nafter")
    loc("#projects").select_option("1")
    expect(source).to_have_value("new\nkeep\nafter")

    menu.click()
    # Numeric rolling revisions must never evict named or spaced records.
    assert page.evaluate("""async () => {
        const { historyStore } = await import(new URL('history.js', document.getElementById('app').src).href);
        const history = historyStore();
        const projects = Array.from({length: 25}, (_, i) => ({
            label: 'test-' + i, files: [{path:'main.rb', source:'puts ' + i}]
        }));
        await history.archive(projects, []);
        for (const p of projects.slice(0, 11)) await history.backup(p);
        await history.backup(projects[10]);
        const rows = await history.list();
        return [rows.filter(r => !r.kind).length, rows.filter(r => r.name === 'release-1').length,
                rows.filter(r => r.kind === 'backup').length,
                rows.filter(r => r.kind === 'backup' && r.project.label === 'test-10').length];
    }""") == [20, 1, 10, 1]
    root = "https://github.com/a/r/blob/main/"
    page.route("https://api.github.com/repos/a/r/git/ref/heads/main", lambda r: r.fulfill(status=403))
    raw = "https://raw.githubusercontent.com/a/r/main/"
    page.route(raw + "lib/a.rb", lambda r: r.fulfill(body="A = 42"))
    page.route(raw + "app.rb", lambda r: r.fulfill(body="puts A"))
    page.route(raw + "missing.rb", lambda r: r.fulfill(status=404))
    loc("#github-url").fill(root + "app.rb\n" + root + "missing.rb")
    loc("#github-load").click()
    expect(loc("#project-error")).to_contain_text("GitHub")
    expect(source).to_have_value("new\nkeep\nafter")
    loc("#github-url").fill(root + "app.rb\n" + root + "lib/a.rb")
    loc("#github-load").click()
    expect(source).to_have_value("puts A")
    menu.click()
    expect(loc("#ruby-files button")).to_have_text(["lib/a.rb", "main.rb"])
    png = page.evaluate("document.createElement('canvas').toDataURL().split(',')[1]")
    data = {"format": "mruby-playground", "version": 1, "files": [{"path": "main.rb", "source": "puts 42"}],
            "assets": [{"name": "cover.png", "data": png}], "stdin": "not-public"}
    loc("#import-files").set_input_files({"name": "demo.json", "mimeType": "application/json",
                                          "buffer": json.dumps(data).encode()})
    expect(source).to_have_value("puts 42")
    menu.click()
    loc("#publish").click()
    loc("#publication summary").click()
    loc("#work-title").fill("My <test>")
    loc("#work-description").fill("</p><script>bad()</script>")
    for field in ("thumbnail", "icon", "splash"):
        loc("#work-" + field).select_option("cover.png")
    expect(loc("#cover-preview")).to_be_visible()
    expect(loc("#save-status")).to_contain_text("保存済み")
    wait_for_syntax()
    page.reload()
    menu.click()
    loc("#publish").click()
    wait_for_syntax()
    with page.expect_download(timeout=30000) as download:
        loc("#make-pages").click()
    with ZipFile(download.value.path()) as archive, TemporaryDirectory() as tmp:
        about = archive.read("about.html").decode()
        assert "not-public" not in about and "<script>" not in about and png in about
        archive.extractall(tmp)
        with serve(Path(tmp)) as published:
            page.goto(published + "about.html")
            expect(page.locator("h1")).to_have_text("My <test>")
            loc("a").click()
            expect(loc("#launch-screen")).to_be_visible()
            assert loc('link[rel="icon"]').get_attribute("href").endswith(png)
            loc("#launch-screen button").click()
            expect(loc("#run")).to_be_enabled(timeout=10000)
            expect(loc("#stdin")).to_have_value("")
            click(page, "run", "done")
            expect(loc("#console")).to_have_text("42")
    assert not errors, errors
    page.close()
    print("PASS snapshots, comparison, partial restore, GitHub batch and publication")


def check_csv(browser, url):
    page = browser.new_page()
    page.goto(url)
    loc = page.locator
    source = loc("#source")
    loc("#project-menu").click()
    loc("#data-panel summary").click()
    sample = 'name,note,,last\r\n"熊,猫","a""b\r\nc","",\r\n\r\nx,y'
    loc("#data-import").set_input_files({"name": "input.csv", "mimeType": "text/csv",
                                        "buffer": sample.encode()})
    expect(loc("#data-list")).to_contain_text("input.csv")
    page.keyboard.press("Escape")
    source.fill(r'''rows = VFS.read_csv("input.csv")
expected = [["name","note",nil,"last"],["熊,猫","a\"b\r\nc","",nil],[],["x","y"]]
raise "parse" unless rows == expected
raise "missing" unless VFS.read_csv("missing.csv").nil?
size = VFS.write_csv("round.csv", rows)
raise "size" unless size == VFS.read("round.csv").bytesize
raise "roundtrip" unless VFS.read_csv("round.csv") == rows
puts "CSV OK"''')
    click(page, "run", "done")
    expect(loc("#console")).to_have_text("CSV OK")
    if loc("#debug").is_enabled():
        loc('#gutter button[data-line="2"]').click()
        click(page, "debug", "paused")
        click(page, "continue", "done")
        expect(loc("#console")).to_have_text("CSV OK")
    source.fill(r'''VFS.write_csv("empty.csv", [])
raise unless VFS.read_csv("empty.csv") == []
VFS.write("large.csv", "熊,42\r" * 12000)
rows = VFS.read_csv("large.csv")
raise unless rows.size == 12000 && rows.last == ["熊", "42"]
VFS.delete("large.csv")''')
    click(page, "run", "done")
    for rows in ['[[nil]]', '[[123]]', '[["x" * 262144]]']:
        source.fill('VFS.write_csv("round.csv", ' + rows + ')')
        click(page, "run", "error")
        expect(loc("#console")).to_contain_text("ArgumentError")
    for invalid in ['"open', 'ab"cd', '"x"y']:
        source.fill('VFS.write("round.csv", ' + json.dumps(invalid) + ')\nVFS.read_csv("round.csv")')
        click(page, "run", "error")
        expect(loc("#console")).to_contain_text("ArgumentError")
    loc("#project-menu").click()
    with page.expect_download() as download:
        loc("#data-list").get_by_text("round.csv", exact=True).click()
    assert download.value.path().read_bytes() == '"name","note",,"last"\n"熊,猫","a""b\r\nc","",\n\n"x","y"\n'.encode()
    loc("#create-template").click()
    loc("#project-menu").click()
    loc("#data-import").set_input_files({"name": "big.txt", "mimeType": "text/plain",
                                        "buffer": ("熊" * 87381 + "x").encode()})
    expect(loc("#data-usage")).to_contain_text("262144 / 262144")
    page.keyboard.press("Escape")
    expect(loc("#save-status")).to_contain_text("保存済み")
    page.reload()
    source.fill('puts VFS.read("big.txt").bytesize\n63.times { |i| VFS.write(i.to_s + ".txt", "") }')
    click(page, "run", "done")
    expect(loc("#console")).to_have_text("262144")
    for bad in ['VFS.write("0.txt", "x")', 'VFS.write("extra.txt", "")']:
        source.fill(bad)
        click(page, "run", "error")
        expect(loc("#console")).to_contain_text("ArgumentError")
    loc("#project-menu").click()
    expect(loc("#data-usage")).to_contain_text("64 / 64")
    page.close()
    print("PASS CSV quoting, roundtrip, rollback, UTF-8 quota, reload and file count")


def check_storage(browser, url):
    page = browser.new_page()
    page.goto(url)
    loc = page.locator
    source = loc("#source")
    loc("#project-menu").click()
    loc("#data-panel summary").click()
    loc("#data-import").set_input_files({"name": "input.csv", "mimeType": "text/csv",
                                        "buffer": "name,n\n熊,42\n".encode()})
    expect(loc("#data-list")).to_contain_text("input.csv")
    page.keyboard.press("Escape")
    source.fill("""puts VFS.read("input.csv")
VFS.write("out.json", '{"n":42}')
puts VFS.read("out.json")""")
    click(page, "run", "done")
    expect(loc("#console")).to_contain_text("熊,42")
    if loc("#debug").is_enabled():
        loc('#gutter button[data-line="2"]').click()
        click(page, "debug", "paused")
        click(page, "continue", "done")
        expect(loc("#console")).to_contain_text("熊,42")
    expect(loc("#save-status")).to_contain_text("保存済み")
    page.reload()
    for bad in ['VFS.write("../x.txt", "x")', 'VFS.write("bad.json", "{")',
                'VFS.write("big.txt", "x" * 262144)', 'raise "abort"']:
        source.fill('VFS.delete("out.json")\n' + bad)
        click(page, "run", "error")
    loc("#project-menu").click()
    loc("#data-panel summary").click()
    with page.expect_download() as download:
        loc("#data-list").get_by_text("out.json", exact=True).click()
    assert json.loads(download.value.path().read_bytes()) == {"n": 42}
    loc("#create-template").click()
    source.fill('p VFS.read("out.json")')
    click(page, "run", "done")
    expect(loc("#console")).to_have_text("nil")
    loc("#projects").select_option("0")
    source.fill('puts VFS.read("out.json")\np VFS.delete("out.json")')
    click(page, "run", "done")
    expect(loc("#console")).to_contain_text('{"n":42}\ntrue')
    page.close()
    print("PASS workspace VFS, CSV/JSON, quota, rollback, reload and deletion")


def check_publish(browser, url):
    context = browser.new_context()
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    key = "mruby-playground:workspaces"
    source = page.locator("#source")
    source.fill('puts "原稿"')
    page.locator("#project-menu").click()
    saved = page.evaluate("key => localStorage.getItem(key)", key)
    assert '原稿' in saved
    page.keyboard.press("Escape")
    code = 'puts "共有 </script>"'
    source.fill(code)
    page.locator("#stdin").fill("private-input")
    page.locator("#project-menu").click()
    page.locator("#publish").click()
    links = []
    for kind in ("share", "run"):
        page.locator("#make-" + kind).click()
        link = page.locator("#share-url").input_value()
        assert link.startswith(url + "#" + kind + "=")
        links.append(link)
    with TemporaryDirectory() as tmp:
        for kind in ("html", "pages"):
            with page.expect_download(timeout=30000) as download:
                page.locator("#make-" + kind).click()
            path = Path(tmp) / download.value.suggested_filename
            download.value.save_as(path)
            if kind == "pages":
                with ZipFile(path) as archive:
                    assert set(archive.namelist()) == {"index.html", "LICENSES.txt", ".nojekyll"}
                    assert b"mruby/LICENSE" in archive.read("LICENSES.txt")
                    archive.extractall(tmp)
            html = Path(tmp) / "index.html"
            assert b'"debug.wasm":' not in html.read_bytes() and b'"run.wasm":' in html.read_bytes()
            player = context.new_page()
            player.on("pageerror", lambda e: errors.append(str(e)))
            if kind == "html" and browser.browser_type.name != "chromium":
                player.goto(html.as_uri())
            else:
                with serve(Path(tmp)) as published:
                    player.goto(published)
            expect(player.locator("#run")).to_be_enabled(timeout=10000)
            expect(player.locator("#source")).to_be_hidden()
            expect(player.locator("#stdin")).to_have_value("")
            click(player, "run", "done")
            expect(player.locator("#console")).to_contain_text("共有 </script>")
            player.close()
        if page.evaluate("!!WebAssembly.Suspending && !!window.OffscreenCanvas"):
            page.keyboard.press("Escape")
            page.keyboard.press("Escape")
            source.fill('Screen.open(40, 30)\nScreen.clear(:red)\nputs "canvas"')
            page.locator("#graphics").check()
            page.locator("#project-menu").click()
            page.locator("#publish").click()
            with page.expect_download(timeout=30000) as download:
                page.locator("#make-html").click()
            download.value.save_as(html)
            assert b'"run.wasm":' not in html.read_bytes() and b'"debug.wasm":' in html.read_bytes()
            player = context.new_page()
            with serve(Path(tmp)) as published:
                player.goto(published)
            expect(player.locator("#graphics")).to_be_checked()
            click(player, "run", "done")
            expect(player.locator("#console")).to_contain_text("canvas")
            player.close()
    page.close()
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    page.evaluate("([key, data]) => localStorage.setItem(key, data)", [key, saved])
    for link in [links[1], links[0], url + "#share=broken"]:
        page.goto("about:blank")
        page.goto(link)
        expect(page.locator("#guest")).to_be_visible()
        if link == links[1]:
            expect(page.locator("#source")).to_be_hidden()
            expect(page.locator("#stdin")).to_have_value("")
            expect(page.locator("#console")).to_be_empty()
            click(page, "run", "done")
            expect(page.locator("#console")).to_contain_text("共有 </script>")
        elif link == links[0]:
            expect(page.locator("#source")).to_have_value(code)
            page.locator("#source").fill("puts 42")
            page.wait_for_timeout(450)
            page.evaluate("window.dispatchEvent(new Event('pagehide'))")
        else:
            expect(page.locator("#guest-note")).to_contain_text("不正")
        assert page.evaluate("key => localStorage.getItem(key)", key) == saved
    page.goto("about:blank")
    page.goto(links[0])
    page.once("dialog", lambda d: d.dismiss())
    page.locator("#adopt").click()
    assert page.evaluate("key => localStorage.getItem(key)", key) == saved
    page.once("dialog", lambda d: d.accept())
    page.locator("#adopt").click()
    expect(page.locator("#guest")).to_be_hidden()
    page.reload()
    expect(page.locator("#source")).to_have_value(code)
    page.locator("#source").fill("puts 88")
    page.locator("#project-menu").click()
    page.reload()
    expect(page.locator("#source")).to_have_value("puts 88")
    page.locator("#project-menu").click()
    github = page.locator("#github-url")
    github.fill("https://example.org/a/r/blob/main/app.rb")
    page.locator("#github-load").click()
    expect(page.locator("#project-error")).to_contain_text("GitHub")
    page.route("https://api.github.com/repos/a/r/git/ref/heads/main", lambda r: r.fulfill(status=403))
    page.route("https://raw.githubusercontent.com/a/r/main/app.rb",
               lambda route: route.fulfill(body='puts "repo"', content_type="text/plain"))
    github.fill("https://github.com/a/r/blob/main/app.rb")
    page.locator("#github-load").click()
    expect(page.locator("#source")).to_have_value('puts "repo"')
    expect(page.locator("body")).to_have_attribute("data-state", "idle")
    assert not errors, errors
    context.close()
    print("PASS share, player, isolated draft, HTML and Pages ZIP")


def wait_for_release(page, version, previous=None):
    # Activation, the cache commit and the takeover of this document are
    # distinct events. Verify all three, including the cached entry content.
    page.wait_for_function("""async ([version, previous]) => {
        const registration = await navigator.serviceWorker.getRegistration();
        const active = registration?.active;
        if (!active || active === previous || active.state !== 'activated' ||
            active !== navigator.serviceWorker.controller || registration.installing || registration.waiting)
            return false;
        const scope = registration.scope;
        const prefix = 'mruby:' + scope + ':';
        const name = prefix + version;
        const meta = await caches.match(scope, {cacheName: prefix + 'meta'});
        if (!meta || await meta.text() !== name) return false;
        const root = 'assets/' + version + '/';
        const entry = await caches.match(scope + root + 'entry.html', {cacheName: name});
        return entry && (await entry.text()).includes('./' + root + 'app.js');
    }""", arg=[version, previous])


def compare_both(page, verdict):
    expect(page.locator("#versions")).to_have_value("both")
    page.locator("#run-compare").click()
    # Wait for both jobs, including failures, and expose their actual output
    # if loading either VM failed instead of timing out on the verdict alone.
    expect(page.locator("#run-compare")).to_be_enabled(timeout=15000)
    results = page.locator("#current-result, #legacy-result").all_text_contents()
    assert len(results) == 2 and all(text.startswith("完了\n") for text in results), results
    expect(page.locator("#compare-status")).to_contain_text(verdict)


def check_offline(browser, url, root=None):
    context = browser.new_context()
    page = context.new_page()
    held = root.with_name("held") if root else None

    def reload_offline():
        if root:
            root.rename(held)
        elif browser.browser_type.name != "webkit":
            context.set_offline(True)
        response = page.reload()
        if root and browser.browser_type.name == "chromium":
            assert response.ok and response.from_service_worker, response

    page.goto(url)
    page.locator("#project-menu").click()
    page.locator("#publish").click()
    page.locator("#offline").click()
    expect(page.locator("#offline-status")).to_contain_text("利用できます", timeout=30000)
    version = page.locator("#app").get_attribute("src").split("/")[-2]
    wait_for_release(page, version)
    reload_offline()
    source = page.locator("#source")
    result = "456"
    source.fill("puts " + result)
    click(page, "run", "done")
    expect(page.locator("#console")).to_have_text(result)
    expect(page.locator("#save-status")).to_contain_text("保存済み")
    if root:
        previous = page.evaluate_handle("navigator.serviceWorker.controller")
        assert version == json.loads((held / "version.json").read_text())["version"]
        # Publish the replacement atomically, without the previous assets. The
        # open tab must still load its own worker and VM from the older cache.
        new = "111111111111-1111111111111111"
        (held / "assets" / version).rename(held / "assets" / new)
        for path in (held / "offline.js", held / "index.html", held / "version.json",
                     held / "assets" / new / "entry.html"):
            path.write_text(path.read_text(encoding="utf-8").replace(version, new), encoding="utf-8")
        held.rename(root)
        # A server outage leaves navigator.onLine unchanged.
        page.evaluate("window.dispatchEvent(new Event('online'))")
        expect(page.locator("#update-notice")).to_be_visible()
        wait_for_release(page, new, previous)
        click(page, "run", "done")
        expect(page.locator("#console")).to_have_text(result)
        # Include a new edit made after the update was offered.
        result = "789"
        source.fill("puts " + result)
        expect(page.locator("#live-check")).to_be_visible(timeout=15000)
        expect(page.locator("#live-check")).to_have_text("構文 OK")
        expect(page.locator("#save-status")).to_contain_text("保存済み")
    elif browser.browser_type.name != "webkit":
        context.set_offline(False)
    with page.expect_response("**/version.json?*") as check:
        if root:
            page.locator("#apply-update").click()
        else:
            page.reload()
    assert check.value.ok
    if root:
        assert check.value.json()["version"] == new
        expect(page.locator("#app")).to_have_attribute("src", "./assets/" + new + "/app.js")
    expect(source).to_have_value("puts " + result)

    if root:
        # The new document must be controlled before the server disappears.
        wait_for_release(page, new)
        expect(page.locator("#offline-status")).to_contain_text("利用できます")
    # Run both comparison workers after the handover. This keeps Chromium's
    # update navigation separate and verifies the new cache without the server.
    reload_offline()
    if root:
        expect(page.locator("#app")).to_have_attribute("src", "./assets/" + new + "/app.js")
    expect(source).to_have_value("puts " + result)
    page.locator("#learn").click()
    page.locator("#api-search").fill("MRUBY_PLATFORM")
    page.locator("#api-list summary").first.click()
    page.locator(".run-legacy").click()
    expect(page.locator(".legacy-result")).to_contain_text('"unknown"', timeout=15000)
    expect(source).to_have_value("puts " + result)
    page.locator('[data-tool="compare"]').click()
    compare_both(page, "同じ")
    for name in ("current", "legacy"):
        expect(page.locator("#" + name + "-result")).to_contain_text(result)
    page.locator('[data-tool="course"]').click()
    page.locator("#course-source").fill(page.locator("#course-solution").text_content())
    page.locator("#course-grade").click()
    expect(page.locator("#course-score")).to_contain_text("正解")
    expect(source).to_have_value("puts " + result)
    context.close()
    print("PASS offline reload, Worker, reconnect and offline version comparison")


def check_cached_release(browser):
    with TemporaryDirectory() as tmp:
        root = Path(tmp) / "site"
        version = json.loads((SITE / "version.json").read_text())["version"]
        shutil.copytree(SITE / "assets" / version, root / "assets" / version)
        for name in ("index.html", "version.json", "offline.js"):
            shutil.copyfile(SITE / name, root / name)
        with serve(root) as url:
            check_offline(browser, url, root)


def check_reference(browser, url, debug):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = page.locator
    loc("#learn").click()
    # Run every published REPL example through the real REPL worker. Keep the
    # console transcript, including any writes before the returned value.
    counts = page.evaluate("""async debug => {
        const base = document.getElementById('app').src;
        const { reference } = await import(new URL('./reference.js', base));
        const { table } = await import(new URL('./api-table.js', base));
        const ids = new Set(reference.map(entry => entry.id));
        const { verdict } = await import(new URL('./comparison.js', base));
        for (const entry of reference.filter(e => e.mode === 'repl')) {
            const { normal, invalid } = table.behavior[entry.id];
            if (Boolean(invalid) !== Boolean(entry.errorSource)) throw Error(entry.id);
            for (const sample of [normal, invalid].filter(Boolean)) {
                if (sample.pair.length !== 2 || (!sample.reason && verdict(sample.pair) !== sample.verdict))
                    throw Error('Comparison mismatch: ' + entry.id);
            }
        }
        const kinds = new Set(['candidate', 'shared', 'namespace', 'restricted', 'internal']);
        for (const [id, current, old] of table.rows) {
            const gap = table.gaps[id];
            if (ids.has(id) === Boolean(gap)) throw Error('Coverage mismatch: ' + id);
            if (gap && !kinds.has(gap.kind)) throw Error('Unknown policy: ' + id);
            if (gap?.kind === 'shared' && !ids.has(gap.target)) throw Error('Missing target: ' + id);
            if ((old === 'error') !== Boolean(table.legacy[id])) throw Error('Missing or stale alternative: ' + id);
        }
        for (const id of ['Enumerable#hash', 'Fiber#inspect', 'Fiber#to_s', 'Module#const_missing',
                          'Module#deprecate_constant', 'NameError#name=', 'StopIteration#result=',
                          'String#sum', 'Range#step', 'Enumerable#slice_when', 'Integer#[]',
                          'MatchData#deconstruct_keys', 'KeyError#key', 'Enumerator::Lazy#compact']) {
            if (!ids.has(id)) throw Error('Missing example: ' + id);
        }
        const { createSession } = await import(new URL('./runtime.js', base));
        const studyURL = new URL('./study-worker.js', base);
        const worker = new Worker(studyURL, {type: 'module'});
        const legacy = new Worker(studyURL, {type: 'module'});
        const counts = {};
        const names = new Set();
        async function study(data, target = worker) {
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(Error('study timeout')), 15000);
                target.onerror = e => reject(Error(e.message));
                target.onmessage = ({data}) => {
                    clearTimeout(timer);
                    if (data.fatal || data.status) reject(Error(data.fatal || data.text));
                    else resolve(data);
                };
                target.postMessage(data);
            });
        }
        try {
            for (const {mode, signature, description, source, expected} of reference) {
                if (names.has(signature) || !description || !source) throw Error(signature);
                names.add(signature);
                counts[mode] = (counts[mode] || 0) + 1;
                if (mode !== 'repl') continue;
                const {text} = await study({action: 'repl', source});
                if (text.trimEnd() !== expected) throw Error(signature + ' ' + text);
            }
            // Inputs that used to be exception examples are now valid in the current VM.
            for (const [source, expected] of [
                ['{a: 1}.transform_keys({a: :b}).keys', '=> [:b]'],
                ['(1..2).lazy.zip([1]).force', '=> [[1, 1], [2, nil]]'],
                ['Set[1].disjoint?([2])', '=> true']
            ]) {
                const {text} = await study({action: 'repl', source});
                if (text.trimEnd() !== expected) throw Error(source + ' ' + text);
            }
            for (const [id, {source, error, reason, output}] of Object.entries(table.legacy)) {
                if (!error || !reason || !output || !source) throw Error('Incomplete alternative: ' + id);
                const files = [{path: 'main.rb', source}];
                const {text} = await study({action: 'compare', files, stdin: '', legacy: true}, legacy);
                if (text.trimEnd() !== output) throw Error(id + ' ' + text);
            }
            const examples = mode => reference.filter(r => r.mode === mode).map(r => r.source).join('\\n');
            const suite = await study({action: 'tests', files: [{path: 'main.rb', source: ''}],
                stdin: '', tests: examples('tests')});
            if (suite.failed || suite.results.length !== counts.tests) throw Error(suite.results.join());
            if (debug) {
                const {routeAssets} = await import(new URL('./star-route.js', base));
                const {toneWav} = await import(new URL('./assets.js', base));
                const assets = [...routeAssets(), {name: 'chime.wav', data: toneWav(550, 160)}];
                for (const mode of ['terminal', 'graphics']) {
                    await new Promise((resolve, reject) => {
                        const session = createSession(event => {
                            if (event.type === 'error') reject(Error(event.message));
                            if (event.type === 'done') resolve();
                        });
                        session.start({source: examples(mode), assets, terminal: true, graphics: mode === 'graphics'});
                    });
                }
            }
            return counts;
        } finally { worker.terminate(); legacy.terminate(); }
    }""", debug)
    assert counts["repl"] >= 1084 and counts["terminal"] >= 14 and counts["graphics"] >= 31 and counts["tests"] >= 4
    # Traverse every page. A bounded DOM must not hide or duplicate results.
    def page_names(matrix=True):
        return page.evaluate("""matrix => {
            const names = [];
            const size = matrix ? 60 : 24;
            const selector = matrix ? '#api-rows th' : '#api-list article > code';
            const pager = document.getElementById('api-page');
            const next = document.getElementById('api-next');
            const pages = Math.max(1, pager.length);
            for (let i = 0; i < pages; i++) {
                const nodes = [...document.querySelectorAll(selector)];
                if (nodes.length > size || (i < pages - 1 && nodes.length !== size))
                    throw Error('Incorrect page size: ' + nodes.length);
                names.push(...nodes.map(el => el.firstChild.textContent));
                if (i < pages - 1) next.click();
            }
            if (pages > 1 && !next.disabled) throw Error('Missing last page boundary');
            return names;
        }""", matrix)

    expect(loc("#api-prev")).to_be_disabled()
    signatures = page_names(False)
    assert len(signatures) == len(set(signatures)) == sum(counts.values())
    loc("#api-page").select_option("0")
    loc("#api-forward").click()
    expect(loc("#api-page")).to_be_focused()
    expect(loc("#api-list article > code").first).to_have_text(signatures[24])
    loc("#api-prev").click()
    expect(loc("#api-list article > code").first).to_have_text(signatures[0])
    loc("#api-matrix").click()
    expect(loc("#api-list")).to_be_empty()
    expect(loc("#api-versions thead th")).to_have_text(["名前", "4.1.0", "4.0.0"])
    names = page_names()
    assert len(names) == len(set(names)) and len(names) >= 1200
    loc("#api-support").select_option("examples")
    assert len(page_names()) == sum(counts.values())
    loc("#api-support").select_option("errors")
    error_names = page_names()
    assert len(error_names) == len(set(error_names)) >= 300
    loc("#api-search").fill("Array#fill RangeError")
    expect(loc("#api-pages")).to_be_hidden()
    loc("#api-rows button").click()
    expect(loc("#api-rows")).to_be_empty()
    loc("#api-list summary").click()
    expect(loc(".api-failure")).to_have_text("[1, 2].fill(:x, -4..0)")
    expect(loc("#repl-log")).to_be_empty()
    loc("#api-matrix").click()
    loc("#api-search").fill("Kernel.Integer ArgumentError")
    expect(loc("#api-rows button")).to_have_text("Kernel.Integer")
    loc("#api-rows button").click()
    loc("#api-list summary").click()
    expect(loc("#api-list .api-failure")).to_have_text('Kernel.Integer("102", 2)')
    expect(loc("#api-list dl")).to_contain_text("ArgumentError")
    expect(loc("#repl-log")).to_be_empty()
    expect(loc("#api-list .api-legacy")).to_contain_text("NoMethodError")
    expect(loc("#api-list .api-legacy pre")).to_have_text(['p Integer("ff", 16)', '255'])
    expect(loc(".legacy-result")).to_be_empty()
    original = loc("#source").input_value()
    # Stop synchronously before the Worker replies, then run in a fresh VM.
    page.evaluate("""() => {
        document.querySelector('.run-legacy').click();
        document.getElementById('learn-stop').click();
    }""")
    expect(loc(".legacy-result")).to_contain_text("停止")
    # An aborted request must not overwrite progress on an immediate retry.
    page.evaluate("""async () => {
        const play = document.querySelector('.run-legacy');
        play.click();
        document.getElementById('learn-stop').click();
        play.click();
        await Promise.resolve();
        if (!document.querySelector('.legacy-result').textContent.includes('処理中'))
            throw Error('Stale status after retry');
    }""")
    expect(loc(".legacy-result")).to_have_text("実行結果\n255", timeout=15000)
    expect(loc("#source")).to_have_value(original)
    expect(loc("#repl-log")).to_be_empty()
    expect(loc("#console")).to_be_empty()
    loc("#api-matrix").click()
    loc("#api-search").fill("")
    loc("#api-support").select_option("legacy")
    assert len(page_names()) == 153
    loc("#api-search").fill("Module#deprecate_constant NoMethodError")
    expect(loc("#api-rows td")).to_have_text(["例成功", "例エラー"])
    loc("#api-rows button").click()
    expect(loc("#api-list .api-legacy")).to_contain_text("respond_to?")
    expect(loc("#repl-source")).to_have_value("")
    expect(loc("#repl-log")).to_be_empty()
    loc("#api-matrix").click()
    loc("#api-support").select_option("errors")
    loc("#api-search").fill("Math.acos( Math::DomainError")
    expect(loc("#api-rows button")).to_have_text("Math.acos")
    loc("#api-rows button").click()
    loc("#api-list summary").click()
    expect(loc("#api-list dl")).to_contain_text("Float")
    expect(loc("#api-list dl")).to_contain_text("Math::DomainError")
    expect(loc("#api-list .api-failure")).to_have_text("Math.acos(2)")
    expect(loc("#repl-source")).to_have_value("")
    expect(loc("#repl-log")).to_be_empty()
    loc("#api-list details button").filter(has_text="Math.cos").click()
    expect(loc("#api-list code").first).to_have_text("Math.cos(radians)")
    loc("#api-list summary").first.click()
    expect(loc("#api-list details button").filter(has_text="Math.acos")).to_be_visible()
    loc("#api-reset").click()
    loc("#api-search").fill("Set#delete_all")
    expect(loc("#api-list pre span")).to_have_text("=> [2]")
    loc("#api-reset").click()
    loc("#api-matrix").click()
    loc("#api-support").select_option("missing")
    missing = len(page_names())
    assert missing == len(names) - sum(counts.values())
    total = 0
    for kind in ["internal", "restricted", "candidate", "namespace", "shared"]:
        loc("#api-support").select_option(kind)
        expect(loc("#api-gap-guide")).to_be_visible()
        total += len(page_names())
    assert total == missing
    loc("#api-search").fill("Fixnum#times")
    expect(loc("#api-rows small")).to_contain_text("Integer#times")
    expect(loc("#api-rows td")).to_have_text(["登録", "登録"])
    loc("#api-rows button").click()
    expect(loc("#api-list code").first).to_contain_text("Integer#times")
    expect(loc("#repl-log")).to_be_empty()
    loc("#api-matrix").click()
    loc("#api-support").select_option("namespace")
    loc("#api-search").fill("Fixnum")
    loc("#api-rows button").click()
    expect(loc("#api-search")).to_have_value("Integer.")
    expect(loc("#api-list code").first).to_contain_text("Integer")
    loc("#api-matrix").click()
    loc("#api-support").select_option("restricted")
    loc("#api-search").fill("Regexp#encoding")
    expect(loc("#api-rows small")).to_have_text("環境・状態に依存")
    expect(loc("#api-rows button")).to_have_count(0)
    loc("#api-reset").click()
    expect(loc("#api-gap-guide")).to_be_hidden()
    loc("#api-support").select_option("common")
    loc("#api-search").fill("Array#count")
    expect(loc("#api-rows td")).to_have_text(["例成功", "例成功"])
    loc("#api-support").select_option("diff")
    expect(loc("#api-rows tr")).to_have_count(0)
    loc("#api-search").fill("MRUBY_PLATFORM")
    expect(loc("#api-rows td")).to_have_text(["例成功", "例エラー"])
    loc("#api-search").fill("GC.step_limit=")
    expect(loc("#api-rows td")).to_have_text(["登録", "—"])
    loc("#api-search").fill("Terminal.read_key")
    expect(loc("#api-rows td")).to_have_text(["対話", "対象外"])
    loc("#api-support").select_option("gems")
    loc("#api-search").fill("mruby-regexp")
    expect(loc("#api-rows td")).to_have_text(["組込", "—"])
    loc("#api-reset").click()
    loc("#api-search").fill("String.scan")
    expect(loc("#api-rows td")).to_have_text(["例成功", "例エラー"])
    loc("#api-rows button").click()
    expect(loc("#api-versions")).to_be_hidden()
    expect(loc("#api-list code")).to_have_text("String#scan(regexp)")
    expect(loc("#repl-source")).to_have_value("")
    loc("#api-list summary").click()
    expect(loc("#api-list dl")).to_contain_text("mruby-regexp")
    expect(loc("#api-list dl")).to_contain_text("Array")
    expect(loc("#api-list .api-legacy")).to_contain_text("NameError")
    expect(loc("#api-list .api-legacy pre").last).to_have_text('["12", "34"]')
    loc("#api-list details button").filter(has_text="Regexp#match?").click()
    expect(loc("#api-list code")).to_have_text("Regexp#match?(string)")
    loc("#api-reset").click()
    loc("#api-search").fill("Integer.sqrt ArgumentError")
    expect(loc("#api-list code")).to_have_text("Integer.sqrt(n)")
    loc("#api-list summary").click()
    expect(loc("#api-list dl")).to_contain_text("mruby-numeric-ext")
    expect(loc("#api-list dl")).to_contain_text("ArgumentError")
    expect(loc("#api-list pre span")).to_have_text("=> 4")
    page.keyboard.press("Escape")
    expect(loc("#api-list")).to_be_empty()
    expect(loc("#api-rows")).to_be_empty()
    loc("#source").fill("puts old")
    loc("#source").evaluate("el => el.setSelectionRange(5, 8)")
    loc("#learn").click()
    insert = loc("#api-list button").filter(has_text="エディターに挿入")
    page.once("dialog", lambda dialog: dialog.dismiss())
    insert.click()
    expect(loc("#source")).to_have_value("puts old")
    expect(loc("#learn-dialog")).to_be_visible()
    page.once("dialog", lambda dialog: dialog.accept())
    insert.click()
    expect(loc("#source")).to_have_value("puts Integer.sqrt(17)")
    expect(loc("#learn-dialog")).to_be_hidden()
    expect(loc("body")).to_have_attribute("data-state", "idle")
    loc("#source").fill("puts ")
    loc("#learn").click()
    insert.click()
    expect(loc("#source")).to_have_value("puts Integer.sqrt(17)")
    loc("#source").fill("")
    loc("#learn").click()
    loc("#api-reset").click()
    loc("#api-search").fill("Kernel.Integer 非公開")
    loc("#api-list summary").click()
    loc("#api-list .api-legacy button").filter(has_text="代替コードを挿入").click()
    expect(loc("#source")).to_have_value('p Integer("ff", 16)')
    expect(loc("body")).to_have_attribute("data-state", "idle")
    loc("#learn").click()
    loc("#api-reset").click()
    loc("#api-category").select_option("文字列・シンボル")
    loc("#api-search").fill("ＳＴＲＩＮＧ.size 文字数")
    expect(loc("#api-list article")).to_have_count(1)
    expect(loc("#api-list pre span")).to_have_text("=> 3")
    loc("#api-search").fill("no_such_api")
    expect(loc("#api-list")).to_contain_text("該当する項目がありません")
    loc("#api-reset").click()
    expect(loc("#api-list article")).to_have_count(24)
    expect(loc("#api-count")).to_contain_text(f"作例 {sum(counts.values())} / {sum(counts.values())}")
    loc("#api-search").fill("assert_equal(")
    expect(loc("#api-list article code").first).to_contain_text("assert_equal(")
    loc("#api-list button").first.click()
    expect(loc("#test-source")).to_have_value(re.compile("assert_equal"))
    expect(loc("#test-status")).to_be_empty()
    page.keyboard.press("Escape")
    for query, mode in [("Terminal.draw(", "terminal"), ("Screen.circle(", "graphics")]:
        loc("#learn").click()
        loc("#api-search").fill(query)
        expect(loc("#api-list article code").first).to_contain_text(query)
        button = loc("#api-list button").first
        if not debug:
            expect(button).to_be_disabled()
            page.keyboard.press("Escape")
            continue
        button.click()
        expect(loc("#" + mode)).to_be_checked()
        expect(loc("body")).to_have_attribute("data-state", "idle")
        assert query in loc("#source").input_value()
    assert not errors, errors
    page.close()
    print("PASS API reference", counts)


def check_learning(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = lambda name: page.locator("#" + name)
    def tab(name):
        page.locator('[data-tool="' + name + '"]').click()

    loc("source").fill('def twice(x)\n  x * 2\nend\nputs MRUBY_VERSION\nputs gets')
    loc("stdin").fill("同じ入力")
    loc("learn").click()
    expect(loc("compatibility")).to_contain_text("require")
    loc("api-search").fill("mruby-math")
    expect(loc("gem-list")).to_contain_text("mruby-math")
    loc("api-search").fill("Array#map")
    loc("api-list").locator("button").first.click()
    expect(loc("api-reference")).to_be_hidden()
    expect(loc("reference")).to_be_hidden()
    expect(loc("repl-source")).to_have_value("[1, 2, 3].map { |n| n * 2 }")
    loc("evaluate").click()
    expect(loc("repl-log")).to_contain_text("=> [2, 4, 6]", timeout=15000)
    for expression, expected in [
            ("x = 21", "=> 21"), ('raise "bad"', "RuntimeError"),
            ("if", "SyntaxError"), ("x *= 2", "=> 42"),
            ("def twice(y); y * 2; end", "=> :twice"), ("twice(x)", "=> 84")]:
        loc("repl-source").fill(expression)
        loc("repl-source").press("Control+Enter")
        expect(loc("repl-log")).to_contain_text(expected)
    loc("repl-reset").click()
    expect(loc("repl-log")).to_be_empty()
    loc("repl-source").fill("x")
    loc("evaluate").click()
    expect(loc("repl-log")).to_contain_text("NoMethodError")
    loc("repl-source").fill("loop {}")
    loc("evaluate").click()
    loc("learn-stop").click()
    expect(loc("learn-status")).to_contain_text("停止")
    loc("repl-source").fill('puts "x" * 70000')
    loc("evaluate").click()
    expect(loc("learn-status")).to_contain_text("64 KiB")
    tab("tests")
    suite = '''test("合格") { assert_equal 42, twice(21) }
test("失敗") { assert_equal 7, twice(3) }
test("例外") { assert_raises(RuntimeError) { raise "sample" } }'''
    loc("test-source").fill(suite)
    loc("run-tests").click()
    expect(loc("test-status")).to_have_text("成功 2 件 · 失敗 1 件", timeout=15000)
    expect(loc("test-output")).to_contain_text("expected 7, got 6")
    expect(loc("test-output")).to_contain_text("✓ 例外")
    tab("inspect")
    loc("ast").click()
    expect(loc("inspect-output")).to_contain_text("PROGRAM")
    expect(loc("inspect-output")).to_contain_text("DEF")
    expect(loc("inspect-output")).not_to_contain_text("同じ入力")
    loc("bytecode").click()
    expect(loc("inspect-output")).to_contain_text("RETURN")
    expect(loc("inspect-output")).to_contain_text("↳ L")
    expect(loc("inspect-output")).to_contain_text("IREP · 深さ 1")
    tab("compare")
    compare_both(page, "違い")
    expect(loc("current-result")).to_contain_text("4.1.0\n同じ入力", timeout=15000)
    expect(loc("legacy-result")).to_contain_text("4.0.0\n同じ入力", timeout=15000)
    loc("versions").select_option("legacy")
    loc("run-compare").click()
    expect(loc("legacy-result")).to_contain_text("4.0.0")
    expect(loc("current-result")).to_be_hidden()
    page.keyboard.press("Escape")
    page.reload()
    loc("learn").click()
    tab("tests")
    expect(loc("test-source")).to_have_value(suite)
    tab("repl")
    expect(loc("repl-log")).to_be_empty()
    page.keyboard.press("Escape")
    loc("project-menu").click()
    with page.expect_download() as download:
        loc("export-project").click()
    assert json.loads(Path(download.value.path()).read_text(encoding="utf-8"))["tests"] == suite
    loc("publish").click()
    loc("make-share").click()
    link = loc("share-url").input_value()
    guest = browser.new_page()
    guest.goto(link)
    guest.locator("#learn").click()
    guest.locator('[data-tool="tests"]').click()
    expect(guest.locator("#test-source")).to_have_value("")
    guest.close()
    assert not errors, errors
    page.close()
    print("PASS reference, stateful REPL, tests, Prism tree, bytecode and version comparison")


def check_lessons(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = page.locator
    main = "x = 0\nputs 10 / x"
    loc("#source").fill(main)
    click(page, "run", "error")
    loc("#console .error-help > summary").click()
    expect(loc("#console .error-help").first).to_contain_text("0 で割")
    loc("#console .error-help details summary").first.click()
    expect(loc("#console .error-help code").first).to_contain_text("12 / n")
    loc("#console .error-help details summary").last.click()
    expect(loc("#console .error-help code").last).to_contain_text("n == 0")
    loc("#console .error-help button").click()
    expect(loc("#source")).to_be_focused()

    def open_lessons():
        loc("#learn").click()
        loc('[data-tool="course"]').click()

    open_lessons()
    answer = loc("#course-source")
    grade = loc("#course-grade")
    score = loc("#course-score")
    unit = loc("#course-unit")
    expect(loc("#course-progress")).to_have_text("0 / 200 問正解")
    expect(loc("#course-item option")).to_have_count(50)
    loc("#tutorial summary").click()
    expect(loc("#tutorial pre")).to_contain_text("twice")
    loc("#tutorial summary").click()
    loc("#course-hint").click()
    loc("#course-hint").click()
    expect(loc("#course-hints p")).to_have_count(2)
    expect(loc("#course-answer pre")).to_be_hidden()
    answer.fill('puts "正解"\ndef hello(name)\n  1 / 0\nend')
    grade.click()
    expect(score).to_contain_text("要復習")
    loc("#course-results .error-help button").first.click()
    assert answer.evaluate("e => e.value.slice(e.selectionStart, e.selectionEnd)") == "  1 / 0"
    unit.select_option("review")
    expect(loc("#course-item option")).to_have_count(1)
    answer.fill('def hello(name)\n  "wrong"\nend')
    grade.click()
    expect(loc("#course-results")).to_contain_text('実際 "wrong"')
    page.reload()
    open_lessons()
    expect(answer).to_have_value('def hello(name)\n  "wrong"\nend')
    expect(loc("#course-record")).to_contain_text("挑戦 2 回")
    unit.select_option("review")
    loc("#course-answer summary").click()
    solution = loc("#course-solution").text_content()
    answer.fill(solution)
    grade.click()
    expect(score).to_have_text("正解 · 2 / 2 件成功")
    expect(loc("#course-progress")).to_have_text("1 / 200 問正解")
    unit.select_option("basic")
    unit.select_option("review")
    expect(loc("#course-empty")).to_contain_text("ありません")
    unit.select_option("debug")
    grade.click()
    expect(loc("#course-results")).to_contain_text("SyntaxError")
    answer.fill("loop {}")
    grade.click()
    loc("#learn-stop").click()
    expect(score).to_have_text("停止しました。")
    expect(loc("#course-record")).to_contain_text("挑戦 1 回")
    unit.select_option("basic")
    loc("#course-copy").click()
    title = "<b>私の問題</b>"
    loc("#author-title").fill(title)
    loc("#author-add").click()
    loc("#author-save").click()
    expect(loc("#author-result")).to_contain_text("空欄")
    loc("#author-tests button").last.click()
    loc("#author-check").click()
    expect(loc("#author-result")).to_contain_text("正解")
    loc("#author-save").click()
    expect(loc("#course-title")).to_have_text(title)
    expect(loc("#course-title b")).to_have_count(0)
    expect(unit).to_have_value("custom")
    answer.fill("# personal answer")
    with page.expect_download() as saving:
        loc("#course-export").click()
    data = json.loads(saving.value.path().read_bytes())
    assert "personal answer" not in str(data) and data["lesson"]["solution"] == solution

    def upload(payload):
        loc("#course-file").set_input_files({"name": "lesson.json", "mimeType": "application/json",
                                              "buffer": json.dumps(payload).encode()})

    upload({**data, "lesson": {**data["lesson"], "cases": []}})
    expect(loc("#course-io")).to_contain_text("テスト")
    expect(answer).to_have_value("# personal answer")
    upload(data)
    expect(loc("#course-io")).to_contain_text("まだ実行していません")
    expect(loc("#course-record")).to_contain_text("未挑戦")
    expect(loc("#course-item option")).to_have_count(2)
    answer.fill(solution)
    grade.click()
    expect(score).to_contain_text("正解")
    page.reload()
    open_lessons()
    expect(unit).to_have_value("custom")
    expect(answer).to_have_value(solution)
    expect(loc("#course-progress")).to_have_text("1 / 200 問正解")
    page.once("dialog", lambda dialog: dialog.accept())
    loc("#course-remove").click()
    expect(answer).to_have_value("# personal answer")
    page.keyboard.press("Escape")
    expect(loc("#source")).to_have_value(main)
    assert not errors, errors
    page.close()
    print("PASS Japanese error guides, isolated grading, review, progress, authoring and lesson JSON")


def check_library(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    loc = page.locator
    tools = loc('[data-tool="library"]')
    source = loc("#source")
    main = 'puts gets\nputs Demo::Scale.new.twice(6)\n# twice\n"twice"'
    source.fill(main)
    loc("#stdin").fill("同じ入力")
    loc("#learn").click()
    tools.click()
    loc("#library-package summary").click()

    def upload(files):
        data = BytesIO()
        with ZipFile(data, "w", compression=ZIP_DEFLATED) as archive:
            for path, code in files:
                archive.writestr(path, code)
        loc("#library-zip").set_input_files({"name": "library.zip", "mimeType": "application/zip",
                                              "buffer": data.getvalue()})

    upload([("main.rb", "raise")])
    expect(loc("#library-io")).to_contain_text("main.rb")
    upload([("../bad.rb", "raise")])
    expect(loc("#library-io")).to_contain_text("パス")
    expect(loc("#projects option")).to_have_count(1)
    base = "# 基底クラス\nclass Base\nend"
    child = ("module Demo\n  class Scale < Base\n    def twice(x)\n      x * 2\n    end\n"
             "    def self.unused(x)\n      x\n    end\n  end\nend")
    upload([("lib/base.rb", base), ("lib/scale.rb", child)])
    expect(loc("#projects option")).to_have_count(2)
    expect(source).to_have_value(base)
    expect(loc("#console")).to_be_empty()
    loc("#learn").click()
    tools.click()
    expect(loc("#library-tree")).to_contain_text("Demo::Scale#twice(x)")
    expect(loc("#library-tree")).to_contain_text("Demo::Scale.unused")
    expect(loc("#library-graph")).to_contain_text("継承")
    expect(loc("#library-graph")).to_contain_text("lib/base.rb")
    expect(loc("#library-graph")).to_contain_text("main.rb")
    loc("#library-tree button").filter(has_text="定義へ").first.click()
    expect(source).to_have_value(base)
    loc("#learn").click()
    tools.click()
    loc("#library-search").fill("twice")
    expect(loc("#library-tree")).not_to_contain_text("unused")
    expect(loc(".symbol-row summary")).to_have_text("使用候補 1 件")
    loc(".symbol-row summary").click()
    loc(".symbol-row details button").click()
    expect(source).to_have_value(main)
    assert source.evaluate("el => el.selectionStart") == main.index("twice")
    loc("#learn").click()
    tools.click()
    with page.expect_download() as doc:
        loc("#library-doc").click()
    markdown = doc.value.path().read_text(encoding="utf-8")
    assert "Demo::Scale#twice(x)" in markdown and "基底クラス" in markdown
    if not loc("#library-export").is_visible():
        loc("#library-package summary").click()
    loc("#library-files input").first.uncheck()
    with page.expect_download() as download:
        loc("#library-export").click()
    with ZipFile(download.value.path()) as archive:
        assert archive.namelist() == ["lib/scale.rb"]
        assert archive.read("lib/scale.rb").decode() == child
    upload([("lib/base.rb", "raise")])
    expect(loc("#library-io")).to_contain_text("重複")
    expect(loc("#projects option")).to_have_count(2)
    loc("#library-bench").click()
    expect(loc("#library-status")).to_contain_text("中央値", timeout=15000)
    expect(loc("#bench-result pre")).to_contain_text("同じ入力\n12")
    assert loc("#bench-result pre").inner_text().count(" / ") == 4
    loc('[data-tool="tests"]').click()
    tests = loc("#test-source")
    suite = 'test("倍") { assert_equal 8, Demo::Scale.new.twice(4) }'
    tests.fill(suite)
    tools.click()
    loc("#library-stubs").click()
    assert tests.input_value().startswith(suite + "\n")
    assert "Demo::Scale#twice" in tests.input_value()
    loc("#run-tests").click()
    expect(loc("#test-status")).to_contain_text("失敗 2 件", timeout=15000)
    tests.fill(suite)
    loc("#run-tests").click()
    expect(loc("#test-status")).to_contain_text("成功 1 件", timeout=15000)
    cov = loc("#test-coverage details").filter(has_text="lib/scale.rb")
    expect(cov).to_contain_text("未実行 1")
    cov.locator("summary").click()
    expect(cov.locator("button")).to_contain_text("7 行")
    cov.locator("button").click()
    expect(source).to_have_value(child)
    expect(loc('#gutter [aria-current="line"]')).to_have_attribute("data-line", "7")
    loc("#learn").click()
    loc('[data-tool="tests"]').click()
    tests.fill(suite + '\ntest("追加") { assert_equal 99, Demo::Scale.unused(99) }')
    loc("#run-tests").click()
    expect(loc("#test-status")).to_contain_text("成功 2 件", timeout=15000)
    expect(cov).to_contain_text("未実行 0")
    page.keyboard.press("Escape")
    loc("#projects").select_option("0")
    expect(source).to_have_value(main)
    expect(loc("#stdin")).to_have_value("同じ入力")
    expect(loc("#test-source")).to_have_value("")
    source.fill("loop { }")
    loc("#learn").click()
    tools.click()
    loc("#library-bench").click()
    loc("#learn-stop").click()
    expect(loc("#library-status")).to_contain_text("停止")
    expect(loc("#bench-result")).to_be_empty()
    assert not errors, errors
    page.close()
    print("PASS library tree, graph, references, docs, ZIP isolation, benchmarks and coverage")


def check_cruby(browser, url):
    page = browser.new_page()
    page.goto(url)
    loc = page.locator
    source = loc("#source")
    code = 'a = [1,2]\na.map { |n| n * 3 }'
    source.fill(code)
    pos = code.index("map") + 1
    source.evaluate("(el, pos) => el.setSelectionRange(pos, pos)", pos)
    source.press("F1")
    summary = loc("#cruby-summary")
    expect(summary).to_contain_text(re.compile(r"mruby 4\.1\.0 / CRuby \d+\.\d+\.\d+"))
    expect(summary).to_contain_text("300 例中 298 件一致・2 件差あり")
    results = loc("#api-list .cruby-results")
    expect(results).to_be_visible()
    expect(results.locator("td")).to_have_text(["一致 [1,2,3].map { |n| n * 2 }", "[2, 4, 6]", "[2, 4, 6]"])
    loc("#cruby-extra summary").click()
    expect(loc("#cruby-extra")).to_contain_text("false || 3")
    loc("#api-search").fill("CRuby 差あり")
    expect(loc("#api-list article")).to_have_count(1)
    loc("#api-list summary").click()
    for name in ("File", "IO"):
        row = results.locator("tbody tr").filter(has_text=f"(:{name})")
        expect(row.locator("td")).to_have_text([f"差あり Object.const_defined?(:{name})", "false", "true"])
    loc("#api-search").fill("Array#fetch CRuby")
    loc("#api-list summary").first.click()
    expect(results).to_contain_text("IndexError")
    loc("#api-search").fill("Math.acos")
    loc("#api-list summary").first.click()
    expect(loc("#api-list details").first).to_contain_text("未検証")
    expect(results).to_have_count(0)
    page.keyboard.press("Escape")
    expect(source).to_have_value(code)
    expect(loc("#console")).to_be_empty()
    page.close()
    print("PASS CRuby summary, F1, output, differences, exception class and untested API")


def check_context(browser, url):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    loc = page.locator
    source = loc("#source")
    code = 'name = "12"\nname.scan(/\\d/)\n# name.scan'
    source.fill(code)
    pos = code.index('scan') + 2
    source.evaluate('(el, pos) => el.setSelectionRange(pos, pos)', pos)
    source.press('F1')
    expect(loc("#api-list article > code")).to_have_text("String#scan(regexp)")
    expect(loc(".normal-case")).to_contain_text("差あり")
    expect(loc(".normal-case")).to_contain_text("NameError")
    expect(loc(".invalid-case")).to_contain_text("NoMethodError")
    expect(loc(".legacy-result")).to_be_empty()
    loc(".normal-case button").click()
    expect(loc(".normal-case .comparison")).to_have_count(2, timeout=15000)
    page.keyboard.press("Escape")
    expect(source).to_have_value(code)
    page.wait_for_function("pos => document.querySelector('#source').selectionStart === pos", arg=pos)
    loc("#review-code").click()
    expect(loc("#review-list")).to_contain_text("String#scan")
    expect(loc("#review-list button").filter(has_text="API・代替例")).to_have_count(1)
    loc("#review-version").select_option("4.1.0")
    expect(loc("#review-list")).not_to_contain_text("String#scan")
    loc("#review-dialog summary").last.click()
    loc("#rename-from").fill("name")
    loc("#rename-to").fill("digits")
    loc("#preview-name").click()
    expect(loc("#rename-list input")).to_have_count(2)
    page.once("dialog", lambda dialog: dialog.accept())
    loc("#apply-name").click()
    expect(source).to_have_value(code.replace("name", "digits", 2))
    source.fill('def run\n  unused = 7\nend')
    loc("#review-code").click()
    expect(loc("#review-list")).to_contain_text("未使用")
    loc("#outline summary").first.click()
    expect(loc("#folded summary")).to_contain_text("def run")
    page.keyboard.press("Escape")
    source.fill('"abc".sca')
    source.press("End")
    loc("#complete").click()
    option = loc("#completions button").filter(has_text="String#scan(")
    expect(option).to_contain_text("4.0.0")
    option.click()
    expect(source).to_have_value('"abc".scan')
    source.fill('Integer.sqrt(')
    source.press("End")
    expect(loc("#argument-tip")).to_contain_text("第 1 引数")
    expect(loc("#syntax-line")).to_be_visible()
    source.fill('"abc".scan(1)')
    click(page, "run", "error")
    loc("#console button").filter(has_text="API 候補").click()
    expect(loc("#api-list article > code")).to_have_text("String#scan(regexp)")
    # The native dialog queues close after Escape. Wait for the application's
    # selection restoration before Chromium selects text for the next fill.
    dialog = loc("#learn-dialog")
    dialog.evaluate("""el => {
        el.addEventListener('close', () => el.dataset.closed = 'yes', {once: true});
    }""")
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(dialog).to_have_attribute("data-closed", "yes")
    program = 'puts "same"\nwarn "err"\nMRUBY_VERSION == "4.1.0" ? 42 : "42"'
    source.fill(program)
    expect(source).to_have_value(program)
    # Require a fresh, successful check before loading the comparison VMs.
    expect(loc("#live-check")).to_be_visible(timeout=15000)
    expect(loc("#live-check")).to_have_text("構文 OK")
    loc("#learn").click()
    loc('[data-tool="compare"]').click()
    compare_both(page, "違い")
    expect(loc("#compare-detail .different").first).to_contain_text("最終値の型")
    expect(loc("#compare-detail")).to_contain_text("Integer")
    expect(loc("#compare-detail")).to_contain_text("String")
    expect(loc("#compare-detail tr").filter(has_text="標準エラー")).to_contain_text("err")
    loc('[data-tool="api-reference"]').click()
    loc("#api-matrix").click()
    loc("#api-search").fill("")
    loc("#api-support").select_option("successful-diff")
    loc("#api-search").fill("Complex#real")
    expect(loc("#api-rows small")).to_contain_text("差あり")
    loc("#api-support").select_option("invalid")
    loc("#api-search").fill("Array#fill")
    loc("#api-rows button").click()
    expect(loc(".invalid-case")).to_contain_text("RangeError")
    expect(loc(".invalid-case")).to_contain_text("差あり")
    assert not errors, errors
    page.close()
    print("PASS context help, hints, diagnostics, outline, rename and value/type/exception comparison")


def check_mobile_layout(browser, url):
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    loc = page.locator
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    source = loc("#source")
    edit = loc("button[data-pane=edit]")
    result = loc("button[data-pane=result]")
    expect(edit).to_have_attribute("aria-pressed", "true")
    # Exercise the caret inside a long file with less vertical space.
    source.fill("puts 1\n" * 80)
    page.set_viewport_size({"width": 390, "height": 440})
    page.wait_for_function("""() => {
      const s = document.getElementById('source');
      const top = s.getBoundingClientRect().top + parseFloat(getComputedStyle(s).paddingTop) +
        80 * parseFloat(getComputedStyle(s).lineHeight) - s.scrollTop;
      return top >= 0 && top + 28 <= innerHeight;
    }""", timeout=6000)
    page.set_viewport_size({"width": 390, "height": 844})
    source.fill("文字数")
    source.evaluate("s => s.setSelectionRange(0,3)")
    keys = loc("#ruby-keys button")
    source.dispatch_event("compositionstart")
    keys.filter(has_text="()").tap()
    expect(source).to_have_value("文字数")
    source.dispatch_event("compositionend")
    keys.filter(has_text="()").tap()
    expect(source).to_have_value("(文字数)")
    source.evaluate("s => s.setSelectionRange(0,0)")
    keys.filter(has_text="字下げ").tap()
    keys.filter(has_text="def").tap()
    expect(source).to_have_value("  def (文字数)")
    source.fill("puts 40 + 2")
    loc("#run").tap()
    expect(result).to_have_attribute("aria-pressed", "true")
    expect(loc("#console")).to_have_text("42")
    edit.tap()
    expect(source).to_have_value("puts 40 + 2")
    loc("#project-menu").tap()
    loc("#publish").tap()
    expect(loc("#publish-dialog")).to_contain_text("ホーム画面に追加")
    qr = loc("#show-qr")
    expect(qr).to_be_disabled()
    for kind in ("share", "run"):
        loc("#make-" + kind).tap()
        expect(loc("#qr-panel")).to_be_hidden()
        qr.tap()
        expect(loc("#qr-panel")).to_be_visible()
        assert loc("#share-url").input_value().startswith(url + "#" + kind + "=")
        assert loc("#qr-code").evaluate("""c => {
          const ctx = c.getContext('2d');
          return c.width === c.height && c.width > 160 &&
            ctx.getImageData(0,0,1,1).data[0] === 255 && ctx.getImageData(24,24,1,1).data[0] === 0;
        }""")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    source.fill("#" * 2200)
    loc("#project-menu").tap()
    loc("#publish").tap()
    loc("#make-run").tap()
    qr.tap()
    expect(loc("#qr-panel")).to_be_hidden()
    expect(loc("#publish-error")).to_contain_text("収まりません")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    source.fill("puts 1")
    result.tap()
    if loc("#terminal").is_enabled():
        loc("#terminal").tap()
        loc("#term-settings").tap()
        loc("#pad-layout").select_option("right")
        loc('#term-dialog button[value=save]').tap()
        expect(loc("#terminal-keys")).to_have_attribute("data-layout", "right")
        loc("#term-full").tap()
        expect(loc(".output")).to_have_class(re.compile("expanded"))
        loc("#term-full").tap()
        expect(loc(".output")).not_to_have_class(re.compile("expanded"))
        expect(loc("#save-status")).to_contain_text("保存済み")
    page.reload()
    expect(result).to_have_attribute("aria-pressed", "true")
    if loc("#terminal").is_enabled():
        left = loc('#terminal-keys [data-key=ArrowLeft]').bounding_box()
        action = loc('#terminal-keys [data-key=x]').bounding_box()
        assert left["x"] > action["x"]
    page.set_viewport_size({"width": 844, "height": 390})
    expect(edit).to_have_attribute("aria-pressed", "true")
    loc("button[data-pane=both]").tap()
    expect(loc("#divider")).to_be_visible()
    loc("#divider").press("ArrowRight")
    expect(loc("#divider")).to_have_attribute("aria-valuenow", "52")
    page.set_viewport_size({"width": 390, "height": 844})
    expect(result).to_have_attribute("aria-pressed", "true")
    page.set_viewport_size({"width": 1024, "height": 768})
    expect(loc("#divider")).to_have_attribute("aria-valuenow", "52")
    expect(source).to_be_visible()
    assert source.bounding_box()["x"] < loc(".output").bounding_box()["x"]
    page.close()
    assert not errors, errors
    print("PASS touch panes, orientation, input helpers, pad layout, fullscreen, QR and installation guide")


def check_touch(browser, url):
    """Exercise emulated touch and small screens in an isolated context."""
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True,
                            is_mobile=True, device_scale_factor=2)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    loc = page.locator
    source = loc("#source")
    source.tap()
    source.fill("puts 6 * 7")
    loc("#run").tap()
    expect(loc("#console")).to_have_text("42")
    expect(loc("#save-status")).to_contain_text("保存済み")
    page.reload()
    expect(source).to_have_value("puts 6 * 7")
    source.fill('"123".scan(/1/)')
    source.evaluate("el => el.setSelectionRange(8, 8)")
    loc("#context-api").tap()
    expect(loc(".normal-case")).to_contain_text("NameError")
    loc('#learn-dialog button[aria-label="閉じる"]').tap()
    # The dialog's asynchronous close handler releases the list and restores
    # the caret. Wait for it before fill() selects and replaces the source.
    expect(loc("#api-list")).to_be_empty()
    source.fill("puts 6 * 7")
    expect(source).to_have_value("puts 6 * 7")
    loc("#learn").tap()
    loc("#api-reset").tap()
    expect(loc("#api-list article").first).to_be_visible()
    print("PASS touch run and saved draft")

    # Small portrait and rotated landscape, including just above the 660px layout breakpoint.
    for w, h in [(320, 568), (360, 640), (390, 844), (412, 915), (568, 320), (667, 375), (844, 390)]:
        page.set_viewport_size({"width": w, "height": h})
        wide = page.evaluate("""() => ['html', '.actions', '#learn-dialog', '#examples'].filter(
            selector => {
                const el = document.querySelector(selector);
                return el.scrollWidth > el.clientWidth + 1;
            })""")
        assert not wide, (w, h, wide)
    page.set_viewport_size({"width": 390, "height": 844})

    def touch_target(selector):
        box = loc(selector).first.bounding_box()
        assert box and min(box["width"], box["height"]) >= 44, (selector, box)

    def check_page(selector, count):
        rows = loc(selector)
        expect(rows).to_have_count(count)
        first = rows.first.text_content()
        touch_target("#api-next")
        touch_target("#api-prev")
        loc("#api-next").tap()
        expect(rows.first).not_to_have_text(first)
        expect(rows).to_have_count(count)
        loc("#api-prev").tap()
        expect(rows.first).to_have_text(first)

    touch_target('#learn-dialog button[aria-label="閉じる"]')
    touch_target('#learn-tabs [data-tool="api-reference"]')
    check_page("#api-list article > code", 24)
    loc("#api-search").tap()
    loc("#api-search").fill("Kernel.Integer ArgumentError")
    loc("#api-list summary").tap()
    expect(loc(".api-failure")).to_have_text('Kernel.Integer("102", 2)')
    expect(loc("#repl-log")).to_be_empty()
    loc("#api-reset").tap()
    loc("#api-matrix").tap()
    check_page("#api-rows tr", 60)
    loc("#api-support").select_option("legacy")
    loc("#api-search").tap()
    loc("#api-search").fill("String#scan")
    touch_target("#api-rows button")
    loc("#api-rows button").tap()
    result = loc(".api-legacy .legacy-result")
    expect(result).not_to_contain_text('["12", "34"]')
    touch_target(".api-legacy .run-legacy")
    loc(".api-legacy .run-legacy").tap()
    expect(result).to_contain_text('["12", "34"]', timeout=15_000)
    expect(loc("#repl-log")).to_be_empty()
    loc('[data-tool="course"]').tap()
    touch_target("#course-grade")
    touch_target("#course-hint")
    loc("#course-hint").tap()
    expect(loc("#course-hints p")).to_have_count(1)
    loc("#course-source").fill(loc("#course-solution").text_content())
    loc("#course-grade").tap()
    expect(loc("#course-score")).to_contain_text("正解")
    expect(source).to_have_value("puts 6 * 7")
    loc('#learn-dialog button[aria-label="閉じる"]').tap()
    expect(loc("#console")).to_be_empty()
    page.reload()
    expect(source).to_have_value("puts 6 * 7")
    print("PASS portrait and landscape, pagination, exceptions and isolated legacy execution")

    if loc("#terminal").is_enabled():
        source.fill('print "key:"; puts Terminal.read_key')
        loc("button[data-pane=result]").tap()
        loc("#terminal").tap()
        loc("#run").tap()
        expect(loc("#console")).to_contain_text("key:")
        loc('#terminal-keys [data-key="x"]').tap()
        expect(loc("#console")).to_contain_text("key:x")
        expect(loc('#terminal-keys .held')).to_have_count(0)
        print("PASS terminal touch key")
        if browser.browser_type.name == "chromium":
            # Playwright's tap is single-finger. Chromium accepts simultaneous
            # contacts, but its touchEnd releases all, so synthesize one pointerup.
            loc("button[data-pane=edit]").tap()
            source.fill('''puts "ready"
loop do
  Terminal.wait_frame(30)
  break if Terminal.key_down?(:right) && Terminal.key_down?("x")
end
puts "both"
loop do
  Terminal.wait_frame(30)
  break if Terminal.key_down?(:right) && !Terminal.key_down?("x")
end
puts "one"
Terminal.wait_frame(30) while Terminal.key_down?(:right)
puts "released"''')
            loc("#run").tap()
            expect(loc("#console")).to_contain_text("ready")
            session = page.context.new_cdp_session(page)
            points = []
            for name in ["ArrowRight", "x"]:
                box = loc(f"#terminal-keys [data-key={name}]").bounding_box()
                points.append({"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2,
                               "id": len(points) + 1})
            x = loc("#terminal-keys [data-key=x]")
            x.evaluate("el => el.addEventListener('pointerdown', e => el.dataset.pointer = e.pointerId)")
            session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": points})
            expect(loc("#console")).to_contain_text("both")
            expect(loc("#terminal-keys .held")).to_have_count(2)
            expect(x).to_have_css("color", "rgb(8, 19, 27)")
            x.evaluate("""el => el.dispatchEvent(new PointerEvent('pointerup',
                { pointerId: Number(el.dataset.pointer), pointerType: 'touch', bubbles: true }))""")
            expect(loc("#console")).to_contain_text("one")
            session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            expect(loc("#console")).to_contain_text("released")
            expect(loc("#terminal-keys .held")).to_have_count(0)
            session.detach()
            print("PASS simultaneous touch and individual pointer release")
    assert not errors, errors
    page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["chromium", "firefox", "webkit"], default="chromium")
    parser.add_argument("--url", help="Test a deployed playground instead of the local build")
    parser.add_argument("--executable-path", help="Use a system browser binary")
    args = parser.parse_args()
    path = args.executable_path
    if not path and args.browser == "chromium":
        path = os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH")
    with sync_playwright() as pw, (nullcontext(args.url) if args.url else serve()) as url:
        proxy = os.getenv("PLAYWRIGHT_PROXY") if args.url else None
        browser = getattr(pw, args.browser).launch(
            executable_path=path, proxy={"server": proxy} if proxy else None)
        errors = []
        page = browser.new_context().new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        requests = []
        page.context.on("request", lambda r: requests.append((r.method, r.url)))
        with page.expect_response("**/version.json?*") as check:
            page.goto(url)
        assert check.value.ok
        version = check.value.json()["version"]
        assert re.fullmatch(r"[0-9a-f]{12}-[0-9a-f]{16}", version)
        bundle = url + "assets/" + version + "/"
        assert page.locator("#app").evaluate("el => el.src") == bundle + "app.js"
        expect(page.locator("#update-notice")).not_to_be_visible()
        debug = page.evaluate("""async () => {
            const {supportsDebug} = await import(new URL('./runtime.js', document.getElementById('app').src));
            return supportsDebug();
        }""")
        print(args.browser, browser.version, "JSPI:", debug)
        assert debug or args.browser != "chromium", "Chromium CI must exercise JSPI"
        if debug:
            check_terminal(page)
        check_projects(page, debug)
        check_ui(page, debug)
        check_examples_ui(page, debug)
        check_files_ui(page, debug)
        vm = Session(page)
        check_run(vm)
        check_files(vm)
        check_examples(vm, debug)
        if debug:
            check_debug(vm)
        check_timeout(vm, debug)
        for name in (["run", "debug"] if debug else ["run"]):
            response = page.request.head(bundle + name + ".wasm")
            assert response.ok and response.headers["content-type"].startswith("application/wasm")
        if debug:
            page.add_init_script("""
                localStorage.removeItem('mruby-playground:workspaces');
                delete WebAssembly.Suspending;
                delete WebAssembly.promising;
            """)
            page.reload()
            expect(page.locator("#terminal")).to_be_disabled()
            expect(page.locator("#graphics")).to_be_disabled()
            check_ui(page, False)
        # WebKit can report createImageBitmap's local PNG blob for the sprite example.
        origin = urlsplit(url)
        blob = f"blob:{origin.scheme}://{origin.netloc}/"
        for method, target in requests:
            assert method == "GET", target
            if target.startswith(blob):
                assert re.fullmatch(r"[0-9a-f-]{36}", target[len(blob):]), target
            elif target.startswith(url + "version.json?"):
                assert re.fullmatch(r"t=[0-9]+", urlsplit(target).query), target
            else:
                assert target == url or (target.startswith(bundle) and not urlsplit(target).query), target
        assert not errors, errors
        if debug:
            check_enhanced_terminal(browser, url)
            check_graphics(browser, url)
            check_game_tools(browser, url)
            check_inspector(browser, url)
            check_timeline(browser, url)
        check_editing(browser, url)
        check_reference(browser, url, debug)
        check_learning(browser, url)
        check_context(browser, url)
        check_cruby(browser, url)
        check_library(browser, url)
        check_lessons(browser, url)
        check_github_review(browser, url)
        check_github_private(browser, url)
        check_revisions(browser, url)
        check_storage(browser, url)
        check_csv(browser, url)
        check_publish(browser, url)
        if args.browser in ("chromium", "webkit"):
            check_touch(browser, url)
            check_mobile_layout(browser, url)
        if args.url:
            check_offline(browser, url)
        else:
            check_cached_release(browser)
            check_updates(browser, debug)
        browser.close()
        print("PASS")


if __name__ == "__main__":
    main()
