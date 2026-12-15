import { useEffect, useState } from "react";

// Langue des pages grand public ouvertes par QR code (/links, /menu) : le
// choix FR / EN est partagé d'une page à l'autre.
const LANGUAGE_STORAGE_KEY = "myclim-links-language";

function readInitialLanguage() {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored === "fr" || stored === "en") return stored;
  } catch {
    // Stockage indisponible : on suit la langue du téléphone.
  }
  const browserLanguage = typeof navigator !== "undefined" ? String(navigator.language || "") : "";
  return browserLanguage.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function useLinksLanguage() {
  const [language, setLanguage] = useState(readInitialLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Pas de stockage : la langue reste choisie pour cette visite.
    }
  }, [language]);
  return [language, setLanguage];
}
