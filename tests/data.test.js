import assert from "node:assert";
import test from "node:test";
import * as C from "../js/cards.js";
import {buildLibrary} from "../js/library.js";
import * as P from "../js/progress.js";

const s = {id:"s", files:["a", "b", "c"].map(id => ({id}))};

test("library: folders with volumes become series", () => {
  const dir = (id, name, parent) => ({id, name, parent, folder:true}), file = (id, name, parent) => ({id, name, parent, folder:false, size:1, v:"v"});
  const l = buildLibrary({id:"r", name:"Library"}, [dir("m", "Manga", "r"), dir("x", "Title", "m"), dir("v", "Volumes", "x"), dir("e", "Empty", "r"),
    file("2", "Title 10.cbz", "v"), file("1", "Title 2.CBZ", "v"), file("t", "notes.txt", "e"), file("0", "One shot.cbz", "r")]);
  assert.deepEqual(l.map(i => [i.name, i.group, i.rtl, i.files.map(f => f.name)]),
    [["Library", "", false, ["One shot"]], ["Title · Volumes", "Manga › Title", true, ["Title 2", "Title 10"]]]);
});
test("progress: what comes next", () => {
  const p = P.empty();
  assert.equal(P.status(p, s).next.id, "a"); assert.equal(P.status(p, s).started, false);
  P.reach(p, s, "a", 4, 20, 1); assert.deepEqual([P.status(p, s).next.id, P.status(p, s).page], ["a", 4]);
  P.finish(p, s, "a", 2); assert.deepEqual([P.status(p, s).next.id, P.status(p, s).page, P.status(p, s).done], ["b", 0, 1]);
  P.mark(p, s, "c", true, 3); assert.equal(P.status(p, s).next, null);
  P.mark(p, s, "b", false, 4); assert.deepEqual([P.status(p, s).next.id, P.status(p, s).done], ["b", 1]);
});
test("progress: merging does not depend on order and repetition", () => {
  let seed = 7; const rnd = n => (seed = seed*48271%2147483647)%n;
  for (let k = 0; k < 300; k++){
    const copies = [P.empty(), P.empty(), P.empty()];
    for (let t = 1; t < 25; t++){  // distinct times: every change has one author
      const p = copies[rnd(3)], f = s.files[rnd(3)].id;
      [() => P.reach(p, s, f, rnd(9), 9, t), () => P.finish(p, s, f, t), () => P.mark(p, s, f, !!rnd(2), t), () => { p.root = {t, id:f}; }][rnd(4)]();
    }
    const [a, b, c] = copies, all = P.merge(P.merge(a, b), c);
    for (const other of [P.merge(c, P.merge(b, a)), P.merge(all, b)]){ assert.ok(P.same(all, other)); assert.deepEqual(all, other); }
  }
});
test("progress: a state chosen by hand holds until something is read", () => {
  const p = P.empty(), state = () => C.stateOf(s, P.status(p, s));
  P.setBase({done:new Set(), series:{}});
  P.reach(p, s, "a", 4, 20, 1); P.setState(p, s, "letto", 2);
  assert.deepEqual([state(), P.status(p, s).next, P.status(p, s).done], ["letto", null, 3]);
  P.setState(p, s, "in-pausa", 3); assert.deepEqual([state(), P.status(p, s).page], ["in-pausa", 4]);
  P.finish(p, s, "a", 4); assert.equal(state(), "in-pausa");
  P.setState(p, s, "da-leggere", 5); assert.equal(state(), "da-leggere"); P.reach(p, s, "b", 1, 20, 6); assert.equal(state(), "in-lettura");
});
test("progress: votes and bookmarks, removed ones included, survive the exchange between devices", () => {
  const p = P.empty(), q = P.empty(), marks = x => P.bookmarks(x, s).map(b => [b.file, b.page, b.text]);
  P.setBase({done:new Set(), series:{}});
  P.vote(p, s, 4, 1); P.bookmark(p, s, "b", 9, "", 1); P.bookmark(p, s, "b", 2, "x", 1); P.bookmark(p, s, "a", 30, "y", 1);
  assert.deepEqual(marks(p), [["a", 30, "y"], ["b", 2, "x"], ["b", 9, ""]]);
  P.bookmark(q, s, "b", 9, null, 2); P.vote(q, s, null, 2);
  const m = P.merge(p, q); assert.deepEqual([P.voteOf(p, s), P.voteOf(m, s), marks(m).length], [4, 0, 2]);
  assert.equal(P.same(p, m), false);
});
