"""Continuous scrolling and thumbnails in WebKit, against fake_google.py.

    webkit_scroll.py <screenshots> <series>    (same folder and display as webkit_flow.py)

The first two volumes of the series must have more than 21 pages.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from webkit import Browser

TOP = "Math.round($(`#flow .pg[data-n=\"%d\"]`).getBoundingClientRect().top)"
SCROLL = "(f => { f.dispatchEvent(new WheelEvent('wheel', {bubbles:true})); f.scrollTop = %s; })($('#flow'))"

b = Browser(Path(sys.argv[1]))
b.view.load_uri("http://localhost:8788/")
b.until("$('.msg button')", "welcome")
b.js("click('.msg button')")
b.until("all('.folder').some(r => r.textContent.includes('Library'))", "folder choice")
b.js("click('.folder', 'Library')")
b.until("!$('[data-use]').disabled", "folder")
b.js("click('[data-use]')")
b.until("$('.card')", "library", 60)
b.js(f"(e => {{ e.value = {json.dumps(sys.argv[2])}; e.dispatchEvent(new Event('input', {{bubbles:true}})); }})($('#q'))")
b.js("click('.card')")
b.until("$('#drawer.on [data-read]')", "panel of the series")
b.js("click('#drawer [data-read]')")
b.until("page().startsWith('1/')", "first page")
b.until("all('#strip img').length > 3", "thumbnails")
b.js("all('#strip .th')[4].click()")
b.until("page().startsWith('5/')", "page of the thumbnail")
b.js("(m => { while (m.dataset.view !== 'scroll') m.click(); })($('#mode'))")
b.until("$('#flow .pg[data-n=\"5\"] img')", "page in the column")
b.wait(0.6)
b.check("the page in view stays when the view changes", abs(b.js(TOP % 5)) < 2, b.js(TOP % 5))
b.shot("scroll")
b.js("all('#strip .th')[11].click()")
b.wait(0.8)
b.check("a jump lands on the page and stays there", abs(b.js(TOP % 12)) < 2 and b.js("$('#pos').textContent").startswith("12/"), b.js(TOP % 12))
b.js(SCROLL % "f.scrollTop+2*f.clientHeight")
b.wait(0.8)
here = b.js("+$('#pos').textContent.split('/')[0]")
b.check("scrolling turns the pages", here > 12, here)
b.check("only the pages near the screen are kept", b.js("all('#flow .pg img').length") < 16, b.js("all('#flow .pg img').length"))
b.js(SCROLL % "f.scrollHeight")
b.until("$('#flow .pg:nth-last-child(2) img')", "last page")
b.js(SCROLL % "f.scrollHeight-f.clientHeight-50")
b.wait(0.3)
b.js(SCROLL % "f.scrollHeight")
b.until("$('#end.on')", "end")
b.js("click('#end button')")
b.until("$('#pos').textContent.startsWith('1/') && $('#flow .pg img')", "next volume")
b.check("the end offers the next volume", True, b.js("$('#name').textContent"))
sys.exit(1 if b.failures else 0)
