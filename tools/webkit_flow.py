"""Read with the whole site against fake_google.py: sign-in, folder, reader, progress, second device, sign-out.

    webkit_flow.py <screenshots> <series>    (see webkit.py for the display it needs)

The folder served by fake_google.py must contain "Library", with the given series, whose first two volumes have more
than 21 pages, and without data of the desktop app. Touches are simulated in the page.
"""
from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

from webkit import Browser

SITE, GOOGLE = "http://localhost:8788/", "http://localhost:8789"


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
b.until("$('.msg .big').naturalWidth", "logo")
b.wait(0.3)
b.shot("welcome")
b.js("click('.msg button')")
b.until("all('.folder').some(r => r.textContent.includes('Library'))", "folder choice")
b.check("signed in, token not left in the address", b.js("location.href") == SITE, b.js("location.href"))
b.js("click('.folder', 'Library')")
b.until("!$('[data-use]').disabled", "folder")
b.js("click('[data-use]')")
b.check("folder read", True, f"{b.until("!$('#head').hidden", 'library', 60):.1f} s")
b.js("$('.card').scrollIntoView()")  # covers are fetched when they come into view
b.until("all('.cover img').length > 3", "covers", 30)
b.js("scrollTo(0, 0)")
b.wait(1.5)
b.shot("lib")
b.check("no volume or folder in the page address", b.js("location.href") == SITE)
b.js(f"(e => {{ e.value = {json.dumps(sys.argv[2])}; e.dispatchEvent(new Event('input', {{bubbles:true}})); }})($('#q'))")
b.js("click('.card')")
b.until("$('#drawer.on [data-read]')", "panel of the series")
b.wait(1)
b.shot("series")
b.js("click('#drawer [data-read]')")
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
b.until("!$('#reader.on') && $('#drawer.on')", "back to the sheet")
b.check("back gesture closes the reader; finished volume marked", b.js("all('.files [data-file]')[0].textContent.startsWith('✓')"))
b.check("both changes on Drive", private(lambda p: len(p["done"]) == 1 and any(s["page"] == 7 for s in p["series"].values())))
# an expired token while reading: sign in again and land on the same page
b.js("click('#drawer [data-read]')")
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
b.js("click('#dClose')")
b.until("!$('#drawer.on')", "close sheet")
b.wait(1)
b.shot("home")
# another device: same account, empty browser
c, b = b, Browser(Path(sys.argv[1]))
b.view.load_uri(SITE)
b.until("$('.msg button')", "welcome on the second device")
b.js("click('.msg button')")
b.until("$('.card')", "home of the second device", 60)
b.js("click('.card')")
b.until("$('#drawer.on')", "panel on the second device")
b.check("second device: folder and position come from the account", "pagina 8" in b.js("$('#drawer').textContent"))
b.js("click('#dClose')")
b.js("click('#account')")
b.js("click('#ask button', 'Esci')")
b.until("$('.msg button')?.textContent === 'Accedi con Google'", "signed out")
b.check("signing out leaves nothing behind", b.js("localStorage.length") == 0)
sys.exit(1 if b.failures + c.failures else 0)
