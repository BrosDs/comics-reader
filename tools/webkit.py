"""Browser window driven by the trials of the site: WebKit, the engine of Safari.

Needs WebKitGTK 6 with its Python bindings and a Wayland display, which can be a headless one:

    mutter --headless --wayland --no-x11 --virtual-monitor 1400x900 -- python3 tools/webkit_flow.py ...
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("WebKit", "6.0")
from gi.repository import GLib, Gtk, WebKit  # noqa: E402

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
    """A window with an empty profile, as large as a phone unless told otherwise."""

    def __init__(self, shots: Path, width: int = 393, height: int = 800) -> None:
        """Open the window."""
        self.shots, self.loop = shots, GLib.MainLoop()
        self.view = WebKit.WebView(network_session=WebKit.NetworkSession.new_ephemeral())
        self.view.get_settings().set_enable_write_console_messages_to_stdout(True)
        window = Gtk.Window(default_width=width, default_height=height, decorated=False, child=self.view)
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
