// Small helpers shared by the screens.
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const size = b => b >= 1e9 ? (b/1e9).toFixed(1)+" GB" : Math.max(1, Math.round(b/1e6))+" MB";

export function toast(text){
  const e = $("#toast");
  e.textContent = text; e.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 3000);  // ms
}

/** Styles that depend on data: the security policy of the page refuses them in the HTML. */
export function applyStyles(box){
  box.querySelectorAll("[data-h]").forEach(e => e.style.setProperty("--h", e.dataset.h));
  box.querySelectorAll("[data-w]").forEach(e => { e.style.width = e.dataset.w+"%"; });
  box.querySelectorAll("[data-mw]").forEach(e => { e.style.minWidth = e.dataset.mw+"px"; });
}

/** True while a question waits for an answer. */
export const asking = () => $("#ask").classList.contains("on");

/** Question with buttons [label, value, primary]; resolves to null when dismissed. With `field`, the initial value of a
    text to type, it resolves to [value, text]. */
export function ask(text, choices, field){
  const box = $("#ask");
  box.firstElementChild.innerHTML = `<p>${esc(text)}</p>${field === undefined ? "" : '<input class="in" maxlength="300" autocomplete="off">'}` + choices.map((c, i) => `<button data-c="${i}" class="btn ${c[2] ? "pri" : ""}">${esc(c[0])}</button>`).join("");
  box.classList.add("on");
  const input = box.querySelector("input");
  if (input){ input.value = field; input.focus(); input.onkeydown = e => { if (e.key === "Enter") box.querySelector(".pri").click(); }; }
  return new Promise(res => { box.onclick = e => {
    const b = e.target.closest("[data-c]");
    if (!b && e.target !== box) return;
    box.classList.remove("on"); input?.blur();
    res(!b ? null : input ? [choices[b.dataset.c][1], input.value] : choices[b.dataset.c][1]);
  }; });
}
