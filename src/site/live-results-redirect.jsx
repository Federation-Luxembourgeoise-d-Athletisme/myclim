import { useEffect, useState } from "react";
import { useSiteEditionYear } from "../app/edition";
import { useMeetingEditions } from "../app/meeting-history-hooks";
import { useLinksLanguage } from "./links-language";
import { resolveLiveResultsTarget } from "./links-page-config";

// /live-results : adresse imprimée dans le QR « Live results » des badges
// (16/12/2026) — ne pas la renommer. Elle mène au lien des résultats de
// l'édition (Édition › Résultats en direct), sinon à la page liens.

const MAX_WAIT_MS = 6000;

export function LiveResultsRedirect() {
  const { siteEditionYear, loading: yearLoading } = useSiteEditionYear();
  const { editions, loading: editionsLoading } = useMeetingEditions();
  const [language] = useLinksLanguage();
  // Réseau saturé le jour J : on n'attend pas indéfiniment.
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const ready = !yearLoading && !editionsLoading;
  const target = ready ? resolveLiveResultsTarget(editions, siteEditionYear) : timedOut ? "/links" : "";

  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  return (
    <p style={{ padding: 32, textAlign: "center" }}>
      {language === "fr" ? "Ouverture des résultats…" : "Opening the results…"}
    </p>
  );
}
