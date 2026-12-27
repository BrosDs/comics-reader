import assert from "node:assert";
import test from "node:test";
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
