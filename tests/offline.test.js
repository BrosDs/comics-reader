// The list of the files kept by the service worker, and the statistics of who has no desktop app.
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import test from "node:test";
import "../js/logic.js";
import * as outbox from "../js/outbox.js";
import * as progress from "../js/progress.js";

test("the service worker keeps every file of the site", () => {
  const sw = readFileSync("sw.js", "utf8"), listed = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1]);
  assert.deepEqual(listed.filter(f => f.startsWith("js/")).sort(), readdirSync("js").map(f => "js/"+f).sort());
  for (const f of listed.filter(f => f !== "./")) readFileSync(f);
});

const s = {id:"s", files:[{id:"a"}, {id:"b"}], keys:{a:"A.cbz", b:"B.cbz"}}, T = new Date(2026, 5, 10, 12).getTime();

test("pages, volumes and time of a day add up", () => {
  const p = progress.empty(), move = (file, page, sec) => { progress.count(p, "d1", s, file, {upto:page+1, sec}, T); progress.reach(p, s, file, page, 20, T, sec); };
  move("a", 4, 60); move("a", 9, 30); move("a", 2, 10);
  progress.count(p, "d1", s, "a", {upto:20, files:1, sec:20}, T); progress.finish(p, s, "a", T, 20);
  assert.deepEqual(p.days, {"2026-06-10 d1":{t:T, pages:10+17, files:1, sec:120}});
  assert.equal(p.done.a.sec, 120);
  const other = progress.empty(); progress.count(other, "d2", s, "b", {upto:3, sec:0}, T);
  assert.equal(Object.keys(progress.merge(p, other).days).length, 2);
});

test("the seconds of a replaced event are kept apart by number", () => {
  const p = progress.empty(), b = outbox.box(), send = (page, sec, t) => { progress.reach(p, s, "a", page, 20, t, sec); outbox.collect(p, [s], b, () => false); };
  send(1, 30, T); send(5, 40, T+1000);
  assert.equal(b.events.length, 1);
  assert.deepEqual([b.events[0].page, b.events[0].tempo], [5, [[1, 30], [2, 40]]]);
  assert.equal("sec" in b.events[0], false);
});
