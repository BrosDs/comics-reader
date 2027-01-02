"use strict";
/* Shared catalog helpers (search, faceted filters, sorting, related series, home carousels, issue filtering),
   identical across Splash PC/LAN, Comics Reader Web, and Splash Android.
   Every function takes plain normalized card objects:
     {id, title, tipo, editore, gruppo, ordine, stato, anni, autori, personaggi, sinossi,
      voto, preferito, progress, n_items, n_done, ready, has_files, missing, added_t, visto, next_item}
   and returns new arrays/objects without touching the DOM. */
const Catalog = (() => {
  const coll = new Intl.Collator("it", {numeric:true, sensitivity:"base"});
  const CLOSED = new Set(["letto", "abbandonato"]);
  const PUB_ORDER = ["Marvel", "DC", "Image", "Manga"];

  /** Split a comma-separated metadata string into trimmed unique tokens. */
  function list(s){
    const seen = new Set(), out = [];
    for (const raw of String(s || "").split(",")){
      const t = raw.trim();
      if (t && !seen.has(t.toLowerCase())){ seen.add(t.toLowerCase()); out.push(t); }
    }
    return out;
  }

  /** First 4-digit year found in an anni string ("2001–2004" -> 2001), or null. */
  function startYear(text){
    const m = /\b(19\d\d|20\d\d)\b/.exec(String(text || ""));
    return m ? +m[1] : null;
  }

  /** Decade bucket label ("1980s") from an anni string, or "". */
  function decade(text){
    const y = startYear(text);
    return y ? `${Math.floor(y / 10) * 10}s` : "";
  }

  /** Canonical publisher label for grouping and filtering. */
  function publisher(c){
    if (c.tipo === "manga" || String(c.editore || "").toLowerCase() === "manga") return "Manga";
    const e = String(c.editore || "").trim();
    if (e) return e;
    const t = String(c.tipo || "").toLowerCase();
    return ({marvel:"Marvel", dc:"DC", image:"Image"})[t] || (c.tipo || "Altro");
  }

  /** Whether a card has playable local/cloud files (or is already read/in progress). */
  function available(c){
    return !!(c.has_files || (c.n_items || 0) > 0 || (c.stato && c.stato !== "da-procurare" && c.stato !== "non-in-libreria"));
  }

  /** Extract faceted counts from a list of cards for filter dropdowns/chips. */
  function facets(cards){
    const count = () => new Map();
    const bump = (m, k) => { if (k) m.set(k, (m.get(k) || 0) + 1); };
    const pub = count(), stato = count(), dec = count(), aut = count(), pers = count();
    let favs = 0, avail = 0, miss = 0;
    for (const c of cards){
      bump(pub, publisher(c));
      bump(stato, c.stato || "");
      bump(dec, decade(c.anni));
      for (const a of list(c.autori)) bump(aut, a);
      for (const p of list(c.personaggi)) bump(pers, p);
      if (c.preferito) favs++;
      if (available(c)) avail++; else miss++;
    }
    const entries = (m, sorter) => [...m.entries()].sort(sorter).map(([value, n]) => ({value, count:n}));
    const pubRank = k => { const i = PUB_ORDER.indexOf(k); return i < 0 ? 99 : i; };
    return {
      editori: entries(pub, (a, b) => pubRank(a[0]) - pubRank(b[0]) || b[1] - a[1] || coll.compare(a[0], b[0])),
      stati: entries(stato, (a, b) => b[1] - a[1] || coll.compare(a[0], b[0])),
      decadi: entries(dec, (a, b) => b[0].localeCompare(a[0])),
      autori: entries(aut, (a, b) => b[1] - a[1] || coll.compare(a[0], b[0])),
      personaggi: entries(pers, (a, b) => b[1] - a[1] || coll.compare(a[0], b[0])),
      preferiti: favs,
      disponibili: avail,
      mancanti: miss,
    };
  }

  /** Build lowercase searchable text across every metadata field of a card. */
  function haystack(c){
    return [c.title, c.gruppo, c.editore, c.tipo, c.stato, c.anni, c.autori, c.personaggi, c.sinossi]
      .filter(Boolean).join(" ").toLowerCase();
  }

  /** Filter cards by full-metadata query and faceted filter state. */
  function filter(cards, f = {}){
    const words = String(f.q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const eq = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
    const hasTok = (s, want) => list(s).some(x => eq(x, want));
    return cards.filter(c => {
      if (f.editore && !eq(publisher(c), f.editore)) return false;
      if (f.stato && c.stato !== f.stato) return false;
      if (f.decade && decade(c.anni) !== f.decade) return false;
      if (f.autore && !hasTok(c.autori, f.autore)) return false;
      if (f.personaggio && !hasTok(c.personaggi, f.personaggio)) return false;
      if (f.gruppo && !eq(c.gruppo, f.gruppo)) return false;
      if (f.disp === "in-libreria" && !available(c)) return false;
      if (f.disp === "mancanti" && (c.stato !== "da-procurare" && !c.missing)) return false;
      if (f.soloFav && !c.preferito) return false;
      if (words.length){
        const h = haystack(c);
        if (!words.every(w => h.includes(w))) return false;
      }
      return true;
    });
  }

  /** Sort cards according to the selected catalog sort mode. */
  function sort(cards, mode = "az"){
    const byTitle = (a, b) => coll.compare(a.title || "", b.title || "");
    const copy = [...cards];
    if (mode === "anno-desc") return copy.sort((a, b) => (startYear(b.anni) ?? -1) - (startYear(a.anni) ?? -1) || byTitle(a, b));
    if (mode === "anno-asc") return copy.sort((a, b) => (startYear(a.anni) ?? 9999) - (startYear(b.anni) ?? 9999) || byTitle(a, b));
    if (mode === "recenti") return copy.sort((a, b) => (b.added_t || 0) - (a.added_t || 0) || byTitle(a, b));
    if (mode === "visto") return copy.sort((a, b) => (b.visto || 0) - (a.visto || 0) || byTitle(a, b));
    if (mode === "voto") return copy.sort((a, b) => (b.voto || 0) - (a.voto || 0) || byTitle(a, b));
    if (mode === "avanzamento") return copy.sort((a, b) => (b.progress || 0) - (a.progress || 0) || byTitle(a, b));
    if (mode === "albi") return copy.sort((a, b) => (b.n_items || 0) - (a.n_items || 0) || byTitle(a, b));
    if (mode === "gruppo") return copy.sort((a, b) => coll.compare(a.gruppo || "zzz", b.gruppo || "zzz") || (a.ordine ?? 999) - (b.ordine ?? 999) || byTitle(a, b));
    return copy.sort(byTitle);
  }

  /** Compute related cards scored by shared reading paths, characters, authors, group, and publisher. */
  function related(card, allCards, paths = [], limit = 8){
    if (!card) return [];
    const samePath = new Set();
    for (const p of paths || []){
      const ids = (p.passi || []).map(s => s.note_id).filter(Boolean);
      if (ids.includes(card.id)) ids.forEach(id => samePath.add(id));
    }
    const chars = new Set(list(card.personaggi).map(x => x.toLowerCase()));
    const auths = new Set(list(card.autori).map(x => x.toLowerCase()));
    const pub = publisher(card), grp = String(card.gruppo || "").toLowerCase();
    const scored = [];
    for (const other of allCards){
      if (other.id === card.id) continue;
      let score = 0;
      const reasons = [];
      if (samePath.has(other.id)){ score += 5; reasons.push("stesso percorso"); }
      let cHits = 0;
      for (const ch of list(other.personaggi)) if (chars.has(ch.toLowerCase())) cHits++;
      if (cHits){ score += cHits * 3; reasons.push(cHits === 1 ? "personaggio" : "personaggi"); }
      let aHits = 0;
      for (const au of list(other.autori)) if (auths.has(au.toLowerCase())) aHits++;
      if (aHits){ score += aHits * 2; reasons.push(aHits === 1 ? "autore" : "autori"); }
      if (grp && grp === String(other.gruppo || "").toLowerCase() && grp !== "marvel" && grp !== "dc" && grp !== "manga"){
        score += 2; reasons.push("stesso gruppo");
      }
      if (score > 0 && publisher(other) === pub) score += 1;
      if (score > 0) scored.push({card:other, score, reason:reasons[0] || ""});
    }
    scored.sort((a, b) => b.score - a.score || (available(b.card) ? 1 : 0) - (available(a.card) ? 1 : 0) || coll.compare(a.card.title || "", b.card.title || ""));
    return scored.slice(0, limit);
  }

  /** Build portal Home carousels from normalized cards. */
  function homeSections(cards){
    const reading = cards.filter(c => c.next_item && (["in-lettura", "in-pari"].includes(c.stato) || c.has_pos))
      .sort((a, b) => (b.visto || 0) - (a.visto || 0) || (b.has_pos ? 1 : 0) - (a.has_pos ? 1 : 0) || (b.ready || 0) - (a.ready || 0));
    const favorites = cards.filter(c => c.preferito)
      .sort((a, b) => (CLOSED.has(a.stato) ? 1 : 0) - (CLOSED.has(b.stato) ? 1 : 0) || (b.visto || 0) - (a.visto || 0) || coll.compare(a.title || "", b.title || ""));
    const recent = cards.filter(c => (c.added_t || 0) > 0 && available(c))
      .sort((a, b) => (b.added_t || 0) - (a.added_t || 0) || coll.compare(a.title || "", b.title || ""))
      .slice(0, 14);
    const topRated = cards.filter(c => (c.voto || 0) >= 4)
      .sort((a, b) => (b.voto || 0) - (a.voto || 0) || (b.visto || 0) - (a.visto || 0) || coll.compare(a.title || "", b.title || ""))
      .slice(0, 12);
    const byPub = new Map();
    for (const c of cards){
      const p = publisher(c), cur = byPub.get(p) || {editore:p, total:0, available:0, read:0};
      cur.total++;
      if (available(c)) cur.available++;
      if (c.stato === "letto") cur.read++;
      byPub.set(p, cur);
    }
    const pubRank = k => { const i = PUB_ORDER.indexOf(k); return i < 0 ? 99 : i; };
    const publishers = [...byPub.values()].sort((a, b) => pubRank(a.editore) - pubRank(b.editore) || b.available - a.available || coll.compare(a.editore, b.editore));
    return {reading, favorites, recent, topRated, publishers};
  }

  /** Filter and order items inside a series detail page or reader quick-picker. */
  function filterItems(items, {q = "", onlyUnread = false, desc = false} = {}){
    const words = String(q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    let out = items.filter(it => {
      if (onlyUnread && it.done) return false;
      if (words.length){
        const hay = String(it.name || it.key || "").toLowerCase();
        if (!words.every(w => hay.includes(w))) return false;
      }
      return true;
    });
    if (desc) out = [...out].reverse();
    return out;
  }

  return {list, startYear, decade, publisher, available, facets, filter, sort, related, homeSections, filterItems};
})();
globalThis.Catalog = Catalog;
if (typeof module !== "undefined") module.exports = Catalog;
