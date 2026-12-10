// Plan des 3 jours de l'équipe com (Communication › Plan des 3 jours) :
// qui filme, monte, publie quoi, quand et avec quel matériel, du vendredi au
// dimanche du meeting. Repris de l'Excel « 3Days_CommunicationPlan_CLIM27 »
// (reçu le 09/12/2026). Décisions de Margot (09-10/12/2026) :
//  - l'app remplace l'Excel : import unique, ensuite tout se modifie ici ;
//  - une tâche peut avoir plusieurs personnes (l'Excel dupliquait la ligne) ;
//  - le dimanche, l'organisation décidée pour les étudiants (arrivée 8h00,
//    accueil des bénévoles 9h45-10h30, réunion générale 10h30, briefings 11h00)
//    fait foi : les tâches com du matin sont recalées dessus à l'import ;
//  - les mêmes tâches apparaissent dans le grand planning, dans une colonne
//    Communication qu'on peut masquer, regroupées par créneau.
//
// Collection Firestore : com_field_tasks/{id}
//   { editionYear, kind: "task"|"idea", day, start, end, publishAt, activity,
//     title, format, equipment, people: [nom], peopleEmails: [e-mail],
//     support, place, status, brief, ref, importId, createdAt, updatedAt }
// Règles pures, testées dans tests/com-field-plan.test.js.

export const FIELD_COLLECTION = "com_field_tasks";

export const FIELD_DAYS = [
  { key: "friday", label: { fr: "Vendredi", en: "Friday" } },
  { key: "saturday", label: { fr: "Samedi", en: "Saturday" } },
  { key: "sunday", label: { fr: "Dimanche", en: "Sunday" } },
];

export const FIELD_STATUSES = ["todo", "shooting", "edit", "approved", "published"];
export const FIELD_STATUS_LABELS = {
  todo: { fr: "À faire", en: "To do" },
  shooting: { fr: "Tournage", en: "Shooting" },
  edit: { fr: "À monter", en: "To edit" },
  approved: { fr: "Validé", en: "Approved" },
  published: { fr: "Publié", en: "Published" },
};

export const FIELD_ACTIVITIES = ["Shooting", "Editing", "Posting", "Logistics", "Break"];
export const FIELD_ACTIVITY_COLORS = {
  Shooting: "#0b7fb3",
  Editing: "#7a4fc4",
  Posting: "#1d8a52",
  Logistics: "#b76b00",
  Break: "#8a8f98",
};
export const FIELD_FORMATS = ["Story", "Reel", "Photo", "Video", "Article", "Carousel", "Post", "Mixed"];

// « Everyone » et « External » ne sont pas des personnes : jamais en conflit.
export const SHARED_PEOPLE = ["Everyone", "External"];

// Prénoms de l'Excel → nom complet dans l'app (équipes de l'organisation).
// « Denisville » = Denis Buma (supposé, à confirmer par Margot).
const PEOPLE_ALIASES = {
  mathias: "Mathias Spick",
  louis: "Louis Gales",
  salma: "Salma Tashkarieva",
  vanessa: "Vanessa Mokobocho",
  denisville: "Denis Buma",
  klara: "Klara Bouckova",
  philippe: "Philippe Lentz",
};

const STATUS_FROM_EXCEL = { "to do": "todo", shooting: "shooting", "to edit": "edit", approved: "approved", published: "published" };

function clean(value) {
  return String(value ?? "").trim();
}

function plain(value) {
  return clean(value)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function toMinutes(time) {
  const match = clean(time).match(/^(\d{1,2})[:h](\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function toTime(minutes) {
  if (minutes == null) return "";
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function normalizeTime(value) {
  const minutes = toMinutes(value);
  return minutes == null ? "" : toTime(minutes);
}

export function personName(value) {
  const name = clean(value);
  return PEOPLE_ALIASES[plain(name)] || name;
}

export function isSharedPerson(name) {
  return SHARED_PEOPLE.includes(name);
}

export function normalizeFieldTask(raw = {}) {
  return {
    id: raw.id || "",
    editionYear: Number(raw.editionYear) || null,
    kind: raw.kind === "idea" ? "idea" : "task",
    day: FIELD_DAYS.some((day) => day.key === raw.day) ? raw.day : "",
    start: normalizeTime(raw.start),
    end: normalizeTime(raw.end),
    publishAt: normalizeTime(raw.publishAt),
    activity: FIELD_ACTIVITIES.includes(raw.activity) ? raw.activity : "Shooting",
    title: clean(raw.title),
    format: clean(raw.format),
    equipment: clean(raw.equipment),
    people: [...new Set((Array.isArray(raw.people) ? raw.people : []).map(clean).filter(Boolean))],
    peopleEmails: Array.isArray(raw.peopleEmails) ? raw.peopleEmails.map((email) => clean(email).toLowerCase()).filter(Boolean) : [],
    support: clean(raw.support),
    place: clean(raw.place),
    status: FIELD_STATUSES.includes(raw.status) ? raw.status : "todo",
    brief: clean(raw.brief),
    ref: clean(raw.ref),
    importId: clean(raw.importId),
  };
}

// Fin effective : sans fin, une tâche occupe un créneau (une publication).
export function taskEndMinutes(task, step = 30) {
  const start = toMinutes(task.start);
  if (start == null) return null;
  const end = toMinutes(task.end);
  return end != null && end > start ? end : start + step;
}

export function compareFieldTasks(a, b) {
  const dayA = FIELD_DAYS.findIndex((day) => day.key === a.day);
  const dayB = FIELD_DAYS.findIndex((day) => day.key === b.day);
  if (dayA !== dayB) return dayA - dayB;
  const startA = toMinutes(a.start) ?? 9999;
  const startB = toMinutes(b.start) ?? 9999;
  return startA - startB || (toMinutes(a.end) ?? 0) - (toMinutes(b.end) ?? 0) || a.title.localeCompare(b.title);
}

/* ---------- Import de l'Excel ---------- */

// Corrections faites à l'import, expliquées dans l'aperçu.
const IMPORT_FIXES = [
  {
    when: (row) => row.ref === "T19" && row.day === "friday",
    set: { end: "15:00" },
    why: { fr: "T19 finissait à 10:00 avant de commencer à 14:00 : fin mise à 15:00, comme l'entraînement Business Race.", en: "T19 ended at 10:00 before starting at 14:00: end set to 15:00, like the Business Race training." },
  },
  {
    when: (row) => row.day === "sunday" && /^team arrival/i.test(row.title),
    set: { start: "08:00", end: "" },
    why: { fr: "Dimanche : arrivée de l'équipe à 8h00, comme tous les étudiants LUNEX.", en: "Sunday: team arrival at 8:00, like all LUNEX students." },
  },
  {
    when: (row) => row.day === "sunday" && /^edit and post the remaining saturday/i.test(row.title),
    set: { start: "08:00", end: "09:45" },
    why: { fr: "Dimanche : montage de 8h00 à 9h45, ensuite accueil des bénévoles, réunion générale et briefings.", en: "Sunday: editing 8:00–9:45, then volunteer welcome, general meeting and briefings." },
  },
  {
    when: (row) => row.day === "sunday" && /^sustainability briefing/i.test(row.title),
    set: { start: "10:30", end: "11:00" },
    why: { fr: "Dimanche : la partie sustainability est présentée par Fadil à la réunion générale de 10h30.", en: "Sunday: Fadil presents the sustainability part at the 10:30 general meeting." },
  },
];

function slug(value) {
  return plain(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

// raw : src/data/communicationPlan2027.json (lignes de la feuille Plan et
// des idées). Renvoie les tâches regroupées (une ligne par personne dans
// l'Excel → une tâche à plusieurs), les idées et la liste des corrections.
export function importFieldPlan(raw = {}, { editionYear = null } = {}) {
  const fixes = [];
  const rows = (raw.plan || []).map((source) => {
    let row = {
      ref: clean(source.ref),
      day: clean(source.day),
      activity: clean(source.activity),
      start: normalizeTime(source.start),
      end: normalizeTime(source.end),
      publishAt: normalizeTime(source.publishAt),
      title: clean(source.title),
      format: clean(source.format),
      equipment: clean(source.equipment),
      person: personName(source.person),
      support: clean(source.support),
      place: clean(source.place),
      status: STATUS_FROM_EXCEL[plain(source.status)] || "todo",
      brief: clean(source.brief),
      sourceRow: source.row,
    };
    const fix = IMPORT_FIXES.find((item) => item.when(row));
    if (fix) {
      row = { ...row, ...fix.set };
      if (!fixes.some((item) => item.why === fix.why)) fixes.push({ why: fix.why, rows: [] });
      fixes.find((item) => item.why === fix.why).rows.push(row.sourceRow);
    }
    if (row.end && row.start && toMinutes(row.end) <= toMinutes(row.start)) row.end = "";
    return row;
  });

  // Doublons sans heure d'une tâche déjà planifiée le même jour (T43, T44).
  const dropped = [];
  const kept = rows.filter((row) => {
    if (row.start) return true;
    const timed = rows.some((other) => other !== row && other.start && other.day === row.day && plain(other.title) === plain(row.title));
    if (timed) dropped.push(row.sourceRow);
    return !timed;
  });
  if (dropped.length) {
    fixes.push({
      why: { fr: "Lignes en double sans heure (déjà planifiées à 9h00) : ignorées.", en: "Duplicate rows without a time (already planned at 9:00): skipped." },
      rows: dropped,
    });
  }

  const byKey = new Map();
  kept.forEach((row) => {
    const key = [row.day, row.start, row.end, row.activity, plain(row.title)].join("|");
    const current = byKey.get(key);
    if (current) {
      if (row.person && !current.people.includes(row.person)) current.people.push(row.person);
      if (row.support && !current.support.split(" · ").includes(row.support)) current.support = [current.support, row.support].filter(Boolean).join(" · ");
      if (row.brief && !current.brief.includes(row.brief)) current.brief = [current.brief, row.brief].filter(Boolean).join("\n");
      current.sourceRows.push(row.sourceRow);
      return;
    }
    byKey.set(key, {
      ...row,
      people: row.person ? [row.person] : [],
      sourceRows: [row.sourceRow],
      importId: `xlsx3d-${row.day}-${row.start || "na"}-${row.end || "na"}-${slug(row.title)}`,
    });
  });
  const merged = [...byKey.values()].filter((task) => task.sourceRows.length > 1).length;
  if (merged) {
    fixes.push({
      why: { fr: `${merged} tâches écrites sur plusieurs lignes (une par personne) : regroupées.`, en: `${merged} tasks written on several rows (one per person): merged.` },
      rows: [],
    });
  }

  const tasks = [...byKey.values()]
    .map((task) => {
      const rest = { ...task };
      ["person", "sourceRow", "sourceRows"].forEach((key) => delete rest[key]);
      return normalizeFieldTask({ ...rest, editionYear, kind: "task" });
    })
    .sort(compareFieldTasks);
  const ideas = (raw.ideas || []).map((idea) =>
    normalizeFieldTask({
      editionYear,
      kind: "idea",
      day: clean(idea.day),
      title: clean(idea.title),
      format: clean(idea.format),
      brief: clean(idea.note),
      importId: `xlsx3d-idea-${slug(idea.title)}`,
    }),
  );
  return { tasks, ideas, fixes, sourceRows: rows.length };
}

/* ---------- Personnes et e-mails ---------- */

// Annuaire nom → e-mail depuis les équipes de l'organisation.
export function buildEmailDirectory(orgTeams = []) {
  const directory = new Map();
  orgTeams.forEach((team) =>
    (team.members || []).forEach((member) => {
      const name = `${clean(member.firstName)} ${clean(member.lastName)}`.trim();
      if (name && member.email) directory.set(plain(name), clean(member.email).toLowerCase());
    }),
  );
  return directory;
}

export function emailsForPeople(people = [], directory = new Map()) {
  return [...new Set(people.map((name) => directory.get(plain(name))).filter(Boolean))].sort();
}

// Une personne de l'app correspond-elle à un nom de la tâche ?
export function taskHasPerson(task, { name = "", email = "" } = {}) {
  const wanted = plain(name);
  const mail = clean(email).toLowerCase();
  return (mail && task.peopleEmails.includes(mail)) || (wanted && task.people.some((person) => plain(person) === wanted));
}

/* ---------- Timeline et charge ---------- */

// Personnes d'un jour : les plus chargées d'abord, « Everyone »/« External » à la fin.
export function peopleOfTasks(tasks = []) {
  const counts = new Map();
  tasks.forEach((task) => task.people.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1)));
  return [...counts.keys()].sort((a, b) => {
    const sharedA = isSharedPerson(a) ? 1 : 0;
    const sharedB = isSharedPerson(b) ? 1 : 0;
    return sharedA - sharedB || counts.get(b) - counts.get(a) || a.localeCompare(b);
  });
}

// Grille d'un jour, par personne et par créneau de 30 min. Un conflit = une
// personne nommée sur deux tâches (ou plus) dans le même créneau.
export function buildFieldTimeline(tasks = [], day, { from = 8 * 60, to = 21 * 60, step = 30 } = {}) {
  const dayTasks = tasks.filter((task) => task.kind === "task" && task.day === day);
  const timed = dayTasks.filter((task) => toMinutes(task.start) != null);
  const untimed = dayTasks.filter((task) => toMinutes(task.start) == null);
  const people = peopleOfTasks(dayTasks);
  const first = Math.min(from, ...timed.map((task) => Math.floor(toMinutes(task.start) / step) * step));
  const last = Math.max(to, ...timed.map((task) => Math.ceil(taskEndMinutes(task, step) / step) * step));
  const slots = [];
  const conflicts = new Set();
  for (let minute = first; minute < last; minute += step) {
    const cells = {};
    people.forEach((name) => {
      cells[name] = timed.filter(
        (task) => task.people.includes(name) && toMinutes(task.start) < minute + step && taskEndMinutes(task, step) > minute,
      );
      if (!isSharedPerson(name) && cells[name].length > 1) conflicts.add(`${name}|${minute}`);
    });
    slots.push({ minute, label: toTime(minute), cells });
  }
  return { people, slots, conflicts, untimed };
}

// Conflits par tâche (pour la liste) : ids des tâches en conflit et avec qui.
export function findFieldConflicts(tasks = []) {
  const result = new Map();
  const timed = tasks.filter((task) => task.kind === "task" && toMinutes(task.start) != null);
  timed.forEach((task, index) => {
    timed.slice(index + 1).forEach((other) => {
      if (other.day !== task.day) return;
      const overlap = toMinutes(task.start) < taskEndMinutes(other) && toMinutes(other.start) < taskEndMinutes(task);
      if (!overlap) return;
      const shared = task.people.filter((name) => !isSharedPerson(name) && other.people.includes(name));
      if (!shared.length) return;
      [
        [task, other],
        [other, task],
      ].forEach(([a, b]) => {
        const list = result.get(a.id) || [];
        list.push({ other: b, people: shared });
        result.set(a.id, list);
      });
    });
  });
  return result;
}

export function summarizeByPerson(tasks = []) {
  const rows = new Map();
  tasks
    .filter((task) => task.kind === "task")
    .forEach((task) =>
      task.people.forEach((name) => {
        const row = rows.get(name) || { name, friday: 0, saturday: 0, sunday: 0, total: 0, minutes: 0 };
        if (row[task.day] != null) row[task.day] += 1;
        row.total += 1;
        const start = toMinutes(task.start);
        const end = toMinutes(task.end);
        if (start != null && end != null && end > start) row.minutes += end - start;
        rows.set(name, row);
      }),
    );
  return [...rows.values()].sort((a, b) => Number(isSharedPerson(a.name)) - Number(isSharedPerson(b.name)) || b.total - a.total);
}

// Matériel par jour : « Video camera + Mics » compte pour les deux.
export function equipmentByDay(tasks = []) {
  const rows = new Map();
  tasks
    .filter((task) => task.kind === "task" && task.equipment)
    .forEach((task) =>
      task.equipment
        .split(/\s*\+\s*|\s*,\s*/)
        .map((item) => item.replace(/\(.*?\)/g, "").trim())
        .filter(Boolean)
        .forEach((item) => {
          const key = item.toLowerCase().replace(/s$/, "");
          const row = rows.get(key) || { item, friday: 0, saturday: 0, sunday: 0 };
          if (row[task.day] != null) row[task.day] += 1;
          rows.set(key, row);
        }),
    );
  return [...rows.values()].sort((a, b) => b.friday + b.saturday + b.sunday - (a.friday + a.saturday + a.sunday));
}

/* ---------- Grand planning ---------- */

// Blocs de la colonne Communication d'un jour : les tâches qui ont le même
// créneau forment un seul bloc (« Conférence Meliá · 6 tâches »).
export function groupForPlanning(tasks = [], day, step = 15) {
  const dayTasks = tasks.filter((task) => task.kind === "task" && task.day === day).sort(compareFieldTasks);
  const blocks = new Map();
  dayTasks.forEach((task) => {
    const start = toMinutes(task.start);
    const key = start == null ? "allday" : `${task.start}-${toTime(taskEndMinutes(task, step))}`;
    const block = blocks.get(key) || {
      id: `com:${day}:${key}`,
      allDay: start == null,
      start: start == null ? "" : task.start,
      end: start == null ? "" : toTime(taskEndMinutes(task, step)),
      tasks: [],
    };
    block.tasks.push(task);
    blocks.set(key, block);
  });
  return [...blocks.values()].map((block) => {
    const people = [...new Set(block.tasks.flatMap((task) => task.people))];
    const roots = [...new Set(block.tasks.map((task) => task.title.split(/\s*:\s*/)[0]))];
    const title = block.tasks.length === 1 ? block.tasks[0].title : roots.length === 1 ? roots[0] : block.tasks.map((task) => task.title.split(/\s*:\s*/)[0]).slice(0, 2).join(" / ");
    return {
      ...block,
      title: block.tasks.length > 1 ? `${title} · ${block.tasks.length} tâches` : title,
      people: people.map((name) => name.split(" ")[0]).join(", "),
      activity: block.tasks.length === 1 ? block.tasks[0].activity : "",
    };
  });
}
