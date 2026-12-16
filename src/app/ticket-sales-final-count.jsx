import { useEffect, useMemo, useState } from "react";
import { collection, collectionGroup, onSnapshot } from "firebase/firestore";
import { db } from "../services/firebase";
import { buildAccreditationUsers, getInformedAccreditationRoleNames } from "./accreditation-helpers";
import { useJudgeRoster, useTeamConfiguration } from "./config-hooks";
import { useOrganisationTeams } from "./organisation-hooks";
import { listOrganisationBadgeHolders } from "./organisation-teams";
import { useDoorData } from "./cash-desk-data";
import { isBusinessRacePortal, listBusinessRaceRunners } from "./business-race-helpers";
import { normalizeComparableValue } from "./u14-helpers";
import { recordMatchesEdition, useActiveEdition } from "./edition";

// Comptage final : tout le monde dans la salle, calculé depuis l'app.
// Total communiqué = billets Ticket Regional − pré-imprimés Coque invendus
// + listes de la caisse + accrédités. La Coque pré-imprime ses billets de
// guichet : Ticket Regional les compte émis même s’ils ne sont jamais vendus.
// Les billets scannés ne sont qu'une information (Margot, 07/12/2026) : ils
// recoupent les billets émis et ne s'additionnent pas.

function num(value) {
  if (typeof value === "string") return value;
  return value == null ? "—" : Math.round(Number(value || 0)).toLocaleString("fr-LU");
}

function useCollection(name, enabled) {
  const [state, setState] = useState({ rows: [], error: false });
  useEffect(() => {
    if (!enabled) return undefined;
    return onSnapshot(
      collection(db, name),
      (snapshot) => setState({ rows: snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })), error: false }),
      () => setState({ rows: [], error: true }),
    );
  }, [name, enabled]);
  return state;
}

// Coureurs Business Race : portails d'entreprise + leurs équipes.
function useBusinessRaceRunners(enabled) {
  const [portals, setPortals] = useState([]);
  const [teamsByPortal, setTeamsByPortal] = useState({});
  useEffect(() => {
    if (!enabled) return undefined;
    const offPortals = onSnapshot(
      collection(db, "vipPartnerPortals"),
      (snapshot) => setPortals(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })).filter(isBusinessRacePortal)),
      () => setPortals([]),
    );
    const offTeams = onSnapshot(
      collectionGroup(db, "teams"),
      (snapshot) => {
        const next = {};
        snapshot.docs
          .filter((entry) => entry.ref.path.startsWith("vipPartnerPortals/"))
          .forEach((entry) => {
            const portalId = entry.ref.path.split("/")[1] || "";
            (next[portalId] ||= []).push({ id: entry.id, ...entry.data() });
          });
        setTeamsByPortal(next);
      },
      () => setTeamsByPortal({}),
    );
    return () => {
      offPortals();
      offTeams();
    };
  }, [enabled]);
  return useMemo(() => listBusinessRaceRunners(portals, teamsByPortal), [portals, teamsByPortal]);
}

function emailKey(value) {
  return String(value || "").trim().toLowerCase();
}

function sumPlaces(entries) {
  return entries.reduce((sum, entry) => sum + (entry.places || 0), 0);
}
function sumAdmitted(entries) {
  return entries.reduce((sum, entry) => sum + (entry.admittedCount || 0), 0);
}

function useAppCounts(editionId, enabled) {
  const { teamAssignments } = useTeamConfiguration();
  const { judges } = useJudgeRoster();
  const { teams } = useOrganisationTeams(enabled);
  const { entries: doorEntries, loaded: doorLoaded } = useDoorData({ editionId, enabled });
  const users = useCollection("users", enabled);
  const press = useCollection("pressRegistrations", enabled);
  const celebrities = useCollection("celebrityRaceContacts", enabled);
  const businessRunners = useBusinessRaceRunners(enabled);

  return useMemo(() => {
    if (!enabled) return null;
    // LOC : membres des équipes organisation qui ont un badge.
    const loc = listOrganisationBadgeHolders(teams);
    const locEmails = new Set(loc.map((holder) => emailKey(holder.email)).filter(Boolean));
    // Bénévoles : e-mail d'affectation envoyé ; une personne aussi au LOC n'est comptée qu'au LOC.
    const volunteers = buildAccreditationUsers(users.rows, teamAssignments).filter(
      (volunteer) =>
        getInformedAccreditationRoleNames(volunteer, normalizeComparableValue).length > 0 && !locEmails.has(emailKey(volunteer.email)),
    );
    const vip = doorEntries.filter((entry) => entry.isVip);
    const lists = doorEntries.filter((entry) => !entry.isVip);
    const listGroups = [...lists.reduce((map, entry) => {
      const group = map.get(entry.listName) || { name: entry.listName, places: 0, admitted: 0 };
      group.places += entry.places || 0;
      group.admitted += entry.admittedCount || 0;
      return map.set(entry.listName, group);
    }, new Map()).values()].sort((a, b) => b.places - a.places);
    const nationalAthletes = doorEntries.filter((entry) => entry.kind === "national_race").length;
    const influencers = celebrities.rows.filter((contact) => contact.status === "confirmed" && recordMatchesEdition(contact, editionId)).length;
    const pressAccepted = press.rows.filter(
      (registration) => registration.status === "accepted" && (!registration.editionId || recordMatchesEdition(registration, editionId)),
    ).length;
    return {
      doorLoaded,
      lists: { planned: sumPlaces(lists), admitted: sumAdmitted(lists), groups: listGroups },
      volunteers: volunteers.length,
      loc: loc.length,
      vip: { planned: sumPlaces(vip), admitted: sumAdmitted(vip) },
      judges: judges.filter((judge) => !judge.destroyedAt).length,
      press: press.error ? null : pressAccepted,
      programme: { total: nationalAthletes + businessRunners.length + influencers, nationalAthletes, businessRunners: businessRunners.length, influencers },
    };
  }, [enabled, teams, users.rows, teamAssignments, doorEntries, doorLoaded, celebrities.rows, press.rows, press.error, judges, businessRunners, editionId]);
}

function Row({ label, sub, value, admitted, previous, previousTitle, strong, muted, title }) {
  return (
    <tr className={muted ? "ts-row-info" : strong ? "ts-row-total" : undefined}>
      <td>
        {strong ? <strong>{label}</strong> : label}
        {sub ? <div className="ts-muted">{sub}</div> : null}
      </td>
      <td className="ts-num" title={title}>{strong ? <strong>{num(value)}</strong> : num(value)}</td>
      <td className="ts-num ts-muted">{admitted == null ? "" : num(admitted)}</td>
      <td className="ts-num" title={previousTitle}>{num(previous)}</td>
    </tr>
  );
}

// tickets : dernier relevé détaillé de l'édition suivie (normalisé par la page).
export function FinalCount({ year, latestSold, coque, previousYear, previous, tr }) {
  const { activeEditionId } = useActiveEdition();
  const sameEdition = String(activeEditionId) === String(year);
  const app = useAppCounts(String(activeEditionId || year), sameEdition);

  const tickets = latestSold ? latestSold.issued : null;
  const ticketsSub = latestSold
    ? `${num(latestSold.sold)} ${tr("vendus", "sold")} + ${num(latestSold.free)} ${tr("gratuits", "free")} · ${tr("relevé du", "report of")} ${latestSold.date.toLocaleDateString("fr-LU", { timeZone: "Europe/Luxembourg" })} · ${tr("les ventes aux guichets du jour J arrivent avec le bilan Ticket Regional", "day-of box office sales come with the Ticket Regional final report")}`
    : tr("pas encore de relevé détaillé", "no detailed report yet");

  const prevDay = previous?.final?.dayOf?.breakdown || null;
  const prevTickets = previous?.afterEvent?.tickets ?? null;
  const prevProgramme = prevDay ? (prevDay.preprogramme || 0) + (prevDay.races || 0) + (prevDay.cheer || 0) : null;
  const prevUnsold = previous?.coquePreprinted?.unsold ?? null;
  const prevTotalRaw = prevDay && prevTickets != null ? prevTickets - (prevUnsold || 0) + (previous.final.dayOf.accredited || 0) : null;
  // Invendus Coque inconnus : le total est un maximum.
  const prevPrinted = previous?.coquePreprinted?.printed ?? null;
  // Invendus Coque inconnus : fourchette (tous invendus → tous vendus), sinon maximum.
  const prevEstimated = Boolean(previous?.coquePreprinted?.estimated);
  const prevTotal = prevTotalRaw == null ? null : prevEstimated && prevUnsold != null ? `≈ ${num(prevTotalRaw)}` : prevUnsold == null && previous?.coquePreprinted ? (prevPrinted ? `${num(prevTotalRaw - prevPrinted)} – ${num(prevTotalRaw)}` : `≤ ${num(prevTotalRaw)}`) : prevTotalRaw;
  const unsold = coque?.unsold ?? null;

  const total = app
    ? (tickets || 0) - (unsold || 0) + app.lists.planned + app.volunteers + app.loc + app.vip.planned + app.judges + (app.press || 0) + app.programme.total
    : null;
  const listsSub = app?.lists.groups.length
    ? app.lists.groups.map((group) => `${group.name} ${num(group.places)}`).join(" · ")
    : tr("invités, partenaires (places normales), accompagnateurs des courses nationales", "guests, partners (standard seats), national race companions");

  return (
    <div className="ts-card ts-card--flush">
      <div className="ts-card__head ts-card__head--pad">
        <strong>{tr("Comptage final", "Final count")}</strong>
        <span className="ts-muted">
          {tr("calculé en direct depuis l'app · « entrés » = passages enregistrés à la caisse · les billets scannés sont une information, pas additionnée", "live from the app · \"in\" = check-ins at the cash desk · scanned tickets are for information, not added")}
        </span>
      </div>
      {!sameEdition ? (
        <div className="ts-card ts-muted">{tr(`L'édition active de l'app (${activeEditionId}) n'est pas ${year} : seuls les billets sont comptés.`, `The app's active edition (${activeEditionId}) is not ${year}: only tickets are counted.`)}</div>
      ) : null}
      <div className="ts-tablewrap">
        <table className="ts-table">
          <thead>
            <tr>
              <th>{tr("Catégorie", "Category")}</th>
              <th className="ts-num">{year}</th>
              <th className="ts-num">{tr("Entrés", "In")}</th>
              <th className="ts-num">{previousYear || ""}</th>
            </tr>
          </thead>
          <tbody>
            <Row label={tr("Billets Ticket Regional", "Ticket Regional tickets")} sub={ticketsSub} value={tickets} previous={prevTickets} previousTitle={previous?.afterEvent ? `${num(previous.afterEvent.paid)} ${tr("payés en ligne", "paid online")}${previous.afterEvent.coque ? ` + ${num(previous.afterEvent.coque)} ${tr("pré-imprimés Coque", "Coque pre-printed")}` : ""} + ${num(previous.afterEvent.free)} ${tr("gratuits", "free")}` : undefined} />
            <Row
              label={tr("− Pré-imprimés Coque invendus", "− Unsold Coque pre-printed tickets")}
              sub={tr("billets de guichet imprimés d’avance par la Coque : émis chez Ticket Regional mais pas vendus · à déduire avec le décompte de la Coque", "box office tickets printed in advance by the Coque: issued at Ticket Regional but not sold · deducted from the Coque’s statement")}
              value={unsold == null ? tr("à saisir", "to enter") : -unsold}
              previous={prevUnsold == null ? (previous?.coquePreprinted ? (prevPrinted ? `0 – ${num(prevPrinted)} ?` : tr("inconnu", "unknown")) : null) : prevEstimated ? `≈ −${num(prevUnsold)}` : -prevUnsold}
              previousTitle={previous?.coquePreprinted?.note}
              title={coque?.note}
            />
            <Row label={tr("Guichets — listes de la caisse", "Box office — cash desk lists")} sub={listsSub} value={app?.lists.planned} admitted={app?.lists.admitted} previous={null} />
            <Row label={tr("Bénévoles", "Volunteers")} sub={tr("e-mail d'affectation envoyé", "assignment e-mail sent")} value={app?.volunteers} previous={prevDay?.volunteers} />
            <Row label="LOC" sub={tr("équipes organisation avec badge", "organisation teams with a badge")} value={app?.loc} previous={prevDay?.loc} />
            <Row label="VIP" sub={tr("inscriptions VIP et accompagnants", "VIP registrations and companions")} value={app?.vip.planned} admitted={app?.vip.admitted} previous={prevDay?.vip} />
            <Row label={tr("Juges", "Judges")} value={app?.judges} previous={prevDay?.judges} />
            <Row label={tr("Presse", "Press")} sub={tr("demandes acceptées", "accepted requests")} value={app?.press} previous={prevDay?.press} />
            <Row
              label={tr("Pré / post-programme", "Pre / post-programme")}
              sub={app ? `${tr("courses nationales", "national races")} ${num(app.programme.nationalAthletes)} · Business Race ${num(app.programme.businessRunners)} · ${tr("influenceurs", "influencers")} ${num(app.programme.influencers)}` : null}
              value={app?.programme.total}
              previous={prevProgramme}
              previousTitle={prevDay ? `${tr("pré-programme", "pre-programme")} ${prevDay.preprogramme} · ${tr("courses", "races")} ${prevDay.races} · cheer ${prevDay.cheer}` : undefined}
            />
            <Row label={tr("Total communiqué", "Total announced")} value={total} previous={prevTotal} strong />
            <Row label={tr("Billets scannés (information)", "Scanned tickets (information)")} sub={tr("saisis après le meeting, non additionnés", "entered after the meeting, not added")} value={null} previous={previous?.final?.dayOf?.scannedTickets} muted />
          </tbody>
        </table>
      </div>
    </div>
  );
}
