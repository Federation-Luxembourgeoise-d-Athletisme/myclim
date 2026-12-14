import { useAppOutdated } from "./app-version";
import { useTr } from "./use-tr";

// Bandeau « Nouvelle version » en haut de MyCLIM (voir app-version.js).
function NewVersionBanner() {
  const tr = useTr();
  const outdated = useAppOutdated();
  if (!outdated) return null;
  return (
    <div className="new-version-banner" role="status">
      <span>
        {tr(
          "Une nouvelle version de MyCLIM est en ligne. Rechargez la page pour l'utiliser (les impressions de badges sont bloquées en attendant).",
          "A new version of MyCLIM is online. Reload the page to use it (badge printing is blocked until then).",
        )}
      </span>
      <button className="button button--primary button--small" type="button" onClick={() => window.location.reload()}>
        {tr("Recharger", "Reload")}
      </button>
    </div>
  );
}

export { NewVersionBanner };
