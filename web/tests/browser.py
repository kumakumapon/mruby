"""Exercise the built mruby playground under its Pages subpath, or pass --url."""

import argparse
from contextlib import contextmanager, nullcontext
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from time import perf_counter
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


SITE = Path(__file__).resolve().parents[2] / "build/web/site"


class SiteHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        if not path.startswith("/mruby/"):
            return str(SITE / ".missing")
        return super().translate_path(path[len("/mruby"):])

    def log_message(self, *args):
        pass


@contextmanager
def serve():
    if not (SITE / "index.html").is_file():
        raise FileNotFoundError(f"Build {SITE} before testing.")
    for wasm in SITE.rglob("*.wasm"):
        print(f"{wasm.name}: {wasm.stat().st_size:,} bytes")

    def handler(*args):
        return SiteHandler(*args, directory=str(SITE))

    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/mruby/"
        finally:
            server.shutdown()


def check_ui(page, debug):
    body = page.locator("body")
    output = page.locator("#console")

    def click(button, state):
        page.locator("#" + button).click()
        expect(body).to_have_attribute("data-state", state, timeout=15_000)

    page.locator("#source").fill('puts "こんにちは、" + gets.chomp')
    page.locator("#stdin").fill("世界\n")
    start = perf_counter()
    click("run", "done")
    expect(output).to_have_text("こんにちは、世界")
    print(f"First Run (click to output): {(perf_counter() - start) * 1000:.0f} ms")

    # An unbounded program must not block the main thread or poison the next VM.
    page.locator("#source").fill("loop do\nend")
    click("run", "running")
    click("stop", "stopped")
    page.locator("#source").fill('puts "again"')
    click("run", "done")
    expect(output).to_have_text("again")

    if not debug:
        expect(page.locator("#unsupported")).to_be_visible()
        expect(page.locator("#debug")).to_be_disabled()
        return

    page.locator("#source").fill("def calc(x)\n  y = x * 2\n  puts y\nend\ncalc(21)")
    breakpoint = page.locator('#gutter button[data-line="3"]')
    breakpoint.click()
    expect(breakpoint).to_have_attribute("aria-pressed", "true")
    click("debug", "paused")
    expect(output).to_be_empty()
    expect(page.locator("#locals")).to_contain_text("42")
    expect(page.locator("#stack")).to_contain_text("calc")
    expect(page.locator("#stack")).to_contain_text("main.rb:3")
    click("continue", "done")
    expect(output).to_have_text("42")

    # Reaching the breakpoint cannot depend on finishing the program first.
    page.locator("#source").fill("n = 0\nwhile true\n  n += 1\nend")
    click("debug", "paused")
    expect(page.locator("#location")).to_have_text("main.rb:3")
    click("stop", "stopped")
    expect(output).to_be_empty()


class Session:
    """Keep a worker on the page, exchanging one debugger command at a time."""

    def __init__(self, page):
        self.page = page
        page.evaluate("""async () => {
            const {createSession} = await import(new URL('./runtime.js', location.href));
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
        const {createSession} = await import(new URL('./runtime.js', location.href));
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
        browser = getattr(pw, args.browser).launch(executable_path=path)
        errors = []
        page = browser.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        debug = page.evaluate("""async () => {
            const {supportsDebug} = await import(new URL('./runtime.js', location.href));
            return supportsDebug();
        }""")
        print(args.browser, browser.version, "JSPI:", debug)
        assert debug or args.browser != "chromium", "Chromium CI must exercise JSPI"
        check_ui(page, debug)
        vm = Session(page)
        check_run(vm)
        if debug:
            check_debug(vm)
        check_timeout(vm, debug)
        for name in (["run", "debug"] if debug else ["run"]):
            response = page.request.head(page.url.rsplit("/", 1)[0] + "/" + name + ".wasm")
            assert response.ok and response.headers["content-type"].startswith("application/wasm")
        if debug:
            page.add_init_script("delete WebAssembly.Suspending; delete WebAssembly.promising;")
            page.reload()
            check_ui(page, False)
        assert not errors, errors
        browser.close()
        print("PASS")


if __name__ == "__main__":
    main()
