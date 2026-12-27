"""Local stand-in for the site host and for Google, to try the site without an account.

    fake_google.py <folder> [--port 8788] [--delay 0.1]   then open http://localhost:8788/

The site is served on `port` and Google on `port` + 1, so that the browser applies the same cross-origin checks as in
production. Every visitor is signed in at once; the private folder of the app lives in memory. File ids are relative
paths, "root" is <folder>; what is inside <folder>/.shared belongs to somebody else and is
shared with the user. GET /expire on the Google side makes the current tokens invalid, GET /private shows the saved
documents. Files for the desktop app are really written in <folder>, only with --write.
"""
from __future__ import annotations

import argparse
import functools
import json
import re
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
FOLDER = "application/vnd.google-apps.folder"


class Site(SimpleHTTPRequestHandler):
    """The site as it is, except for the addresses of Google."""

    google: str

    def do_GET(self) -> None:
        """Serve a file of the site."""
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self.text("text/html", (SITE / "index.html").read_text().replace("https://www.googleapis.com", self.google))
        if path == "/js/config.js":
            return self.text("text/javascript", f'export const CLIENT_ID = "test", AUTH = "{self.google}/auth", API = "{self.google}";')
        super().do_GET()

    def text(self, kind: str, body: str) -> None:
        """Answer with a text."""
        data = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self) -> None:
        """Never let the browser keep an old version during development."""
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args: object) -> None:
        """Keep only Google's log."""


class Google(BaseHTTPRequestHandler):
    """Sign-in page and Drive API; `root`, `delay` (s) and `site` are set by main()."""

    root: Path
    delay: float
    site: str
    write: bool
    tokens: set[str] = set()
    writers: set[str] = set()  # tokens allowed to create files
    created: set[str] = set()
    private: dict[str, bytes] = {}
    issued = 0

    def do_OPTIONS(self) -> None:
        """Cross-origin permission."""
        self.send_response(204)
        self.send_header("Access-Control-Allow-Headers", "authorization,range,content-type")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH")
        self.end_headers()

    def do_GET(self) -> None:
        """Sign-in, test commands, lists, metadata and downloads."""
        url = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(url.query))
        if url.path == "/auth":
            Google.issued += 1
            token = f"token{Google.issued}"
            self.tokens.add(token)
            if q["scope"].endswith("drive.file"):
                self.writers.add(token)
            back = {"access_token": token, "expires_in": 3599, "scope": q["scope"], "state": q["state"], "token_type": "Bearer"}
            self.send_response(302)
            self.send_header("Location", q["redirect_uri"] + "#" + urllib.parse.urlencode(back))
            return self.end_headers()
        if url.path == "/expire":
            self.tokens.clear()
            return self.reply(200, {})
        if url.path == "/private":
            return self.reply(200, {k: json.loads(v) for k, v in self.private.items()})
        if not self.allowed():
            return None
        if url.path == "/drive/v3/about":
            return self.reply(200, {"user": {"permissionId": "42", "emailAddress": "reader@example.com"}})
        if url.path == "/drive/v3/files":
            return self.reply(200, {"files": self.found(q)})
        name = urllib.parse.unquote(url.path.removeprefix("/drive/v3/files/"))
        if name in self.private:
            return self.send(200, self.private[name], "application/json")
        path = self.root / name
        m = re.fullmatch(r"bytes=(\d+)-(\d+)", self.headers.get("Range", ""))
        if not m and path.name.startswith("splash-telefono-") and path.is_file():
            return self.send(200, path.read_bytes(), "application/json")
        if not m or not path.is_file():
            return self.reply(400, {"error": {"message": "byte range of an existing file expected"}})
        with path.open("rb") as f:
            f.seek(int(m[1]))
            return self.send(206, f.read(int(m[2]) - int(m[1]) + 1), "application/octet-stream")

    def do_POST(self) -> None:
        """Create a document in the private folder."""
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.allowed():
            meta, content = (x.split(b"\r\n\r\n", 1)[1].removesuffix(b"\r\n") for x in body.split(b"--comics")[1:3])
            meta = json.loads(meta)
            if meta["parents"] != ["appDataFolder"] and self.may_write():
                name = str(Path(*meta["parents"], meta["name"]))
                self.created.add(name)
                (self.root / name).write_bytes(content)
                return self.reply(200, {"id": name})
            if meta["parents"] != ["appDataFolder"]:
                return self.reply(403, {"error": {"message": "insufficient permissions"}})
            self.private[f"private{len(self.private)}"] = content
            self.reply(200, {"id": f"private{len(self.private) - 1}"})

    def do_PATCH(self) -> None:
        """Replace a document of the private folder."""
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.allowed():
            name = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path.removeprefix("/upload/drive/v3/files/"))
            if name in self.created and self.may_write():
                (self.root / name).write_bytes(body)
                return self.reply(200, {"id": name})
            if name not in self.private:
                return self.reply(403, {"error": {"message": "insufficient permissions"}})
            self.private[name] = body
            self.reply(200, {"id": name})

    def may_write(self) -> bool:
        """Check that files can be created, by the options and by the consent of the user."""
        return self.write and self.headers.get("Authorization", "").removeprefix("Bearer ") in self.writers

    def allowed(self) -> bool:
        """Check the token, after the simulated network delay."""
        time.sleep(self.delay)
        ok = self.headers.get("Authorization", "").removeprefix("Bearer ") in self.tokens
        if not ok:
            self.reply(401, {"error": {"message": "Invalid Credentials"}})
        return ok

    def found(self, q: dict[str, str]) -> list[dict]:
        """Answer to a search by parents, or of the private folder."""
        if q.get("spaces") == "appDataFolder":
            return [{"id": k} for k in self.private]
        start = re.search(r"name contains '([^']*)'", q["q"])
        if start:
            found = (p for p in self.root.glob("*/Schede/_telefono/*") if p.name.startswith(start[1]))
            return [{"id": str(p.relative_to(self.root)), "name": p.name, "modifiedTime": str(p.stat().st_mtime_ns)} for p in found]
        out = []
        shared = [".shared"] if "sharedWithMe=true" in q["q"] else []
        for parent in shared or re.findall(r"'([^']*)' in parents", q["q"]):
            for p in sorted((self.root if parent == "root" else self.root / parent).iterdir()):
                name = re.search(r"name='([^']*)'", q["q"])
                hidden = parent == "root" and p.name == ".shared"
                if hidden or "mimeType=" in q["q"] and not p.is_dir() or name and p.name != name[1]:
                    continue
                s = p.stat()
                out.append({"id": str(p.relative_to(self.root)), "name": p.name, "size": str(s.st_size), "parents": [parent],
                            "ownedByMe": not str(p.relative_to(self.root)).startswith(".shared"),
                            "mimeType": FOLDER if p.is_dir() else "application/octet-stream",
                            "modifiedTime": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(s.st_mtime))})
        return out

    def reply(self, code: int, body: dict) -> None:
        """Answer with JSON."""
        self.send(code, json.dumps(body).encode(), "application/json")

    def send(self, code: int, data: bytes, kind: str) -> None:
        """Answer with bytes."""
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self) -> None:
        """Allow the site, and nobody else, to read the answers."""
        self.send_header("Access-Control-Allow-Origin", self.site)
        super().end_headers()


def build_parser() -> argparse.ArgumentParser:
    """Command line."""
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("folder", type=Path, help="folder that plays the part of My Drive")
    p.add_argument("--port", type=int, default=8788, help="port of the site; Google gets the next one")
    p.add_argument("--delay", type=float, default=0.1, help="seconds added to every answer of Google")
    p.add_argument("--write", action="store_true", help="let the site leave files for the desktop app in the folder")
    return p


def main() -> None:
    """Serve until interrupted, on this computer only."""
    a = build_parser().parse_args()
    Site.google, Google.site = f"http://localhost:{a.port + 1}", f"http://localhost:{a.port}"
    Google.root, Google.delay, Google.write = a.folder.resolve(), a.delay, a.write
    google = ThreadingHTTPServer(("127.0.0.1", a.port + 1), Google)
    threading.Thread(target=google.serve_forever, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", a.port), functools.partial(Site, directory=str(SITE))).serve_forever()


if __name__ == "__main__":
    main()
