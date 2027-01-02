import test from "node:test";
import assert from "node:assert/strict";
import "../js/catalog.js";
const Catalog = globalThis.Catalog;
import * as progress from "../js/progress.js";
import * as outbox from "../js/outbox.js";
import "../js/logic.js";

const SAMPLE = [
  {id:"a", title:"Superior Iron Man", tipo:"marvel", editore:"Marvel", gruppo:"Superior Iron Man", ordine:5, stato:"da-leggere", anni:"2014–2015", autori:"Tom Taylor, Yıldıray Çınar", personaggi:"Iron Man, Daredevil", sinossi:"Tony Stark invertito a San Francisco.", voto:5, preferito:true, progress:0, n_items:9, n_done:0, ready:9, has_files:true, missing:false, added_t:200, visto:100, next_item:"x"},
  {id:"b", title:"Avengers & X-Men: AXIS", tipo:"marvel", editore:"Marvel", gruppo:"Superior Iron Man", ordine:4, stato:"in-lettura", anni:"2014", autori:"Rick Remender", personaggi:"Iron Man, Avengers, X-Men", sinossi:"Inversione morale.", voto:4, preferito:false, progress:0.5, n_items:9, n_done:4, ready:5, has_files:true, missing:false, added_t:150, visto:300, next_item:"y", has_pos:true},
  {id:"c", title:"Batman: Year One", tipo:"dc", editore:"DC", gruppo:"Batman", ordine:1, stato:"letto", anni:"1987", autori:"Frank Miller, David Mazzucchelli", personaggi:"Batman, Jim Gordon", sinossi:"Origini di Gotham.", voto:5, preferito:true, progress:1, n_items:4, n_done:4, ready:0, has_files:true, missing:false, added_t:50, visto:200, next_item:null},
  {id:"d", title:"Berserk", tipo:"manga", editore:"Manga", gruppo:"Manga", ordine:null, stato:"da-procurare", anni:"1989–", autori:"Kentaro Miura", personaggi:"Guts", sinossi:"Dark fantasy.", voto:0, preferito:false, progress:0, n_items:0, n_done:0, ready:0, has_files:false, missing:true, added_t:10, visto:0, next_item:null},
];

test("facets and full-metadata filter", () => {
  const f = Catalog.facets(SAMPLE);
  assert.equal(f.preferiti, 2);
  assert.equal(f.disponibili, 3);
  assert.equal(f.mancanti, 1);
  assert.deepEqual(Catalog.filter(SAMPLE, {q:"san francisco"}).map(x => x.id), ["a"]);
  assert.deepEqual(Catalog.filter(SAMPLE, {q:"miller gotham"}).map(x => x.id), ["c"]);
  assert.deepEqual(Catalog.filter(SAMPLE, {editore:"Marvel", soloFav:true}).map(x => x.id), ["a"]);
  assert.deepEqual(Catalog.filter(SAMPLE, {decade:"1980s", disp:"in-libreria"}).map(x => x.id), ["c"]);
  assert.deepEqual(Catalog.filter(SAMPLE, {personaggio:"Iron Man"}).map(x => x.id), ["a", "b"]);
});

test("sorting and related series", () => {
  assert.deepEqual(Catalog.sort(SAMPLE, "anno-asc").map(x => x.id), ["c", "d", "b", "a"]);
  assert.deepEqual(Catalog.sort(SAMPLE, "recenti").map(x => x.id), ["a", "b", "c", "d"]);
  const paths = [{passi:[{note_id:"b"}, {note_id:"a"}]}];
  const rel = Catalog.related(SAMPLE[0], SAMPLE, paths);
  assert.equal(rel[0].card.id, "b");
  assert.equal(rel[0].reason, "stesso percorso");
});

test("homeSections and filterItems", () => {
  const sec = Catalog.homeSections(SAMPLE);
  assert.deepEqual(sec.reading.map(x => x.id), ["b"]);
  assert.deepEqual(sec.favorites.map(x => x.id), ["a", "c"]);
  assert.equal(sec.publishers[0].editore, "Marvel");
  const items = [{name:"Issue 01", done:true}, {name:"Issue 02", done:false}, {name:"Annual 01", done:false}];
  assert.deepEqual(Catalog.filterItems(items, {onlyUnread:true, desc:true}).map(x => x.name), ["Annual 01", "Issue 02"]);
  assert.deepEqual(Catalog.filterItems(items, {q:"annual"}).map(x => x.name), ["Annual 01"]);
});

test("favorite event ('l') flows through progress, outbox, and Logic", () => {
  const p = progress.empty(), b = outbox.box();
  const s = {id:"Schede/Marvel/Test.md", files:[{id:"f1", name:"01"}], keys:{f1:"Marvel/Test/01.cbz"}, note:{id:"Schede/Marvel/Test.md", items:[{key:"Marvel/Test/01.cbz"}]}};
  progress.setFav(p, s, true, 1000);
  assert.equal(progress.favOf(p, s), true);
  assert.equal(outbox.collect(p, [s], b, () => false), true);
  assert.equal(b.events.length, 1);
  assert.equal(b.events[0].e, "l");
  assert.equal(b.events[0].fav, true);

  const snap = {ricevuti:{}, notes:[{id:s.id, tipo:"marvel", items:[{key:"Marvel/Test/01.cbz", kind:"other", num:null}]}], paths:[]};
  const built = globalThis.Logic.build(snap, b);
  assert.equal(built.get(s.id).preferito, true);

  // Toggling off coalesces in Logic.record and updates state
  globalThis.Logic.record(b, {e:"l", id:s.id, fav:false});
  const built2 = globalThis.Logic.build(snap, b);
  assert.equal(built2.get(s.id).preferito, false);
});
