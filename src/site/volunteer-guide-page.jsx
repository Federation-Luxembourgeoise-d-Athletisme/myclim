import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { PlanCanvas, PlanLegend } from "../app/coque-plan/coque-plan-view";
import { useCoquePlan } from "../app/coque-plan/coque-plan-hooks";
import { useLinksLanguage } from "./links-language";
import { buildPublicGuide } from "./volunteer-guide-config";
import { useVolunteerGuide } from "./volunteer-guide-hooks";
import "./site-links.css";
import "./volunteer-guide.css";

// Guide des bénévoles (/volunteer-roadbook) : QR des badges bénévoles.
// Adresse imprimée, ne pas la renommer.

const COPY = {
  fr: {
    title: "Guide des bénévoles",
    subtitle: "CMCM Luxembourg Indoor Meeting",
    mine: "Mon équipe et mon poste",
    mineSub: "Horaire, chef d'équipe, consignes (connexion MyCLIM)",
    noTeam: "Vous ne trouvez pas votre poste ? Demandez au desk bénévoles.",
    map: "Plan de la Coque",
    legend: "Légende du plan",
    call: (number) => `Appeler le ${number}`,
    write: "Écrire un e-mail",
    open: "Ouvrir",
    soon: "Le guide des bénévoles arrive bientôt.",
    draft: "Aperçu du brouillon : la page n'est pas encore publiée.",
    error: "Guide impossible à charger. Vérifiez votre connexion.",
    thanks: "Merci ! Sans vous, pas de meeting.",
  },
  en: {
    title: "Volunteer guide",
    subtitle: "CMCM Luxembourg Indoor Meeting",
    mine: "My team and my position",
    mineSub: "Times, team leader, instructions (MyCLIM login)",
    noTeam: "Can't find your position? Ask at the volunteers' desk.",
    map: "Map of the Coque",
    legend: "Map key",
    call: (number) => `Call ${number}`,
    write: "Send an e-mail",
    open: "Open",
    soon: "The volunteer guide is coming soon.",
    draft: "Draft preview: this page is not published yet.",
    error: "The guide could not be loaded. Check your connection.",
    thanks: "Thank you! No meeting without you.",
  },
};

function Lines({ value }) {
  return value.split("\n").filter((line) => line.trim()).map((line) => <p key={line}>{line}</p>);
}

export function VolunteerGuidePage() {
  const location = useLocation();
  const [language, setLanguage] = useLinksLanguage();
  const { guide, loading, error } = useVolunteerGuide();
  const { elements } = useCoquePlan();
  const copy = COPY[language];
  // Espace insécable avant « ? », « : »… : jamais seuls en début de ligne.
  const pick = (value) => (value?.[language] || value?.fr || value?.en || "").replace(/ ([?!:;»€])/g, "\u00a0$1");
  const published = guide.status === "published";
  const preview = new URLSearchParams(location.search).get("preview") === "1";
  const ready = !loading && !error && (published || preview);
  const sections = ready ? buildPublicGuide(guide) : [];

  useEffect(() => {
    document.title = `${copy.title} · CMCM Luxembourg Indoor Meeting`;
  }, [copy.title]);

  function renderItem(section, entry) {
    const body = pick(entry.text);
    const isCall = entry.link.startsWith("tel:");
    const link = entry.link ? (
      <a className={`vg-link${isCall ? " vg-link--call" : ""}`} href={entry.link}>
        {isCall ? copy.call(entry.link.slice(4)) : `${entry.link.startsWith("mailto:") ? copy.write : copy.open} →`}
      </a>
    ) : null;

    // Urgences repliées : on voit tous les cas d'un coup d'œil, on ouvre le sien.
    if (section.key === "urgent") {
      return (
        <details key={entry.id} className="vg-urgent">
          <summary><span aria-hidden="true">{entry.icon}</span><b>{pick(entry.title)}</b></summary>
          <div><Lines value={body} />{link}</div>
        </details>
      );
    }
    return (
      <li key={entry.id}>
        {section.timed ? <time>{entry.time}</time> : <span className="vg-icon" aria-hidden="true">{entry.icon}</span>}
        <div>
          <b>{pick(entry.title)}</b>
          <Lines value={body} />
          {link}
        </div>
      </li>
    );
  }

  const map = (
    <section key="map" className="vg-section">
      <h2>{copy.map}</h2>
      <div className="lk-card vg-map__plan"><PlanCanvas elements={elements} mapKey="vol" lang={language} /></div>
      <details className="lk-card vg-map__legend">
        <summary>{copy.legend}</summary>
        <PlanLegend elements={elements} mapKey="vol" compact lang={language} />
      </details>
    </section>
  );

  return (
    <div className="lk-page">
      <div className="lk-phone">
        <header className="lk-header">
          <div className="lk-header__top">
            <span />
            <div className="lk-lang" role="group" aria-label="Langue / Language">
              {["fr", "en"].map((code) => (
                <button
                  key={code}
                  type="button"
                  className={language === code ? "is-active" : ""}
                  aria-pressed={language === code}
                  onClick={() => setLanguage(code)}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="lk-brand">
            <h1>{copy.title}</h1>
            <p>{copy.subtitle}</p>
          </div>
        </header>

        <main className="lk-main">
          {ready && !published ? <p className="lk-card vg-note vg-note--draft">{copy.draft}</p> : null}
          {error ? <p className="lk-card vg-note">{copy.error}</p> : null}
          {!loading && !error && !ready ? <p className="lk-card vg-note">{copy.soon}</p> : null}

          {!loading ? (
            <section className="vg-mine">
              <a href="/app/mes-affectations"><b>{copy.mine} →</b><span>{copy.mineSub}</span></a>
              <p>{copy.noTeam}</p>
            </section>
          ) : null}

          {sections.flatMap((section) => {
            const List = section.key === "urgent" ? "div" : "ul";
            const block = (
              <section key={section.key} className={`vg-section vg-section--${section.key}`}>
                <h2>{pick(section.title)}</h2>
                <List className="lk-card vg-card">{section.items.map((entry) => renderItem(section, entry))}</List>
              </section>
            );
            return section.key === "public" ? [map, block] : [block];
          })}
          {ready ? <p className="vg-thanks">{copy.thanks}</p> : null}
        </main>
      </div>
    </div>
  );
}
