// Planning (Équipes & affectations › Planning) : règles pures, sans Firebase,
// testées dans tests/meeting-day-programme.test.js.
//
// Décisions de Margot :
//  - 09/11/2026 : un onglet par jour de la CLIM Week (lundi → lundi), en
//    grille de 8:00 à 20:00 par 15 min ou en liste ; le dimanche a une colonne
//    « Programme piste » en lecture (timetable de l'édition) ;
//  - 24/11/2026 (maquette design/planning/maquette-planning-groupes.html) :
//    une COLONNE N'EST PLUS UNE ÉQUIPE. C'est un rangement de la grille (lieu,
//    chantier). On assigne des groupes (équipes bénévoles, postes, équipes de
//    l'organisation, voir planning-groups.js) à une colonne — groupes par
//    défaut de ses activités — ou à une activité. Une activité a un
//    responsable ; les briefings par groupe sont créés en série.
//
// Document Firestore (version 2) : meetingDayProgrammes/{année}-{jour}
//   { version: 2, mode, columns: [{ id, name, groups }],
//     activities: [{ id, title, start, end, category, place, owner, note,
//                    people, allDay, column, groups, seriesId }] }
// Les jours enregistrés avant (colonnes = équipes : general, team:…, sub:…,
// org:…, extra:…) sont convertis à la lecture (migrateLegacyProgramme) et
// réenregistrés au format 2 à la première modification.

import { editionDateYmd } from "./meeting-edition-utils.js";
import { EVERYONE, assignmentIncludesAny, normalizeAssignment, orgGroupId, volunteerGroupId } from "./planning-groups.js";

const PROGRAMME_START = 8 * 60;
const PROGRAMME_END = 20 * 60;
const PROGRAMME_STEP = 15;
const PROGRAMME_VERSION = 2;
// Clé de l'ancienne colonne « Général » (planning d'avant le 24/11/2026).
const GENERAL_COLUMN_KEY = "general";

// Jours du planning, par rapport au dimanche du meeting (jour 0).
// Le dimanche garde l'identifiant de document d'origine ({année}-sunday).
const PLANNING_DAYS = [
  { key: "mon-before", offset: -6, label: "Lundi", short: "Lun.", defaultMode: "list" },
  { key: "tue-before", offset: -5, label: "Mardi", short: "Mar.", defaultMode: "list" },
  { key: "wed-before", offset: -4, label: "Mercredi", short: "Mer.", defaultMode: "list" },
  { key: "thu-before", offset: -3, label: "Jeudi", short: "Jeu.", defaultMode: "list" },
  { key: "friday", offset: -2, label: "Vendredi", short: "Ven.", defaultMode: "grid" },
  { key: "saturday", offset: -1, label: "Samedi", short: "Sam.", defaultMode: "grid" },
  { key: "sunday", offset: 0, label: "Dimanche · meeting", short: "Dim.", defaultMode: "grid" },
  { key: "mon-after", offset: 1, label: "Lundi (après)", short: "Lun.", defaultMode: "list" },
];

function getPlanningDay(key) {
  return PLANNING_DAYS.find((day) => day.key === key) || PLANNING_DAYS.find((day) => day.key === "sunday");
}

// Date du jour à partir de la date du meeting (« 2027-01-17 » ou Timestamp
// Firestore, tel qu'enregistré par Site web › Édition), ou null.
function getPlanningDayDate(meetingDate, dayKey) {
  const match = editionDateYmd(meetingDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setDate(date.getDate() + getPlanningDay(dayKey).offset);
  return date;
}

// Catégories = couleurs des activités (et filtre de la grille). Margot
// (25/11/2026) : modifiables (nom, couleur, ajout, suppression), une liste
// par édition dans meetingDayProgrammes/{année}-categories ; ces 7 sont la
// liste de départ. « other » existe toujours (repli d'une catégorie supprimée).
const PROGRAMME_CATEGORIES = [
  { value: "briefing", label: "Briefing", background: "#e3edfb", border: "#3c6fd1" },
  { value: "accred", label: "Accréditation & t-shirts", background: "#efe6fb", border: "#8a56d6" },
  { value: "setup", label: "Installation / mise en place", background: "#fff2d9", border: "#d99a1e" },
  { value: "race", label: "Course / entraînement", background: "#e2f4e8", border: "#2e9a5a" },
  { value: "tech", label: "Technique / tests", background: "#fde7e9", border: "#c8314a" },
  { value: "meal", label: "Repas", background: "#eaf6f6", border: "#2f9a9a" },
  { value: "other", label: "Autre", background: "#eef1f5", border: "#8391a3" },
];

// Couleurs proposées dans l'éditeur de catégories (pas de sélecteur de
// couleur du système : il ne s'ouvre pas toujours dans le navigateur de l'app).
const CATEGORY_PALETTE = [
  "#3c6fd1", "#1a4aa1", "#8a56d6", "#c2448f", "#c8314a", "#e30613",
  "#d99a1e", "#b8860b", "#2e9a5a", "#2f9a9a", "#0ea5e9", "#5b6b7c", "#8391a3", "#13213a",
];

// Fond clair d'une activité : la couleur mélangée à 85 % de blanc.
function lightBackground(hex) {
  const match = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
  if (!match) return "#eef1f5";
  const value = parseInt(match[1], 16);
  const mix = (channel) => Math.round(channel + (255 - channel) * 0.85);
  const r = mix((value >> 16) & 255);
  const g = mix((value >> 8) & 255);
  const b = mix(value & 255);
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function normalizeCategories(raw) {
  const list = Array.isArray(raw?.categories) ? raw.categories : Array.isArray(raw) ? raw : null;
  if (!list) return PROGRAMME_CATEGORIES;
  const seen = new Set();
  const categories = list
    .filter((category) => category?.value && String(category.label || "").trim() && !seen.has(String(category.value)) && seen.add(String(category.value)))
    .map((category) => {
      const border = /^#[0-9a-f]{6}$/i.test(String(category.color || category.border || "")) ? String(category.color || category.border) : "#8391a3";
      return { value: String(category.value), label: String(category.label).trim(), border, background: lightBackground(border) };
    });
  if (!categories.some((category) => category.value === "other")) categories.push(PROGRAMME_CATEGORIES.at(-1));
  return categories;
}

// Lieux de la Coque (plans du lieu) ; le champ accepte aussi du texte libre.
const COQUE_PLACES = [
  "Hall d'entrée",
  "Billetterie",
  "Entrée · info",
  "Arcades",
  "Buvette",
  "Bar & food (mur du gymnase)",
  "Discovery corner",
  "Amphithéâtre",
  "Échauffement",
  "Call room",
  "Piste (R-1)",
  "Mixed zone",
  "Salon VIP / Judges room",
  "Galerie (R+1)",
  "Zone bénévoles (galerie)",
  "Salle de presse",
  "Parking",
];

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function toMinutes(time) {
  const match = String(time || "").match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function toTimeLabel(minutes) {
  const value = Math.max(0, Math.round(minutes));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function getProgrammeTimeOptions() {
  const options = [];
  for (let minute = PROGRAMME_START; minute <= PROGRAMME_END; minute += PROGRAMME_STEP) options.push(toTimeLabel(minute));
  return options;
}

// categories : la liste de l'édition (normalizeCategories) ; une catégorie
// inconnue ou supprimée s'affiche comme « Autre ».
function getCategory(value, categories = PROGRAMME_CATEGORIES) {
  return (
    categories.find((category) => category.value === value) ||
    categories.find((category) => category.value === "other") ||
    PROGRAMME_CATEGORIES.at(-1)
  );
}

function cleanCategoryValue(value) {
  return String(value || "").trim() || "other";
}

function cleanNames(values) {
  const seen = new Set();
  return (Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter((value) => {
      const key = normalizeText(value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// ─── Ancien format (colonnes = équipes) ─────────────────────────────────────
// Encore produit par l'import de l'an dernier, puis converti.

function normalizeLegacyProgramme(data = {}, dayKey = "sunday") {
  const subRoleColumns = {};
  Object.entries(data?.subRoleColumns && typeof data.subRoleColumns === "object" ? data.subRoleColumns : {}).forEach(
    ([teamId, names]) => {
      subRoleColumns[teamId] = cleanNames(names);
    },
  );
  return {
    mode: data?.mode === "list" || data?.mode === "grid" ? data.mode : getPlanningDay(dayKey).defaultMode,
    splitTeamIds: cleanNames(data?.splitTeamIds),
    hiddenTeamIds: cleanNames(data?.hiddenTeamIds),
    visibleOrgTeamIds: cleanNames(data?.visibleOrgTeamIds),
    subRoleColumns,
    extraColumns: (Array.isArray(data?.extraColumns) ? data.extraColumns : [])
      .filter((column) => column?.id && String(column.name || "").trim())
      .map((column) => ({ id: String(column.id), name: String(column.name).trim() })),
    activities: (Array.isArray(data?.activities) ? data.activities : [])
      .filter((activity) => activity?.id && toMinutes(activity.start) !== null && toMinutes(activity.end) !== null)
      .map((activity) => ({
        id: String(activity.id),
        title: String(activity.title || ""),
        start: toTimeLabel(toMinutes(activity.start)),
        end: toTimeLabel(toMinutes(activity.end)),
        category: cleanCategoryValue(activity.category),
        place: String(activity.place || ""),
        owner: String(activity.owner || ""),
        note: String(activity.note || ""),
        people: String(activity.people || ""),
        allDay: Boolean(activity.allDay),
        columns: cleanNames(activity.columns),
      })),
  };
}

function orgColumnKey(orgTeamId) {
  return `org:${orgTeamId}`;
}

function teamColumnKey(teamId) {
  return `team:${teamId}`;
}

function subRoleColumnKey(teamId, subRole) {
  return `sub:${teamId}:${subRole}`;
}

// Groupes d'une ancienne colonne d'après sa clé (sans avoir besoin des équipes).
function legacyKeyGroups(key) {
  if (key === GENERAL_COLUMN_KEY) return { ...EVERYONE };
  const [kind, id, ...rest] = String(key).split(":");
  if (kind === "team" && id) return { all: [], ids: [volunteerGroupId(id)], except: [] };
  if (kind === "sub" && id && rest.length) return { all: [], ids: [volunteerGroupId(id, rest.join(":"))], except: [] };
  if (kind === "org" && id) return { all: [], ids: [orgGroupId(id)], except: [] };
  return null;
}

function legacyColumnId(key) {
  return `col-${String(key).replace(/[^a-zA-Z0-9]+/g, "-")}`;
}

function mergeAssignments(list) {
  const items = list.map(normalizeAssignment).filter(Boolean);
  if (!items.length) return null;
  const all = [...new Set(items.flatMap((item) => item.all))];
  return normalizeAssignment({
    all,
    ids: [...new Set(items.flatMap((item) => item.ids))],
    // Une équipe exclue d'une famille ne l'est plus si une autre colonne la visait.
    except: [...new Set(items.flatMap((item) => item.except))].filter((id) => !items.some((item) => item.ids.includes(id))),
  });
}

// Ancien jour → format 2. Une colonne par ancienne colonne utilisée ou
// affichée, du même nom (« » pour une équipe : son nom vient du catalogue à
// l'affichage), avec les groupes qu'elle représentait. Une activité posée
// sur plusieurs colonnes va dans la première et reçoit les groupes de toutes.
function migrateLegacyProgramme(data = {}, dayKey = "sunday") {
  const legacy = normalizeLegacyProgramme(data, dayKey);
  const keys = [];
  const addKey = (key) => {
    if (key && !keys.includes(key)) keys.push(key);
  };
  legacy.activities.forEach((activity) => activity.columns.forEach(addKey));
  legacy.visibleOrgTeamIds.forEach((id) => addKey(orgColumnKey(id)));
  legacy.extraColumns.forEach((column) => addKey(`extra:${column.id}`));
  const rank = (key) => (key === GENERAL_COLUMN_KEY ? 0 : key.startsWith("team:") || key.startsWith("sub:") ? 1 : key.startsWith("org:") ? 2 : 3);
  keys.sort((left, right) => rank(left) - rank(right));
  const extraName = new Map(legacy.extraColumns.map((column) => [`extra:${column.id}`, column.name]));
  const columns = keys.map((key) => ({
    id: legacyColumnId(key),
    name: key === GENERAL_COLUMN_KEY ? "Général" : extraName.get(key) || "",
    groups: legacyKeyGroups(key),
  }));
  const activities = legacy.activities.map((activity) => {
    const own = activity.columns.filter((key) => keys.includes(key));
    return {
      id: activity.id,
      title: activity.title,
      start: activity.start,
      end: activity.end,
      category: activity.category,
      place: activity.place,
      owner: activity.owner,
      note: activity.note,
      people: activity.people,
      allDay: activity.allDay,
      column: own.length ? legacyColumnId(own[0]) : "",
      groups: own.length > 1 ? mergeAssignments(own.map(legacyKeyGroups)) : null,
      seriesId: "",
    };
  });
  return finalizeProgramme({ mode: legacy.mode, columns, activities }, dayKey);
}

// ─── Format 2 ───────────────────────────────────────────────────────────────

function finalizeProgramme(data, dayKey) {
  const seen = new Set();
  const columns = (Array.isArray(data?.columns) ? data.columns : [])
    .filter((column) => column?.id && !seen.has(String(column.id)) && seen.add(String(column.id)))
    .map((column) => ({ id: String(column.id), name: String(column.name || "").trim(), groups: normalizeAssignment(column.groups) }));
  const columnIds = new Set(columns.map((column) => column.id));
  const activities = (Array.isArray(data?.activities) ? data.activities : [])
    .filter((activity) => activity?.id && toMinutes(activity.start) !== null && toMinutes(activity.end) !== null)
    .map((activity) => ({
      id: String(activity.id),
      title: String(activity.title || ""),
      start: toTimeLabel(toMinutes(activity.start)),
      end: toTimeLabel(toMinutes(activity.end)),
      category: cleanCategoryValue(activity.category),
      place: String(activity.place || ""),
      owner: String(activity.owner || ""),
      note: String(activity.note || ""),
      people: String(activity.people || ""),
      allDay: Boolean(activity.allDay),
      column: String(activity.column || ""),
      groups: normalizeAssignment(activity.groups),
      seriesId: String(activity.seriesId || ""),
    }));
  // Une activité sans colonne connue (colonne supprimée) va dans la première.
  if (activities.some((activity) => !columnIds.has(activity.column))) {
    if (!columns.length) columns.push({ id: "col-general", name: "Général", groups: { ...EVERYONE } });
    activities.forEach((activity) => {
      if (!columnIds.has(activity.column)) activity.column = columns[0].id;
    });
  }
  return {
    version: PROGRAMME_VERSION,
    mode: data?.mode === "list" || data?.mode === "grid" ? data.mode : getPlanningDay(dayKey).defaultMode,
    columns,
    activities,
  };
}

function isLegacyProgramme(data = {}) {
  return Number(data?.version) !== PROGRAMME_VERSION && (Array.isArray(data?.activities) || Array.isArray(data?.extraColumns));
}

function normalizeProgramme(data = {}, dayKey = "sunday") {
  return isLegacyProgramme(data) ? migrateLegacyProgramme(data, dayKey) : finalizeProgramme(data, dayKey);
}

// Groupes qui voient une activité : les siens, sinon ceux de sa colonne.
function getActivityGroups(activity, columns = []) {
  if (activity?.groups) return activity.groups;
  return columns.find((column) => column.id === activity?.column)?.groups || null;
}

function isForEveryoneOfAFamily(assignment) {
  return Boolean(normalizeAssignment(assignment)?.all.length);
}

// Activités d'un jour vues par une personne (Mon planning, Voir comme) :
// celles assignées à un de ses groupes, directement ou par leur colonne.
// `general` marque ce qui vise toute une famille (bordure pointillée).
function getTimelineForGroups(programme, groupIds = []) {
  if (!programme || !groupIds.length) return [];
  return programme.activities
    .map((activity) => ({ activity, groups: getActivityGroups(activity, programme.columns) }))
    .filter(({ groups }) => assignmentIncludesAny(groups, groupIds))
    .map(({ activity, groups }) => ({ ...activity, general: isForEveryoneOfAFamily(groups) }))
    .sort((left, right) => Number(right.allDay) - Number(left.allDay) || toMinutes(left.start) - toMinutes(right.start) || left.title.localeCompare(right.title, "fr"));
}

function getColumnActivities(activities, column) {
  return activities
    .filter((activity) => activity.column === column.id)
    .sort((left, right) => toMinutes(left.start) - toMinutes(right.start) || left.title.localeCompare(right.title, "fr"));
}

// Briefings d'une même série au même horaire dans une colonne : une seule
// carte « pile » (sinon quinze briefings parallèles deviennent illisibles).
function stackSeriesActivities(activities = []) {
  const bySlot = new Map();
  activities.filter((activity) => activity.seriesId).forEach((activity) => {
    const key = `${activity.seriesId}|${activity.start}`;
    bySlot.set(key, [...(bySlot.get(key) || []), activity]);
  });
  const stacked = new Set();
  const stacks = [];
  bySlot.forEach((members, key) => {
    if (members.length < 2) return;
    members.forEach((member) => stacked.add(member.id));
    stacks.push({
      id: `stack:${key}`,
      stack: true,
      seriesId: members[0].seriesId,
      members,
      start: members[0].start,
      end: toTimeLabel(Math.max(...members.map((member) => toMinutes(member.end)))),
      category: members[0].category,
      column: members[0].column,
      title: "",
      allDay: false,
    });
  });
  return [...activities.filter((activity) => !stacked.has(activity.id)), ...stacks];
}

// Activités d'un jour pour la vue liste : la journée entière d'abord, puis
// par heure de début.
function sortActivitiesForList(activities = []) {
  return [...activities].sort(
    (left, right) =>
      Number(right.allDay) - Number(left.allDay) ||
      toMinutes(left.start) - toMinutes(right.start) ||
      left.title.localeCompare(right.title, "fr"),
  );
}

// Activités qui se chevauchent dans une colonne : côte à côte (voies).
function layoutLanes(activities) {
  const lanes = [];
  const laneById = new Map();
  [...activities]
    .sort((left, right) => toMinutes(left.start) - toMinutes(right.start))
    .forEach((activity) => {
      let lane = lanes.findIndex((end) => end <= toMinutes(activity.start));
      if (lane < 0) {
        lane = lanes.length;
        lanes.push(0);
      }
      lanes[lane] = toMinutes(activity.end);
      laneById.set(activity.id, lane);
    });
  return { laneById, laneCount: Math.max(1, lanes.length) };
}

// Conflits à signaler sur une activité : même responsable ou même lieu (pour
// deux briefings) au même moment.
function getActivityConflicts(activity, activities = []) {
  if (!activity || activity.allDay) return [];
  const start = toMinutes(activity.start);
  const end = toMinutes(activity.end);
  return activities
    .filter((other) => other.id !== activity.id && !other.allDay && toMinutes(other.start) < end && start < toMinutes(other.end))
    .flatMap((other) => {
      const issues = [];
      if (activity.owner.trim() && normalizeText(other.owner) === normalizeText(activity.owner)) issues.push({ kind: "owner", other });
      if (activity.place.trim() && activity.category === "briefing" && other.category === "briefing" && normalizeText(other.place) === normalizeText(activity.place)) {
        issues.push({ kind: "place", other });
      }
      return issues;
    });
}

// ─── Briefings par groupe ───────────────────────────────────────────────────
// rows : [{ groupId, name, on, start, duration, place, owner }] ; les
// briefings de la série seriesId sont remplacés par une activité par ligne
// cochée, dans la colonne columnId, visible par ce seul groupe.
function applyBriefingSeries(programme, { seriesId, columnId, rows = [], titlePrefix = "Briefing", makeId }) {
  const next = structuredClone(programme);
  next.activities = next.activities.filter((activity) => activity.seriesId !== seriesId);
  rows
    .filter((row) => row.on && toMinutes(row.start) !== null)
    .forEach((row) => {
      const start = toMinutes(row.start);
      next.activities.push({
        id: makeId(),
        title: `${titlePrefix} ${row.name}`.trim(),
        start: toTimeLabel(start),
        end: toTimeLabel(Math.min(PROGRAMME_END, start + Math.max(PROGRAMME_STEP, Number(row.duration) || PROGRAMME_STEP))),
        category: "briefing",
        place: String(row.place || ""),
        owner: String(row.owner || ""),
        note: "",
        people: "",
        allDay: false,
        column: columnId,
        groups: { all: [], ids: [row.groupId], except: [] },
        seriesId,
      });
    });
  return next;
}

// Lignes du tableau d'une série existante (pour la rouvrir).
function getSeriesRows(programme, seriesId) {
  return programme.activities
    .filter((activity) => activity.seriesId === seriesId)
    .map((activity) => ({
      groupId: normalizeAssignment(activity.groups)?.ids[0] || "",
      start: activity.start,
      duration: toMinutes(activity.end) - toMinutes(activity.start),
      place: activity.place,
      owner: activity.owner,
      columnId: activity.column,
    }));
}

// ─── Timetable (Programme piste) ────────────────────────────────────────────

// Lignes du timetable de l'édition (pré-programme compris) pour la colonne
// « Programme piste » : une entrée par horaire, les titres de section exclus.
function getTrackEntries(timetable = []) {
  return (Array.isArray(timetable) ? timetable : [])
    .filter((entry) => entry && entry.type !== "header" && toMinutes(entry.time) !== null)
    .map((entry) => ({
      time: toTimeLabel(toMinutes(entry.time)),
      label:
        entry.type === "event"
          ? [entry.gender === "WOMEN" ? "W" : entry.gender === "MEN" ? "M" : "", entry.event, entry.round].filter(Boolean).join(" ")
          : String(entry.label || ""),
    }))
    .filter((entry) => entry.label)
    .sort((left, right) => toMinutes(left.time) - toMinutes(right.time));
}

// ─── Import de l'an dernier ─────────────────────────────────────────────────

function guessCategory(title) {
  const text = normalizeText(title);
  if (/accreditation/.test(text)) return "accred";
  if (/briefing|reunion/.test(text)) return "briefing";
  if (/mise en place|installation|arrival/.test(text)) return "setup";
  if (/race|training/.test(text)) return "race";
  if (/check|test/.test(text)) return "tech";
  if (/repas|lunch|catering/.test(text)) return "meal";
  return "other";
}

// Import du dimanche de l'an dernier (fichier « Task and Organisation »,
// feuille « 3 days ») : chaque colonne retrouve l'équipe de même nom ; les
// colonnes « Entrance – … » deviennent des postes de l'équipe Accueil ;
// le reste devient des colonnes sans groupe ; une activité posée sur presque
// toutes les colonnes est pour tout le monde. Renvoie l'ancien format.
function importLegacySunday(legacy, teams = []) {
  const programme = normalizeLegacyProgramme({});
  const keyByLegacyId = new Map();
  const accueil = teams.find((team) => /accueil/.test(normalizeText(team.roleName)));
  (legacy?.columns || []).forEach((legacyColumn, index) => {
    const name = String(legacyColumn.name || "").trim();
    const team = teams.find((candidate) => normalizeText(candidate.roleName) === normalizeText(name));
    if (team) {
      keyByLegacyId.set(legacyColumn.id, teamColumnKey(team.id));
      return;
    }
    const entrance = name.match(/^entrance\s*[–-]\s*(.+)$/i);
    if (entrance && accueil) {
      const subRole = entrance[1].trim();
      if (!programme.splitTeamIds.includes(accueil.id)) programme.splitTeamIds.push(accueil.id);
      programme.subRoleColumns[accueil.id] = cleanNames([...(programme.subRoleColumns[accueil.id] || []), subRole]);
      keyByLegacyId.set(legacyColumn.id, subRoleColumnKey(accueil.id, subRole));
      return;
    }
    const id = `legacy-${index}`;
    programme.extraColumns.push({ id, name });
    keyByLegacyId.set(legacyColumn.id, `extra:${id}`);
  });
  const legacyColumnCount = (legacy?.columns || []).length;
  programme.activities = (legacy?.activities || []).map((activity, index) => {
    const legacyColumns = activity.cols || activity.columns || [];
    const columns =
      legacyColumnCount > 4 && legacyColumns.length >= legacyColumnCount * 0.8
        ? [GENERAL_COLUMN_KEY]
        : cleanNames(legacyColumns.map((id) => keyByLegacyId.get(id)).filter(Boolean));
    return {
      id: `import-${index}`,
      title: String(activity.title || ""),
      start: activity.start,
      end: activity.end,
      category: activity.category || guessCategory(activity.title),
      place: String(activity.place || ""),
      owner: String(activity.owner || ""),
      note: String(activity.note || ""),
      columns,
    };
  });
  return normalizeLegacyProgramme(programme);
}

// Lignes de la feuille « CLIM Week Tasks » d'un jour : rattachées à
// l'équipe Étudiants LUNEX quand elle existe (c'est leur planning), sinon à
// tout le monde ; sans heure = toute la journée.
function buildWeekActivities(weekRows = [], dayKey, orgTeams = [], findOrgTeam = () => null) {
  const lunex = findOrgTeam(orgTeams, "lunex");
  return (Array.isArray(weekRows) ? weekRows : [])
    .filter((row) => row.day === dayKey && String(row.title || "").trim())
    .map((row, index) => {
      const start = toMinutes(row.start);
      const end = toMinutes(row.end);
      const allDay = start === null;
      const startMinutes = allDay ? PROGRAMME_START : Math.max(PROGRAMME_START, Math.min(start, PROGRAMME_END - PROGRAMME_STEP));
      const endMinutes = allDay
        ? PROGRAMME_START + PROGRAMME_STEP
        : end !== null && end > startMinutes
          ? Math.min(end, PROGRAMME_END)
          : Math.min(startMinutes + 30, PROGRAMME_END);
      return {
        id: `week-${dayKey}-${index}`,
        title: String(row.title).trim(),
        start: toTimeLabel(startMinutes),
        end: toTimeLabel(endMinutes),
        category: guessCategory(row.title),
        place: "",
        owner: "",
        note: String(row.note || ""),
        people: String(row.people || ""),
        allDay,
        columns: [lunex ? orgColumnKey(lunex.id) : GENERAL_COLUMN_KEY],
      };
    });
}

// Import de l'an dernier pour un jour, au format 2 :
//  - vendredi / samedi : la grille de la feuille « 3 days » ; une colonne
//    au nom d'une équipe de l'organisation ou d'une équipe bénévole lui est
//    assignée, sinon c'est une colonne sans groupe (à assigner) ;
//  - dimanche : importLegacySunday ;
//  - tous les jours : les lignes de la CLIM Week de ce jour.
function importLegacyDay(dayKey, legacy = {}, teams = [], orgTeams = [], findOrgTeam = () => null) {
  let programme;
  if (dayKey === "sunday") {
    programme = importLegacySunday(legacy.sunday, teams);
  } else {
    programme = normalizeLegacyProgramme({}, dayKey);
    const grid = legacy[dayKey];
    const keyByLegacyId = new Map();
    (grid?.columns || []).forEach((legacyColumn, index) => {
      const name = String(legacyColumn.name || "").trim();
      const orgTeam = orgTeams.find((candidate) => normalizeText(candidate.name) === normalizeText(name)) || findOrgTeam(orgTeams, name);
      if (orgTeam && normalizeText(orgTeam.name) === normalizeText(name)) return keyByLegacyId.set(legacyColumn.id, orgColumnKey(orgTeam.id));
      const team = teams.find((candidate) => normalizeText(candidate.roleName) === normalizeText(name));
      if (team) return keyByLegacyId.set(legacyColumn.id, teamColumnKey(team.id));
      const id = `legacy-${dayKey}-${index}`;
      programme.extraColumns.push({ id, name });
      return keyByLegacyId.set(legacyColumn.id, `extra:${id}`);
    });
    programme.activities = (grid?.activities || []).map((activity, index) => ({
      id: `import-${dayKey}-${index}`,
      title: String(activity.title || ""),
      start: activity.start,
      end: activity.end,
      category: activity.category || guessCategory(activity.title),
      place: "",
      owner: "",
      note: "",
      people: "",
      allDay: false,
      columns: cleanNames((activity.cols || []).map((id) => keyByLegacyId.get(id)).filter(Boolean)),
    }));
  }
  programme.activities = [...programme.activities, ...buildWeekActivities(legacy.week, dayKey, orgTeams, findOrgTeam)];
  return migrateLegacyProgramme(programme, dayKey);
}

// Déplace une activité d'un jour à un autre (Margot, 12/11/2026). Elle garde
// son id ; sa colonne est recopiée dans le jour cible si elle n'y est pas.
function moveActivityToDay(source, target, activityId) {
  const activity = source.activities.find((item) => item.id === activityId);
  if (!activity) return { source, target };
  const nextSource = structuredClone(source);
  nextSource.activities = nextSource.activities.filter((item) => item.id !== activityId);
  const nextTarget = structuredClone(target);
  const moved = { ...structuredClone(activity), seriesId: "" };
  if (!nextTarget.columns.some((column) => column.id === moved.column)) {
    const column = source.columns.find((item) => item.id === moved.column);
    if (column) nextTarget.columns.push(structuredClone(column));
  }
  nextTarget.activities = [...nextTarget.activities.filter((item) => item.id !== activityId), moved];
  return { source: nextSource, target: nextTarget };
}

export {
  COQUE_PLACES,
  GENERAL_COLUMN_KEY,
  PLANNING_DAYS,
  PROGRAMME_CATEGORIES,
  PROGRAMME_END,
  PROGRAMME_START,
  PROGRAMME_STEP,
  PROGRAMME_VERSION,
  CATEGORY_PALETTE,
  lightBackground,
  normalizeCategories,
  applyBriefingSeries,
  buildWeekActivities,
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
  guessCategory,
  importLegacyDay,
  importLegacySunday,
  isLegacyProgramme,
  layoutLanes,
  migrateLegacyProgramme,
  moveActivityToDay,
  normalizeProgramme,
  orgColumnKey,
  sortActivitiesForList,
  stackSeriesActivities,
  subRoleColumnKey,
  teamColumnKey,
  toMinutes,
  toTimeLabel,
};
