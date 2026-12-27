// Pages of a CBZ through byte ranges: the table of contents is at the end of a zip, so a page costs one small
// request whatever the size of the volume. Zip64 is supported.
// `read(from, length)` returns a promise of a Uint8Array.

const TAIL = 128 * 1024;  // bytes; holds the table of a volume of about 1500 pages
const LOCAL_SLACK = 256;  // bytes; the local extra field may be longer than the central one
const TYPES = {jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", webp:"image/webp", avif:"image/avif", gif:"image/gif"};
const order = new Intl.Collator("en", {numeric:true, sensitivity:"base"});

const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u64 = (v, at) => Number(v.getBigUint64(at, true));
const type = name => TYPES[name.split(".").pop().toLowerCase()];

/** Read the table of contents: [{name, type, offset, packed, method, nameLength}] in reading order. */
export async function openCbz(read, fileSize){
  const n = Math.min(TAIL, fileSize), tailStart = fileSize - n, tail = await read(tailStart, n), t = view(tail);
  let e = tail.length - 22;
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("non è un archivio CBZ");
  let count = t.getUint16(e+10, true), size = t.getUint32(e+12, true), start = t.getUint32(e+16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff){
    if (e < 20 || t.getUint32(e-20, true) !== 0x07064b50) throw new Error("archivio danneggiato");
    const z = view(await read(u64(t, e-20+8), 56));
    if (z.byteLength < 56 || z.getUint32(0, true) !== 0x06064b50) throw new Error("archivio danneggiato");
    count = u64(z, 32); size = u64(z, 40); start = u64(z, 48);
  }
  if (start + size > fileSize) throw new Error("archivio danneggiato");
  const table = start >= tailStart ? tail.subarray(start-tailStart, start-tailStart+size) : await read(start, size), c = view(table);
  const pages = [];
  for (let k = 0, p = 0; k < count; k++){
    if (p+46 > table.length || c.getUint32(p, true) !== 0x02014b50) throw new Error("archivio danneggiato");
    const utf8 = c.getUint16(p+8, true) & 0x800, method = c.getUint16(p+10, true);
    let packed = c.getUint32(p+20, true), offset = c.getUint32(p+42, true);
    const full = c.getUint32(p+24, true), nl = c.getUint16(p+28, true), xl = c.getUint16(p+30, true), cl = c.getUint16(p+32, true);
    const name = new TextDecoder(utf8 ? "utf-8" : "latin1").decode(table.subarray(p+46, p+46+nl));
    for (let x = p+46+nl, end = x+xl; x+4 <= end; x += 4+c.getUint16(x+2, true)){
      if (c.getUint16(x, true) !== 1) continue;
      let q = x+4;  // the zip64 field lists only the values that overflowed, in this order
      if (full === 0xffffffff) q += 8;
      if (packed === 0xffffffff){ packed = u64(c, q); q += 8; }
      if (offset === 0xffffffff) offset = u64(c, q);
    }
    if (type(name) && !name.startsWith("__MACOSX")) pages.push({name, type:type(name), offset, packed, method, nameLength:nl});
    p += 46+nl+xl+cl;
  }
  return pages.sort((a, b) => order.compare(a.name, b.name));
}

/** Image of a page, as a Blob. */
export async function readPage(read, page){
  let b = await read(page.offset, 30+page.nameLength+LOCAL_SLACK+page.packed);
  const h = view(b);
  if (b.length < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Error("pagina danneggiata");
  const at = 30+h.getUint16(26, true)+h.getUint16(28, true);
  b = at+page.packed <= b.length ? b.subarray(at, at+page.packed) : await read(page.offset+at, page.packed);
  if (b.length < page.packed) throw new Error("pagina incompleta");
  if (page.method === 0) return new Blob([b], {type:page.type});
  if (page.method !== 8) throw new Error("compressione non supportata");
  const data = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  return new Blob([data], {type:page.type});
}
