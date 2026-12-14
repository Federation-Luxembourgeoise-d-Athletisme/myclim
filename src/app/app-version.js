import { useEffect, useState } from "react";

// Nouvelle version en ligne ? (Margot, 14/12/2026 : des onglets restés ouverts
// sur une ancienne version ont imprimé des badges avec les anciennes règles.)
// Le site est servi par Netlify : chaque build change le nom du script
// principal (/assets/index-<hash>.js). On relit la page d'accueil sans cache et
// on compare ce nom à celui chargé dans l'onglet. Rien en développement.

const SCRIPT_PATTERN = /\/assets\/index-[\w-]+\.js/;
const CHECK_EVERY_MS = 3 * 60 * 1000;

let outdated = false;
const listeners = new Set();

function loadedScript() {
  if (typeof document === "undefined") return "";
  const script = [...document.querySelectorAll("script[src]")].find((element) => SCRIPT_PATTERN.test(element.getAttribute("src") || ""));
  return script ? script.getAttribute("src").match(SCRIPT_PATTERN)[0] : "";
}

async function checkAppVersion() {
  const current = loadedScript();
  if (!current || import.meta.env.DEV) return false;
  try {
    const response = await fetch(`/?version-check=${Date.now()}`, { cache: "no-store" });
    const html = await response.text();
    const online = html.match(SCRIPT_PATTERN)?.[0] || "";
    if (online && online !== current && !outdated) {
      outdated = true;
      listeners.forEach((listener) => listener(true));
    }
  } catch {
    // Hors ligne : on réessaiera.
  }
  return outdated;
}

// Lecture immédiate (sans attendre le réseau), pour bloquer une impression.
function isAppOutdated() {
  return outdated;
}

let started = false;
function startVersionWatch() {
  if (started || typeof window === "undefined") return;
  started = true;
  checkAppVersion();
  window.setInterval(checkAppVersion, CHECK_EVERY_MS);
  window.addEventListener("focus", () => checkAppVersion());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkAppVersion();
  });
}

function useAppOutdated() {
  const [value, setValue] = useState(outdated);
  useEffect(() => {
    startVersionWatch();
    listeners.add(setValue);
    return () => listeners.delete(setValue);
  }, []);
  return value;
}

export { checkAppVersion, isAppOutdated, useAppOutdated };
