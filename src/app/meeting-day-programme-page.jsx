import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useIsNarrow } from "./use-is-narrow";
import { runTransaction, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useTeamConfiguration } from "./config-hooks";
import { useSiteEditionYear } from "./edition";
import { useMeetingEditions } from "./meeting-history-hooks";
import { categoriesDocRef, programmeDocRef, useAllDayProgrammes, useDayProgramme, usePlanningCategories } from "./meeting-day-programme-hooks";
import { useOrganisationTeams } from "./organisation-hooks";
import { findOrganisationTeam } from "./organisation-teams";
import legacySunday2026 from "./sunday-2026-legacy.json";
import legacyPlanning2026 from "./planning-2026-legacy.json";
import {
  COQUE_PLACES,
  PLANNING_DAYS,
  CATEGORY_PALETTE,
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
  normalizeCategories,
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
import { downloadPlanningWorkbook } from "./planning-export";
import { useFieldTasks } from "./communication/com-data.js";
import { FIELD_ACTIVITY_COLORS, groupForPlanning } from "./communication/com-field-plan.js";

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2;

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

// Personnes proposées comme responsables : bénévoles affectés (chefs d'équipe
// en tête) et membres des équipes de l'organisation, une fois chacune.
function buildPeopleDirectory(teamAssignments = [], orgTeams = []) {
  const byName = new Map();
  const add = (firstName, lastName, detail, lead = false) => {
    const name = [firstName, lastName].map((part) => String(part || "").trim()).filter(Boolean).join(" ");
    if (!name) return;
    const key = name.toLowerCase();
    const entry = byName.get(key) || { name, details: [], lead: false };
    if (detail && !entry.details.includes(detail)) entry.details.push(detail);
    entry.lead = entry.lead || lead;
    byName.set(key, entry);
  };
  teamAssignments.forEach((assignment) => {
    const lead = assignment?.teamRole === "Chef d'équipe";
    add(assignment?.firstName, assignment?.lastName, `${assignment?.assignedRole || ""}${lead ? " · chef d'équipe" : ""}`, lead);
  });
  orgTeams.forEach((team) => (team.members || []).forEach((member) => add(member.firstName, member.lastName, team.name)));
  return [...byName.values()].sort((left, right) => Number(right.lead) - Number(left.lead) || left.name.localeCompare(right.name, "fr"));
}

// Champ « Responsable » : texte libre, avec une recherche par nom dans les
// bénévoles et l'organisation (la liste de suggestions du navigateur ne
// s'ouvrait pas dans l'app). preferred : noms proposés en premier.
function PersonSearch({ value, onChange, people, preferred = [], placeholder = "Rechercher un nom…", disabled = false }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const query = String(value || "").trim().toLowerCase();
  const preferredSet = new Set(preferred.map((name) => name.toLowerCase()));
  const matches = people
    .filter((person) => !query || person.name.toLowerCase().includes(query) || person.details.some((detail) => detail.toLowerCase().includes(query)))
    .sort((left, right) => Number(preferredSet.has(right.name.toLowerCase())) - Number(preferredSet.has(left.name.toLowerCase())))
    .slice(0, 8);
  const exact = people.some((person) => person.name.toLowerCase() === query);
  return (
    <div ref={wrapper} className="mdp-person">
      <input
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (event.key === "Enter" && matches[0] && !exact) {
            event.preventDefault();
            onChange(matches[0].name);
            setOpen(false);
          }
        }}
      />
      {open && !disabled && matches.length && !exact ? (
        <div className="mdp-person__menu">
          {matches.map((person) => (
            <button
              key={person.name}
              type="button"
              onClick={() => {
                onChange(person.name);
                setOpen(false);
              }}
            >
              <strong>{person.name}</strong>
              {preferredSet.has(person.name.toLowerCase()) ? <em> · proposé</em> : null}
              <small>{person.details.join(" · ")}</small>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// Choix de la catégorie : des pastilles de couleur (on voit tout de suite
// que la catégorie, c'est la couleur de l'activité).
function CategoryChooser({ categories, value, onChange, onEdit }) {
  return (
    <div className="mdp-catpick">
      {categories.map((category) => (
        <button
          key={category.value}
          aria-pressed={category.value === value}
          className={`mdp-catpick__item${category.value === value ? " is-on" : ""}`}
          style={{ background: category.value === value ? category.background : undefined, borderColor: category.value === value ? category.border : undefined }}
          type="button"
          onClick={() => onChange(category.value)}
        >
          <i style={{ background: category.border }} />
          {category.label}
        </button>
      ))}
      <button className="mdp-linkbtn" type="button" onClick={onEdit}>
        modifier les couleurs…
      </button>
    </div>
  );
}

// Éditeur des catégories de l'édition : nom, couleur (palette), ajout,
// suppression. Enregistré dans meetingDayProgrammes/{année}-categories.
function CategoryEditor({ categories, usage, onSave, onClose }) {
  const [paletteFor, setPaletteFor] = useState("");
  const update = (next) => onSave(next.map(({ value, label, border }) => ({ value, label, color: border })));
  return (
    <>
      <h3>Catégories · couleurs</h3>
      <p className="mdp-muted">
        La catégorie donne sa couleur à l'activité dans la grille et sert de filtre au-dessus. Les changements valent pour tous les jours de l'édition.
      </p>
      <div className="mdp-cateditor">
        {categories.map((category, index) => (
          <div key={category.value}>
            <div className="mdp-cateditor__row">
              <button
                aria-label={`Couleur de ${category.label}`}
                className="mdp-cateditor__swatch"
                style={{ background: category.border }}
                type="button"
                onClick={() => setPaletteFor(paletteFor === category.value ? "" : category.value)}
              />
              <input
                value={category.label}
                onChange={(event) => update(categories.map((item, i) => (i === index ? { ...item, label: event.target.value || " " } : item)))}
              />
              <span className="mdp-muted">{usage[category.value] || 0}</span>
              {category.value === "other" ? (
                <span className="mdp-cateditor__lock" title="Toujours là : les activités d'une catégorie supprimée y passent">—</span>
              ) : (
                <button
                  aria-label={`Supprimer ${category.label}`}
                  className="mdp-btn mdp-btn--danger"
                  type="button"
                  onClick={() => {
                    const used = usage[category.value] || 0;
                    if (used && !window.confirm(`${used} activité(s) utilisent « ${category.label} » : elles passeront en « Autre ». Supprimer ?`)) return;
                    update(categories.filter((_, i) => i !== index));
                  }}
                >
                  ×
                </button>
              )}
            </div>
            {paletteFor === category.value ? (
              <div className="mdp-cateditor__palette">
                {CATEGORY_PALETTE.map((color) => (
                  <button
                    key={color}
                    aria-label={`Choisir ${color}`}
                    className={color === category.border ? "is-on" : ""}
                    style={{ background: color }}
                    type="button"
                    onClick={() => {
                      update(categories.map((item, i) => (i === index ? { ...item, border: color } : item)));
                      setPaletteFor("");
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="mdp-panel__actions">
        <button
          className="mdp-btn"
          type="button"
          onClick={() => {
            const value = newId("cat");
            update([...categories.filter((item) => item.value !== "other"), { value, label: "Nouvelle catégorie", border: CATEGORY_PALETTE[categories.length % CATEGORY_PALETTE.length] }, ...categories.filter((item) => item.value === "other")]);
            setPaletteFor(value);
          }}
        >
          + Ajouter une catégorie
        </button>
        <button className="mdp-btn mdp-panel__close" type="button" onClick={onClose}>
          Fermer
        </button>
      </div>
    </>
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
function BriefingSeriesDialog({ catalogue, programme, seriesId, leads, people, timeOptions, onSave, onClose }) {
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
                        <PersonSearch
                          disabled={!row.on}
                          people={people}
                          placeholder="Qui anime"
                          preferred={leads[row.groupId] || []}
                          value={row.owner}
                          onChange={(owner) => setRow(index, { owner })}
                        />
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

// Bloc de la colonne Communication : une ou plusieurs tâches com du même créneau.
function ComBlock({ block, lane, laneCount, onSelect }) {
  const top = ((Math.max(toMinutes(block.start), PROGRAMME_START) - PROGRAMME_START) / PROGRAMME_STEP) * ROW_PX;
  const end = Math.min(toMinutes(block.end), PROGRAMME_END);
  const height = Math.max(((end - Math.max(toMinutes(block.start), PROGRAMME_START)) / PROGRAMME_STEP) * ROW_PX - 1, ROW_PX - 1);
  const width = 100 / laneCount;
  const color = FIELD_ACTIVITY_COLORS[block.activity] || "#0b7fb3";
  const details = block.tasks.map((task) => `• ${task.start}${task.end ? `–${task.end}` : ""} ${task.title}${task.people.length ? ` (${task.people.join(", ")})` : ""}`).join("\n");
  return (
    <button
      className="mdp-block mdp-block--com"
      style={{ top, height, left: `calc(${lane * width}% + 2px)`, width: `calc(${width}% - 4px)`, borderLeftColor: color }}
      title={`${block.start}–${block.end} · Communication\n${details}\n\nCliquer pour ouvrir dans le plan des 3 jours`}
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      <small>{block.start}</small> {block.title}
      {block.people && height > 34 ? <small className="mdp-block__place">{block.people}</small> : null}
    </button>
  );
}

function ActivityBlock({ activity, categories, lane, laneCount, selected, dimmed, onSelect }) {
  const category = getCategory(activity.category, categories);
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
  // Pendant la semaine du meeting, on arrive sur le jour même ; sinon le dimanche.
  const [pickedDayKey, setDayKey] = useState(null);
  const todayKey = PLANNING_DAYS.find((day) => getPlanningDayDate(edition?.date, day.key)?.toDateString() === new Date().toDateString())?.key;
  const dayKey = pickedDayKey || todayKey || "sunday";
  // Téléphone : le jour choisi reste visible dans la bande des jours.
  useEffect(() => {
    document.querySelector(".mdp-days .mdp-day--on")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [dayKey, year]);
  // Plein écran (01/12/2026) : le planning couvre toute la fenêtre, menu masqué.
  const [fullscreen, setFullscreen] = useState(false);
  const planningRef = useRef(null);
  const [zoom, setZoomState] = useState(() => {
    try {
      const saved = Number(window.localStorage.getItem("mdp-zoom"));
      return saved >= ZOOM_MIN && saved <= ZOOM_MAX ? saved : 1;
    } catch {
      return 1;
    }
  });
  function setZoom(value) {
    const next = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value)) * 10) / 10;
    setZoomState(next);
    try {
      window.localStorage.setItem("mdp-zoom", String(next));
    } catch {
      // stockage indisponible : le zoom vaut pour cette visite seulement
    }
  }

  useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !document.fullscreenElement) setFullscreen(false);
    };
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onChange);
    document.body.classList.add("mdp-body--full");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onChange);
      document.body.classList.remove("mdp-body--full");
    };
  }, [fullscreen]);

  function toggleFullscreen() {
    if (fullscreen) {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      setFullscreen(false);
      return;
    }
    setFullscreen(true);
    // Vrai plein écran quand le navigateur le permet ; sinon le planning couvre la fenêtre.
    planningRef.current?.requestFullscreen?.().catch(() => {});
  }

  if (yearLoading) return <p className="mdp-status">Chargement du planning…</p>;
  if (!year) return <p className="mdp-status">Choisissez d'abord l'édition affichée dans Site web › Édition.</p>;

  const exportDays = PLANNING_DAYS.filter((day) => allDays[day.key]?.exists && allDays[day.key].programme).map((day) => {
    const date = getPlanningDayDate(edition?.date, day.key);
    return {
      key: day.key,
      title: `${day.key === "sunday" ? "Dimanche" : day.label}${date ? ` ${formatDayDate(date)}` : ""}`,
      programme: allDays[day.key].programme,
      trackEntries: day.key === "sunday" ? getTrackEntries(edition?.timetable) : [],
    };
  });

  return (
    <section ref={planningRef} className={`mdp-planning${fullscreen ? " mdp-planning--full" : ""}`} style={{ "--mdp-zoom": zoom }}>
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
        exportDays={exportDays}
        fullscreen={fullscreen}
        orgTeams={orgTeams}
        zoom={zoom}
        onToggleFullscreen={toggleFullscreen}
        onZoom={setZoom}
        teamAssignments={teamAssignments || []}
        teams={teams}
        year={year}
      />
    </section>
  );
}

function PlanningDayEditor({ year, dayKey, edition, teams, orgTeams, teamAssignments, exportDays, fullscreen, onToggleFullscreen, zoom, onZoom }) {
  const day = getPlanningDay(dayKey);
  const isMeetingDay = dayKey === "sunday";
  const { programme: remoteProgramme, exists, loading, error } = useDayProgramme(year, dayKey);

  const [draft, setDraft] = useState(null);
  const [selection, setSelection] = useState(null); // { type: "activity" | "column", id }
  const [hiddenCategories, setHiddenCategories] = useState(() => new Set());
  // Colonne Communication (plan des 3 jours de l'équipe com, vendredi →
  // dimanche) : lecture seule, masquable, choix gardé dans le navigateur.
  const navigate = useNavigate();
  const [showCom, setShowComState] = useState(() => {
    try {
      return window.localStorage.getItem("mdp-show-com") !== "0";
    } catch {
      return true;
    }
  });
  function setShowCom(value) {
    setShowComState(value);
    try {
      window.localStorage.setItem("mdp-show-com", value ? "1" : "0");
    } catch {
      /* stockage indisponible */
    }
  }
  const isComDay = ["friday", "saturday", "sunday"].includes(dayKey);
  // Téléphone : liste par défaut (sans toucher au mode enregistré du jour),
  // outils d'édition repliés derrière « Outils ».
  const narrow = useIsNarrow();
  const [phoneMode, setPhoneMode] = useState("list");
  const [toolsOpen, setToolsOpen] = useState(false);
  const { tasks: fieldTasks } = useFieldTasks({ year, enabled: isComDay });
  const comBlocks = useMemo(() => (isComDay ? groupForPlanning(fieldTasks, dayKey) : []), [fieldTasks, dayKey, isComDay]);
  const hasCom = comBlocks.length > 0;
  const comVisible = hasCom && showCom;
  function openComBlock(block) {
    navigate(block.tasks.length === 1 ? `/app/calendrier/plan-3-jours?task=${block.tasks[0].id}` : `/app/calendrier/plan-3-jours?day=${dayKey}`);
  }
  const [viewAs, setViewAs] = useState("");
  const [series, setSeries] = useState(null); // { seriesId } (null = fermé)
  const [saveState, setSaveState] = useState("");
  const [exporting, setExporting] = useState(false);
  const saveTimer = useRef(null);
  const saveVersion = useRef(0);

  // Le brouillon local sert à l'édition ; il suit Firestore tant qu'on ne tape pas.
  const programme = draft || remoteProgramme;
  const catalogue = useMemo(() => buildGroupCatalogue(teams, orgTeams), [teams, orgTeams]);
  const leads = useMemo(() => teamLeadsByGroup(teams, teamAssignments), [teams, teamAssignments]);
  const people = useMemo(() => buildPeopleDirectory(teamAssignments, orgTeams), [teamAssignments, orgTeams]);
  // Catégories de l'édition (couleurs) ; brouillon local pendant la saisie.
  const remoteCategories = usePlanningCategories(year);
  const [categoriesDraft, setCategoriesDraft] = useState(null);
  const categories = categoriesDraft || remoteCategories;
  const categoriesTimer = useRef(null);
  function saveCategories(list) {
    const next = normalizeCategories(list);
    setCategoriesDraft(next);
    window.clearTimeout(categoriesTimer.current);
    categoriesTimer.current = window.setTimeout(async () => {
      try {
        await setDoc(categoriesDocRef(year), {
          categories: next.map(({ value, label, border }) => ({ value, label: label.trim() || "Sans nom", color: border })),
          updatedAt: serverTimestamp(),
        });
        setCategoriesDraft(null);
        setSaveState("Catégories enregistrées");
      } catch (saveError) {
        console.error("Impossible d'enregistrer les catégories.", saveError);
        setSaveState("L'enregistrement des catégories a échoué.");
      }
    }, SAVE_DELAY_MS);
  }
  const trackEntries = useMemo(() => (isMeetingDay ? getTrackEntries(edition?.timetable) : []), [edition, isMeetingDay]);
  const timeOptions = useMemo(() => getProgrammeTimeOptions(), []);
  const rows = (PROGRAMME_END - PROGRAMME_START) / PROGRAMME_STEP;
  const selectedActivity = selection?.type === "activity" ? programme?.activities.find((activity) => activity.id === selection.id) || null : null;
  const selectedColumn = selection?.type === "column" ? programme?.columns.find((column) => column.id === selection.id) || null : null;
  const dayDate = getPlanningDayDate(edition?.date, dayKey);
  const dayTitle = `${isMeetingDay ? "Dimanche" : day.label}${dayDate ? ` ${formatDayDate(dayDate)}` : ""}`;

  useEffect(() => () => {
    window.clearTimeout(saveTimer.current);
    window.clearTimeout(categoriesTimer.current);
  }, []);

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

  // Export de toute la semaine (avec « Voir comme » : ce que voit ce groupe).
  // Le jour affiché prend le brouillon en cours, pas encore enregistré.
  async function exportExcel() {
    setExporting(true);
    try {
      const days = exportDays.map((item) => (item.key === dayKey && programme ? { ...item, programme } : item));
      await downloadPlanningWorkbook({ days, categories, catalogue, viewAs, viewLabel: viewAs ? groupLabel(viewAs, catalogue) : "", year });
    } catch (exportError) {
      console.error("Impossible d'exporter le planning.", exportError);
      setSaveState("L'export Excel a échoué. Réessayez dans un instant.");
    } finally {
      setExporting(false);
    }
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
  const visibleActivities = programme.activities.filter((activity) => !hiddenCategories.has(getCategory(activity.category, categories).value));
  const allDayActivities = visibleActivities.filter((activity) => activity.allDay);
  const listActivities = sortActivitiesForList(visibleActivities);
  const columnById = new Map(programme.columns.map((column) => [column.id, column]));
  const isGrid = narrow ? phoneMode === "grid" : programme.mode === "grid";
  // Liste : activités et blocs Communication mêlés, par heure.
  const listRows = [
    ...listActivities.map((activity, order) => ({ kind: "activity", item: activity, allDay: activity.allDay, start: activity.start, order })),
    ...(comVisible ? comBlocks.map((block, order) => ({ kind: "com", item: block, allDay: block.allDay, start: block.start, order: 1000 + order })) : []),
  ].sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || String(a.start).localeCompare(String(b.start)) || a.order - b.order);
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

  const comLayout = (() => {
    const timed = comBlocks.filter((block) => !block.allDay);
    const { laneById, laneCount } = layoutLanes(timed);
    return { blocks: timed, laneById, laneCount, width: laneCount <= 1 ? 150 : Math.min(laneCount, 4) * 100 };
  })();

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
      <div className={`mdp-bar${toolsOpen ? " mdp-bar--tools" : ""}`}>
        <div className="mdp-seg" aria-label="Affichage du jour">
          <button className={isGrid ? "is-on" : ""} type="button" onClick={() => (narrow ? setPhoneMode("grid") : !isGrid && update((current) => ({ ...current, mode: "grid" })))}>
            Grille
          </button>
          <button className={!isGrid ? "is-on" : ""} type="button" onClick={() => (narrow ? setPhoneMode("list") : isGrid && update((current) => ({ ...current, mode: "list" })))}>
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
        <button className="mdp-btn mdp-bar__toggle" aria-expanded={toolsOpen} type="button" onClick={() => setToolsOpen(!toolsOpen)}>
          {toolsOpen ? "Masquer les outils" : "Outils ▾"}
        </button>
        <div className="mdp-cats mdp-tool" aria-label="Couleurs des activités (cliquer pour masquer ou afficher)">
          <span className="mdp-cats__label">Couleurs</span>
          {categories.map((category) => (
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
          <button className="mdp-linkbtn" type="button" onClick={() => setSelection({ type: "categories" })}>
            ✎ modifier
          </button>
          {hasCom ? (
            <button
              className={`mdp-cat mdp-cat--com${showCom ? "" : " mdp-cat--off"}`}
              title={showCom ? "Masquer la colonne Communication" : "Afficher la colonne Communication (plan des 3 jours de l'équipe com)"}
              type="button"
              onClick={() => setShowCom(!showCom)}
            >
              <i style={{ background: "#0b7fb3" }} />
              Communication ({comBlocks.reduce((sum, block) => sum + block.tasks.length, 0)})
            </button>
          ) : null}
        </div>
        <span className="mdp-bar__save">{saveState}</span>
        <button className="mdp-btn mdp-tool" type="button" onClick={addColumn}>
          + Colonne
        </button>
        <button className="mdp-btn mdp-tool" type="button" onClick={() => setSeries({ seriesId: "" })}>
          + Briefings par groupe
        </button>
        <div className="mdp-zoom mdp-tool" aria-label="Zoom du planning">
          <button disabled={zoom <= ZOOM_MIN} title="Dézoomer" type="button" onClick={() => onZoom(zoom - 0.1)}>
            −
          </button>
          <button title="Taille normale" type="button" onClick={() => onZoom(1)}>
            {Math.round(zoom * 100)} %
          </button>
          <button disabled={zoom >= ZOOM_MAX} title="Zoomer" type="button" onClick={() => onZoom(zoom + 0.1)}>
            +
          </button>
        </div>
        <button className="mdp-btn mdp-tool" title={fullscreen ? "Revenir à la page (Échap)" : "Afficher le planning sur tout l'écran"} type="button" onClick={onToggleFullscreen}>
          {fullscreen ? "✕ Quitter le plein écran" : "⤢ Plein écran"}
        </button>
        <button
          className="mdp-btn mdp-tool"
          disabled={exporting || !exportDays.length}
          title={viewAs ? "Toute la semaine, seulement ce que voit ce groupe" : "Toute la semaine : une liste + une grille par jour"}
          type="button"
          onClick={exportExcel}
        >
          {exporting ? "Export…" : "Exporter (Excel)"}
        </button>
        <button className="mdp-btn mdp-tool" type="button" onClick={() => window.print()}>
          Imprimer
        </button>
        <button className="mdp-btn mdp-btn--primary" type="button" onClick={() => addActivity(null)}>
          + Activité
        </button>
      </div>

      {/* Rien de sélectionné : pas de panneau (aide + « Réimporter l'an dernier »),
          la grille prend toute la largeur (Margot, 09/12/2026). */}
      <div className={`mdp-board${selection ? "" : " mdp-board--wide"}`}>
        {isGrid ? (
          <div className="mdp-gridwrap">
            <div
              className="mdp-grid"
              style={{ gridTemplateColumns: `46px ${isMeetingDay ? "160px " : ""}${columnLayouts.map((layout) => `${layout.width}px`).join(" ")}${comVisible ? ` ${comLayout.width}px` : ""}` }}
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
              {comVisible ? (
                <div className="mdp-hcell mdp-hcell--com" title="Plan des 3 jours de l'équipe com (Communication › Calendrier). Lecture seule ici.">
                  Communication<small>plan des 3 jours · lecture seule</small>
                </div>
              ) : null}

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
                            style={{ borderLeftColor: getCategory(activity.category, categories).border }}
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
                  {comVisible ? <div className="mdp-allday" /> : null}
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
                        categories={categories}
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
              {comVisible ? (
                <div className="mdp-col mdp-col--com">
                  {Array.from({ length: rows }, (_, index) => {
                    const minute = PROGRAMME_START + index * PROGRAMME_STEP;
                    return <div key={minute} className={`mdp-slot${(minute + PROGRAMME_STEP) % 60 === 0 ? " mdp-slot--hour" : ""}`} />;
                  })}
                  {comLayout.blocks.map((block) => (
                    <ComBlock
                      key={block.id}
                      block={block}
                      lane={comLayout.laneById.get(block.id)}
                      laneCount={comLayout.laneCount}
                      onSelect={() => openComBlock(block)}
                    />
                  ))}
                </div>
              ) : null}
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
                {listRows.map(({ kind, item }) => {
                  if (kind === "com") {
                    const block = item;
                    return (
                      <tr key={block.id} className="mdp-row--com" onClick={() => openComBlock(block)}>
                        <td className="mdp-list__time">{block.allDay ? "Journée" : `${block.start}–${block.end}`}</td>
                        <td className="mdp-list__title">
                          <i style={{ background: FIELD_ACTIVITY_COLORS[block.activity] || "#0b7fb3" }} />
                          {block.title}
                        </td>
                        <td>{block.people || "—"}</td>
                        <td className="mdp-list__none">—</td>
                        <td className={`mdp-list__place${block.tasks.some((task) => task.place) ? "" : " mdp-list__none"}`}>
                          {[...new Set(block.tasks.map((task) => task.place).filter(Boolean))].join(", ") || "—"}
                        </td>
                        <td className="mdp-muted mdp-list__col">Communication</td>
                      </tr>
                    );
                  }
                  const activity = item;
                  return (
                    <tr
                      key={activity.id}
                      className={`${activity.id === selectedActivity?.id ? "orgt-row--active" : ""}${isVisibleForView(activity) ? "" : " mdp-row--dim"}`}
                      onClick={() => setSelection({ type: "activity", id: activity.id })}
                    >
                      <td className="mdp-list__time">{activity.allDay ? "Journée" : `${activity.start}–${activity.end}`}</td>
                      <td className="mdp-list__title">
                        <i style={{ background: getCategory(activity.category, categories).border }} />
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
                      <td className={`mdp-list__owner${activity.owner ? "" : " mdp-list__none"}`}>{activity.owner || "—"}</td>
                      <td className={`mdp-list__place${activity.place ? "" : " mdp-list__none"}`}>{activity.place || "—"}</td>
                      <td className="mdp-muted mdp-list__col">{columnById.get(activity.column) ? columnTitle(columnById.get(activity.column), catalogue) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <aside className="mdp-panel" hidden={!selection}>
          {selection?.type === "categories" ? (
            <CategoryEditor
              categories={categories}
              usage={programme.activities.reduce((counts, activity) => {
                const value = getCategory(activity.category, categories).value;
                return { ...counts, [value]: (counts[value] || 0) + 1 };
              }, {})}
              onClose={() => setSelection(null)}
              onSave={saveCategories}
            />
          ) : selectedColumn ? (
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
              <div className="mdp-field">
                <span>Couleur (catégorie)</span>
                <CategoryChooser
                  categories={categories}
                  value={getCategory(selectedActivity.category, categories).value}
                  onChange={(category) => updateActivity(selectedActivity.id, { category })}
                  onEdit={() => setSelection({ type: "categories" })}
                />
              </div>
              <div className="mdp-field">
                <span>Responsable</span>
                <PersonSearch
                  people={people}
                  placeholder="Rechercher un nom, ou écrire librement"
                  value={selectedActivity.owner}
                  onChange={(owner) => updateActivity(selectedActivity.id, { owner })}
                />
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
                  const category = getCategory(activity.category, categories);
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
          people={people}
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
