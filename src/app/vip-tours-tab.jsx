import { useMemo, useState } from "react";
import { useTr } from "./use-tr";
import {
  VIP_TOUR_OPTIONS,
  buildVipFullName,
  countVipEntryPlaces,
  formatVipChildLabel,
  getVipEntryChildren,
  getVipPartnerPortalLabel,
  normalizeVipComparableValue,
  vipEntryHasCompanion,
} from "./vip-helpers";

// Onglet « Tours VIP » de /app/vip : qui part en visite à 14h15, groupé par
// tour. Les inscriptions viennent des trois sources (formulaire /vip, portails
// partenaires — y compris les portails Business Race — et ajouts de l'équipe),
// déjà réunies par la page dans `registrations` (places normales exclues).

const TOUR_META = {
  coque: { icon: "🏟️", fr: "La Coque", en: "The Coque" },
  coulisses: { icon: "🎬", fr: "Coulisses du meeting", en: "Behind the scenes" },
  none: { icon: "🪑", fr: "Pas de tour", en: "No tour" },
};

const SOURCE_FILTERS = ["all", "public", "portal", "team"];

function getSourceKind(registration) {
  if (registration.sourceType === "public_form") return "public";
  if (registration.sourceType === "partner_portal") return "portal";
  return "team";
}

function tourOf(registration) {
  const value = String(registration.vipTourChoice || "none").trim().toLowerCase();
  return TOUR_META[value] ? value : "none";
}

function companionLines(registration, language) {
  const lines = [];
  if (vipEntryHasCompanion(registration)) {
    const name = buildVipFullName({ firstName: registration.guestFirstName, lastName: registration.guestLastName });
    lines.push(name ? `+ ${name}` : language === "fr" ? "+ accompagnant (nom à venir)" : "+ companion (name to come)");
  }
  getVipEntryChildren(registration).forEach((child) => lines.push(`+ ${formatVipChildLabel(child, language)}`));
  return lines;
}

function VipToursTab({ registrations, partnerPortals, activeEditionId, language, onTourChange, onExport }) {
  const tr = useTr();
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");

  const portalNames = useMemo(
    () => new Map((partnerPortals || []).map((portal) => [portal.id, portal.organizationName || getVipPartnerPortalLabel(portal.id)])),
    [partnerPortals],
  );

  function sourceLabel(registration) {
    const kind = getSourceKind(registration);
    if (kind === "public") return tr("Formulaire /vip", "/vip form");
    if (kind === "portal") {
      return `${tr("Portail", "Portal")} · ${portalNames.get(registration.portalId) || getVipPartnerPortalLabel(registration.portalId)}`;
    }
    return tr("Équipe", "Team");
  }

  const sourceCounts = useMemo(() => {
    const counts = { all: registrations.length, public: 0, portal: 0, team: 0 };
    registrations.forEach((registration) => { counts[getSourceKind(registration)] += 1; });
    return counts;
  }, [registrations]);

  const visible = useMemo(() => {
    const needle = normalizeVipComparableValue(search);
    return registrations
      .filter((registration) => sourceFilter === "all" || getSourceKind(registration) === sourceFilter)
      .filter((registration) => {
        if (!needle) return true;
        const haystack = normalizeVipComparableValue(
          [
            registration.firstName,
            registration.lastName,
            registration.organization,
            registration.email,
            registration.guestFirstName,
            registration.guestLastName,
            portalNames.get(registration.portalId),
          ].join(" "),
        );
        return haystack.includes(needle);
      })
      .sort((left, right) =>
        `${left.lastName || ""} ${left.firstName || ""}`.localeCompare(`${right.lastName || ""} ${right.firstName || ""}`, "fr", { sensitivity: "base" }),
      );
  }, [portalNames, registrations, search, sourceFilter]);

  const groups = useMemo(() => {
    const byTour = { coque: [], coulisses: [], none: [] };
    visible.forEach((registration) => byTour[tourOf(registration)].push(registration));
    return byTour;
  }, [visible]);

  // Les compteurs du haut portent sur toutes les inscriptions (pas le filtre).
  const totals = useMemo(() => {
    const result = {};
    Object.keys(TOUR_META).forEach((tour) => {
      const list = registrations.filter((registration) => tourOf(registration) === tour);
      result[tour] = { groups: list.length, people: list.reduce((sum, registration) => sum + countVipEntryPlaces(registration), 0) };
    });
    return result;
  }, [registrations]);

  const tourLabel = (tour) => TOUR_META[tour][language === "fr" ? "fr" : "en"];
  const peopleLabel = (count) => (count > 1 ? tr(`${count} personnes`, `${count} people`) : tr(`${count} personne`, `${count} person`));

  function renderTable(tour, list) {
    if (!list.length) {
      return <p className="vipt-empty">{tr("Personne pour l'instant.", "Nobody yet.")}</p>;
    }
    return (
      <div className="table-wrap">
        <table className="data-table vipt-table">
          <thead>
            <tr>
              <th className="vipt-col-num">#</th>
              <th>{tr("Invité", "Guest")}</th>
              <th>{tr("Avec lui / elle", "With them")}</th>
              <th className="vipt-col-people">{tr("Pers.", "Ppl")}</th>
              <th>{tr("Provenance", "Source")}</th>
              <th>{tr("Contact", "Contact")}</th>
              <th className="vipt-col-tour">{tr("Tour", "Tour")}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((registration, index) => {
              const extras = companionLines(registration, language);
              const name = buildVipFullName(registration) || tr("Sans nom", "No name");
              return (
                <tr key={`${registration.sourceCollection}-${registration.portalId || ""}-${registration.id}`}>
                  <td className="vipt-col-num">{index + 1}</td>
                  <td>
                    <strong>{name}</strong>
                    {registration.organization ? <small className="vipt-muted">{registration.organization}</small> : null}
                  </td>
                  <td>
                    {extras.length ? extras.map((line) => <small key={line} className="vipt-extra">{line}</small>) : <span className="vipt-muted">—</span>}
                  </td>
                  <td className="vipt-col-people">{countVipEntryPlaces(registration)}</td>
                  <td>
                    <span className={`vipt-source vipt-source--${getSourceKind(registration)}`}>{sourceLabel(registration)}</span>
                  </td>
                  <td>
                    {registration.phone ? <small className="vipt-contact">{registration.phone}</small> : null}
                    {registration.email ? <small className="vipt-contact vipt-muted" title={registration.email}>{registration.email}</small> : null}
                    {!registration.phone && !registration.email ? <span className="vipt-muted">—</span> : null}
                  </td>
                  <td className="vipt-col-tour">
                    <select
                      aria-label={tr("Changer de tour", "Change tour")}
                      value={tour}
                      onChange={(event) => onTourChange(registration, { vipTourChoice: event.target.value })}
                    >
                      {VIP_TOUR_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {tourLabel(option.value)}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="vipt">
      <div className="vipt-summary">
        {Object.keys(TOUR_META).map((tour) => (
          <div key={tour} className={`vipt-stat${tour === "none" ? " vipt-stat--muted" : ""}`}>
            <span className="vipt-stat__icon" aria-hidden="true">{TOUR_META[tour].icon}</span>
            <div>
              <span className="vipt-stat__label">
                {tourLabel(tour)}
                {tour !== "none" ? <em> · 14h15</em> : null}
              </span>
              <strong>{peopleLabel(totals[tour].people)}</strong>
              <small>
                {totals[tour].groups} {tr(totals[tour].groups > 1 ? "inscriptions" : "inscription", totals[tour].groups > 1 ? "registrations" : "registration")}
              </small>
            </div>
          </div>
        ))}
      </div>

      <div className="vip-filterbar">
        <input
          className="vip-filterbar__search"
          placeholder={tr("Rechercher un nom, une organisation…", "Search a name, an organisation…")}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="vip-filterbar__chips" role="group" aria-label={tr("Provenance", "Source")}>
        {SOURCE_FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            className={`vip-chip${sourceFilter === key ? " is-active" : ""}`}
            onClick={() => setSourceFilter(key)}
          >
            {{ all: tr("Toutes", "All"), public: tr("Formulaire", "Form"), portal: tr("Portails", "Portals"), team: tr("Équipe", "Team") }[key]}
            <span className="vip-chip__count">{sourceCounts[key]}</span>
          </button>
        ))}
        </div>
        <button type="button" className="button button--neutral vipt-export" onClick={() => onExport(groups, sourceLabel)}>
          {tr("Export Excel des tours", "Export tours to Excel")}
        </button>
      </div>

      {["coque", "coulisses"].map((tour) => (
        <section key={tour} className="vipt-group">
          <header className="vipt-group__head">
            <h3>
              <span aria-hidden="true">{TOUR_META[tour].icon}</span> {tourLabel(tour)}
            </h3>
            <span className="vipt-group__count">
              {peopleLabel(groups[tour].reduce((sum, registration) => sum + countVipEntryPlaces(registration), 0))}
            </span>
          </header>
          {renderTable(tour, groups[tour])}
        </section>
      ))}

      <details className="vipt-group vipt-group--none">
        <summary>
          <span aria-hidden="true">{TOUR_META.none.icon}</span> {tourLabel("none")}
          <span className="vipt-group__count">
            {peopleLabel(groups.none.reduce((sum, registration) => sum + countVipEntryPlaces(registration), 0))}
          </span>
        </summary>
        {renderTable("none", groups.none)}
      </details>

      <p className="panel-note">
        {tr(
          `Édition ${activeEditionId} · tous les inscrits VIP : formulaire /vip, portails partenaires (dont Business Race) et ajouts de l'équipe. Les places normales des portails ne font pas de tour. « Pers. » compte l'invité, son accompagnant et ses enfants.`,
          `Edition ${activeEditionId} · every VIP registration: /vip form, partner portals (Business Race included) and team additions. Standard portal places don't take a tour. "Ppl" counts the guest, their companion and children.`,
        )}
      </p>
    </div>
  );
}

export { VipToursTab };
