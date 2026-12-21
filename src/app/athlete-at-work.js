import { capitalizeFirstName } from "./first-name.js";

// Conférence Athlete@Work (le vendredi du meeting) : infos et déroulé,
// intervenants, participants. Logique pure, testée dans tests/athlete-at-work.test.js.
//
// Firestore (admin et gestionnaires, règle générale) :
//   workConference/{editionId}      infos, déroulé, intervenants (map par id)
//   workConferenceGuests/{guestId}  un participant, avec editionId ; le public
//                                   peut en créer un (inscription en ligne)
//   siteContent/athleteAtWork       version en ligne de la page d'invitation
//                                   /athlete-at-work, lisible par tous : jamais
//                                   de notes, e-mails ni intervenants non confirmés

const WORK_CONFERENCE_COLLECTION = "workConference";
const WORK_CONFERENCE_GUESTS_COLLECTION = "workConferenceGuests";
const WORK_CONFERENCE_PUBLIC_DOC = ["siteContent", "athleteAtWork"];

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

// Langue parlée sur scène, annoncée aux invités (la page et les e-mails sont en FR et EN).
const SPOKEN_LANGUAGES = [
  { id: "fr", fr: "Français", en: "French" },
  { id: "en", fr: "Anglais", en: "English" },
  { id: "lb", fr: "Luxembourgeois", en: "Luxembourgish" },
  { id: "de", fr: "Allemand", en: "German" },
];

// Thème et texte d'introduction validés par Margot (16/12/2026), proposés tant
// que les infos de l'édition n'ont jamais été enregistrées.
const INITIAL_INFO_BY_EDITION = {
  2027: {
    theme: "Athlete as a Brand",
    intro: "Pourquoi reconnaît-on un athlète avant même le départ ? Et pourquoi fait-on confiance à une entreprise plutôt qu'à une autre ? Athlètes et entreprises construisent leur image avec les mêmes questions. Le 15 janvier, la conférence Athlete@Work les réunit sur scène pour comparer leurs chemins.",
    introEn: "Why do we recognise an athlete before the race has even started? And why do we trust one company more than another? Athletes and companies build their image by asking the same questions. On 15 January, the Athlete@Work conference brings them together on stage to compare their paths.",
    // Une ligne par sujet : les thèmes de la trame de la conférence.
    topics: [
      "Comment naît une image : ce qui se décide, et ce qui se fait tout seul",
      "Ce qu'un athlète choisit de montrer, et ce qu'il garde pour lui",
      "Ce qu'une entreprise et un athlète s'apportent quand ils s'associent",
      "Comment garder la confiance du public quand les résultats ne suivent plus",
      "Un vote du public, puis un temps pour vos questions",
    ].join("\n"),
    topicsEn: [
      "How an image is born: what is decided, and what simply happens",
      "What an athlete chooses to show, and what stays private",
      "What a company and an athlete bring each other when they team up",
      "How to keep the public's trust when results no longer follow",
      "An audience vote, then time for your questions",
    ].join("\n"),
  },
};

// Intervenants connus avant la mise en ligne de la page (Margot, 16/12/2026) :
// seuls les confirmés (Charel Grethen, et Margot à l'animation) sont publics.
// Affichés tant que la liste de l'édition n'a jamais été modifiée à l'écran.
const INITIAL_SPEAKERS_BY_EDITION = {
  2027: {
    "charel-grethen": {
      firstName: "Charel",
      lastName: "Grethen",
      role: "athlete",
      status: "confirmed",
      title: "Finaliste olympique et recordman national du 1500 m",
      titleEn: "Olympic finalist and national record holder over 1500 m",
      bio: "Premier athlète du Luxembourg à avoir eu un agent et des contrats professionnels. À Tokyo, il atteint la finale olympique du 1500 m et établit le record national, 3:32,86. Il a aussi gagné le 1500 m de notre meeting en 2021. Il racontera comment un athlète devient une marque : ce qu'il faut construire, et ce qui vient tout seul.",
      bioEn: "The first track and field athlete in Luxembourg to have an agent and professional contracts. In Tokyo he reached the Olympic 1500 m final and set the national record, 3:32.86. He also won the 1500 m at our meeting in 2021. He will explain how an athlete becomes a brand: what has to be built, and what comes by itself.",
      createdAt: 1,
    },
    "lina-simons": {
      firstName: "Lina",
      lastName: "Simons",
      role: "expert",
      status: "confirmed",
      title: "Agent d'athlètes, fondatrice d'Athlete Management by Lina",
      titleEn: "Athlete representative, founder of Athlete Management by Lina",
      bio: "Agent enregistré auprès de World Athletics, elle accompagne notamment Patrizia Van der Weken, médaillée de bronze mondiale en salle sur 60 m en 2025, et Romell Glave, champion d'Europe 2026 du 100 m. Depuis plusieurs années, elle fait aussi partie de l'organisation du meeting et accueille les athlètes. Elle parlera des coulisses : ce qui fait grandir l'image d'un athlète, et les erreurs à éviter.",
      bioEn: "Registered with World Athletics, she represents athletes including Patrizia Van der Weken, 2025 world indoor bronze medallist over 60 m, and Romell Glave, 2026 European 100 m champion. For several years she has also been on the meeting's organising team, welcoming the athletes. She will take you behind the scenes: what makes an athlete's image grow, and the mistakes to avoid.",
      createdAt: 2,
    },
    "bob-seyler": {
      firstName: "Bob",
      lastName: "Seyler",
      role: "company",
      status: "asked",
      title: "Directeur marketing, CMCM",
      titleEn: "Marketing director, CMCM",
      createdAt: 3,
    },
    "margot-laporte": {
      firstName: "Margot",
      lastName: "Laporte",
      role: "moderator",
      status: "confirmed",
      title: "Communication Manager FLA et Meeting Manager CMCM Luxembourg Indoor Meeting",
      titleEn: "Communication Manager FLA and Meeting Manager CMCM Luxembourg Indoor Meeting",
      createdAt: 4,
    },
  },
};

// Accueil 10:45 comme en 2026 ; 11:00–12:30 d'après le plan com 2027.
const DEFAULT_PROGRAMME = [
  { id: "welcome", time: "10:45", title: "Accueil des participants", titleEn: "Welcome", who: "" },
  { id: "talk", time: "11:00", title: "Conférence", titleEn: "Conference", who: "" },
  { id: "lunch", time: "12:30", title: "Lunch", titleEn: "Lunch", who: "" },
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
    theme: text(source.theme ?? defaults.theme),
    themeEn: text(source.themeEn),
    intro: text(source.intro ?? defaults.intro),
    introEn: text(source.introEn ?? defaults.introEn),
    // Ce que le public va entendre : un sujet par ligne.
    topics: text(source.topics ?? defaults.topics),
    topicsEn: text(source.topicsEn ?? defaults.topicsEn),
    date: text(source.date) || text(defaults.date),
    start: text(source.start) || "11:00",
    end: text(source.end) || "12:30",
    room: text(source.room),
    spokenLanguage: SPOKEN_LANGUAGES.some((item) => item.id === source.spokenLanguage) ? source.spokenLanguage : "fr",
    capacity: capacity > 0 ? capacity : null,
    // Lunch offert après la conférence (comme en 2026) : demandé dans le formulaire.
    lunchOffered: source.lunchOffered !== false,
    notes: text(source.notes),
    programme: (Array.isArray(source.programme) ? source.programme : DEFAULT_PROGRAMME)
      .map((row, index) => ({ id: text(row?.id) || `row-${index}`, time: text(row?.time), title: text(row?.title), titleEn: text(row?.titleEn), who: text(row?.who) })),
  };
}

/** Infos prêtes à enregistrer : lignes vides retirées, déroulé dans l'ordre des heures. */
function cleanConferenceInfo(draft) {
  const info = normalizeConferenceInfo(draft);
  return {
    ...info,
    programme: info.programme
      .filter((row) => row.time || row.title || row.titleEn || row.who)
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
    titleEn: text(data?.titleEn),
    bio: text(data?.bio),
    bioEn: text(data?.bioEn),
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
    firstName: capitalizeFirstName(text(data?.firstName)),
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

// Visuel de la campagne (agence, déc. 2026) : bannière 16:9 en haut de la page
// d'invitation et des e-mails. Dans public/ pour avoir une adresse fixe dans les
// e-mails. Elle porte la date et le lieu : une par édition, rien sinon.
const CONFERENCE_BANNERS = {
  2027: "/visuals/athlete-at-work-2027.jpg",
};

function getConferenceBannerPath(editionId) {
  return CONFERENCE_BANNERS[String(editionId || "").trim()] || "";
}

/** Contenu public de la page d'invitation : intervenants confirmés seulement. */
function buildPublicConferencePage({ editionId, info, speakers, open }) {
  const confirmed = speakers.filter((speaker) => speaker.status === "confirmed");
  const toPublic = (speaker) => ({ name: [speaker.firstName, speaker.lastName].filter(Boolean).join(" "), title: speaker.title, titleEn: speaker.titleEn, bio: speaker.bio, bioEn: speaker.bioEn });
  return {
    editionId,
    open: open === true,
    theme: info.theme,
    themeEn: info.themeEn,
    intro: info.intro,
    introEn: info.introEn,
    topics: info.topics,
    topicsEn: info.topicsEn,
    date: info.date,
    start: info.start,
    end: info.end,
    room: info.room,
    spokenLanguage: info.spokenLanguage,
    lunchOffered: info.lunchOffered,
    programme: info.programme.filter((row) => row.title).map(({ time, title, titleEn }) => ({ time, title, titleEn })),
    speakers: confirmed.filter((speaker) => speaker.role !== "moderator").map(toPublic),
    moderators: confirmed.filter((speaker) => speaker.role === "moderator").map(toPublic),
  };
}

function samePublicPage(online, next) {
  // Firestore ne garde pas l'ordre des champs : on compare champ par champ.
  const stable = (value) => JSON.stringify(value, (key, item) => (
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item
  ));
  return Object.keys(next).every((key) => stable(online?.[key]) === stable(next[key]));
}

/** Texte dans la langue demandée, en français si la traduction manque. */
function pickConferenceText(source, key, language) {
  return (language !== "fr" && source?.[`${key}En`]) || source?.[key] || "";
}

/** « Français » / « French », vide si la page en ligne date d'avant ce champ. */
function getSpokenLanguage(page, language) {
  const found = SPOKEN_LANGUAGES.find((item) => item.id === page?.spokenLanguage);
  return found ? found[language === "fr" ? "fr" : "en"] : "";
}

/** Les sujets annoncés, un par ligne dans le formulaire. */
function listConferenceTopics(page, language) {
  return pickConferenceText(page, "topics", language).split("\n").map(text).filter(Boolean);
}

function formatConferenceDate(iso, language) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  const label = new Date(`${iso}T12:00:00`).toLocaleDateString(language === "fr" ? "fr-FR" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return label.replace(",", "");
}

/** « 11h00 » en français, « 11:00 » en anglais. */
function formatConferenceTime(value, language) {
  return language === "fr" ? text(value).replace(":", "h") : text(value);
}

function getConferencePlace(page) {
  return [text(page?.room), "Coque, Luxembourg"].filter(Boolean).join(", ");
}

/** Le participant qui correspond à un invité VIP : même nom, sinon même e-mail s'il n'a pas de nom. */
function findInvitationGuest(invitation, guests) {
  const email = text(invitation.email).toLowerCase();
  const name = guestNameKey(invitation);
  if (name !== "|") return guests.find((guest) => guestNameKey(guest) === name) || null;
  return (email && guests.find((guest) => guest.email === email)) || null;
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
  INITIAL_INFO_BY_EDITION,
  SPEAKER_ROLES,
  SPEAKER_STATUSES,
  WORK_CONFERENCE_COLLECTION,
  WORK_CONFERENCE_GUESTS_COLLECTION,
  WORK_CONFERENCE_PUBLIC_DOC,
  buildPublicConferencePage,
  cleanConferenceInfo,
  countGuests,
  findInvitationGuest,
  fold,
  formatConferenceDate,
  formatConferenceTime,
  fridayBefore,
  getConferenceBannerPath,
  getConferencePlace,
  isSameGuest,
  listConferenceTopics,
  getSpokenLanguage,
  SPOKEN_LANGUAGES,
  listSpeakers,
  normalizeConferenceInfo,
  normalizeGuest,
  normalizeSpeaker,
  parseRegistrationRows,
  pendingInitialSpeakers,
  pickConferenceText,
  planGuestImport,
  samePublicPage,
};
