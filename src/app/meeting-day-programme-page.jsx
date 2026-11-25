import { useEffect, useMemo, useRef, useState } from "react";
import { runTransaction, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useTeamConfiguration } from "./config-hooks";
import { useSiteEditionYear } from "./edition";
import { useMeetingEditions } from "./meeting-history-hooks";
import { programmeDocRef, useAllDayProgrammes, useDayProgramme } from "./meeting-day-programme-hooks";
import { useOrganisationTeams } from "./organisation-hooks";
import { findOrganisationTeam } from "./organisation-teams";
import legacySunday2026 from "./sunday-2026-legacy.json";
import legacyPlanning2026 from "./planning-2026-legacy.json";
import {
  COQUE_PLACES,
  PLANNING_DAYS,
  PROGRAMME_CATEGORIES,
  PROGRAMME_END,
  PROGRAMME_START,
  PROGRAMME_STEP,
  applyBriefingSeries,
  getActivityConflicts,
  getActivityGroups,
  getCategory,
  getColumnActivities,
  getPlanningDay,
  getPlanningDayDate,
  getProgrammeTimeOptions,
  getSeriesRows,
  getTimelineForGroups,
  getTrackEntries,
  importLegacyDay,
  layoutLanes,
  moveActivityToDay,
  normalizeProgramme,
  sortActivitiesForList,
  stackSeriesActivities,
  toMinutes,
  toTimeLabel,
} from "./meeting-day-programme";
import {
  EVERYONE,
  assignmentFromSelection,
  assignmentIncludes,
  buildGroupCatalogue,
  groupLabel,
  selectionFromAssignment,
  setFamilyInSelection,
  summarizeAssignment,
  teamLeadsByGroup,
  toggleGroupInSelection,
} from "./planning-groups";

// Équipes & affectations › Planning : un onglet par jour de la CLIM Week
// (lundi → lundi), en grille ou en liste. Depuis le 24/11/2026 (maquette
// design/planning/maquette-planning-groupes.html) : les colonnes sont des
// rangements (lieu, chantier) ; on assigne des groupes à une colonne ou à une
// activité, on crée les briefings par groupe en une fois, et « Voir comme »
// montre ce que voit une équipe ou un poste dans son planning.

const ROW_PX = 20;
const SAVE_DELAY_MS = 600;
const LEGACY = { ...legacyPlanning2026, sunday: legacySunday2026 };
const OTHER_PLACE = "__other__";

function newId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;
}

function formatDayDate(date) {
  return date ? date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "";
}

// Nom affiché d'une colonne : le sien, sinon celui de son groupe (colonne
// reprise de l'ancien planning, où chaque colonne était une équipe).
function columnTitle(column, catalogue) {
  if (column.name) return column.name;
  return summarizeAssignment(column.groups, catalogue)[0]?.text || "Colonne";
}

function GroupChips({ assignment, catalogue, inherited = false, empty }) {
  const items = summarizeAssignment(assignment, catalogue);
  if (!items.length) return empty ? <span className="mdp-gchip mdp-gchip--none">{empty}</span> : null;
  return items.map((item) => (
    <span key={item.text} className={`mdp-gchip${item.all ? " mdp-gchip--all" : ""}${inherited ? " mdp-gchip--inherited" : ""}`}>
      {inherited ? "↳ " : ""}
      {item.text}
    </span>
  ));
}

// Sélecteur de groupes : « Tout le monde / Tous les bénévoles / Toute
// l'organisation », tout cocher / décocher par famille, puis équipe par
// équipe ou poste par poste.
// allowNone : « Aucun » n'a de sens que pour une colonne (pour une activité,
// ne rien cocher revient à reprendre les groupes de sa colonne).
function GroupPicker({ catalogue, value, onChange, allowNone = true }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState({});
  const selection = useMemo(() => selectionFromAssignment(value, catalogue), [value, catalogue]);
  const query = search.trim().toLowerCase();
  const apply = (next) => onChange(assignmentFromSelection(next, catalogue));
  const matches = (group) => !query || group.name.toLowerCase().includes(query) || group.subs.some((sub) => sub.name.toLowerCase().includes(query));

  return (
    <div className="mdp-picker">
      <div className="mdp-picker__top">
        <button className="mdp-btn" type="button" onClick={() => onChange({ ...EVERYONE })}>
          Tout le monde
        </button>
        <button className="mdp-btn" type="button" onClick={() => apply(setFamilyInSelection(selection, "vol", true, catalogue))}>
          Tous les bénévoles
        </button>
        <button className="mdp-btn" type="button" onClick={() => apply(setFamilyInSelection(selection, "org", true, catalogue))}>
          Toute l'organisation
        </button>
        {allowNone ? (
          <button className="mdp-btn" type="button" onClick={() => onChange(null)}>
            Aucun
          </button>
        ) : null}
        <input placeholder="Rechercher une équipe ou un poste…" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {catalogue.families.map((family) => {
        const count = family.groups.filter((group) => selection.has(group.id)).length;
        const groups = family.groups.filter(matches);
        if (!groups.length) return null;
        return (
          <div key={family.id} className="mdp-picker__family">
            <div className="mdp-picker__familyhead">
              <strong>{family.label.fr}</strong>
              <span className="mdp-muted">
                {count}/{family.groups.length}
              </span>
              <span className="mdp-picker__spacer" />
              <button className="mdp-linkbtn" type="button" onClick={() => apply(setFamilyInSelection(selection, family.id, true, catalogue))}>
                tout cocher
              </button>
              <button className="mdp-linkbtn" type="button" onClick={() => apply(setFamilyInSelection(selection, family.id, false, catalogue))}>
                tout décocher
              </button>
            </div>
            {groups.map((group) => {
              const partial = !selection.has(group.id) && group.subs.some((sub) => selection.has(sub.id));
              const expanded = open[group.id] || (query && group.subs.some((sub) => sub.name.toLowerCase().includes(query)));
              return (
                <div key={group.id}>
                  <div className="mdp-picker__row">
                    <button
                      aria-label={expanded ? `Replier les postes de ${group.name}` : `Postes de ${group.name}`}
                      className="mdp-picker__exp"
                      disabled={!group.subs.length}
                      type="button"
                      onClick={() => setOpen((current) => ({ ...current, [group.id]: !current[group.id] }))}
                    >
                      {group.subs.length ? (expanded ? "▾" : "▸") : ""}
                    </button>
                    <label>
                      <input
                        checked={selection.has(group.id)}
                        type="checkbox"
                        onChange={(event) => apply(toggleGroupInSelection(selection, group.id, event.target.checked, catalogue))}
                      />
                      {group.name}
                    </label>
                    {partial ? (
                      <span className="mdp-muted">· {group.subs.filter((sub) => selection.has(sub.id)).length} poste(s)</span>
                    ) : null}
                  </div>
                  {expanded && group.subs.length ? (
                    <div className="mdp-picker__subs">
                      {group.subs.map((sub) => (
                        <label key={sub.id}>
                          <input
                            checked={selection.has(sub.id) || selection.has(group.id)}
                            disabled={selection.has(group.id)}
                            type="checkbox"
                            onChange={(event) => apply(toggleGroupInSelection(selection, sub.id, event.target.checked, catalogue))}
                          />
                          {sub.name}
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="mdp-picker__summary">
        <GroupChips assignment={value} catalogue={catalogue} empty="Aucun groupe" />
      </div>
    </div>
  );
}

// « Voir comme » : menu maison avec recherche (la liste déroulante native, une
// soixantaine d'entrées, ne s'ouvrait pas dans le navigateur intégré de l'app).
function ViewAsMenu({ catalogue, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const wrapper = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const query = search.trim().toLowerCase();
  const pick = (groupId) => {
    onChange(groupId);
    setOpen(false);
    setSearch("");
  };
  return (
    <div ref={wrapper} className="mdp-viewas">
      <span>Voir comme</span>
      <button aria-expanded={open} className={`mdp-viewas__button${value ? " is-on" : ""}`} type="button" onClick={() => setOpen((current) => !current)}>
        {value ? groupLabel(value, catalogue) : "— tout (vue organisation) —"} ▾
      </button>
      {value ? (
        <button aria-label="Revenir à la vue organisation" className="mdp-linkbtn" type="button" onClick={() => pick("")}>
          ×
        </button>
      ) : null}
      {open ? (
        <div className="mdp-viewas__menu">
          <input autoFocus placeholder="Rechercher une équipe ou un poste…" value={search} onChange={(event) => setSearch(event.target.value)} />
          <div className="mdp-viewas__list">
            <button type="button" onClick={() => pick("")}>
              — tout (vue organisation) —
            </button>
            {catalogue.families.map((family) => {
              const groups = family.groups.filter(
                (group) => !query || group.name.toLowerCase().includes(query) || group.subs.some((sub) => sub.name.toLowerCase().includes(query)),
              );
              if (!groups.length) return null;
              return (
                <div key={family.id}>
                  <p className="mdp-viewas__family">{family.label.fr}</p>
                  {groups.map((group) => (
                    <div key={group.id}>
                      <button className={value === group.id ? "is-on" : ""} type="button" onClick={() => pick(group.id)}>
                        {group.name}
                      </button>
                      {group.subs
                        .filter((sub) => !query || group.name.toLowerCase().includes(query) || sub.name.toLowerCase().includes(query))
                        .map((sub) => (
                          <button key={sub.id} className={`mdp-viewas__sub${value === sub.id ? " is-on" : ""}`} type="button" onClick={() => pick(sub.id)}>
                            {sub.name}
                          </button>
                        ))}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Tableau « Briefings par groupe » : une ligne par équipe (début, durée,
// lieu, responsable — par défaut le chef d'équipe d'Affectations).
function BriefingSeriesDialog({ catalogue, programme, seriesId, leads, timeOptions, onSave, onClose }) {
  const [rows, setRows] = useState(() => {
    const existing = seriesId ? getSeriesRows(programme, seriesId) : [];
    return catalogue.families.flatMap((family) =>
      family.groups.map((group) => {
        const saved = existing.find((row) => row.groupId === group.id);
        return {
          groupId: group.id,
          family: family.id,
          name: group.name,
          on: seriesId ? Boolean(saved) : family.id === "vol",
          start: saved?.start || "09:15",
          duration: saved?.duration || 15,
          place: saved?.place || "",
          owner: saved ? saved.owner : (leads[group.id] || []).join(", "),
        };
      }),
    );
  });
  const briefingColumn = programme.columns.find((column) => /briefing/i.test(column.name));
  const existingColumnId = seriesId ? getSeriesRows(programme, seriesId)[0]?.columnId : "";
  const [columnId, setColumnId] = useState(existingColumnId || briefingColumn?.id || "__new__");
  const [bulkStart, setBulkStart] = useState("09:15");
  const [bulkDuration, setBulkDuration] = useState(15);

  const setRow = (index, patch) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const setOn = (patch, filter = () => true) => setRows((current) => current.map((row) => (row.on && filter(row) ? { ...row, ...patch } : row)));

  // Deux briefings au même endroit, ou avec le même responsable, en même temps.
  const issues = useMemo(() => {
    const on = rows.filter((row) => row.on && toMinutes(row.start) !== null);
    const out = {};
    on.forEach((row) => {
      const start = toMinutes(row.start);
      const end = start + Number(row.duration || 0);
      const overlaps = on.filter((other) => other !== row && toMinutes(other.start) < end && start < toMinutes(other.start) + Number(other.duration || 0));
      const samePlace = overlaps.filter((other) => row.place.trim() && other.place.trim().toLowerCase() === row.place.trim().toLowerCase());
      const sameOwner = overlaps.filter((other) => row.owner.trim() && other.owner.trim().toLowerCase() === row.owner.trim().toLowerCase());
      const short = (list) => list.slice(0, 2).map((other) => other.name).join(", ") + (list.length > 2 ? ` +${list.length - 2}` : "");
      const messages = [samePlace.length ? `même lieu : ${short(samePlace)}` : "", sameOwner.length ? `même responsable : ${short(sameOwner)}` : ""].filter(Boolean);
      if (messages.length) out[row.groupId] = messages;
    });
    return out;
  }, [rows]);

  const count = rows.filter((row) => row.on).length;
  const allLeads = [...new Set(Object.values(leads).flat())];

  return (
    <div className="mdp-modal" role="dialog" aria-modal="true" aria-label="Briefings par groupe" onClick={onClose}>
      <div className="mdp-modal__box" onClick={(event) => event.stopPropagation()}>
        <h3>Briefings par groupe</h3>
        <p className="mdp-muted">
          Une ligne = un briefing, visible seulement par ce groupe. Le responsable proposé est le chef d'équipe (Affectations).
          Plusieurs briefings peuvent avoir lieu en même temps dans des lieux différents.
        </p>
        <div className="mdp-modal__bulk">
          <span className="mdp-muted">Lignes cochées :</span>
          <select value={bulkStart} onChange={(event) => setBulkStart(event.target.value)}>
            {timeOptions.map((time) => (
              <option key={time}>{time}</option>
            ))}
          </select>
          <button className="mdp-btn" type="button" onClick={() => setOn({ start: bulkStart })}>
            même heure
          </button>
          <input min="5" step="5" type="number" value={bulkDuration} onChange={(event) => setBulkDuration(event.target.value)} />
          <button className="mdp-btn" type="button" onClick={() => setOn({ duration: Number(bulkDuration) || 15 })}>
            même durée (min)
          </button>
          <button
            className="mdp-btn"
            type="button"
            onClick={() => {
              let next = toMinutes(bulkStart);
              setRows((current) =>
                current.map((row) => {
                  if (!row.on) return row;
                  const start = toTimeLabel(Math.min(next, PROGRAMME_END - PROGRAMME_STEP));
                  next += Number(row.duration) || PROGRAMME_STEP;
                  return { ...row, start };
                }),
              );
            }}
          >
            à la suite
          </button>
          <label className="mdp-modal__column">
            Colonne
            <select value={columnId} onChange={(event) => setColumnId(event.target.value)}>
              <option value="__new__">Nouvelle colonne « Briefings »</option>
              {programme.columns.map((column) => (
                <option key={column.id} value={column.id}>
                  {columnTitle(column, catalogue)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mdp-modal__table">
          {catalogue.families.map((family) => (
            <table key={family.id} className="data-table data-table--sheet mdp-series">
              <thead>
                <tr>
                  <th className="mdp-series__tick">
                    <input
                      aria-label={`Tout cocher : ${family.label.fr}`}
                      checked={rows.filter((row) => row.family === family.id).every((row) => row.on)}
                      type="checkbox"
                      onChange={(event) => setRows((current) => current.map((row) => (row.family === family.id ? { ...row, on: event.target.checked } : row)))}
                    />
                  </th>
                  <th>{family.label.fr}</th>
                  <th>Début</th>
                  <th>Durée</th>
                  <th>Lieu</th>
                  <th>Responsable</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) =>
                  row.family !== family.id ? null : (
                    <tr key={row.groupId} className={row.on ? "" : "mdp-series__off"}>
                      <td className="mdp-series__tick">
                        <input aria-label={`Briefing ${row.name}`} checked={row.on} type="checkbox" onChange={(event) => setRow(index, { on: event.target.checked })} />
                      </td>
                      <td className="mdp-series__name">{row.name}</td>
                      <td>
                        <select disabled={!row.on} value={row.start} onChange={(event) => setRow(index, { start: event.target.value })}>
                          {timeOptions.map((time) => (
                            <option key={time}>{time}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input disabled={!row.on} min="5" step="5" type="number" value={row.duration} onChange={(event) => setRow(index, { duration: Number(event.target.value) || 15 })} />
                      </td>
                      <td>
                        <input disabled={!row.on} list="mdp-places" value={row.place} onChange={(event) => setRow(index, { place: event.target.value })} />
                      </td>
                      <td>
                        <input
                          disabled={!row.on}
                          list={`mdp-leads-${index}`}
                          placeholder="Qui anime"
                          value={row.owner}
                          onChange={(event) => setRow(index, { owner: event.target.value })}
                        />
                        <datalist id={`mdp-leads-${index}`}>
                          {[...new Set([...(leads[row.groupId] || []), ...allLeads])].map((name) => (
                            <option key={name} value={name} />
                          ))}
                        </datalist>
                      </td>
                      <td className="mdp-series__issue">{row.on && issues[row.groupId] ? `⚠ ${issues[row.groupId].join(" · ")}` : ""}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          ))}
          <datalist id="mdp-places">
            {COQUE_PLACES.map((place) => (
              <option key={place} value={place} />
            ))}
          </datalist>
        </div>
        <div className="mdp-modal__actions">
          <span className="mdp-muted">
            {count} briefing(s){Object.keys(issues).length ? " · ⚠ à vérifier (parfois voulu)" : ""}
          </span>
          <span className="mdp-picker__spacer" />
          <button className="mdp-btn" type="button" onClick={onClose}>
            Annuler
          </button>
          <button className="mdp-btn mdp-btn--primary" type="button" onClick={() => onSave({ rows, columnId })}>
            {seriesId ? "Mettre à jour les briefings" : "Créer les briefings"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ActivityBlock({ activity, lane, laneCount, selected, dimmed, onSelect }) {
  const category = getCategory(activity.category);
  const top = ((toMinutes(activity.start) - PROGRAMME_START) / PROGRAMME_STEP) * ROW_PX;
  const height = Math.max(((toMinutes(activity.end) - toMinutes(activity.start)) / PROGRAMME_STEP) * ROW_PX - 1, ROW_PX - 1);
  const width = 100 / laneCount;
  const details = [activity.people, activity.place, activity.owner && `Resp. ${activity.owner}`, activity.note].filter(Boolean).join(" · ");
  return (
    <button
      className={`mdp-block${selected ? " mdp-block--selected" : ""}${dimmed ? " mdp-block--dim" : ""}${activity.stack ? " mdp-block--stack" : ""}`}
      style={{
        top,
        height,
        left: `calc(${lane * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
        background: activity.stack ? undefined : category.background,
        borderLeftColor: category.border,
      }}
      title={`${activity.start}–${activity.end} · ${activity.title}${details ? ` · ${details}` : ""}`}
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onSelect(activity);
      }}
    >
      <small>{activity.start}</small> {activity.title}
      {activity.owner && height > 34 ? <small className="mdp-block__place">Resp. {activity.owner}</small> : null}
      {!activity.owner && (activity.people || activity.place) && height > 34 ? <small className="mdp-block__place">{activity.people || activity.place}</small> : null}
    </button>
  );
}

export function MeetingDayProgrammePage() {
  const { siteEditionYear, loading: yearLoading } = useSiteEditionYear();
  const { editions } = useMeetingEditions();
  const { roles: teams, teamAssignments } = useTeamConfiguration();
  const { teams: orgTeams } = useOrganisationTeams(true);
  const year = siteEditionYear || editions[0]?.year || null;
  const edition = editions.find((item) => Number(item.year || item.id) === Number(year)) || null;
  const allDays = useAllDayProgrammes(year);
  const [dayKey, setDayKey] = useState("sunday");

  if (yearLoading) return <p className="mdp-status">Chargement du planning…</p>;
  if (!year) return <p className="mdp-status">Choisissez d'abord l'édition affichée dans Site web › Édition.</p>;

  return (
    <section className="mdp-planning">
      <nav className="mdp-days" aria-label="Jours du planning">
        {PLANNING_DAYS.map((day) => {
          const date = getPlanningDayDate(edition?.date, day.key);
          const count = allDays[day.key]?.exists ? allDays[day.key].programme.activities.length : 0;
          return (
            <button
              key={day.key}
              aria-current={day.key === dayKey ? "page" : undefined}
              className={`mdp-day${day.key === dayKey ? " mdp-day--on" : ""}${day.key === "sunday" ? " mdp-day--meeting" : ""}`}
              type="button"
              onClick={() => setDayKey(day.key)}
            >
              <strong>{day.key === "sunday" ? "Dimanche" : day.label}</strong>
              <span>{[formatDayDate(date), count ? `${count}` : "—"].filter(Boolean).join(" · ")}</span>
            </button>
          );
        })}
      </nav>
      <PlanningDayEditor
        key={`${year}-${dayKey}`}
        dayKey={dayKey}
        edition={edition}
        orgTeams={orgTeams}
        teamAssignments={teamAssignments || []}
        teams={teams}
        year={year}
      />
    </section>
  );
}

function PlanningDayEditor({ year, dayKey, edition, teams, orgTeams, teamAssignments }) {
  const day = getPlanningDay(dayKey);
  const isMeetingDay = dayKey === "sunday";
  const { programme: remoteProgramme, exists, loading, error } = useDayProgramme(year, dayKey);

  const [draft, setDraft] = useState(null);
  const [selection, setSelection] = useState(null); // { type: "activity" | "column", id }
  const [hiddenCategories, setHiddenCategories] = useState(() => new Set());
  const [viewAs, setViewAs] = useState("");
  const [series, setSeries] = useState(null); // { seriesId } (null = fermé)
  const [saveState, setSaveState] = useState("");
  const saveTimer = useRef(null);
  const saveVersion = useRef(0);

  // Le brouillon local sert à l'édition ; il suit Firestore tant qu'on ne tape pas.
  const programme = draft || remoteProgramme;
  const catalogue = useMemo(() => buildGroupCatalogue(teams, orgTeams), [teams, orgTeams]);
  const leads = useMemo(() => teamLeadsByGroup(teams, teamAssignments), [teams, teamAssignments]);
  const trackEntries = useMemo(() => (isMeetingDay ? getTrackEntries(edition?.timetable) : []), [edition, isMeetingDay]);
  const timeOptions = useMemo(() => getProgrammeTimeOptions(), []);
  const rows = (PROGRAMME_END - PROGRAMME_START) / PROGRAMME_STEP;
  const selectedActivity = selection?.type === "activity" ? programme?.activities.find((activity) => activity.id === selection.id) || null : null;
  const selectedColumn = selection?.type === "column" ? programme?.columns.find((column) => column.id === selection.id) || null : null;
  const dayDate = getPlanningDayDate(edition?.date, dayKey);
  const dayTitle = `${isMeetingDay ? "Dimanche" : day.label}${dayDate ? ` ${formatDayDate(dayDate)}` : ""}`;

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  // Enregistre au format 2 ; une colonne reprise de l'ancien planning reçoit
  // alors son nom (celui de son équipe) pour de bon.
  function withNames(next) {
    next.columns = next.columns.map((column) => (column.name ? column : { ...column, name: columnTitle(column, catalogue) }));
    return next;
  }

  function update(mutator) {
    const next = withNames(normalizeProgramme(mutator(structuredClone(programme)), dayKey));
    setDraft(next);
    setSaveState("Enregistrement…");
    saveVersion.current += 1;
    const version = saveVersion.current;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      try {
        await setDoc(programmeDocRef(year, dayKey), { ...next, updatedAt: serverTimestamp() });
        // Une saisie arrivée pendant l'enregistrement garde son brouillon.
        if (version !== saveVersion.current) return;
        setSaveState("Enregistré");
        setDraft(null);
      } catch (saveError) {
        console.error("Impossible d'enregistrer le planning.", saveError);
        setSaveState("L'enregistrement a échoué. Réessayez dans un instant.");
      }
    }, SAVE_DELAY_MS);
  }

  function updateActivity(id, patch) {
    update((current) => {
      current.activities = current.activities.map((activity) => {
        if (activity.id !== id) return activity;
        const next = { ...activity, ...patch };
        if (toMinutes(next.end) <= toMinutes(next.start)) next.end = toTimeLabel(Math.min(toMinutes(next.start) + PROGRAMME_STEP, PROGRAMME_END));
        return next;
      });
      return current;
    });
  }

  function updateColumn(id, patch) {
    update((current) => {
      current.columns = current.columns.map((column) => (column.id === id ? { ...column, ...patch } : column));
      return current;
    });
  }

  function addColumn() {
    const id = newId("col");
    update((current) => {
      current.columns.push({ id, name: "Nouvelle colonne", groups: null });
      return current;
    });
    setSelection({ type: "column", id });
  }

  function addActivity(columnId, start = "10:00") {
    const id = newId("act");
    const startMinutes = toMinutes(start);
    update((current) => {
      let column = columnId || current.columns[0]?.id;
      if (!column) {
        column = newId("col");
        current.columns.push({ id: column, name: "Général", groups: { ...EVERYONE } });
      }
      current.activities.push({
        id,
        title: "Nouvelle activité",
        start,
        end: toTimeLabel(Math.min(startMinutes + 30, PROGRAMME_END)),
        category: "other",
        place: "",
        owner: "",
        note: "",
        people: "",
        allDay: false,
        column,
        groups: null,
        seriesId: "",
      });
      return current;
    });
    setSelection({ type: "activity", id });
  }

  function moveColumn(id, offset) {
    update((current) => {
      const index = current.columns.findIndex((column) => column.id === id);
      const target = index + offset;
      if (index < 0 || target < 0 || target >= current.columns.length) return current;
      const [column] = current.columns.splice(index, 1);
      current.columns.splice(target, 0, column);
      return current;
    });
  }

  function saveSeries({ rows: seriesRows, columnId }) {
    const seriesId = series?.seriesId || newId("serie");
    update((current) => {
      let target = columnId;
      if (target === "__new__") {
        target = newId("col");
        current.columns.push({ id: target, name: "Briefings", groups: null });
      }
      return applyBriefingSeries(current, { seriesId, columnId: target, rows: seriesRows, makeId: () => newId("act") });
    });
    setSeries(null);
    setSelection(null);
  }

  function importLastYear() {
    if (exists && !window.confirm(`Remplacer le planning actuel du ${dayTitle.toLowerCase()} par celui de l'an dernier ?`)) return;
    update(() => importLegacyDay(dayKey, LEGACY, teams, orgTeams, findOrganisationTeam));
  }

  // Change l'activité sélectionnée de jour : retirée d'ici, ajoutée au jour
  // choisi, en une seule transaction (pas de doublon ni de perte).
  async function moveSelectedToDay(targetDayKey) {
    if (!selectedActivity || targetDayKey === dayKey) return;
    const targetDay = getPlanningDay(targetDayKey);
    const targetDate = getPlanningDayDate(edition?.date, targetDayKey);
    const targetTitle = `${targetDay.label}${targetDate ? ` ${formatDayDate(targetDate)}` : ""}`;
    window.clearTimeout(saveTimer.current);
    saveVersion.current += 1;
    setSaveState("Déplacement…");
    try {
      await runTransaction(db, async (transaction) => {
        const targetRef = programmeDocRef(year, targetDayKey);
        const snapshot = await transaction.get(targetRef);
        const target = normalizeProgramme(snapshot.exists() ? snapshot.data() : {}, targetDayKey);
        const moved = moveActivityToDay(withNames(structuredClone(programme)), withNames(target), selectedActivity.id);
        transaction.set(targetRef, { ...moved.target, updatedAt: serverTimestamp() });
        transaction.set(programmeDocRef(year, dayKey), { ...moved.source, updatedAt: serverTimestamp() });
      });
      setDraft(null);
      setSelection(null);
      setSaveState(`« ${selectedActivity.title} » déplacée au ${targetTitle.toLowerCase()}.`);
    } catch (moveError) {
      console.error("Impossible de déplacer l'activité.", moveError);
      setSaveState("Le déplacement a échoué. Réessayez dans un instant.");
    }
  }

  if (loading) return <p className="mdp-status">Chargement du {dayTitle.toLowerCase()}…</p>;
  if (error) return <p className="mdp-status mdp-status--error">{error}</p>;

  const hasLegacy = Boolean(LEGACY[dayKey]?.activities?.length || LEGACY.week?.some((row) => row.day === dayKey));

  if (!exists && !draft) {
    return (
      <section className="mdp-empty">
        <h3>Planning · {dayTitle}</h3>
        <p>
          {hasLegacy
            ? "Ce jour est vide. Partez de l'an dernier (fichier « Task and Organisation »), puis rangez les colonnes et assignez les groupes."
            : "Ce jour est vide. Créez des colonnes (lieux, chantiers) et ajoutez des activités, puis assignez-les aux groupes."}
        </p>
        <div className="mdp-empty__actions">
          {hasLegacy ? (
            <button className="button button--primary" type="button" onClick={importLastYear}>
              Importer l'an dernier
            </button>
          ) : null}
          <button className="button button--secondary" type="button" onClick={() => update((current) => current)}>
            Commencer vide
          </button>
        </div>
      </section>
    );
  }

  const isVisibleForView = (activity) => !viewAs || assignmentIncludes(getActivityGroups(activity, programme.columns), viewAs);
  const visibleActivities = programme.activities.filter((activity) => !hiddenCategories.has(activity.category));
  const allDayActivities = visibleActivities.filter((activity) => activity.allDay);
  const listActivities = sortActivitiesForList(visibleActivities);
  const columnById = new Map(programme.columns.map((column) => [column.id, column]));
  const isGrid = programme.mode === "grid";
  const viewTimeline = viewAs ? getTimelineForGroups(programme, [viewAs]) : [];
  // Une colonne où des activités se chevauchent s'élargit (une voie = 92 px,
  // 5 voies au plus) pour rester lisible.
  const columnLayouts = programme.columns.map((column) => {
    const activities = stackSeriesActivities(getColumnActivities(visibleActivities, column).filter((activity) => !activity.allDay)).map((activity) =>
      activity.stack
        ? {
            ...activity,
            title: `${activity.members.length} briefings par groupe`,
            place: `${new Set(activity.members.map((member) => member.place).filter(Boolean)).size} lieu(x)`,
            owner: "",
            people: "",
            note: "",
          }
        : activity,
    );
    const { laneById, laneCount } = layoutLanes(activities);
    return { column, activities, laneById, laneCount, width: laneCount <= 1 ? 140 : Math.min(laneCount, 5) * 92 };
  });

  function selectBlock(activity) {
    if (activity.stack) {
      // Une pile s'ouvre sur sa série ; en « Voir comme », sur le briefing du groupe.
      const own = viewAs ? activity.members.find((member) => isVisibleForView(member)) : null;
      if (own) setSelection({ type: "activity", id: own.id });
      else setSeries({ seriesId: activity.seriesId });
      return;
    }
    setSelection({ type: "activity", id: activity.id });
  }

  const conflicts = selectedActivity ? getActivityConflicts(selectedActivity, programme.activities) : [];
  const selectedColumnForActivity = selectedActivity ? columnById.get(selectedActivity.column) : null;

  return (
    <section className="mdp">
      <div className="mdp-bar">
        <div className="mdp-seg" aria-label="Affichage du jour">
          <button className={isGrid ? "is-on" : ""} type="button" onClick={() => !isGrid && update((current) => ({ ...current, mode: "grid" }))}>
            Grille
          </button>
          <button className={!isGrid ? "is-on" : ""} type="button" onClick={() => isGrid && update((current) => ({ ...current, mode: "list" }))}>
            Liste
          </button>
        </div>
        <ViewAsMenu
          catalogue={catalogue}
          value={viewAs}
          onChange={(groupId) => {
            setViewAs(groupId);
            setSelection(null);
          }}
        />
        <div className="mdp-cats">
          {PROGRAMME_CATEGORIES.map((category) => (
            <button
              key={category.value}
              className={`mdp-cat${hiddenCategories.has(category.value) ? " mdp-cat--off" : ""}`}
              title={hiddenCategories.has(category.value) ? "Afficher" : "Masquer"}
              type="button"
              onClick={() =>
                setHiddenCategories((current) => {
                  const next = new Set(current);
                  if (next.has(category.value)) next.delete(category.value);
                  else next.add(category.value);
                  return next;
                })
              }
            >
              <i style={{ background: category.border }} />
              {category.label}
            </button>
          ))}
        </div>
        <span className="mdp-bar__save">{saveState}</span>
        <button className="mdp-btn" type="button" onClick={addColumn}>
          + Colonne
        </button>
        <button className="mdp-btn" type="button" onClick={() => setSeries({ seriesId: "" })}>
          + Briefings par groupe
        </button>
        <button className="mdp-btn" type="button" onClick={() => window.print()}>
          Imprimer
        </button>
        <button className="mdp-btn mdp-btn--primary" type="button" onClick={() => addActivity(null)}>
          + Activité
        </button>
      </div>

      <div className="mdp-board">
        {isGrid ? (
          <div className="mdp-gridwrap">
            <div
              className="mdp-grid"
              style={{ gridTemplateColumns: `46px ${isMeetingDay ? "160px " : ""}${columnLayouts.map((layout) => `${layout.width}px`).join(" ")}` }}
            >
              <div className="mdp-hcell mdp-hcell--time" />
              {isMeetingDay ? (
                <div className="mdp-hcell mdp-hcell--track">
                  Programme piste<small>timetable de l'édition {year}</small>
                </div>
              ) : null}
              {programme.columns.map((column) => (
                <button
                  key={column.id}
                  className={`mdp-hcell mdp-hcell--column${selectedColumn?.id === column.id ? " mdp-hcell--on" : ""}`}
                  title="Nom et groupes par défaut de la colonne"
                  type="button"
                  onClick={() => setSelection({ type: "column", id: column.id })}
                >
                  <span className="mdp-hcell__name">{columnTitle(column, catalogue)}</span>
                  <span className="mdp-hcell__groups">
                    {(() => {
                      const items = summarizeAssignment(column.groups, catalogue);
                      // Colonne reprise de l'ancien planning : même nom que son groupe.
                      if (items.length === 1 && items[0].text === columnTitle(column, catalogue)) {
                        return <span className="mdp-gchip">✓ son équipe</span>;
                      }
                      return <GroupChips assignment={column.groups} catalogue={catalogue} empty="sans groupe" />;
                    })()}
                  </span>
                </button>
              ))}

              {allDayActivities.length ? (
                <>
                  <div className="mdp-allday-label">Journée</div>
                  {isMeetingDay ? <div className="mdp-allday" /> : null}
                  {programme.columns.map((column) => (
                    <div key={column.id} className="mdp-allday">
                      {allDayActivities
                        .filter((activity) => activity.column === column.id)
                        .map((activity) => (
                          <button
                            key={activity.id}
                            className={`mdp-chip${activity.id === selectedActivity?.id ? " mdp-chip--on" : ""}${isVisibleForView(activity) ? "" : " mdp-block--dim"}`}
                            style={{ borderLeftColor: getCategory(activity.category).border }}
                            title={[activity.title, activity.people, activity.note].filter(Boolean).join(" · ")}
                            type="button"
                            onClick={() => setSelection({ type: "activity", id: activity.id })}
                          >
                            {activity.title}
                            {activity.people ? <small> · {activity.people}</small> : null}
                          </button>
                        ))}
                    </div>
                  ))}
                </>
              ) : null}

              <div className="mdp-tcol">
                {Array.from({ length: rows }, (_, index) => {
                  const minute = PROGRAMME_START + index * PROGRAMME_STEP;
                  return (
                    <div key={minute} className={`mdp-tlabel${minute % 60 === 0 ? " mdp-tlabel--hour" : ""}`}>
                      {minute % 30 === 0 ? toTimeLabel(minute) : ""}
                    </div>
                  );
                })}
              </div>

              {isMeetingDay ? (
                <div className="mdp-col mdp-col--track">
                  {Array.from({ length: rows }, (_, index) => {
                    const minute = PROGRAMME_START + index * PROGRAMME_STEP;
                    const entries = trackEntries.filter((entry) => toMinutes(entry.time) >= minute && toMinutes(entry.time) < minute + PROGRAMME_STEP);
                    const text = entries.map((entry) => `${entry.time} ${entry.label}`).join("\n");
                    return (
                      <div key={minute} className={`mdp-slot${(minute + PROGRAMME_STEP) % 60 === 0 ? " mdp-slot--hour" : ""}`} title={text}>
                        {entries.length ? (
                          <span className="mdp-track">
                            {entries.at(0).time} {entries.at(0).label}
                            {entries.length > 1 ? ` +${entries.length - 1}` : ""}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                  {trackEntries.length === 0 ? <p className="mdp-track__empty">Timetable de l'édition pas encore saisi (Site web › Édition).</p> : null}
                </div>
              ) : null}

              {columnLayouts.map(({ column, activities, laneById, laneCount }) => (
                <div key={column.id} className="mdp-col">
                  {Array.from({ length: rows }, (_, index) => {
                    const minute = PROGRAMME_START + index * PROGRAMME_STEP;
                    return (
                      <button
                        key={minute}
                        aria-label={`Ajouter une activité à ${toTimeLabel(minute)} dans ${columnTitle(column, catalogue)}`}
                        className={`mdp-slot mdp-slot--add${(minute + PROGRAMME_STEP) % 60 === 0 ? " mdp-slot--hour" : ""}`}
                        type="button"
                        onClick={() => addActivity(column.id, toTimeLabel(minute))}
                      />
                    );
                  })}
                  {activities.map((activity) => {
                    const own = activity.stack && viewAs ? activity.members.find((member) => isVisibleForView(member)) : null;
                    const shown = own ? { ...own, id: activity.id, stack: true } : activity;
                    return (
                      <ActivityBlock
                        key={activity.id}
                        activity={shown}
                        dimmed={activity.stack ? Boolean(viewAs) && !own : !isVisibleForView(activity)}
                        lane={laneById.get(activity.id)}
                        laneCount={laneCount}
                        selected={activity.id === selectedActivity?.id}
                        onSelect={() => selectBlock(activity)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mdp-listwrap">
            <table className="data-table data-table--sheet mdp-list">
              <thead>
                <tr>
                  <th>Heure</th>
                  <th>Activité</th>
                  <th>Pour qui</th>
                  <th>Responsable</th>
                  <th>Lieu</th>
                  <th>Colonne</th>
                </tr>
              </thead>
              <tbody>
                {listActivities.length === 0 ? (
                  <tr>
                    <td className="orgt-muted" colSpan={6}>
                      Aucune activité ce jour-là. « + Activité » pour en ajouter une.
                    </td>
                  </tr>
                ) : null}
                {listActivities.map((activity) => (
                  <tr
                    key={activity.id}
                    className={`${activity.id === selectedActivity?.id ? "orgt-row--active" : ""}${isVisibleForView(activity) ? "" : " mdp-row--dim"}`}
                    onClick={() => setSelection({ type: "activity", id: activity.id })}
                  >
                    <td className="mdp-list__time">{activity.allDay ? "Journée" : `${activity.start}–${activity.end}`}</td>
                    <td className="mdp-list__title">
                      <i style={{ background: getCategory(activity.category).border }} />
                      {activity.title}
                      {activity.people ? <small className="mdp-muted"> · {activity.people}</small> : null}
                    </td>
                    <td>
                      <GroupChips
                        assignment={getActivityGroups(activity, programme.columns)}
                        catalogue={catalogue}
                        empty="personne"
                        inherited={!activity.groups}
                      />
                    </td>
                    <td>{activity.owner || "—"}</td>
                    <td>{activity.place || "—"}</td>
                    <td className="mdp-muted">{columnById.get(activity.column) ? columnTitle(columnById.get(activity.column), catalogue) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <aside className="mdp-panel">
          {selectedColumn ? (
            <>
              <h3>Colonne</h3>
              <p className="mdp-muted">Un rangement de la grille (lieu, chantier), pas une équipe. Ses groupes par défaut valent pour les activités qui n'ont pas les leurs.</p>
              <label className="mdp-field">
                <span>Nom</span>
                <input
                  placeholder={columnTitle({ ...selectedColumn, name: "" }, catalogue)}
                  value={selectedColumn.name}
                  onChange={(event) => updateColumn(selectedColumn.id, { name: event.target.value })}
                />
              </label>
              <div className="mdp-field">
                <span>Groupes par défaut</span>
                <label className="mdp-check">
                  <input
                    checked={!selectedColumn.groups}
                    type="checkbox"
                    onChange={(event) => updateColumn(selectedColumn.id, { groups: event.target.checked ? null : { ...EVERYONE } })}
                  />
                  Aucun (chaque activité choisit ses groupes)
                </label>
                {selectedColumn.groups ? (
                  <GroupPicker catalogue={catalogue} value={selectedColumn.groups} onChange={(groups) => updateColumn(selectedColumn.id, { groups })} />
                ) : null}
              </div>
              {(() => {
                const inColumn = programme.activities.filter((activity) => activity.column === selectedColumn.id);
                const inheriting = inColumn.filter((activity) => !activity.groups).length;
                const index = programme.columns.findIndex((column) => column.id === selectedColumn.id);
                return (
                  <>
                    <p className="mdp-muted">
                      {inColumn.length} activité(s), dont {inheriting} qui reprennent ces groupes.
                      {!selectedColumn.groups && inheriting ? " Elles ne sont vues par personne tant qu'elles n'ont pas de groupe." : ""}
                    </p>
                    <div className="mdp-panel__actions">
                      <button className="mdp-btn" disabled={index <= 0} type="button" onClick={() => moveColumn(selectedColumn.id, -1)}>
                        ← Déplacer
                      </button>
                      <button className="mdp-btn" disabled={index >= programme.columns.length - 1} type="button" onClick={() => moveColumn(selectedColumn.id, 1)}>
                        Déplacer →
                      </button>
                      <button
                        className="mdp-btn mdp-btn--danger"
                        type="button"
                        onClick={() => {
                          if (inColumn.length) {
                            window.alert(`Déplacez d'abord ses ${inColumn.length} activité(s) dans une autre colonne.`);
                            return;
                          }
                          update((current) => {
                            current.columns = current.columns.filter((column) => column.id !== selectedColumn.id);
                            return current;
                          });
                          setSelection(null);
                        }}
                      >
                        Supprimer
                      </button>
                      <button className="mdp-btn mdp-panel__close" type="button" onClick={() => setSelection(null)}>
                        Fermer
                      </button>
                    </div>
                  </>
                );
              })()}
            </>
          ) : selectedActivity ? (
            <>
              <h3>Activité</h3>
              {selectedActivity.seriesId ? (
                <p className="mdp-note">
                  Fait partie des briefings par groupe.{" "}
                  <button className="mdp-linkbtn" type="button" onClick={() => setSeries({ seriesId: selectedActivity.seriesId })}>
                    Modifier tous les briefings
                  </button>
                </p>
              ) : null}
              <label className="mdp-field">
                <span>Titre</span>
                <input value={selectedActivity.title} onChange={(event) => updateActivity(selectedActivity.id, { title: event.target.value })} />
              </label>
              <div className="mdp-field-row">
                <label className="mdp-field">
                  <span>Jour</span>
                  <select value={dayKey} onChange={(event) => moveSelectedToDay(event.target.value)}>
                    {PLANNING_DAYS.map((planningDay) => {
                      const date = getPlanningDayDate(edition?.date, planningDay.key);
                      return (
                        <option key={planningDay.key} value={planningDay.key}>
                          {planningDay.label}
                          {date ? ` ${formatDayDate(date)}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="mdp-field">
                  <span>Colonne</span>
                  <select value={selectedActivity.column} onChange={(event) => updateActivity(selectedActivity.id, { column: event.target.value })}>
                    {programme.columns.map((column) => (
                      <option key={column.id} value={column.id}>
                        {columnTitle(column, catalogue)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="mdp-check">
                <input checked={selectedActivity.allDay} type="checkbox" onChange={(event) => updateActivity(selectedActivity.id, { allDay: event.target.checked })} />
                Toute la journée (poste, sans horaire précis)
              </label>
              {!selectedActivity.allDay ? (
                <div className="mdp-field-row">
                  <label className="mdp-field">
                    <span>Début</span>
                    <select value={selectedActivity.start} onChange={(event) => updateActivity(selectedActivity.id, { start: event.target.value })}>
                      {timeOptions.map((time) => (
                        <option key={time}>{time}</option>
                      ))}
                    </select>
                  </label>
                  <label className="mdp-field">
                    <span>Fin</span>
                    <select value={selectedActivity.end} onChange={(event) => updateActivity(selectedActivity.id, { end: event.target.value })}>
                      {timeOptions.map((time) => (
                        <option key={time}>{time}</option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
              <div className="mdp-field-row">
                <label className="mdp-field">
                  <span>Catégorie</span>
                  <select value={selectedActivity.category} onChange={(event) => updateActivity(selectedActivity.id, { category: event.target.value })}>
                    {PROGRAMME_CATEGORIES.map((category) => (
                      <option key={category.value} value={category.value}>
                        {category.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mdp-field">
                  <span>Responsable</span>
                  <input
                    list="mdp-owner-list"
                    placeholder="Qui anime / gère"
                    value={selectedActivity.owner}
                    onChange={(event) => updateActivity(selectedActivity.id, { owner: event.target.value })}
                  />
                  <datalist id="mdp-owner-list">
                    {[...new Set(Object.values(leads).flat())].map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </label>
              </div>
              <div className="mdp-field-row">
                <label className="mdp-field">
                  <span>Lieu</span>
                  {/* Une liste déroulante plutôt qu'un datalist : la fenêtre de
                      suggestions du navigateur s'ouvrait loin du champ. */}
                  <select
                    value={!selectedActivity.place ? "" : COQUE_PLACES.includes(selectedActivity.place) ? selectedActivity.place : OTHER_PLACE}
                    onChange={(event) =>
                      updateActivity(selectedActivity.id, { place: event.target.value === OTHER_PLACE ? selectedActivity.place || " " : event.target.value })
                    }
                  >
                    <option value="">—</option>
                    {COQUE_PLACES.map((place) => (
                      <option key={place} value={place}>
                        {place}
                      </option>
                    ))}
                    <option value={OTHER_PLACE}>Autre…</option>
                  </select>
                  {selectedActivity.place && !COQUE_PLACES.includes(selectedActivity.place) ? (
                    <input
                      aria-label="Autre lieu"
                      autoFocus={selectedActivity.place === " "}
                      placeholder="Lieu"
                      value={selectedActivity.place.trim()}
                      onChange={(event) => updateActivity(selectedActivity.id, { place: event.target.value || " " })}
                    />
                  ) : null}
                </label>
                <label className="mdp-field">
                  <span>Effectif</span>
                  <input placeholder="ex. 2 par équipe" value={selectedActivity.people} onChange={(event) => updateActivity(selectedActivity.id, { people: event.target.value })} />
                </label>
              </div>
              {conflicts.length ? (
                <p className="mdp-warn">
                  {conflicts.map((conflict) => (
                    <span key={`${conflict.kind}-${conflict.other.id}`}>
                      ⚠ {conflict.kind === "owner" ? `${selectedActivity.owner} anime aussi` : `${selectedActivity.place} déjà pris par`} « {conflict.other.title} » ({conflict.other.start}–{conflict.other.end})
                    </span>
                  ))}
                </p>
              ) : null}
              <label className="mdp-field">
                <span>Note / consignes</span>
                <textarea rows="2" value={selectedActivity.note} onChange={(event) => updateActivity(selectedActivity.id, { note: event.target.value })} />
              </label>
              <div className="mdp-field">
                <span>Pour qui</span>
                <label className="mdp-check">
                  <input
                    checked={!selectedActivity.groups}
                    name="mdp-groups-mode"
                    type="radio"
                    onChange={() => updateActivity(selectedActivity.id, { groups: null })}
                  />
                  Groupes de la colonne « {selectedColumnForActivity ? columnTitle(selectedColumnForActivity, catalogue) : "—"} »
                </label>
                <label className="mdp-check">
                  <input
                    checked={Boolean(selectedActivity.groups)}
                    name="mdp-groups-mode"
                    type="radio"
                    onChange={() =>
                      updateActivity(selectedActivity.id, { groups: selectedColumnForActivity?.groups ? structuredClone(selectedColumnForActivity.groups) : { ...EVERYONE } })
                    }
                  />
                  Groupes propres à cette activité
                </label>
                {selectedActivity.groups ? (
                  <GroupPicker
                    allowNone={false}
                    catalogue={catalogue}
                    value={selectedActivity.groups}
                    onChange={(groups) => updateActivity(selectedActivity.id, { groups })}
                  />
                ) : (
                  <div className="mdp-gchips">
                    <GroupChips
                      assignment={selectedColumnForActivity?.groups}
                      catalogue={catalogue}
                      empty="la colonne n'a pas de groupe : personne ne voit cette activité"
                      inherited
                    />
                  </div>
                )}
              </div>
              <div className="mdp-panel__actions">
                <button
                  className="mdp-btn"
                  type="button"
                  onClick={() => {
                    const id = newId("act");
                    update((current) => {
                      current.activities.push({ ...structuredClone(selectedActivity), id, seriesId: "" });
                      return current;
                    });
                    setSelection({ type: "activity", id });
                  }}
                >
                  Dupliquer
                </button>
                <button
                  className="mdp-btn mdp-btn--danger"
                  type="button"
                  onClick={() => {
                    if (!window.confirm(`Supprimer « ${selectedActivity.title} » ?`)) return;
                    update((current) => {
                      current.activities = current.activities.filter((activity) => activity.id !== selectedActivity.id);
                      return current;
                    });
                    setSelection(null);
                  }}
                >
                  Supprimer
                </button>
                <button className="mdp-btn mdp-panel__close" type="button" onClick={() => setSelection(null)}>
                  Fermer
                </button>
              </div>
            </>
          ) : viewAs ? (
            <>
              <h3>{groupLabel(viewAs, catalogue)}</h3>
              <p className="mdp-muted">Ce que voit ce groupe dans son planning, ce jour-là. Pointillés : pour tous les bénévoles ou toute l'organisation.</p>
              <div className="mdp-timeline">
                {viewTimeline.length === 0 ? <p className="mdp-muted">Rien ce jour-là.</p> : null}
                {viewTimeline.map((activity) => {
                  const category = getCategory(activity.category);
                  return (
                    <button
                      key={activity.id}
                      className="mdp-timeline__row mdp-timeline__row--button"
                      type="button"
                      onClick={() => setSelection({ type: "activity", id: activity.id })}
                    >
                      <span className="mdp-timeline__time">{activity.allDay ? "Journée" : `${activity.start} – ${activity.end}`}</span>
                      <span
                        className={`mdp-timeline__body${activity.general ? " mdp-timeline__body--general" : ""}`}
                        style={{ background: category.background, borderLeftColor: category.border }}
                      >
                        <strong>{activity.title}</strong>
                        <span>{[activity.place, activity.owner && `Resp. ${activity.owner}`, activity.note].filter(Boolean).join(" · ") || category.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <h3>Planning · {dayTitle}</h3>
              <p className="mdp-muted">
                Les colonnes rangent la grille (lieux, chantiers) ; cliquez un titre de colonne pour lui donner des groupes par défaut. Cliquez une
                activité pour choisir pour qui elle est (« Tous les bénévoles » puis décocher), son responsable et son lieu.
              </p>
              <p className="mdp-muted">
                « + Briefings par groupe » crée un briefing par équipe en une fois. « Voir comme » montre la journée d'une équipe ou d'un poste.
              </p>
              <p className="mdp-muted">
                {programme.activities.length} activités · {programme.columns.length} colonnes · 8:00 à 20:00 par 15 min.
              </p>
              {hasLegacy ? (
                <button className="mdp-btn" type="button" onClick={importLastYear}>
                  Réimporter l'an dernier pour ce jour
                </button>
              ) : null}
            </>
          )}
        </aside>
      </div>

      {series ? (
        <BriefingSeriesDialog
          catalogue={catalogue}
          leads={leads}
          programme={programme}
          seriesId={series.seriesId}
          timeOptions={timeOptions}
          onClose={() => setSeries(null)}
          onSave={saveSeries}
        />
      ) : null}
    </section>
  );
}
