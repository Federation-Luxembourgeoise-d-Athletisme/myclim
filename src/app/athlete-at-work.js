// Conférence Athlete@Work (le vendredi du meeting) : infos et déroulé,
// intervenants, participants. Logique pure, testée dans tests/athlete-at-work.test.js.
//
// Firestore (admin et gestionnaires, règle générale) :
//   workConference/{editionId}      infos, déroulé, intervenants (map par id)
//   workConferenceGuests/{guestId}  un participant, avec editionId

const WORK_CONFERENCE_COLLECTION = "workConference";
const WORK_CONFERENCE_GUESTS_COLLECTION = "workConferenceGuests";

const SPEAKER_STATUSES = [
  { id: "idea", fr: "Idée", en: "Idea" },
  { id: "asked", fr: "Contacté", en: "Contacted" },
  { id: "confirmed", fr: "Confirmé", en: "Confirmed" },
  { id: "declined", fr: "Refusé", en: "Declined" },
];

const SPEAKER_ROLES = [
  { id: "athlete", fr: "Athlète", en: "Athlete" },
  { id: "expert", fr: "Expert", en: "Expert" },
  { id: "company", fr: "Entreprise", en: "Business" },
  { id: "moderator", fr: "Animation", en: "Moderator" },
];

// Déjà confirmés avant la mise en ligne de la page (Margot, 16/12/2026).
// Affichés tant que la liste de l'édition n'a jamais été modifiée à l'écran.
const INITIAL_SPEAKERS_BY_EDITION = {
  2027: {
    "charel-grethen": {
      firstName: "Charel",
      lastName: "Grethen",
      role: "athlete",
      status: "confirmed",
      title: "1500 m, recordman national",
      createdAt: 1,
    },
  },
};

// Accueil 10:45 comme en 2026 ; 11:00–12:30 d'après le plan com 2027.
const DEFAULT_PROGRAMME = [
  { id: "welcome", time: "10:45", title: "Accueil des participants", who: "" },
  { id: "talk", time: "11:00", title: "Conférence", who: "" },
  { id: "lunch", time: "12:30", title: "Lunch", who: "" },
];

const text = (value) => String(value ?? "").trim();

// Sans accents ni ponctuation, pour comparer noms et en-têtes.
function fold(value) {
  return text(value).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9@.]+/g, " ").trim();
}

function toIsoDay(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Le vendredi qui précède le meeting (date Firestore, Date ou texte). */
function fridayBefore(meetingDate) {
  const date = meetingDate?.toDate?.() || (meetingDate ? new Date(meetingDate) : null);
  if (!date || Number.isNaN(date.getTime())) return "";
  const friday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  do friday.setDate(friday.getDate() - 1); while (friday.getDay() !== 5);
  return toIsoDay(friday);
}

function normalizeConferenceInfo(data, defaults = {}) {
  const source = data || {};
  const capacity = Number.parseInt(source.capacity, 10);
  return {
    theme: text(source.theme),
    date: text(source.date) || text(defaults.date),
    start: text(source.start) || "11:00",
    end: text(source.end) || "12:30",
    room: text(source.room),
    capacity: capacity > 0 ? capacity : null,
    registrationUrl: text(source.registrationUrl),
    notes: text(source.notes),
    programme: (Array.isArray(source.programme) ? source.programme : DEFAULT_PROGRAMME)
      .map((row, index) => ({ id: text(row?.id) || `row-${index}`, time: text(row?.time), title: text(row?.title), who: text(row?.who) })),
  };
}

/** Infos prêtes à enregistrer : lignes vides retirées, déroulé dans l'ordre des heures. */
function cleanConferenceInfo(draft) {
  const info = normalizeConferenceInfo(draft);
  return {
    ...info,
    programme: info.programme
      .filter((row) => row.time || row.title || row.who)
      .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99")),
  };
}

function normalizeSpeaker(data) {
  const known = (list, value, fallback) => (list.some((item) => item.id === value) ? value : fallback);
  return {
    firstName: text(data?.firstName),
    lastName: text(data?.lastName),
    role: known(SPEAKER_ROLES, data?.role, "athlete"),
    status: known(SPEAKER_STATUSES, data?.status, "idea"),
    title: text(data?.title),
    email: text(data?.email),
    phone: text(data?.phone),
    notes: text(data?.notes),
  };
}

/**
 * Intervenants de départ à écrire avec la première modification (sinon ils
 * disparaîtraient de la liste), vide ensuite.
 */
function pendingInitialSpeakers(stored, editionId) {
  return stored?.speakersSaved ? {} : INITIAL_SPEAKERS_BY_EDITION[editionId] || {};
}

function listSpeakers(map) {
  return Object.entries(map && typeof map === "object" ? map : {})
    .map(([id, data]) => ({ id, createdAt: Number(data?.createdAt) || 0, ...normalizeSpeaker(data) }))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

function normalizeGuest(data) {
  return {
    firstName: text(data?.firstName),
    lastName: text(data?.lastName),
    company: text(data?.company),
    email: text(data?.email).toLowerCase(),
    lunch: data?.lunch === true,
    cancelled: data?.cancelled === true,
    present: data?.present === true,
    notes: text(data?.notes),
  };
}

const guestNameKey = (guest) => [fold(guest.firstName), fold(guest.lastName)].join("|");

/** Même personne : même nom et, si les deux sont connus, même mail ou même entreprise. */
function isSameGuest(a, b) {
  if (guestNameKey(a) !== guestNameKey(b)) return false;
  if (a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()) return true;
  if (a.company && b.company) return fold(a.company) === fold(b.company);
  return !(a.email && b.email);
}

function countGuests(guests) {
  const active = guests.filter((guest) => !guest.cancelled);
  return {
    registered: active.length,
    lunch: active.filter((guest) => guest.lunch).length,
    present: active.filter((guest) => guest.present).length,
    cancelled: guests.length - active.length,
    companies: new Set(active.map((guest) => fold(guest.company)).filter(Boolean)).size,
  };
}

const HEADER_PATTERNS = {
  lastName: /^(nom|nom de famille|last name|surname|name)\s*\d*$/,
  firstName: /^(prenom|first name)\s*\d*$/,
  company: /^(compagnie|entreprise|societe|company|organisation|organization)/,
  email: /(mail|messagerie)/,
  answer: /(inscri|lunch|register|attend|dejeuner)/,
};

/**
 * Lit l'export Excel du formulaire d'inscription (Microsoft Forms).
 * rows : tableau de lignes (sheet_to_json header: 1). Forms ajoute ses propres
 * colonnes « Nom » et « Adresse de messagerie » (vides ou « anonymous ») avant
 * celles du formulaire : on prend donc la dernière colonne remplie.
 * Renvoie null si les colonnes Nom et Prénom sont introuvables.
 */
function parseRegistrationRows(rows) {
  const columnsOf = (row) => Object.fromEntries(
    Object.entries(HEADER_PATTERNS).map(([key, pattern]) => [
      key,
      Array.from(row || [], (cell, index) => (pattern.test(fold(cell)) ? index : -1)).filter((index) => index >= 0).reverse(),
    ]),
  );
  const headerIndex = (rows || []).findIndex((row) => {
    const columns = columnsOf(row);
    return columns.lastName.length && columns.firstName.length;
  });
  if (headerIndex < 0) return null;

  const columns = columnsOf(rows[headerIndex]);
  const guests = [];
  let ignored = 0;
  rows.slice(headerIndex + 1).forEach((row) => {
    const pick = (key, accept = Boolean) => columns[key].map((index) => text(row?.[index])).find(accept) || "";
    const answer = fold(pick("answer"));
    const guest = normalizeGuest({
      firstName: pick("firstName"),
      lastName: pick("lastName"),
      company: pick("company"),
      email: pick("email", (value) => value.includes("@")),
      lunch: /lunch|dejeuner|repas/.test(answer) && !/\b(sans|without|no|non|not)\b/.test(answer),
    });
    if (!guest.firstName && !guest.lastName) {
      if ((row || []).some((cell) => text(cell))) ignored += 1;
      return;
    }
    if (/^(non|no)\b/.test(answer)) {
      ignored += 1;
      return;
    }
    guests.push(guest);
  });
  return { guests, ignored };
}

/** Sépare les nouveaux participants de ceux déjà dans la liste (ou en double dans le fichier). */
function planGuestImport(imported, existing) {
  const added = [];
  let duplicates = 0;
  imported.forEach((guest) => {
    if ([...existing, ...added].some((other) => isSameGuest(guest, other))) duplicates += 1;
    else added.push(guest);
  });
  return { added, duplicates };
}

export {
  SPEAKER_ROLES,
  SPEAKER_STATUSES,
  WORK_CONFERENCE_COLLECTION,
  WORK_CONFERENCE_GUESTS_COLLECTION,
  cleanConferenceInfo,
  countGuests,
  fold,
  fridayBefore,
  isSameGuest,
  listSpeakers,
  normalizeConferenceInfo,
  normalizeGuest,
  normalizeSpeaker,
  parseRegistrationRows,
  pendingInitialSpeakers,
  planGuestImport,
};
