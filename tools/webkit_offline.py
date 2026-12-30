"""Downloads, reading without network, news and statistics of the site, in WebKit.

    webkit_offline.py <screenshots> <folder> <series> [--cards]    (see webkit.py for the display it needs)

Starts fake_google.py on the folder, which must contain "Library" with the given series, and stops it to play the part
of a missing network. With --cards the folder has the data of the desktop app too.
"""
from __future__ import annotations

import json
import subprocess
import sys
import urllib.request
from pathlib import Path

from webkit import Browser

SITE = "http://localhost:8788/"


def serve() -> subprocess.Popen:
    """Start the fake Google."""
    p = subprocess.Popen([sys.executable, str(Path(__file__).with_name("fake_google.py")), sys.argv[2]], stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    for _ in range(100):
        try:
            urllib.request.urlopen(SITE).close()
            return p
        except OSError:
            b.wait(0.05)
    raise SystemExit("the fake Google does not start")


def search(name: str) -> None:
    """Filter the page and open the first series."""
    b.js(f"(e => {{ e.value = {json.dumps(name)}; e.dispatchEvent(new Event('input', {{bubbles:true}})); }})($('#q'))")
    b.js("click('.card, tr[data-series]')")
    b.until("$('#drawer.on [data-read]')", "panel of the series")


def seek(n: int) -> None:
    """Go to a page, from 1."""
    b.js(f"(e => {{ e.value = {n - 1}; e.dispatchEvent(new Event('change')); }})($('#seek'))")
    b.until(f"page().split(/[–/]/)[0] === '{n}'", f"page {n}")


b = Browser(Path(sys.argv[1]))
google = serve()
b.view.load_uri(SITE)
b.until("$('.msg button')", "welcome")
b.js("click('.msg button')")
b.until("all('.folder').some(r => r.textContent.includes('Library'))", "folder choice")
b.js("click('.folder', 'Library')")
b.until("!$('[data-use]').disabled", "folder")
b.js("click('[data-use]')")
b.until("!$('#head').hidden", "library", 40)
b.check("news on the home page", b.js("all('h2').some(h => h.textContent === 'Novità') && all('.news tbody tr').length > 0"), b.js("$('.news tbody').innerText.slice(0, 160)"))
b.wait(0.8)
b.shot("news")
search(sys.argv[3])
b.js("click('#dAhead')")
b.until("$('.files').textContent.match(/⤓/g)?.length >= 3", "queued")
b.js("click('#dClose')")
b.js("click('#tabs button', 'Scaricati')")
b.until("all('[data-drop]').length === 3 && all('.files .ok').length === 3", "three volumes downloaded", 60)
b.shot("downloads")
b.check("three volumes downloaded", True, b.js("$('#app p').textContent"))
google.terminate()
google.wait()
b.js("window.old = 1")
b.view.load_uri(SITE)
b.until("!window.old && !$('#head').hidden", "the site opens without network", 15)
b.check("the site opens without network", True)
b.js("click('#tabs button', 'Scaricati')")
b.js("click('[data-open]')")
b.until("page().startsWith('1/')", "downloaded volume without network", 15)
b.check("a downloaded volume opens without network", True)
seek(6)
b.wait(7)  # more than a stay worth recording
b.js("history.back()")
b.until("!$('#reader.on')", "close")
b.js("click('#tabs button', 'Statistiche')")
b.until("$('#daily svg')", "chart")
b.check("statistics count what was read", b.js("all('.stat .v')[1].textContent * 1 >= 6"), b.js("all('.stat').map(e => e.innerText.replace(/\\n/g, ' ')).join(' | ')"))
b.check("bars and labels of the chart", b.js("all('#daily .br').length > 0 && all('#daily .hit').length === 30"))
b.wait(0.4)
b.shot("statistics")
google = serve()
b.js("window.dispatchEvent(new Event('online'))")
b.js("click('#tabs button', 'Scaricati')")
b.js("click('[data-drop]')")
b.until("all('[data-drop]').length === 2", "volume removed")
b.check("a volume can be removed", True)
b.js("window.old = 1")
b.view.load_uri(SITE)
b.until("!window.old && !$('#head').hidden", "reload", 15)
b.js("click('#tabs button', 'Scaricati')")
b.check("the others stay after a reload", b.js("all('[data-drop]').length === 2"))
b.js("click('#account')")
b.js("click('#ask button', 'Esci')")
b.until("$('.msg button')?.textContent === 'Accedi con Google'", "signed out", 15)
b.check("signing out leaves nothing behind", b.js("localStorage.length") == 0)
google.terminate()
sys.exit(1 if b.failures else 0)
