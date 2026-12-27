"""Look at every screen of the site, on a computer and on a phone, with the data of the desktop app.

    webkit_tour.py <screenshots> <width> <height> [--shared] [--port 8798]    (see webkit.py for the display it needs)

Needs fake_google.py --port 8798 on a folder with "Library" (the comics folder, with its Schede) and, for --shared,
".shared/Library". Checks that nothing moves from one screen to another and that there is one scrollbar at a time.
"""
from __future__ import annotations

import sys
from pathlib import Path

from webkit import Browser

SITE = f"http://localhost:{sys.argv[sys.argv.index('--port') + 1] if '--port' in sys.argv else 8798}/"
WHERE = "[$('#tabs button').getBoundingClientRect().x + $('#tabs').scrollLeft, $('.logo').getBoundingClientRect().x, $('#tabs').getBoundingClientRect().y]"
OVERFLOW = "document.documentElement.scrollWidth - document.documentElement.clientWidth"

width, height = int(sys.argv[2]), int(sys.argv[3])
size = "wide" if width > 700 else "narrow"
b = Browser(Path(sys.argv[1]), width, height)
b.view.load_uri(SITE)
b.until("$('.msg button')", "welcome")
b.js("click('.msg button')")
b.until("$('.folder')", "folder choice")
if "--shared" in sys.argv:
    b.js("click('[data-place=\"1\"]')")
    b.until("$('.crumbs b').textContent === 'Condivisi con me' && !$('.busy')", "shared folders")
b.shot(f"{size}-picker")
b.js("click('.folder', 'Library')")
b.until("!$('[data-use]').disabled && !$('.busy')", "folder")
b.js("click('[data-use]')")
b.until("!$('#head').hidden", "library", 60)
b.wait(2)
b.shot(f"{size}-home")
first = b.js(WHERE)
b.check("numbers", True, b.js("all('.stat').map(s => s.innerText.replace(/\\s+/g, ' ')).join(' | ')"))
if "--shared" in sys.argv:
    b.check("nothing read in a folder shared by somebody else", b.js("all('.stat .v')[0].textContent") == "0" and b.js("all('.stat .v').at(-1).textContent") == "0")
    sys.exit(b.failures)
for tab in b.js("all('#tabs button').map(t => t.dataset.tab)"):
    b.js(f"click('[data-tab={tab}]')")
    b.wait(1.2 if tab == "percorsi" else 0.3)
    b.shot(f"{size}-{tab}")
    b.check(f"{tab}: still, no sideways scrolling", b.js(WHERE) == first and b.js(OVERFLOW) <= 0, b.js(WHERE))
b.js("click('[data-tab=percorsi]')")
b.wait(0.5)
b.check("links of the map drawn", b.js("all('.map path').length") > 10, b.js("all('.map path').length"))
b.js("$('.map .hub').scrollIntoView({block:'center'})")
b.wait(1)
b.shot(f"{size}-map")
b.js("click('.map .node.next[data-series]')")
b.until("$('#drawer.on')", "panel")
b.wait(1.2)
b.shot(f"{size}-drawer")
b.check("page still behind the panel, one scrollbar", b.js("getComputedStyle(document.documentElement).overflowY") == "hidden" and b.js(WHERE)[0] == first[0])
b.js("click('#drawer [data-read]')")
b.until("page()", "page", 20)
b.js("click('#mode')")
b.js("tap(.9)")
b.wait(1.5)
b.shot(f"{size}-reader")
b.check("reader", True, b.js("$('#pos').textContent"))
b.js("history.back()")
b.wait(0.4)
b.js("history.back()")
b.wait(0.4)
b.check("panel closed", b.js("!$('#drawer.on') && !document.documentElement.classList.contains('lock')"))
b.js("click('#theme')")
b.js("click('[data-tab=home]')")
b.wait(0.8)
b.shot(f"{size}-light")
sys.exit(b.failures)
