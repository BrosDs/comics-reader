"""Try the whole site in WebKit, the engine of Safari, against fake_google.py.

    mutter --headless --wayland --no-x11 --virtual-monitor 500x900 -- python3 tools/webkit_flow.py <screenshots> <series>

Needs WebKitGTK 6 with its Python bindings. The folder served by fake_google.py must contain "Library", with at least
the given series, whose first two volumes have more than 21 pages. Touches are simulated in the page.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("WebKit", "6.0")
from gi.repository import GLib, Gtk, WebKit  # noqa: E402

SITE, GOOGLE = "http://localhost:8788/", "http://localhost:8789"
HELPERS = """
const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)];
const click = (s, t) => { const e = all(s).find(e => !t || e.textContent.includes(t)); if (!e) throw new Error("missing " + s + " " + (t || "")); e.click(); };
const touch = (type, x, y) => $("#stage").dispatchEvent(new PointerEvent(type, {bubbles:true, pointerId:1, clientX:x*innerWidth, clientY:innerHeight/2}));
const tap = x => { touch("pointerdown", x); touch("pointerup", x); };
const swipe = (a, b) => { touch("pointerdown", a); touch("pointermove", b); touch("pointerup", b); };
Element.prototype.setPointerCapture = () => {};
const page = () => $("#reader.on") && !$("#wait.on") && $("#img").alt === "Pagina " + $("#pos").textContent.split("/")[0] ? $("#pos").textContent : "";
"""


class Browser:
    """A phone-sized window with an empty profile."""

    def __init__(self, shots: Path) -> None:
        """Open the window."""
        self.shots, self.loop = shots, GLib.MainLoop()
        self.view = WebKit.WebView(network_session=WebKit.NetworkSession.new_ephemeral())
        self.view.get_settings().set_enable_write_console_messages_to_stdout(True)
        window = Gtk.Window(default_width=393, default_height=800, decorated=False, child=self.view)
        window.present()
        self.failures = 0

    def wait(self, seconds: float) -> None:
        """Let the page run."""
        GLib.timeout_add(int(seconds * 1000), self.loop.quit)
        self.loop.run()

    def js(self, code: str) -> object:
        """Value of an expression in the page."""
        out: list = []

        def done(view: WebKit.WebView, result: object) -> None:
            try:
                out.append(json.loads(view.evaluate_javascript_finish(result).to_string()))
            except GLib.Error as e:
                out.append(e)
            self.loop.quit()
        self.view.evaluate_javascript(f"(() => {{ {HELPERS} return JSON.stringify(({code}) ?? null); }})()", -1, None, None, None, done)
        self.loop.run()
        if isinstance(out[0], GLib.Error):
            raise RuntimeError(f"{code}: {out[0].message}")
        return out[0]

    def until(self, code: str, what: str, seconds: float = 12) -> float:
        """Wait for a condition; return the seconds it took."""
        start = time.monotonic()
        while time.monotonic() - start < seconds:
            try:
                if self.js(f"!!({code})"):
                    return time.monotonic() - start
            except RuntimeError:
                pass  # the page is changing
            self.wait(0.05)
        self.shot("fail")
        raise SystemExit(f"FAIL timeout: {what}: {self.js('document.body.innerText.slice(0, 300)')}")

    def shot(self, name: str) -> None:
        """Save a picture of the page."""
        def done(view: WebKit.WebView, result: object) -> None:
            view.get_snapshot_finish(result).save_to_png(str(self.shots / f"{name}.png"))
            self.loop.quit()
        self.view.get_snapshot(WebKit.SnapshotRegion.VISIBLE, WebKit.SnapshotOptions.NONE, None, done)
        self.loop.run()

    def check(self, name: str, ok: object, extra: object = "") -> None:
        """Print a result."""
        self.failures += not ok
        print("ok  " if ok else "FAIL", name, extra, flush=True)


def google(path: str) -> dict:
    """Ask the fake Google."""
    with urllib.request.urlopen(GOOGLE + path) as r:
        return json.load(r)


def private(test: object) -> dict:
    """Progress saved on Drive once it satisfies a test, or {} after some seconds."""
    for _ in range(80):
        saved = google("/private")
        if len(saved) == 1 and test(next(iter(saved.values()))):
            return next(iter(saved.values()))
        b.wait(0.1)
    return {}


b = Browser(Path(sys.argv[1]))
b.view.load_uri(SITE)
b.until("$('.msg button')", "welcome")
b.until("$('.logo').naturalWidth", "logo")
b.wait(0.3)
b.shot("welcome")
b.js("click('.msg button')")
b.until("all('.row').some(r => r.textContent.includes('Library'))", "folder choice")
b.check("signed in, token not left in the address", b.js("location.href") == SITE, b.js("location.href"))
b.js("click('.row', 'Library')")
b.until("$('#use')", "folder")
b.js("click('#use')")
b.check("folder read", True, f"{b.until("!$('nav').hidden", 'library', 60):.1f} s")
b.js("click('[data-tab=lib]')")
b.until("all('.cover img').length > 5", "covers", 30)
b.wait(1.5)
b.shot("lib")
b.check("no volume or folder in the page address", b.js("location.href") == SITE)
b.js(f"(e => {{ e.value = {json.dumps(sys.argv[2])}; e.dispatchEvent(new Event('input', {{bubbles:true}})); }})($('#q'))")
b.js("click('.tile')")
b.until("$('#sheet.on [data-read]')", "sheet")
b.wait(1)
b.shot("sheet")
b.js("click('#sheet [data-read]')")
b.check("first page", True, f"{b.until("page().startsWith('1/')", 'first page'):.1f} s")
b.js("tap(.9)")
b.until("page().startsWith('2/')", "tap")
b.js("swipe(.8, .2)")
b.until("page().startsWith('3/')", "swipe")
b.shot("read")
b.js("tap(.1)")
b.until("page().startsWith('2/')", "tap back")
b.check("page saved on Drive", private(lambda p: any(s["page"] == 1 for s in p["series"].values())))
b.js("(e => { e.value = e.max; e.dispatchEvent(new Event('change')); })($('#seek'))")
b.until("page() && page().split('/')[0] === page().split('/')[1]", "last page")
b.js("tap(.9)")
b.until("$('#end.on')", "end")
b.wait(0.4)
b.shot("end")
title = b.js("$('#name').textContent")
b.js("click('#end button')")
b.until(f"page().startsWith('1/') && $('#name').textContent !== {json.dumps(title)}", "next volume")
b.check("next volume", True, b.js("$('#name').textContent"))
b.js("(e => { e.value = 7; e.dispatchEvent(new Event('change')); })($('#seek'))")
b.until("page().startsWith('8/')", "page 8")
b.js("history.back()")
b.until("!$('#reader.on') && $('#sheet.on')", "back to the sheet")
b.check("back gesture closes the reader; finished volume marked", b.js("all('#sheet .row')[0].textContent.startsWith('✓')"))
b.check("both changes on Drive", private(lambda p: len(p["done"]) == 1 and any(s["page"] == 7 for s in p["series"].values())))
# an expired token while reading: sign in again and land on the same page
b.js("click('#sheet [data-read]')")
b.until("page().startsWith('8/')", "resume")
google("/expire")
b.js("(e => { e.value = 20; e.dispatchEvent(new Event('change')); })($('#seek'))")
b.until("$('#wait button')?.textContent === \"Rinnova l'accesso\"", "expired")
b.shot("expired")
b.js("click('#wait button')")
b.until("page().startsWith('8/')", "return to the volume after signing in", 20)
b.check("sign-in renewed in the middle of a volume", True, b.js("$('#name').textContent"))
b.js("history.back()")
b.until("!$('#reader.on')", "close")
b.js("click('[data-back]')")
b.until("!$('#sheet.on')", "close sheet")
b.wait(1)
b.shot("home")
# another device: same account, empty browser
c, b = b, Browser(Path(sys.argv[1]))
b.view.load_uri(SITE)
b.until("$('.msg button')", "welcome on the second device")
b.js("click('.msg button')")
b.until("$('.big')", "home of the second device", 60)
b.check("second device: folder and position come from the account", "pagina 8" in b.js("$('.big').textContent"), b.js("$('.big').textContent"))
b.js("click('[data-tab=more]')")
b.js("click('#out')")
b.js("click('#ask button')")
b.until("$('.msg button')?.textContent === 'Accedi con Google'", "signed out")
b.check("signing out leaves nothing behind", b.js("localStorage.length") == 0)
sys.exit(1 if b.failures + c.failures else 0)
