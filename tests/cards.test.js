import assert from "node:assert";
import test from "node:test";
import * as C from "../js/cards.js";
import * as P from "../js/progress.js";

const item = (key, kind, num, fmt = "cbz") => ({key, kind, num, fmt});
const card = (id, more) => ({id, nome:id, tipo:"comics", gruppo:"G", stato:"da-leggere", letto_fino_a:0, letto_vol:0, items:[], ...more});
const snap = {v:1, notes:[
  card("one", {stato:"letto", voto:5, items:[item("A/1.cbz", "other", 0), item("A/2.cbz", "other", 0)]}),
  card("two", {stato:"in-lettura", letto_fino_a:1, posizione:"B/2.cbz#6", visto:9, items:[1, 2, 3].map(n => item(`B/${n}.cbz`, "other", 0))}),
  card("pdf", {items:[item("C/1.pdf", "other", 0, "pdf")]}),
  card("wish", {stato:"da-procurare"}),
], paths:[{nome:"P", corsie:[{id:"l"}], passi:[
  {i:0, id:"a", note_id:"one", dopo:[]}, {i:1, id:"b", note_id:"two", dopo:["a"]}, {i:2, id:"c", note_id:"wish", dopo:["b"]}, {i:3, id:"d", note_id:"none", dopo:["a"], facoltativo:true}]}]};
const folders = [["A", 2], ["B", 3], ["D", 1]].map(([d, n]) => ({id:d, name:d, group:"", files:Array.from({length:n}, (_, i) => ({id:`${d}${i+1}`, path:`${d}/${i+1}.cbz`}))}));

function load(data, boxes = [], profile = undefined){
  const {series, base, missing} = C.fromCards(C.current(data, boxes, profile), folders, new Map()), p = P.empty(), find = id => series.find(s => s.id === id);
  P.setBase(base);
  return {series, missing, p, find, state:id => C.stateOf(find(id), P.status(p, find(id))), path:() => C.pathStates(data, find, s => P.status(p, s))[0]};
}

test("cards: what was read in the desktop app counts, until something is read here", () => {
  const l = load(snap), t = P.status(l.p, l.find("two"));
  assert.deepEqual([t.next.id, t.page, t.done], ["B2", 6, 1]);
  assert.deepEqual(["one", "two", "pdf", "wish"].map(l.state), ["letto", "in-lettura", "da-leggere", "da-procurare"]);
  assert.deepEqual([l.missing, l.series.at(-1).id, l.series.at(-1).group], [0, "D", "Altre cartelle"]);
  P.finish(l.p, l.find("two"), "B2", 10e3); assert.equal(P.status(l.p, l.find("two")).next.id, "B3");
  P.finish(l.p, l.find("two"), "B3", 11e3); assert.equal(l.state("two"), "letto");
});
test("paths: the open steps are those whose requirements are read", () => {
  const l = load(snap);
  assert.deepEqual([l.path().nexts, l.path().done, l.path().tot], [[1, 3], 1, 3]);
  P.mark(l.p, l.find("two"), "B3", true, 10e3); assert.deepEqual([l.path().nexts, l.path().done], [[2, 3], 2]);
  assert.equal(l.path().passi[3].stato, "non-in-libreria");
});
test("cards of a folder shared by somebody else: titles, not reading", () => {
  const l = load(C.anonymous(snap));
  assert.deepEqual(["one", "two", "pdf", "wish"].map(l.state), ["da-leggere", "da-leggere", "da-leggere", "da-procurare"]);
  assert.deepEqual([P.status(l.p, l.find("one")).next.id, P.status(l.p, l.find("two")).next.id, l.find("one").note.voto, l.path().done], ["A1", "B1", null, 0]);
});
test("cards: what other devices read counts before the PC knows it, for the profile that was reading", () => {
  const boxes = [{device:"aaaaaaaa", events:[{i:1, t:20, e:"f", id:"two", item:"B/2.cbz", n:9}, {i:2, t:21, e:"p", id:"two", item:"B/3.cbz", page:4}]},
    {device:"bbbbbbbb", events:[{i:1, t:22, e:"f", id:"one", item:"A/1.cbz", n:9, pf:"guest"}, {i:2, t:5, e:"p", id:"two", item:"B/1.cbz", page:1}]}];
  const data = {...snap, stati:{guest:{two:{stato:"letto"}}}}, seen = l => ["one", "two"].map(id => { const t = P.status(l.p, l.find(id)); return [t.next?.id, t.page]; });
  assert.deepEqual(seen(load(data, boxes)), [[undefined, 0], ["B3", 4]]);
  assert.deepEqual(seen(load(data, boxes, "guest")), [["A2", 0], [undefined, 0]]);
  // confirmed by the PC: its cards already say it
  assert.deepEqual(seen(load({...data, ricevuti:{aaaaaaaa:2}}, boxes)), [[undefined, 0], ["B2", 6]]);
});
test("cards: state, vote and bookmarks of another device are not reading", () => {
  const boxes = [{device:"aaaaaaaa", events:[{i:1, t:20, e:"s", id:"two", stato:"in-pausa"}, {i:2, t:21, e:"v", id:"two", voto:4}, {i:3, t:22, e:"b", id:"two", item:"B/1.cbz", page:5, text:" a  b "}]}];
  const l = load(snap, boxes), n = l.find("two");
  assert.deepEqual([l.state("two"), P.voteOf(l.p, n), P.bookmarks(l.p, n), n.note.visto, P.status(l.p, n).page], ["in-pausa", 4, [{file:"B1", page:5, text:"a b"}], 9, 6]);
  assert.deepEqual(load(C.anonymous(C.current(snap, boxes))).find("two").note.segnalibri, []);
});
