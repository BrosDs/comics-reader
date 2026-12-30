"use strict";
/* Continuous scrolling, page thumbnails and the chart of the statistics, shared by the reader for Android and the web reader: this file is the
   same in both. Neither view knows where pages come from: they are asked for through the callbacks, only when they are
   near the screen, and dropped when they are far from it. */
const Views = (() => {
  const SETTLE = 120;      // ms a page stays near the screen before it is fetched: a fling crosses many
  const MAX_ZOOM = 6;
  const STILL = 80;        // ms without movement before a tap is a tap, not the way to stop the scrolling
  const PUSH = 40;         // px of a drag at the bottom that ask for the end
  const THUMBS = 2;        // thumbnails fetched together: the page being read comes first
  const make = (tag, name, text) => { const e = document.createElement(tag); if (name) e.className = name; if (text) e.textContent = text; return e; };
  const picture = async url => { const im = new Image(); im.draggable = false; im.src = url; await im.decode(); return im; };

  /* All the pages in a column. `on`: load(n) -> promise of {url, free}, page(p, loaded) when the page in view changes or
     is loaded, end() past the last page, failed(error) -> [text, label, action]. */
  function flow(box, on){
    let V = null;
    const bottom = () => box.scrollTop+box.clientHeight >= box.scrollHeight-2;
    /* Once at the bottom, and once the last page has been seen. */
    function finish(){ if (V && !V.ended && bottom() && V.pages.at(-1).shown){ V.ended = true; on.end(); } }
    /* Index of the page at a height of the screen. */
    function at(y){
      let a = 0, b = V.pages.length-1;
      while (a < b){ const m = (a+b) >> 1, e = V.pages[m]; if (e.offsetTop+e.offsetHeight > box.scrollTop+y) b = m; else a = m+1; }
      return a;
    }
    const spot = (x, y) => { const i = at(y), r = V.pages[i].getBoundingClientRect(); return {i, x, y, fx:(x-r.left)/r.width, fy:(y-r.top)/r.height}; };
    /* Bring a spot of a page back where it was on the screen, after a change of sizes. */
    function restore(s){
      const r = V.pages[s.i].getBoundingClientRect(), dx = r.left+s.fx*r.width-s.x, dy = r.top+s.fy*r.height-s.y;
      if (Math.abs(dx) >= 1) box.scrollLeft += dx;
      if (Math.abs(dy) >= 1) box.scrollTop += dy;
      V.top = spot(0, 0); V.width = box.clientWidth;
    }
    function hold(change, x = 0, y = 0){ const s = spot(x, y); change(); restore(s); }

    async function fill(e){
      const v = V;
      if (e.busy || e.shown) return;
      e.busy = true;
      try{
        const r = await on.load(e.n);
        let im;
        try{ im = await picture(r.url); }catch(x){ r.free?.(); throw x; }
        if (V !== v || !e.near) return r.free?.();
        im.alt = `Pagina ${e.n+1}`; e.free = r.free; e.shown = true;
        const ratio = im.naturalWidth/im.naturalHeight;
        hold(() => {
          if (!v.known && ratio < 1){ v.known = true; v.col.style.setProperty("--r", ratio); }  // most pages are alike: later ones move nothing
          e.style.aspectRatio = ratio; e.replaceChildren(im);
        });
        if (v.p === e.n) on.page(e.n, true);
      }catch(x){
        if (V !== v || !e.near) return;
        const [text, label, act] = on.failed(x), b = make("button", "btn", label || "Riprova"), w = make("div", "bad", text);
        b.onclick = act || (() => { e.replaceChildren(); fill(e); });
        w.append(b); e.replaceChildren(w);
      }finally{ e.busy = false; }
    }
    function drop(e){ clearTimeout(e.timer); e.shown = false; e.replaceChildren(); e.free?.(); e.free = null; }

    function close(){
      if (!V) return;
      const v = V;
      V = null; v.eye.disconnect(); v.pages.forEach(drop); box.replaceChildren(); box.hidden = true;
    }
    function open(n, p){
      close();
      const col = make("div", "col"), tail = make("div", "tail"), done = make("button", "btn", "Fine del volume");
      const pages = Array.from({length:n}, (_, i) => { const e = make("div", "pg"); e.n = i; e.dataset.n = i+1; return e; });
      done.onclick = () => on.end(); tail.append(done); col.append(...pages, tail);
      box.hidden = false; box.replaceChildren(col); box.scrollLeft = 0;
      const eye = new IntersectionObserver(seen => {
        for (const {target:e, isIntersecting} of seen){
          e.near = isIntersecting; clearTimeout(e.timer);
          if (isIntersecting) e.timer = setTimeout(() => V?.pages === pages && fill(e), SETTLE); else drop(e);
        }
      }, {root:box, rootMargin:"150% 0px"});
      V = {pages, col, eye, p, s:1, moved:false, known:false, ended:false, last:0, width:box.clientWidth};
      jump(p); pages.forEach(e => eye.observe(e)); box.focus({preventScroll:true});
    }
    function jump(p){
      const e = V.pages[p];
      V.p = p; V.moved = V.ended = false; box.scrollTop = p ? e.offsetTop : 0; V.top = spot(0, 0);
      e.near = true; fill(e); on.page(p, !!e.shown);
    }
    /* Move by a fraction of the screen. */
    function by(d){
      if (d > 0 && bottom()) return on.end();
      V.moved = true; box.scrollBy({top:d*box.clientHeight, behavior:"smooth"});
    }
    function zoom(s, x, y){ s = Math.max(1, Math.min(MAX_ZOOM, s)); hold(() => { V.s = s; V.col.style.setProperty("--s", s); }, x, y); }

    box.tabIndex = -1; box.hidden = true;
    // only what the user moves turns pages: after a jump to a short page the middle of the screen may be on the next
    for (const k of ["wheel", "touchmove", "mousedown", "keydown"]) box.addEventListener(k, () => { if (V) V.moved = true; }, {passive:true});
    // a jump to a short last page is already at the bottom, where nothing scrolls: pushing further is enough
    let from = 0;
    box.addEventListener("touchstart", e => { from = e.touches[0].clientY; }, {passive:true});
    box.addEventListener("touchmove", e => { if (e.touches.length === 1 && from-e.touches[0].clientY > PUSH) finish(); }, {passive:true});
    box.addEventListener("wheel", e => { if (!e.ctrlKey && e.deltaY > 0) finish(); }, {passive:true});
    // two fingers zoom instead of scrolling
    for (const k of ["touchstart", "touchmove"]) box.addEventListener(k, e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, {passive:false});
    box.addEventListener("scroll", () => {
      if (!V) return;
      V.last = performance.now();
      if (box.clientWidth !== V.width) return;  // a resize: its handler puts the page back
      V.top = spot(0, 0);
      if (!V.moved) return;
      const end = bottom(), p = end ? V.pages.length-1 : at(box.clientHeight/2);
      if (p !== V.p){ V.p = p; on.page(p, !!V.pages[p].shown); }
      if (end) finish(); else V.ended = false;
    }, {passive:true});
    addEventListener("resize", () => { if (V && box.clientWidth !== V.width) restore(V.top); });
    return {open, close, jump, by, zoom, on:() => !!V, scale:() => V?.s || 1, moving:() => !!V && performance.now()-V.last < STILL};
  }

  /* A row of thumbnails. `on`: thumb(n) -> promise of an address, pick(n). */
  function strip(box, on){
    let V = null;
    async function pump(){
      const v = V;
      if (!v?.started || v.busy >= THUMBS || !v.wanted.size) return;
      const n = [...v.wanted].reduce((a, b) => Math.abs(b-v.at) < Math.abs(a-v.at) ? b : a);
      v.wanted.delete(n); v.busy++; pump();
      try{
        const url = await on.thumb(n);
        if (V !== v) return URL.revokeObjectURL(url);
        v.urls.push(url); v.items[n].prepend(await picture(url)); v.eye.unobserve(v.items[n]);
      }catch(e){ /* the number stays; asked for again when it comes back into view */ }
      finally{ v.busy--; pump(); }
    }
    function close(){
      if (!V) return;
      V.eye.disconnect(); V.urls.forEach(u => URL.revokeObjectURL(u)); V = null; box.replaceChildren();
    }
    function open(n){
      close();
      const items = Array.from({length:n}, (_, i) => { const b = make("button", "th"); b.dataset.n = i; b.append(make("span", "", String(i+1))); b.setAttribute("aria-label", `Pagina ${i+1}`); return b; });
      const eye = new IntersectionObserver(seen => {
        for (const {target, isIntersecting} of seen) V.wanted[isIntersecting ? "add" : "delete"](+target.dataset.n);
        pump();
      }, {root:box, rootMargin:"0px 80px"});
      V = {items, eye, wanted:new Set(), urls:[], busy:0, at:0, started:false};
      box.replaceChildren(...items); items.forEach(i => eye.observe(i));
    }
    /* Centre the page in view. */
    function focus(){
      if (!V || !box.clientWidth) return;
      const a = V.items[V.at].getBoundingClientRect(), b = box.getBoundingClientRect();
      box.scrollLeft += a.left+a.width/2-b.left-b.width/2;
    }
    /* Pages in view and pages with a bookmark. */
    function mark(shown, marks){
      if (!V) return;
      const moved = V.at !== shown[0];
      V.at = shown[0];
      V.items.forEach((e, i) => { e.classList.toggle("cur", shown.includes(i)); e.classList.toggle("bm", marks.includes(i)); });
      if (moved) focus();
    }
    /* Begin to fetch: called once the page to read is there. */
    function start(){ if (V && !V.started){ V.started = true; pump(); } }
    box.onclick = e => { const t = e.target.closest(".th"); if (t) on.pick(+t.dataset.n); };
    box.addEventListener("wheel", e => { box.scrollLeft += e.deltaX || e.deltaY; e.preventDefault(); e.stopPropagation(); }, {passive:false});
    return {open, close, focus, mark, start};
  }

  /* --- Statistics --- */
  const minutes = m => m >= 60 ? `${Math.floor(m/60)} h ${Math.round(m%60)} min` : `${Math.round(m)} min`;
  const day = (iso, o = {day:"numeric", month:"short"}) => new Date(iso+"T12:00").toLocaleDateString("it-IT", o);
  /* Bars with the pages read each day, as in the desktop app; a tap or the pointer shows the numbers of a day.
     The styles come from the classes: the web reader refuses them in the markup. */
  function daily(box, days){
    const pad = getComputedStyle(box), room = parseFloat(pad.paddingLeft), W = (box.clientWidth || 340)-room-parseFloat(pad.paddingRight), H = 190, L = 34, B = 22, T = 8, n = days.length;  // px
    const max = Math.max(10, ...days.map(x => x.pages)), step = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find(s => max/s <= 4) || 2000, top = Math.ceil(max/step)*step;
    const y = v => T+(H-T-B)*(1-v/top), slot = (W-L)/n, bw = Math.max(3, slot-2);
    let g = "";
    for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" class="ax">${v}</text>`;
    const bars = days.map((x, i) => {
      const x0 = L+i*slot+1, h = H-B-y(x.pages), r = Math.min(4, bw/2, h);
      return (x.pages ? `<path class="br" d="M${x0},${H-B} V${H-B-h+r} Q${x0},${H-B-h} ${x0+r},${H-B-h} H${x0+bw-r} Q${x0+bw},${H-B-h} ${x0+bw},${H-B-h+r} V${H-B} Z"/>` : "")
        + ((n-1-i)%7 === 0 ? `<text x="${Math.min(x0+bw/2, W-18)}" y="${H-6}" text-anchor="middle" class="ax">${day(x.date)}</text>` : "")
        + `<rect class="hit" data-i="${i}" x="${L+i*slot}" y="${T}" width="${slot}" height="${H-T-B}"/>`;
    }).join("");
    box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Pagine lette al giorno negli ultimi 30 giorni">${g}${bars}</svg>`;
    const tip = make("div", "tip");
    box.append(tip);
    const clear = () => box.querySelectorAll(".hit.on").forEach(h => h.classList.remove("on"));
    const show = e => {
      const r = e.target.closest?.(".hit");
      clear(); tip.classList.toggle("on", !!r);
      if (!r) return;
      const x = days[+r.dataset.i];
      r.classList.add("on");
      tip.replaceChildren(make("b", "", day(x.date, {weekday:"short", day:"numeric", month:"short"})), make("div", "", `${x.pages} pagine${x.min >= .5 ? ` · ${minutes(x.min)}` : ""}${x.files ? ` · ${x.files} ${x.files === 1 ? "finito" : "finiti"}` : ""}`));
      tip.style.left = room+Math.max(0, Math.min(W-tip.offsetWidth, L+(+r.dataset.i+.5)*slot-tip.offsetWidth/2))+"px";
    };
    box.onpointermove = box.onpointerdown = show;
    box.onpointerleave = e => { if (e.pointerType === "mouse"){ clear(); tip.classList.remove("on"); } };
  }
  return {flow, strip, daily, minutes, day};
})();
globalThis.Views = Views;  // the web reader imports this file as a module
