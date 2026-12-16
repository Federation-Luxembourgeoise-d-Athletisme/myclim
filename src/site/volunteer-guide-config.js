// Guide des bénévoles (/volunteer-roadbook, adresse imprimée sur les badges).
// Il ne dit que ce qui vaut pour tous : équipe, horaire, chef d'équipe et
// consignes de chacun sont déjà dans « Mes affectations ». Le document
// (siteContent) est lisible par tout le monde, même en brouillon : aucun nom,
// aucun numéro privé. Source du contenu de départ : doc du dimanche 2027.

export const VOLUNTEER_GUIDE_DOC_ID = "volunteerGuide";

// Ordre de la page : le badge se scanne pendant le meeting, donc l'urgence
// d'abord. needsText : une ligne sans texte n'est pas affichée.
export const VOLUNTEER_GUIDE_SECTIONS = [
  { key: "urgent", title: { fr: "En cas de problème", en: "If something goes wrong" }, needsText: true },
  { key: "day", title: { fr: "Votre dimanche", en: "Your Sunday" }, timed: true },
  { key: "public", title: { fr: "Le public vous demande…", en: "Visitors will ask you…" }, needsText: true },
  { key: "rules", title: { fr: "Les règles pour tous", en: "Rules for everyone" }, needsText: true },
  { key: "before", title: { fr: "Avant de venir", en: "Before you come" }, needsText: true },
];

const item = (id, icon, titleFr, titleEn, textFr = "", textEn = "", extra = {}) => ({
  id,
  icon,
  time: "",
  link: "",
  title: { fr: titleFr, en: titleEn },
  text: { fr: textFr, en: textEn },
  ...extra,
});

export const DEFAULT_VOLUNTEER_GUIDE = {
  status: "draft",
  sections: {
    urgent: [
      item(
        "medical", "🩺", "Quelqu'un se sent mal", "Someone is unwell",
        "Prévenez tout de suite votre chef d'équipe : il appelle l'équipe médicale.\nPoste de secours : au niveau de la piste.\nSi c'est grave, appelez le 112 et envoyez quelqu'un accueillir l'ambulance à l'entrée.",
        "Tell your team leader right away: they call the medical team.\nFirst aid: at track level.\nIf it is serious, call 112 and send someone to meet the ambulance at the entrance.",
        { link: "tel:112" },
      ),
      item(
        "child", "🧒", "Un enfant est perdu", "A child is lost",
        "Vous trouvez un enfant seul : restez avec lui et amenez-le au desk 1, à l'entrée. Prévenez votre chef d'équipe.\nNe le confiez à personne vous-même : le desk s'en charge.\nUn parent cherche son enfant : notez le prénom, l'âge, les vêtements et le dernier endroit où il a été vu, puis prévenez votre chef d'équipe.",
        "You find a child alone: stay with them and take them to desk 1 at the entrance. Tell your team leader.\nDo not hand the child over yourself: the desk takes care of it.\nA parent is looking for a child: note the first name, age, clothes and last place seen, then tell your team leader.",
      ),
      item(
        "evacuation", "🚨", "Évacuation", "Evacuation",
        "Suivez le personnel de la Coque.\nNe prenez pas l'ascenseur.\nPoint de rassemblement : le parc public, près du parking Coque 01.",
        "Follow the Coque staff.\nDo not use the lifts.\nMeeting point: the public park, next to the Coque 01 car park.",
      ),
      item(
        "bag", "🎒", "Sac abandonné ou situation à risque", "Unattended bag or unsafe situation",
        "N'y touchez pas et prévenez votre chef d'équipe.",
        "Do not touch it and tell your team leader.",
      ),
      item(
        "respect", "🤝", "Harcèlement ou discrimination", "Harassment or discrimination",
        "Tolérance zéro. Parlez-en à votre chef d'équipe ou écrivez à events@fla.lu.",
        "Zero tolerance. Talk to your team leader or write to events@fla.lu.",
      ),
    ],
    day: [
      item("arrival", "👋", "Arrivée au desk bénévoles", "Arrival at the volunteers' desk", "Badge, t-shirt, puis dépôt des affaires à l'espace bénévoles.", "Badge, T-shirt, then leave your things in the volunteers' area.", { time: "09:45" }),
      item("meeting", "🎤", "Réunion générale à l'amphithéâtre", "General meeting in the amphitheatre", "Pour tous les bénévoles.", "For all volunteers.", { time: "10:30" }),
      item("briefing", "📋", "Briefing de votre équipe", "Your team briefing", "Avec votre chef d'équipe : poste, horaires, consignes.", "With your team leader: position, times, instructions.", { time: "11:00" }),
      item("lunch", "🍽️", "Repas des bénévoles", "Volunteers' lunch", "Laissez l'espace rangé : il sert d'échauffement l'après-midi.", "Please leave the area tidy: it becomes a warm-up area in the afternoon.", { time: "12:00" }),
      item("kids", "🏃", "Entrée des enfants U12/U14", "U12/U14 children arrive", "", "", { time: "13:30" }),
      item("doors", "🚪", "Ouverture au public", "Doors open to the public", "", "", { time: "14:00" }),
      item("preprogramme", "⏱️", "Début du pré-programme", "Pre-programme starts", "", "", { time: "14:41" }),
      item("main", "⭐", "Début du meeting international", "International meeting starts", "", "", { time: "16:08" }),
      item("end", "🧹", "Fin de la journée", "End of the day", "Chacun range son poste avant de partir.", "Please tidy your position before leaving.", { time: "19:00" }),
    ],
    public: [
      item("programme", "📅", "C'est quand, la prochaine course ?", "When is the next race?", "Tout l'horaire est en ligne.", "The full timetable is online.", { link: "/programme" }),
      item("results", "⏱️", "Où voir les résultats ?", "Where are the results?", "Sur le téléphone, en direct.", "Live, on their phone.", { link: "/live-results" }),
      item("tickets", "🎟️", "Combien coûte l'entrée ?", "How much is a ticket?", "Adulte : 15 € sur place.\nMoins de 18 ans : gratuit, mais il faut retirer un ticket enfant au desk.", "Adult: €15 at the door.\nUnder 18: free, but they must collect a child ticket at the desk."),
      item("food", "🥨", "Où manger et boire ?", "Where can I eat and drink?", "À la buvette, avec une carte de consommation. Elle ne s'achète pas aux desks de l'entrée.", "At the bar, with a drinks card. It is not sold at the entrance desks.", { link: "/menu" }),
      item("access", "♿", "Y a-t-il un accès sans marches ?", "Is there step-free access?", "Oui, pour les fauteuils et les poussettes. Votre chef d'équipe vous indique le chemin.", "Yes, for wheelchairs and pushchairs. Your team leader will show you the way."),
      item("feedback", "💬", "Où donner mon avis ?", "Where can I give feedback?", "À l'écran feedback : il suffit de scanner le QR code.", "At the feedback screen: just scan the QR code."),
    ],
    rules: [
      item("badge", "🪪", "Badge visible toute la journée", "Badge visible all day", "Au dos : les zones où vous pouvez aller.", "On the back: the zones you can enter."),
      item("zones", "🚫", "Piste et échauffement réservés", "Track and warm-up are restricted", "Seulement pour les athlètes, les coachs, le staff et les équipes qui y travaillent.", "Only for athletes, coaches, staff and the teams working there."),
      item("waste", "♻️", "Trois poubelles", "Three bins", "Papier, Valorlux (emballages, canettes), déchets résiduels.", "Paper, Valorlux (packaging, cans), general waste."),
    ],
    before: [
      item("place", "📍", "Dimanche 17 janvier, entre 9h45 et 10h00", "Sunday 17 January, between 9:45 and 10:00", "Coque, 2 rue Léon Hengen, L-1745 Kirchberg.\nLes transports publics sont gratuits : arrêt de tram Coque.\nOn compte sur vous jusqu'à 19h00.", "Coque, 2 rue Léon Hengen, L-1745 Kirchberg.\nPublic transport is free: tram stop Coque.\nWe count on you until 19:00."),
      item("entrance", "🚪", "Par quelle entrée ?", "Which entrance?", "Par l'entrée principale de la Coque.", "Use the main entrance of the Coque."),
      item("outfit", "👕", "Quelle tenue ?", "What to wear?", "Le t-shirt vous est fourni sur place. Vous pouvez porter un pull noir en dessous.\nJean ou pantalon, pas de survêtement.", "We give you the T-shirt on the day. You can wear a black jumper underneath.\nJeans or trousers, no tracksuit."),
      item("allergies", "🥗", "Allergie ou régime ?", "Allergy or special diet?", "Signalez-le-nous avant le meeting à events@fla.lu.", "Let us know before the meeting at events@fla.lu.", { link: "mailto:events@fla.lu" }),
      item("bottle", "💧", "Apportez une gourde", "Bring a water bottle", "Une fontaine à eau est réservée aux bénévoles.", "There is a water fountain for volunteers only."),
      item("cancel", "📩", "Vous ne pouvez plus venir ?", "Can't make it anymore?", "Dites-le-nous dès que possible, en bas de « Mes affectations ».", "Let us know as soon as possible, at the bottom of “My assignments”.", { link: "/app/mes-affectations" }),
    ],
  },
};

const text = (value) => String(value ?? "").trim();
const localized = (value) => ({ fr: text(value?.fr), en: text(value?.en) });

// Page interne, https, téléphone ou e-mail ; tout le reste est ignoré.
export function isGuideLink(value) {
  return /^(https?:\/\/|tel:|mailto:|\/(?!\/))/i.test(text(value));
}

export function normalizeVolunteerGuide(data) {
  return {
    status: data?.status === "published" ? "published" : "draft",
    sections: Object.fromEntries(
      VOLUNTEER_GUIDE_SECTIONS.map(({ key }) => {
        const stored = data?.sections?.[key];
        const items = Array.isArray(stored) ? stored : DEFAULT_VOLUNTEER_GUIDE.sections[key];
        return [
          key,
          items.map((entry, index) => ({
            id: text(entry?.id) || `${key}-${index}`,
            icon: text(entry?.icon),
            time: text(entry?.time),
            link: text(entry?.link),
            title: localized(entry?.title),
            text: localized(entry?.text),
          })),
        ];
      }),
    ),
  };
}

const hasAny = (value) => Boolean(value.fr.trim() || value.en.trim());

export function isGuideItemVisible(section, entry) {
  return hasAny(entry.title) && (!section.needsText || hasAny(entry.text));
}

export function buildPublicGuide(guide) {
  return VOLUNTEER_GUIDE_SECTIONS.map((section) => ({
    ...section,
    items: guide.sections[section.key]
      .filter((entry) => isGuideItemVisible(section, entry))
      .map((entry) => ({ ...entry, link: isGuideLink(entry.link) ? entry.link : "" })),
  })).filter((section) => section.items.length);
}
