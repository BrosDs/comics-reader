import assert from "node:assert";
import test from "node:test";
import "../js/guide.js";

const G = globalThis.Guide, step = (i, id, note_id, stato, dopo = []) => ({i, id, note_id, stato, dopo, titolo:`Step ${id}`});
const atlases = [{nome:"Atlas", famiglie:[{id:"f", nome:"Family", tinta:1}], ere:[
  {id:"one", nome:"First era", dal:1960, al:1970, opere:[{titolo:"Old", famiglia:"f", anni:"1961–1975", fondamentale:true, autori:"Ann, Bob", note_id:null}]},
  {id:"two", nome:"Second era", dal:1970, al:null, opere:[{titolo:"New", famiglia:"f", anni:"1971–", fondamentale:true, evento:true, autori:"Bob", note_id:"n"}, {titolo:"<b>", famiglia:"f", anni:"1980", autori:"", note_id:null}]}]}];
const cards = [{id:"n", title:"New", stato:"in-lettura", files:3, ready:true, visto:5}, {id:"m", title:"Alone", stato:"letto", files:1, autori:"Bob", anni:"1990", visto:9}];
const ctx = {atlases, cards, paths:[], cover:() => "", pill:s => s, canAdd:false, query:""};

test("guide: years", () => {
  assert.deepEqual(["2001–2004", "2001-2004", "1973", "2023–", "", "soon"].map(G.years), [[2001, 2004], [2001, 2004], [1973, 1973], [2023, null], null, null]);
});
test("guide: works are joined with the cards, those of no era included", () => {
  const all = G.works(ctx);
  assert.deepEqual(all.map(w => [w.titolo, w.stato, w.have]), [["Old", "non-in-libreria", false], ["New", "in-lettura", true], ["<b>", "non-in-libreria", false], ["Alone", "letto", true]]);
  assert.equal(G.here(all).titolo, "New"); assert.deepEqual(G.coverage(all), {tot:2, have:1, read:0});
  assert.deepEqual(G.erasOf(ctx, "n"), [{key:"0:1", nome:"Second era"}]);
});
test("guide: a search looks everywhere and text stays text", () => {
  const html = G.view({...ctx, query:"bob"}); assert.ok(["Old", "New", "Alone"].every(t => html.includes(t)));
  const odd = G.view({...ctx, query:"<b>"}); assert.ok(!odd.includes("<b><b>") && odd.includes("&#60;b&#62;"));
});
test("guide: what follows a card in a list and in a map", () => {
  const list = {nome:"L", corsie:[], passi:[step(0, null, "a", "letto"), step(1, null, "b", "letto"), step(2, null, "c", "da-leggere")]};
  const map = {nome:"M", corsie:[{}], passi:[step(0, "x", "a", "letto"), step(1, "y", "b", "letto", ["x"]), step(2, "z", "d", "da-leggere", ["y"]), step(3, "w", "e", "da-procurare", ["x"])]};
  assert.deepEqual(G.after([list, map], "a").map(s => [s.percorso, s.note_id]), [["L", "c"], ["M", "d"], ["M", "e"]]);
});
test("guide: a recap never goes past what was read", () => {
  const path = {nome:"L", corsie:[], passi:[step(0, "1", "a", "letto"), step(1, "2", "b", "da-leggere"), step(2, "3", "c", "in-lettura")]};
  const saved = {serie:{c:[{item:"c1", nome:"1", testo:"one"}, {item:"c2", nome:"2", testo:"two"}]}, passi:{"Step 1":"first", "Step 2":"second", "Step 3":"third"}};
  assert.deepEqual(G.recaps(saved, [path], "c", "C", k => k === "c1").map(r => r.text), ["one", "first"]);
  assert.deepEqual(G.recaps(undefined, [path], "c", "C", () => true), []);
  assert.equal(G.prose("**A** <i>\n\n- x\n- y"), "<p><b>A</b> &#60;i&#62;</p><ul><li>x</li><li>y</li></ul>");
});
test("guide: a pause is worth a word after three weeks", () => {
  const now = 1e12, ago = d => now/1000-d*86400;
  assert.deepEqual([0, ago(20), ago(21), ago(90), ago(800)].map(t => G.pause(t, now)), ["", "", "3 settimane", "2 mesi", "2 anni"]);
});
