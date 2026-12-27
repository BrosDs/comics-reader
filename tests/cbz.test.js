// CBZ reading against archives made by Python's zipfile. CBZ=/a.cbz:/b.cbz also compares real volumes.
import assert from "node:assert";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {openCbz, readPage} from "../js/cbz.js";

const reader = f => { const fd = fs.openSync(f); return async (from, length) => { const b = Buffer.alloc(length); return new Uint8Array(b.subarray(0, fs.readSync(fd, b, 0, length, from))); }; };
const hash = b => execFileSync("sha256sum", {input:b}).toString().slice(0, 64);
const python = (code, ...a) => execFileSync("python3", ["-I", "-c", code, ...a], {maxBuffer:64e6}).toString();
const EXPECTED = `
import hashlib, json, re, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
names = [n for n in z.namelist() if re.search(r"\\.(jpe?g|png|webp|avif|gif)$", n, re.I) and not n.startswith("__MACOSX")]
pick = set(sorted(names)[:: max(1, len(names) // 12)])
print(json.dumps({"n": len(names), "hash": {n: hashlib.sha256(z.read(n)).hexdigest() for n in pick}}))`;

async function compare(f){
  const read = reader(f), pages = await openCbz(read, fs.statSync(f).size), want = JSON.parse(python(EXPECTED, f));
  assert.equal(pages.length, want.n);
  for (const [name, h] of Object.entries(want.hash)) assert.equal(hash(Buffer.from(await (await readPage(read, pages.find(p => p.name === name))).arrayBuffer())), h, name);
  return pages;
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cbz-"));
test.after(() => fs.rmSync(dir, {recursive:true}));

test("stored and deflated pages, natural order, other files ignored", async () => {
  const f = path.join(dir, "a.cbz");
  python(`
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1], "w")
for i in (10, 2, 1): z.writestr(f"p{i}.jpg", bytes([i]) * 5000, zipfile.ZIP_DEFLATED if i == 2 else zipfile.ZIP_STORED)
z.writestr("ComicInfo.xml", "x"); z.writestr("__MACOSX/p1.jpg", "x"); z.writestr("città/9.PNG", b"y" * 9); z.close()`, f);
  assert.deepEqual((await compare(f)).map(p => p.name), ["città/9.PNG", "p1.jpg", "p2.jpg", "p10.jpg"]);
});
test("zip64 and a table longer than the tail", async () => {
  const f = path.join(dir, "b.cbz");
  python(`
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1], "w")
for i in range(66000): z.writestr(f"{i:05}.png", b"%d" % i)
z.close()`, f);
  await compare(f);
});
test("truncated and foreign files are refused", async () => {
  const f = path.join(dir, "c.cbz");
  fs.writeFileSync(f, Buffer.alloc(300000));
  await assert.rejects(openCbz(reader(f), 300000));
});
for (const f of (process.env.CBZ || "").split(":").filter(Boolean)) test("real volume", () => compare(f));
