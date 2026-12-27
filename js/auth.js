// Google sign-in without a server: the page goes to Google and comes back with a token valid for about an hour.
import {AUTH, CLIENT_ID} from "./config.js";

const SCOPES = ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive.appdata"];
const WRITE = "https://www.googleapis.com/auth/drive.file";  // only the files made by this app; asked for when there is a desktop app to write to
const MARGIN = 60e3;  // ms; a token about to expire counts as expired

export class LoginNeeded extends Error {
  constructor(){ super("login"); }
}

const read = k => { try{ return JSON.parse(localStorage.getItem(k)); }catch{ return null; } };
const home = () => location.origin + location.pathname.replace(/index\.html$/, "");

export const configured = () => !!CLIENT_ID;

/** Valid token, or LoginNeeded. */
export function token(){
  const t = read("token");
  if (!t || t.until < Date.now() + MARGIN) throw new LoginNeeded();
  return t.value;
}

/** Whether files can be left for the desktop app. */
export const canWrite = () => !!read("token")?.write;

/** Forget a token refused by Google. */
export const invalidate = () => localStorage.removeItem("token");

/** Go to Google; `back` is what finishLogin() returns afterwards, `email` skips the choice of the account, `write` asks to
    write for the desktop app too: a yes is remembered. */
export function login(back, email, write = localStorage.getItem("write") === "1"){
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  localStorage.setItem("login", JSON.stringify({state, back}));
  const q = new URLSearchParams({client_id:CLIENT_ID, redirect_uri:home(), response_type:"token", scope:[...SCOPES, ...(write ? [WRITE] : [])].join(" "), state});
  if (email) q.set("login_hint", email); else q.set("prompt", "select_account");
  location.assign(`${AUTH}?${q}`);
}

/** Read Google's answer from the address, if there is one; returns {back} or {error} or null. */
export function finishLogin(){
  const q = new URLSearchParams(location.hash.slice(1));
  if (!q.has("state")) return null;
  history.replaceState(null, "", home());  // the token must not stay in the address or in the history
  const asked = read("login");
  localStorage.removeItem("login");
  if (!asked || asked.state !== q.get("state")) return {error:"Risposta di accesso non riconosciuta. Riprova."};
  if (!q.get("access_token")) return {error:"Accesso non completato."};
  const given = (q.get("scope") || "").split(" ");
  if (!SCOPES.every(s => given.includes(s))) return {error:"Servono entrambi i permessi: leggere i file e salvare i progressi. Riprova e lascia attive le due caselle."};
  const write = given.includes(WRITE);
  localStorage.setItem("write", write ? "1" : "");
  localStorage.setItem("token", JSON.stringify({write, value:q.get("access_token"), until:Date.now()+1000*Number(q.get("expires_in"))}));
  return {back:asked.back || null};
}
