"""Read on the site and find it in the Splash desktop app, then the other way round.

    webkit_exchange.py <screenshots> <Schede folder> <series> <command>    (see webkit.py for the display it needs)

Needs fake_google.py --port 8818 --write on a folder with "Library", a COPY of the comics folder with its Schede: cards
are changed. <command> makes the desktop app exchange data with that copy. The series is an unread comic whose first
two volumes are CBZ files. The desktop app must have a second profile.
"""
from __future__ import annotations

import json
import shlex
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from webkit import Browser

SITE = "http://localhost:8818/"
shots, cards, series, command = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], shlex.split(sys.argv[4])
b = Browser(shots, 1280, 820)


def sent() -> list[dict]:
    """Events left for the desktop app by this browser."""
    device = b.js("JSON.parse(localStorage.getItem('42/outbox') || '{}').device || ''")
    f = cards / "_telefono" / f"splash-telefono-{device}.json"
    return json.loads(f.read_text())["events"] if device and f.exists() else []


def wait_events(test: object, what: str) -> None:
    """Wait until the file for the desktop app satisfies a test."""
    for _ in range(100):
        if test(sent()):
            break
        b.wait(0.1)
    b.check(what, test(sent()), " ".join(f"{e['e']}:{e.get('page', e.get('n', e.get('read')))}" for e in sent()))


def card() -> dict:
    """The card as the desktop app describes it after an exchange."""
    out = subprocess.run(command, capture_output=True, text=True, timeout=60)
    print("    ", (out.stdout + out.stderr).strip()[-200:])
    snap = json.loads((cards / "_telefono" / "libreria.json").read_text())
    return next(n for n in snap["notes"] if n["titolo"] == series)


def show() -> None:
    """Open the panel of the series."""
    b.js("click('[data-tab=tutto]')")
    b.js(f"(e => {{ e.value = {json.dumps(series)}; e.dispatchEvent(new Event('input', {{bubbles:true}})); }})($('#q'))")
    b.js("click('tr[data-series]')")
    b.until("$('#drawer.on')", "panel")


b.view.load_uri(SITE)
b.until("$('.msg button')", "welcome")
b.js("click('.msg button')")
b.until("$('.folder')", "folder choice")
b.js("click('.folder', 'Library')")
b.until("!$('[data-use]').disabled && !$('.busy')", "folder")
b.js("click('[data-use]')")
b.until("$('.offer')", "offer to connect", 60)
b.wait(1)
b.shot("exchange-offer")
show()
b.js("click('#drawer [data-read]')")
b.until("page().startsWith('1/')", "first page", 20)
b.js("tap(.9)")
b.until("page().startsWith('2/')", "second page")
b.js("history.back()")
b.wait(1.5)
b.check("nothing written without permission", not list((cards / "_telefono").glob("splash-telefono-*.json")) or not sent())
b.js("history.back()")
b.wait(0.3)
b.js("(e => { e.value = ''; e.dispatchEvent(new Event('input')); })($('#q'))")
b.js("click('[data-tab=home]')")
b.js("click('[data-link=\"1\"]')")
b.until("$('.stat') && !$('.offer')", "connected", 30)
wait_events(lambda e: [x["e"] for x in e] == ["p"] and e[0]["page"] == 1, "what was read before connecting is sent")
show()
b.js("click('#drawer [data-read]')")
b.until("page().startsWith('2/')", "resume", 20)
b.js("click('#done')")
b.until("$('#end.on')", "end")
b.js("click('#end button')")
b.until("page().startsWith('1/')", "next volume", 20)
b.js("(e => { e.value = 4; e.dispatchEvent(new Event('change')); })($('#seek'))")
b.until("page().startsWith('5/')", "page 5")
b.js("history.back()")
wait_events(lambda e: [x["e"] for x in e][-2:] == ["f", "p"] and e[-1]["page"] == 4, "volume finished and new position sent")
n = card()
b.check("the desktop app has them", n["stato"] == "in-lettura" and n["letto_fino_a"] == 1 and str(n["posizione"]).endswith("#4"), f"{n['stato']} {n['letto_fino_a']} {n['posizione'][-30:]}")
before = b.js("$('#drawer small').textContent + $('#drawer .pill').textContent + $('#drawer .acts').textContent")
b.js("location.reload()")
b.wait(1)
b.until("$('.stat, table')", "library again", 30)
b.wait(3)
show()
after = b.js("$('#drawer small').textContent + $('#drawer .pill').textContent + $('#drawer .acts').textContent")
b.check("confirmed: same state on the site", before == after, f"{before!r} -> {after!r}")
# from now on the desktop app has the last word: unread there, unread here
md = cards.parent / n["id"]
text = md.read_text()
md.write_text(text.replace("letto_fino_a: 1", "letto_fino_a: 0").replace('stato: "in-lettura"', 'stato: "da-leggere"'))
card()
b.js("location.reload()")
b.wait(1)
b.until("$('.stat, table')", "library again", 30)
b.wait(3)
show()
b.check("a change made on the PC reaches the site", b.js("$('#drawer small').textContent").startswith("0 /"), b.js("$('#drawer small').textContent + $('#drawer .pill').textContent"))
b.js("click('[data-mark=\"1\"]')")
wait_events(lambda e: e and e[-1]["e"] == "m" and e[-1]["read"], "mark by hand sent")
n = card()
b.check("and lands in the card", n["letto_fino_a"] == 1, f"{n['stato']} {n['letto_fino_a']}")
b.shot("exchange-end")
# vote, state and a bookmark with a text
b.js("click('[data-star=\"4\"]')")
b.js("(e => { e.value = 'in-pausa'; e.dispatchEvent(new Event('change', {bubbles:true})); })($('#dState'))")
b.js("click('#drawer [data-read]')")
b.until("page().startsWith('1/')", "page to bookmark", 20)
b.js("dispatchEvent(new KeyboardEvent('keydown', {key:'b'}))")
b.until("$('#ask.on input')", "bookmark question")
b.js("$('#ask input').value = ' two  words '")
b.shot("exchange-bookmark")
b.js("click('#ask .pri')")
b.until("$('#mark.on')", "bookmark drawn")
b.js("history.back()")
b.wait(0.5)
b.check("bookmark in the panel", "two words" in str(b.js("$('[data-bookmark]').textContent")))
b.js("$('[data-bookmark]').scrollIntoView({block:'center'})")
b.wait(0.5)
b.shot("exchange-marks")
wait_events(lambda e: {"v", "s", "b"} <= {x["e"] for x in e}, "vote, state and bookmark sent")
n = card()
b.check("the card has them", n.get("voto") == 4 and n["stato"] == "in-pausa" and [x["text"] for x in n.get("segnalibri", [])] == ["two words"], f"{n.get('voto')} {n['stato']} {n.get('segnalibri')}")
b.js("location.reload()")
b.wait(1)
b.until("$('.stat, table')", "library again", 30)
b.wait(3)
show()
b.check("confirmed: still there", b.js("all('.stars .on').length") == 4 and b.js("$('#dState').value") == "in-pausa" and b.js("all('[data-bookmark]').length") == 1)
b.js("click('[data-unmark]')")
b.check("bookmark removed", b.js("all('[data-bookmark]').length") == 0)
wait_events(lambda e: e and e[-1]["e"] == "b" and e[-1]["text"] is None, "removal sent")
n = card()
b.check("and gone from the card", not n.get("segnalibri"))
# another device reads for two profiles, and the PC knows nothing yet
snap = json.loads((cards / "_telefono" / "libreria.json").read_text())
guest, key, now = snap["profili"][1], n["items"][1]["key"], int(time.time()) + 5
other = cards / "_telefono" / "splash-telefono-0badcafe.json"
other.write_text(json.dumps({"device": "0badcafe", "events": [
    {"i": 1, "t": now, "e": "p", "id": n["id"], "item": key, "page": 8},
    {"i": 2, "t": now, "e": "f", "id": n["id"], "item": n["items"][0]["key"], "n": 9, "pf": guest["id"]}]}))
b.js("location.reload()")
b.wait(1)
b.until("$('.stat, table')", "library again", 30)
b.wait(3)
show()
b.check("reading of another device arrives without the PC", "pagina 9" in b.js("$('#drawer .files').textContent"))
b.js("click('#dClose')")
b.wait(0.3)
b.js("click('#account')")
b.js(f"click('#ask button', {json.dumps(guest['nome'])})")
b.wait(2.5)
b.until("$('.stat, table')", "library of the other profile", 30)
b.wait(2)
show()
b.check("the other profile has its own state", b.js("$('#drawer small').textContent").startswith("1 /") and "pagina" not in b.js("$('#drawer .files').textContent"))
b.js("click('#drawer [data-read]')")
b.until("page().startsWith('1/')", "first page", 20)
b.js("tap(.9)")
b.until("page().startsWith('2/')", "second page")
b.js("history.back()")
wait_events(lambda e: e and e[-1].get("pf") == guest["id"] and e[-1]["page"] == 1, "its reading is sent with its name")
n = card()
state = json.loads((cards / "_telefono" / "libreria.json").read_text())["stati"][guest["id"]][n["id"]]
b.check("each profile gets its own on the PC", state["letto_fino_a"] == 1 and state["posizione"].endswith("#1") and n["posizione"].endswith("#8"), f"{state} {n['posizione'][-6:]}")
other.unlink()
urllib.request.urlopen("http://localhost:8819/expire")
sys.exit(b.failures)
