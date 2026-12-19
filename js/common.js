import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase, ref, onValue, set, update, get, remove, serverTimestamp, runTransaction, onDisconnect
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, PUBLIC_URL } from "./config.js";

export { ref, onValue, set, update, get, remove, serverTimestamp, runTransaction, onDisconnect, PUBLIC_URL };

export { signInWithEmailAndPassword, signOut, sendPasswordResetEmail };

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

export const COLORS = ["#e5484d", "#3e7bfa", "#f5b301", "#2fb36b"];
export const SHAPES = ["▲", "◆", "●", "■"];

// Logga in anonymt (samma id behålls i webbläsaren, så man kommer tillbaka efter skärmlås)
export async function signIn() {
  await auth.authStateReady();
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser;
}

// Serverns klocka (för nedräkning som stämmer på alla enheter)
let offset = 0;
onValue(ref(db, ".info/serverTimeOffset"), s => { offset = s.val() || 0; });
export const serverNow = () => Date.now() + offset;

export const $ = sel => document.querySelector(sel);
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function roomFromUrl() {
  const r = new URLSearchParams(location.search).get("r");
  return r ? r.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) : null;
}

export function joinUrl(code) {
  const base = location.hostname.endsWith("lodh.se") ? PUBLIC_URL : new URL("./", location.href).href;
  return base + "?r=" + code;
}

export function qrSvg(text, cell = 8) {
  /* global qrcode */
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

// Poäng: rätt svar ger 500–1000 beroende på fart, plus bonus för svar i rad
export function calcPoints(correct, elapsedMs, durationMs, base, streak) {
  if (!correct) return 0;
  const t = Math.min(Math.max(elapsedMs / durationMs, 0), 1);
  const speed = Math.round(base * (1 - t / 2));
  const bonus = Math.min(Math.max(streak - 1, 0) * 100, 500);
  return speed + bonus;
}

export function ordinal(n) {
  const m = n % 100;
  return n + ((m % 10 === 1 || m % 10 === 2) && m !== 11 && m !== 12 ? ":a" : ":e");
}
