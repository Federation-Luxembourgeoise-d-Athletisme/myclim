// Questionnaire spectateurs (édition 2027) : une seule définition pour la page
// publique /survey (version complète, EN / FR / DE), l'écran enquêteur
// (version courte, questions marquées « short ») et la page Durabilité
// (résultats, export). Les réponses sont enregistrées avec des codes stables
// (« car », « bike »…) : on peut corriger un libellé sans toucher aux données.
// Plan et maquette : design/spectator-survey/.

export const SURVEY_LANGS = ["en", "fr", "de"];

const T = (en, fr, de) => ({ en, fr, de });

export function pickText(text, lang) {
  if (!text) return "";
  if (typeof text === "string") return text;
  return text[lang] || text.en || "";
}

// Langue de départ : celle du téléphone si on la propose, sinon l'anglais.
export function detectSurveyLang(languages = []) {
  for (const value of languages) {
    const code = String(value || "").slice(0, 2).toLowerCase();
    if (SURVEY_LANGS.includes(code)) return code;
  }
  return "en";
}

const YES = T("Yes", "Oui", "Ja");
const NO = T("No", "Non", "Nein");
const PNS = T("Prefer not to say", "Je préfère ne pas répondre", "Keine Angabe");
const NONE = T("None of these", "Rien de tout ça", "Nichts davon");
const AGREE_LO = T("Strongly disagree", "Pas du tout d'accord", "Gar nicht");
const AGREE_HI = T("Strongly agree", "Tout à fait d'accord", "Voll und ganz");

export const SOFT_MOBILITY_MODES = ["walk", "bike", "pt"];

const MODE_OPTIONS = [
  ["walk", T("Walk", "À pied", "Zu Fuß"), "Walk"],
  ["bike", T("Bike / e-bike / scooter", "Vélo / vélo électrique / trottinette", "Fahrrad / E-Bike / Roller"), "Bike / scooter"],
  ["pt", T("Public transport (bus, tram, train)", "Transports en commun (bus, tram, train)", "Öffentliche Verkehrsmittel (Bus, Tram, Zug)"), "Bus / tram / train"],
  ["car", T("Car", "Voiture", "Auto"), "Car"],
  ["taxi", T("Taxi / ride-hailing", "Taxi / VTC", "Taxi / Fahrdienst"), "Taxi"],
  ["moto", T("Motorbike", "Moto", "Motorrad"), "Motorbike"],
  ["plane", T("Plane, then local transport", "Avion, puis transport local", "Flugzeug, dann vor Ort"), "Plane"],
  ["other", T("Other", "Autre", "Andere"), "Other"],
];

// Ce que le public peut remarquer (pas les fontaines à eau : réservées aux bénévoles).
const NOTICE_OPTIONS = [
  ["cups", T("Reusable cups and tableware", "Gobelets et vaisselle réutilisables", "Mehrwegbecher und -geschirr"), "Reusable cups"],
  ["bins", T("Waste sorting bins", "Poubelles de tri", "Mülltrennung"), "Sorting bins"],
  ["food", T("Plant-based or local food", "Nourriture végétale ou locale", "Pflanzliches oder regionales Essen"), "Plant-based / local food"],
];

const opt = ([value, label, short]) => ({ value, label, short });
const opts = (list) => list.map(opt);
const simple = (pairs) => pairs.map(([value, label, short]) => ({ value, label, short }));
const scaleOptions = [1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }));

/**
 * Question :
 *  id, type: single | multi | scale | text | textarea
 *  label (EN/FR/DE), options [{ value, label, short? }] ou fonction(answers)
 *  show(answers) : condition d'affichage (sous-question)
 *  sub : affichée en retrait sous la question mère
 *  layout : "row" (boutons sur une ligne) | "cols2"
 *  none : valeur exclusive « aucun » d'une question à choix multiples
 *  short : reprise dans la version enquêteur, avec shortLabel (anglais, lu à voix haute)
 *  report : libellé court en français pour la page Durabilité et l'export
 */
export const SURVEY_SECTIONS = [
  {
    id: "trip",
    title: T("Your trip today", "Votre trajet aujourd'hui", "Ihre Anreise heute"),
    report: "Trajet",
    questions: [
      {
        id: "from", type: "single", layout: "cols2", short: true, report: "D'où venez-vous ?",
        label: T("Where did you travel from today?", "D'où venez-vous aujourd'hui ?", "Von wo sind Sie heute angereist?"),
        shortLabel: "Where did you travel from today?",
        options: simple([
          ["lu", T("Luxembourg", "Luxembourg", "Luxemburg"), "Luxembourg"],
          ["fr", T("France", "France", "Frankreich"), "France"],
          ["be", T("Belgium", "Belgique", "Belgien"), "Belgium"],
          ["de", T("Germany", "Allemagne", "Deutschland"), "Germany"],
          ["oth", T("Another country", "Autre pays", "Anderes Land"), "Other"],
        ]),
      },
      {
        id: "postcode", type: "text", sub: true, maxLength: 12, placeholder: "L-1234", report: "Code postal",
        show: (a) => a.from === "lu",
        label: T("Postcode (optional)", "Code postal (facultatif)", "Postleitzahl (optional)"),
      },
      {
        id: "mode", type: "single", short: true, report: "Moyen de transport principal",
        label: T("How did you mainly travel to the Coque?", "Comment êtes-vous venu principalement à la Coque ?", "Wie sind Sie hauptsächlich zur Coque gekommen?"),
        shortLabel: "How did you mainly travel here?",
        options: opts(MODE_OPTIONS),
      },
      {
        id: "carPeople", type: "single", layout: "row", sub: true, short: true, report: "Personnes dans la voiture",
        show: (a) => a.mode === "car",
        label: T("How many people, including you, were in the car?", "Combien de personnes, vous compris, étaient dans la voiture ?", "Wie viele Personen, Sie eingeschlossen, waren im Auto?"),
        shortLabel: "How many in the car, including you?",
        options: ["1", "2", "3", "4", "5"].map((value) => ({ value, label: value === "5" ? "5+" : value })),
      },
      {
        id: "bikePark", type: "single", sub: true, short: true, report: "Parking vélos utilisé",
        show: (a) => a.mode === "bike",
        label: T("Did you use the bike parking?", "Avez-vous utilisé le parking vélos ?", "Haben Sie den Fahrradparkplatz genutzt?"),
        shortLabel: "Did you use the bike parking?",
        options: simple([
          ["y", YES, "Yes"], ["n", NO, "No"],
          ["dk", T("I didn't know there was one", "Je ne savais pas qu'il existait", "Wusste nicht, dass es einen gibt"), "Didn't know"],
        ]),
      },
      {
        id: "info", type: "single", layout: "row", short: true, report: "Info transport vue avant de venir",
        label: T(
          "Before coming, did you see information on how to get here by public transport, on foot or by bike?",
          "Avant de venir, avez-vous vu des informations pour venir en transports en commun, à pied ou à vélo ?",
          "Haben Sie vor der Anreise Informationen gesehen, wie man mit Bus und Bahn, zu Fuß oder mit dem Rad hierherkommt?",
        ),
        shortLabel: "Before coming, did you see info on getting here by bus, tram, on foot or by bike?",
        options: simple([["y", YES, "Yes"], ["n", NO, "No"]]),
      },
      {
        id: "infoEffect", type: "single", layout: "row", sub: true, report: "Cette info a changé le trajet",
        show: (a) => a.info === "y",
        label: T("Did it change how you travelled?", "Cela a-t-il changé votre façon de venir ?", "Hat das Ihre Anreise beeinflusst?"),
        options: simple([
          ["lot", T("A lot", "Beaucoup", "Stark")],
          ["little", T("A little", "Un peu", "Etwas")],
          ["no", T("Not at all", "Pas du tout", "Gar nicht")],
        ]),
      },
    ],
  },
  {
    id: "actions",
    title: T("Our sustainability actions", "Nos actions durables", "Unsere Nachhaltigkeitsmaßnahmen"),
    report: "Actions durables",
    questions: [
      {
        id: "knew", type: "single", layout: "row", report: "Connaissaient nos engagements",
        label: T(
          "Before today, did you know the meeting makes sustainability commitments?",
          "Avant aujourd'hui, saviez-vous que le meeting prend des engagements pour la durabilité ?",
          "Wussten Sie vor heute, dass sich das Meeting für Nachhaltigkeit engagiert?",
        ),
        options: simple([["y", YES], ["n", NO]]),
      },
      {
        id: "where", type: "multi", sub: true, report: "Où ils en ont entendu parler",
        show: (a) => a.knew === "y",
        label: T("Where did you hear about them?", "Où en avez-vous entendu parler ?", "Wo haben Sie davon erfahren?"),
        options: simple([
          ["web", T("Event website", "Site du meeting", "Website des Meetings")],
          ["social", T("Social media", "Réseaux sociaux", "Soziale Medien")],
          ["mail", T("E-mail or ticket", "E-mail ou billet", "E-Mail oder Ticket")],
          ["posters", T("Posters / roll-ups", "Affiches / roll-ups", "Plakate / Roll-ups")],
          ["announce", T("Announcements in the arena", "Annonces dans la salle", "Durchsagen in der Halle")],
          ["ambass", T("Athlete ambassadors", "Athlètes ambassadeurs", "Athleten-Botschafter")],
          ["cmcm", T("CMCM stand", "Stand CMCM", "CMCM-Stand")],
          ["other", T("Other", "Autre", "Andere")],
        ]),
      },
      {
        id: "noticed", type: "multi", none: "none", short: true, report: "Remarqué",
        label: T("Which of these did you notice today?", "Qu'avez-vous remarqué aujourd'hui ?", "Was ist Ihnen heute aufgefallen?"),
        shortLabel: "Which of these have you noticed so far?",
        options: [...opts(NOTICE_OPTIONS), { value: "none", label: NONE, short: "None" }],
      },
      {
        id: "used", type: "multi", sub: true, report: "Utilisé",
        show: (a) => (a.noticed || []).some((value) => value !== "none"),
        label: T("Which of them did you use?", "Lesquels avez-vous utilisés ?", "Was davon haben Sie genutzt?"),
        options: (a) => opts(NOTICE_OPTIONS).filter((o) => (a.noticed || []).includes(o.value)),
        allOptions: opts(NOTICE_OPTIONS),
      },
      {
        id: "air", type: "single", layout: "row", report: "Info qualité de l'air vue",
        label: T("Did you see information about air quality at the event?", "Avez-vous vu des informations sur la qualité de l'air pendant l'événement ?", "Haben Sie bei der Veranstaltung Informationen zur Luftqualität gesehen?"),
        options: simple([["y", YES], ["n", NO]]),
      },
      {
        id: "airAware", type: "scale", sub: true, report: "Conscience transport → qualité de l'air (1–5)",
        show: (a) => a.air === "y",
        label: T(
          "How aware are you now of how travel choices affect air quality?",
          "Dans quelle mesure savez-vous maintenant que vos choix de transport influencent la qualité de l'air ?",
          "Wie bewusst ist Ihnen jetzt, wie Ihre Verkehrsmittelwahl die Luftqualität beeinflusst?",
        ),
        low: T("Not at all", "Pas du tout", "Gar nicht"), high: T("Very", "Tout à fait", "Sehr"),
      },
    ],
  },
  {
    id: "after",
    title: T("After today", "Après aujourd'hui", "Nach heute"),
    report: "Après aujourd'hui",
    questions: [
      {
        id: "daily", type: "multi", none: "none", report: "Plus enclin au quotidien à…",
        label: T(
          "Has the event made you more likely to do any of these in daily life?",
          "Grâce à l'événement, avez-vous davantage envie de faire l'une de ces choses au quotidien ?",
          "Hat die Veranstaltung Sie motiviert, im Alltag eines davon zu tun?",
        ),
        options: simple([
          ["active", T("Use public transport, walk or cycle", "Prendre les transports en commun, marcher ou pédaler", "Bus und Bahn nutzen, zu Fuß gehen oder Rad fahren")],
          ["plastic", T("Use less single-use plastic", "Utiliser moins de plastique jetable", "Weniger Einwegplastik verwenden")],
          ["sort", T("Sort my waste", "Trier mes déchets", "Meinen Müll trennen")],
          ["food", T("Choose plant-based or local food", "Manger végétal ou local", "Pflanzlich oder regional essen")],
          ["none", NONE],
        ]),
      },
    ],
  },
  {
    id: "comfort",
    title: T("Your comfort at the event", "Votre confort pendant l'événement", "Ihr Komfort bei der Veranstaltung"),
    report: "Confort & accueil",
    questions: [
      {
        id: "access", type: "single", report: "Besoin d'accessibilité",
        label: T(
          "Do you, or anyone with you, have an access need (mobility, vision, hearing, other)?",
          "Vous-même ou une personne qui vous accompagne avez-vous un besoin d'accessibilité (mobilité, vue, audition, autre) ?",
          "Haben Sie oder eine Begleitperson einen besonderen Zugangsbedarf (Mobilität, Sehen, Hören, anderes)?",
        ),
        options: simple([["y", YES], ["n", NO], ["pns", PNS]]),
      },
      {
        id: "ease", type: "scale", report: "Facilité pour s'orienter (1–5)",
        label: T(
          "How easy was it to find your way around the venue (entrances, seats, toilets, signs)?",
          "Était-il facile de vous orienter dans la salle (entrées, places, toilettes, panneaux) ?",
          "Wie leicht fanden Sie sich in der Halle zurecht (Eingänge, Plätze, Toiletten, Schilder)?",
        ),
        low: T("Very hard", "Très difficile", "Sehr schwer"), high: T("Very easy", "Très facile", "Sehr leicht"),
      },
      {
        id: "easeHow", type: "textarea", sub: true, maxLength: 1000, report: "Ce qui faciliterait l'orientation",
        show: (a) => Number(a.ease) > 0 && Number(a.ease) <= 3,
        label: T("What would make it easier?", "Qu'est-ce qui faciliterait les choses ?", "Was würde es einfacher machen?"),
      },
      {
        id: "welcome", type: "scale", report: "« Accueil chaleureux et respectueux » (1–5)",
        intro: T("Do you agree?", "Êtes-vous d'accord ?", "Stimmen Sie zu?"),
        label: T("“I felt welcome and respected here.”", "« Ici, l'accueil a été chaleureux et respectueux. »", "„Ich habe mich hier willkommen und respektiert gefühlt.“"),
        low: AGREE_LO, high: AGREE_HI,
      },
      {
        id: "report", type: "scale", report: "« On savait comment signaler un problème » (1–5)",
        label: T(
          "“It was clear how to report discrimination or raise a concern.”",
          "« On savait clairement comment signaler une discrimination ou un problème. »",
          "„Es war klar, wie man Diskriminierung oder ein Anliegen melden kann.“",
        ),
        low: AGREE_LO, high: AGREE_HI,
      },
    ],
  },
  {
    id: "athletics",
    title: T("You and athletics", "Vous et l'athlétisme", "Sie und die Leichtathletik"),
    report: "Athlétisme",
    questions: [
      {
        id: "practice", type: "single", report: "Pratique l'athlétisme ou la course",
        label: T("Do you do athletics or running?", "Faites-vous de l'athlétisme ou de la course à pied ?", "Betreiben Sie Leichtathletik oder Laufsport?"),
        options: simple([
          ["club", T("Yes, in a club", "Oui, en club", "Ja, im Verein")],
          ["fun", T("Yes, for fun", "Oui, en loisir", "Ja, als Hobby")],
          ["no", NO],
        ]),
      },
      {
        id: "inspired", type: "single", layout: "row", report: "Envie de bouger plus",
        label: T(
          "Did the event make you want to do athletics or be more active?",
          "L'événement vous a-t-il donné envie de faire de l'athlétisme ou de bouger plus ?",
          "Hat die Veranstaltung Ihnen Lust gemacht, Leichtathletik zu betreiben oder aktiver zu sein?",
        ),
        options: simple([["y", YES], ["maybe", T("Maybe", "Peut-être", "Vielleicht")], ["n", NO]]),
      },
      {
        id: "clubsInfo", type: "single", layout: "row", report: "Info clubs / santé vue",
        label: T(
          "Did you see information about local clubs or the health benefits of athletics?",
          "Avez-vous vu des informations sur les clubs locaux ou les bienfaits de l'athlétisme pour la santé ?",
          "Haben Sie Informationen über lokale Vereine oder die Vorteile der Leichtathletik für die Gesundheit gesehen?",
        ),
        options: simple([["y", YES], ["n", NO]]),
      },
    ],
  },
  {
    id: "about",
    title: T("About you", "À propos de vous", "Über Sie"),
    report: "Profil",
    questions: [
      {
        id: "age", type: "single", layout: "cols2", short: true, report: "Tranche d'âge",
        label: T("Age group", "Tranche d'âge", "Altersgruppe"),
        shortLabel: "Age group (show the screen)",
        options: simple([
          ["u16", T("Under 16", "Moins de 16 ans", "Unter 16"), "<16"],
          ["16", T("16–24", "16–24", "16–24"), "16–24"],
          ["25", T("25–34", "25–34", "25–34"), "25–34"],
          ["35", T("35–49", "35–49", "35–49"), "35–49"],
          ["50", T("50–64", "50–64", "50–64"), "50–64"],
          ["65", T("65+", "65+", "65+"), "65+"],
          ["pns", PNS, "—"],
        ]),
      },
      {
        id: "gender", type: "single", layout: "cols2", report: "Genre",
        label: T("Gender", "Genre", "Geschlecht"),
        options: simple([
          ["w", T("Woman", "Femme", "Frau")],
          ["m", T("Man", "Homme", "Mann")],
          ["x", T("Another", "Autre", "Divers")],
          ["pns", PNS],
        ]),
      },
      {
        id: "idea", type: "textarea", maxLength: 1000, report: "Idées pour un meeting plus durable",
        label: T("Any idea to make the meeting more sustainable?", "Une idée pour rendre le meeting plus durable ?", "Haben Sie eine Idee, wie das Meeting nachhaltiger werden kann?"),
      },
    ],
  },
];

export const SURVEY_QUESTIONS = SURVEY_SECTIONS.flatMap((section) => section.questions.map((question) => ({ ...question, sectionId: section.id })));
const QUESTIONS_BY_ID = Object.fromEntries(SURVEY_QUESTIONS.map((question) => [question.id, question]));

export function getSurveyQuestion(id) {
  return QUESTIONS_BY_ID[id] || null;
}

export function isQuestionVisible(question, answers = {}) {
  return !question.show || Boolean(question.show(answers));
}

export function questionOptions(question, answers = {}) {
  if (typeof question.options === "function") return question.options(answers);
  return question.options || (question.type === "scale" ? scaleOptions : []);
}

// Toutes les options possibles (pour les résultats, même celles filtrées à l'écran).
export function allQuestionOptions(question) {
  if (question.allOptions) return question.allOptions;
  return questionOptions(question, {});
}

// Choix d'une option : bascule en choix unique, ajout/retrait en choix
// multiples, « aucun » exclusif. Vide les sous-questions qui ne s'affichent
// plus.
export function toggleSurveyAnswer(answers, question, value) {
  const next = { ...answers };
  if (question.type === "multi") {
    const current = Array.isArray(next[question.id]) ? next[question.id] : [];
    let updated;
    if (current.includes(value)) updated = current.filter((item) => item !== value);
    else if (question.none && value === question.none) updated = [value];
    else updated = [...current.filter((item) => item !== question.none), value];
    if (updated.length) next[question.id] = updated;
    else delete next[question.id];
  } else if (next[question.id] === value) {
    delete next[question.id];
  } else {
    next[question.id] = value;
  }
  return pruneHiddenAnswers(next);
}

export function pruneHiddenAnswers(answers) {
  const next = { ...answers };
  // Deux passes : une sous-question peut dépendre d'une autre sous-question.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const question of SURVEY_QUESTIONS) {
      if (!(question.id in next)) continue;
      if (!isQuestionVisible(question, next)) {
        delete next[question.id];
        continue;
      }
      if (question.id === "used") {
        const allowed = questionOptions(question, next).map((o) => o.value);
        const kept = (next.used || []).filter((value) => allowed.includes(value));
        if (kept.length) next.used = kept;
        else delete next.used;
      }
    }
  }
  return next;
}

// Réponses prêtes à enregistrer : seulement les questions connues, visibles,
// avec des valeurs autorisées et des textes coupés à leur longueur maximale.
// `onlyIds` limite aux questions de la version enquêteur.
export function cleanSurveyAnswers(answers = {}, onlyIds = null) {
  const clean = {};
  const source = pruneHiddenAnswers(answers || {});
  for (const question of SURVEY_QUESTIONS) {
    if (onlyIds && !onlyIds.includes(question.id)) continue;
    const value = source[question.id];
    if (value == null || value === "") continue;
    if (question.type === "text" || question.type === "textarea") {
      const text = String(value).trim().slice(0, question.maxLength || 1000);
      if (text) clean[question.id] = text;
    } else if (question.type === "scale") {
      const n = Number(value);
      if (Number.isInteger(n) && n >= 1 && n <= 5) clean[question.id] = n;
    } else {
      const allowed = allQuestionOptions(question).map((o) => o.value);
      if (question.type === "multi") {
        const list = (Array.isArray(value) ? value : []).filter((item) => allowed.includes(item));
        if (list.length) clean[question.id] = [...new Set(list)];
      } else if (allowed.includes(value)) {
        clean[question.id] = value;
      }
    }
  }
  return clean;
}

// ── Version courte (enquêteur) ──────────────────────────────────────────────
export const INTERVIEWER_QUESTION_IDS = SURVEY_QUESTIONS.filter((question) => question.short).map((question) => question.id);

export const INTERVIEWER_MOMENTS = [
  { value: "before", label: "Before the races", report: "Avant les courses" },
  { value: "during", label: "During the races", report: "Pendant les courses" },
  { value: "after", label: "After the races", report: "Après les courses" },
];

export const INTERVIEWER_PLACES = [
  { value: "queue", label: "Entrance queue", report: "File d'entrée" },
  { value: "hall", label: "Hall", report: "Hall" },
  { value: "bar", label: "Bar", report: "Bar" },
  { value: "stands", label: "Stands (seats)", report: "Tribunes" },
];

export const INTERVIEWER_SCRIPT = {
  intro: "Hi! We're doing a 1-minute anonymous survey for the meeting's sustainability. May I ask you 5 quick questions?",
  outro: "Thanks! If you have 3 more minutes, here's the full survey.",
  outroAction: "Give the QR card",
};

export const SURVEY_UI = {
  brand: T("Spectator survey", "Questionnaire spectateurs", "Zuschauerumfrage"),
  intro: T("Thank you for coming!", "Merci de votre visite !", "Danke für Ihren Besuch!"),
  introText: T(
    "This anonymous survey takes about 3 minutes and helps us make the meeting more sustainable.",
    "Ce questionnaire anonyme prend environ 3 minutes et nous aide à rendre le meeting plus durable.",
    "Diese anonyme Umfrage dauert etwa 3 Minuten und hilft uns, das Meeting nachhaltiger zu machen.",
  ),
  optional: T("All questions are optional.", "Toutes les questions sont facultatives.", "Alle Fragen sind freiwillig."),
  start: T("Start", "Commencer", "Starten"),
  next: T("Next", "Suivant", "Weiter"),
  back: T("Back", "Retour", "Zurück"),
  send: T("Send", "Envoyer", "Absenden"),
  sending: T("Sending…", "Envoi…", "Wird gesendet…"),
  part: T("Part {n} of {total}", "Partie {n} sur {total}", "Teil {n} von {total}"),
  multi: T("Several answers possible", "Plusieurs réponses possibles", "Mehrere Antworten möglich"),
  thanks: T("Thank you!", "Merci !", "Danke!"),
  thanksText: T("See you next year at the Coque.", "À l'année prochaine à la Coque.", "Bis nächstes Jahr in der Coque."),
  already: T("You have already answered on this phone. Thank you!", "Vous avez déjà répondu sur ce téléphone. Merci !", "Sie haben auf diesem Telefon bereits geantwortet. Danke!"),
  answerAgain: T("Answer for someone else", "Répondre pour une autre personne", "Für eine andere Person antworten"),
  closed: T("The survey is closed. Thank you for your interest!", "Le questionnaire est fermé. Merci de votre intérêt !", "Die Umfrage ist geschlossen. Danke für Ihr Interesse!"),
  error: T("Your answers could not be sent. Please try again.", "Vos réponses n'ont pas pu être envoyées. Réessayez.", "Ihre Antworten konnten nicht gesendet werden. Bitte erneut versuchen."),
  loading: T("Loading…", "Chargement…", "Wird geladen…"),
  website: T("Back to the meeting website", "Retour au site du meeting", "Zur Website des Meetings"),
};

// ── Résultats (page Durabilité) ─────────────────────────────────────────────

// Comptage par question : [{ question, total, rows: [{ value, label, count }] }]
// `total` = nombre de réponses qui ont répondu à cette question (pour un choix
// multiple, le % se lit « part des répondants qui ont coché »).
export function tallySurvey(responses = []) {
  return SURVEY_QUESTIONS
    .filter((question) => question.type !== "text" && question.type !== "textarea")
    .map((question) => {
      const counts = new Map();
      let total = 0;
      for (const response of responses) {
        const value = response?.answers?.[question.id];
        if (value == null) continue;
        total += 1;
        const values = Array.isArray(value) ? value : [value];
        for (const item of values) counts.set(item, (counts.get(item) || 0) + 1);
      }
      const rows = allQuestionOptions(question).map((option) => ({
        value: option.value,
        label: option.label,
        count: counts.get(option.value) || 0,
      }));
      return { question, total, rows };
    });
}

function share(part, total) {
  return total ? Math.round((part / total) * 100) : null;
}

// Chiffres clés pour le rapport ABW. La mobilité douce se calcule sur les
// réponses des enquêteurs (échantillon pris au hasard) quand il y en a.
export function surveyKpis(responses = []) {
  const interviews = responses.filter((response) => response?.source === "interviewer");
  const online = responses.filter((response) => response?.source !== "interviewer");
  const mobilityBase = (interviews.length ? interviews : responses).filter((response) => response?.answers?.mode);
  const soft = mobilityBase.filter((response) => SOFT_MOBILITY_MODES.includes(response.answers.mode)).length;
  const cars = responses.map((response) => Number(response?.answers?.carPeople)).filter((n) => n > 0);
  const knewBase = responses.filter((response) => response?.answers?.knew);
  const airBase = responses.filter((response) => response?.answers?.air);
  return {
    total: responses.length,
    interviews: interviews.length,
    online: online.length,
    softMobility: share(soft, mobilityBase.length),
    softMobilityBase: interviews.length ? "interviewer" : "all",
    carOccupancy: cars.length ? Math.round((cars.reduce((sum, n) => sum + n, 0) / cars.length) * 10) / 10 : null,
    knew: share(knewBase.filter((response) => response.answers.knew === "y").length, knewBase.length),
    air: share(airBase.filter((response) => response.answers.air === "y").length, airBase.length),
  };
}

// ── Feedback live (écran TV) ────────────────────────────────────────────────

export const FEEDBACK_QUESTION = T(
  "What's your recommendation or feedback on the meeting organisation?",
  "Quelle est votre recommandation ou votre avis sur l'organisation du meeting\u00a0?",
  "Welche Empfehlung oder welches Feedback haben Sie zur Organisation des Meetings?",
);

export const FEEDBACK_UI = {
  hint: T("In a few words — your answer appears on the screen!", "En quelques mots — votre réponse s'affiche sur l'écran !", "In wenigen Worten — Ihre Antwort erscheint auf dem Bildschirm!"),
  placeholder: T("e.g. Great atmosphere, more food choice", "ex. Super ambiance, plus de choix à manger", "z. B. Tolle Stimmung, mehr Essensauswahl"),
  send: T("Send", "Envoyer", "Absenden"),
  sending: T("Sending…", "Envoi…", "Wird gesendet…"),
  done: T("Thanks! Look at the screen 👀", "Merci ! Regardez l'écran 👀", "Danke! Schauen Sie auf den Bildschirm 👀"),
  more: T("3 more minutes? Take the full survey →", "3 minutes de plus ? Répondez au questionnaire complet →", "Noch 3 Minuten? Zur vollständigen Umfrage →"),
  again: T("Send another answer", "Envoyer une autre réponse", "Weitere Antwort senden"),
  limit: T("Thanks for all your answers!", "Merci pour toutes vos réponses !", "Danke für all Ihre Antworten!"),
  title: T("Your feedback", "Votre avis", "Ihr Feedback"),
};
