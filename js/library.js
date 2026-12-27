// The library is the folder tree itself: every folder that holds CBZ files is a series.

const order = new Intl.Collator("it", {numeric:true, sensitivity:"base"});
const GENERIC = /^(volum[ei]s?|vol|capitoli|chapters?|cbz|comics?|manga|\d+)$/i;  // folder names that say nothing alone

/** Series from the entries of drive.tree(): [{id, name, group, rtl, files:[{id, name, path, size, v}]}] by group and name. */
export function buildLibrary(root, entries){
  const folders = new Map(entries.filter(e => e.folder).map(e => [e.id, e]));
  folders.set(root.id, {id:root.id, name:root.name, parent:null});
  const path = id => { const p = []; for (let f = folders.get(id); f && f.id !== root.id; f = folders.get(f.parent)) p.unshift(f.name); return p; };
  const series = new Map();
  for (const e of entries){
    if (e.folder || !/\.cbz$/i.test(e.name) || !folders.has(e.parent)) continue;
    if (!series.has(e.parent)){
      const p = path(e.parent), last = p.at(-1) ?? root.name;
      const name = GENERIC.test(last) && p.length > 1 ? `${p.at(-2)} · ${last}` : last;
      series.set(e.parent, {id:e.parent, name, group:p.slice(0, -1).join(" › "), rtl:/\bmanga\b/i.test([root.name, ...p].join("/")), files:[]});
    }
    series.get(e.parent).files.push({id:e.id, name:e.name.replace(/\.cbz$/i, ""), path:[...path(e.parent), e.name].join("/").normalize("NFC"), size:e.size, v:e.v});
  }
  for (const s of series.values()) s.files.sort((a, b) => order.compare(a.name, b.name));
  return [...series.values()].sort((a, b) => order.compare(a.group, b.group) || order.compare(a.name, b.name));
}
