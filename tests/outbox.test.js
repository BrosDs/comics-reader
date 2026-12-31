import assert from "node:assert";
import test from "node:test";
import * as O from "../js/outbox.js";
import * as P from "../js/progress.js";

const files = ["a", "b", "c", "d"].map(id => ({id})), keys = Object.fromEntries(files.map(f => [f.id, `K/${f.id}.cbz`]));
const one = {id:"one", files, keys}, two = {id:"two", files:files.slice(0, 2), keys}, folder = {id:"x", files:[{id:"z"}]};
const all = [two, one, folder], short = b => b.events.map(e => [e.i, e.e, e.id, e.item, e.page ?? e.n ?? e.read]);

function fresh(done = [], acks = {}){ P.setBase({done:new Set(done), series:{}, acks}); return [P.empty(), O.box()]; }

test("outbox: reading becomes events, once, for the card it was read from", () => {
  const [p, b] = fresh();
  P.reach(p, one, "a", 7, 20, 1000); O.collect(p, all, b, P.readInSplash);
  P.reach(p, one, "a", 19, 20, 2000); O.collect(p, all, b, P.readInSplash);
  P.finish(p, one, "a", 3000); P.reach(p, one, "b", 2, 30, 4000); P.reach(p, folder, "z", 2, 30, 4000);
  assert.equal(O.collect(p, all, b, P.readInSplash), true); assert.equal(O.collect(p, all, b, P.readInSplash), false);
  assert.deepEqual(short(b), [[2, "p", "one", "K/a.cbz", 19], [3, "f", "one", "K/a.cbz", 20], [4, "p", "one", "K/b.cbz", 2]]);
  const [q, g] = fresh(); P.finish(q, one, "a", 1000); O.collect(q, all, g, P.readInSplash, "guest"); assert.equal(g.events[0].pf, "guest");
  assert.match(b.device, /^[0-9a-f]{8}$/);
});
test("outbox: a mark by hand is one event, on the volume that was chosen", () => {
  const [p, b] = fresh(["a"]);
  P.mark(p, one, "c", true, 1000); O.collect(p, all, b, P.readInSplash);
  P.mark(p, one, "b", false, 2000); O.collect(p, all, b, P.readInSplash);
  assert.deepEqual(short(b), [[1, "m", "one", "K/c.cbz", true], [2, "m", "one", "K/b.cbz", false]]);
});
test("outbox: once confirmed, the desktop app has the last word", () => {
  const [p, b] = fresh();
  P.finish(p, one, "a", 1000); P.reach(p, one, "b", 5, 9, 2000); O.collect(p, all, b, P.readInSplash);
  assert.deepEqual([P.isDone(p, "a"), P.status(p, one).page, P.status(p, one).touched], [true, 5, true]);
  P.setBase({done:new Set(), series:{}, acks:{[b.device]:1}}); assert.deepEqual([P.isDone(p, "a"), P.status(p, one).page], [false, 5]);
  O.prune(b, {[b.device]:1}); assert.equal(b.events.length, 1);
  P.setBase({done:new Set(), series:{}, acks:{[b.device]:2}}); assert.equal(P.status(p, one).touched, false);
  P.finish(p, one, "a", 3000); assert.equal(P.isDone(p, "a"), true);
});
test("outbox: progress from before the exchange is sent only where it adds something", () => {
  const [p, b] = fresh(["a"]);
  p.done = {a:{t:1000, read:true}, b:{t:2000, read:true}}; p.series.one = {t:2000, file:"b", page:0};
  O.collect(p, [one], b, P.readInSplash);
  assert.deepEqual(short(b), [[1, "m", "one", "K/b.cbz", true]]);
  // the tagged entries win over the copies that another device still has
  const q = P.merge({v:1, series:{}, done:{b:{t:2000, read:true}}}, p); assert.equal(q.done.b.by, b.device);
});
test("outbox: state, vote and bookmarks go once, and what the desktop app says then counts", () => {
  const [p, b] = fresh(), s = {...one, note:{voto:2, segnalibri:[{key:"K/a.cbz", page:3, text:"pc"}]}};
  assert.deepEqual([P.voteOf(p, s), P.bookmarks(p, s).length], [2, 1]);
  P.vote(p, s, 3, 1000); O.collect(p, [s], b, P.readInSplash);
  P.vote(p, s, 5, 2000); P.setState(p, s, "in-pausa", 3000); P.bookmark(p, s, "a", 3, null, 4000); P.bookmark(p, s, "b", 0, "here", 5000);
  O.collect(p, [s], b, P.readInSplash); assert.equal(O.collect(p, [s], b, P.readInSplash), false);
  assert.deepEqual(b.events.map(({i, t, id, ...e}) => e), [{e:"v", voto:5}, {e:"s", stato:"in-pausa"}, {e:"b", item:"K/a.cbz", page:3, text:null}, {e:"b", item:"K/b.cbz", page:0, text:"here"}]);
  assert.deepEqual([P.voteOf(p, s), P.bookmarks(p, s).map(x => x.text)], [5, ["here"]]);
  P.setBase({done:new Set(), series:{}, acks:{[b.device]:b.last}}); assert.deepEqual([P.voteOf(p, s), P.bookmarks(p, s).map(x => x.text)], [2, ["pc"]]);
});
test("outbox: starting over or completing a series is one event, and later reading has its own", () => {
  const [p, b] = fresh(["a", "b"]);
  P.whole(p, one, false, "da-leggere", 1000); O.collect(p, all, b, P.readInSplash);
  assert.deepEqual([P.status(p, one).done, P.status(p, one).next.id, P.status(p, one).state.v], [0, "a", "da-leggere"]);
  P.reach(p, one, "a", 3, 9, 2000); O.collect(p, all, b, P.readInSplash);
  P.whole(p, one, true, "letto", 3000); O.collect(p, all, b, P.readInSplash); assert.equal(O.collect(p, all, b, P.readInSplash), false);
  assert.deepEqual(b.events.map(e => [e.e, e.id, e.item]), [["r", "one", undefined], ["p", "one", "K/a.cbz"], ["c", "one", undefined]]);
  assert.deepEqual([P.status(p, one).done, P.status(p, one).next], [4, null]);
});
