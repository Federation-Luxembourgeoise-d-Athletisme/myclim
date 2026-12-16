import { capitalizeFirstName } from "./first-name.js";

const VIP_TOUR_OPTIONS = [
  {
    value: "coque",
    label: "14h15 : la Coque comme vous ne l'avez jamais vue",
  },
  {
    value: "coulisses",
    label: "14h15 : les coulisses du meeting",
  },
  {
    value: "none",
    label: "Non, je ne souhaite pas participer au tour VIP",
  },
];

const VIP_INVITATION_CATEGORY_SUGGESTIONS = [
  "Comité directeur",
  "Président(e) de club",
  "Institution",
  "Presse",
  "Invité d'honneur",
];

const VIP_PICKUP_POINT_OPTIONS = [
  "Accueil VIP",
  "Accueil principal",
  "Billetterie",
];

function createEmptyVipFormData(overrides = {}) {
  return {
    firstName: "",
    lastName: "",
    organization: "",
    email: "",
    phone: "",
    vipTourChoice: "coque",
    guestFirstName: "",
    guestLastName: "",
    guestEmail: "",
    children: [],
    notes: "",
    ...overrides,
  };
}

// Enfants d'une inscription VIP (formulaire /vip) : une invitation donne droit
// à +1 accompagnant et +1 enfant ; pour plus d'enfants, écrire à events@fla.lu
// (Margot, 09/12/2026). Chaque enfant a besoin d'une entrée. Prénom et nom
// séparés, année de naissance facultative.
const VIP_MAX_CHILDREN = 1;
const VIP_EXTRA_CHILDREN_CONTACT = "events@fla.lu";

function createEmptyVipChild() {
  return { firstName: "", lastName: "", birthYear: "" };
}

function normalizeVipChildren(children, max = VIP_MAX_CHILDREN) {
  if (!Array.isArray(children)) return [];
  return children
    .map((child) => ({
      firstName: capitalizeFirstName(child?.firstName),
      lastName: normalizeVipText(child?.lastName),
      birthYear: normalizeVipText(child?.birthYear).replace(/\D/g, "").slice(0, 4),
    }))
    .filter((child) => child.firstName || child.lastName)
    .slice(0, max);
}

// Lecture : on garde tous les enfants déjà enregistrés (inscriptions faites
// quand la limite était de 2, ou ajoutés par l'équipe), seule la saisie est limitée.
function getVipEntryChildren(entry = {}) {
  return normalizeVipChildren(entry.children, Infinity);
}

// « Léa Schmit (enfant, 2016) » / « Léa Schmit (child, 2016) ».
function formatVipChildLabel(child = {}, language = "fr") {
  const name = buildVipFullName(child);
  const word = language === "en" ? "child" : language === "de" ? "Kind" : "enfant";
  return `${name} (${word}${child.birthYear ? `, ${child.birthYear}` : ""})`;
}

function normalizeVipText(value) {
  return String(value || "").trim();
}

function getVipTourChoiceLabel(value) {
  return VIP_TOUR_OPTIONS.find((option) => option.value === value)?.label || "Tour VIP non renseigné";
}

function buildVipFullName(record = {}) {
  return [record.firstName, record.lastName].filter(Boolean).join(" ").trim();
}

function getVipPartnerPortalLabel(portalId) {
  const normalizedPortalId = String(portalId || "").trim();
  if (!normalizedPortalId) return "Partenaire VIP";

  return normalizedPortalId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1))
    .join(" ");
}

function normalizeVipComparableValue(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function getVipEmailKey(record = {}) {
  return normalizeVipComparableValue(record.email);
}

function getVipNameKey(record = {}) {
  return normalizeVipComparableValue(buildVipFullName(record)).replace(/\s+/g, " ");
}

function findMatchingVipRegistration(registrations = [], invitation = {}) {
  const emailKey = getVipEmailKey(invitation);
  if (emailKey) {
    const byEmail = registrations.find((registration) => getVipEmailKey(registration) === emailKey);
    if (byEmail) return byEmail;
  }

  const nameKey = getVipNameKey(invitation);
  if (!nameKey) return null;

  return registrations.find((registration) => getVipNameKey(registration) === nameKey) || null;
}

function findMatchingVipInvitation(invitations = [], registration = {}) {
  const emailKey = getVipEmailKey(registration);
  if (emailKey) {
    const byEmail = invitations.find((invitation) => getVipEmailKey(invitation) === emailKey);
    if (byEmail) return byEmail;
  }

  const nameKey = getVipNameKey(registration);
  if (!nameKey) return null;

  return invitations.find((invitation) => getVipNameKey(invitation) === nameKey) || null;
}

function buildVipRegistrationPayload(formData = {}, overrides = {}) {
  return {
    firstName: capitalizeFirstName(formData.firstName),
    lastName: normalizeVipText(formData.lastName),
    organization: normalizeVipText(formData.organization),
    email: normalizeVipText(formData.email).toLowerCase(),
    phone: normalizeVipText(formData.phone),
    vipTourChoice: normalizeVipText(formData.vipTourChoice) || "coque",
    guestFirstName: capitalizeFirstName(formData.guestFirstName),
    guestLastName: normalizeVipText(formData.guestLastName),
    guestEmail: normalizeVipText(formData.guestEmail).toLowerCase(),
    // Accompagnant annoncé, même sans nom (« + 1 »).
    hasCompanion: Boolean(formData.hasCompanion) || Boolean(normalizeVipText(formData.guestFirstName) || normalizeVipText(formData.guestLastName)),
    children: normalizeVipChildren(formData.children),
    notes: normalizeVipText(formData.notes),
    ...overrides,
  };
}

function createEmptyVipInvitationData(overrides = {}) {
  return {
    firstName: "",
    lastName: "",
    email: "",
    organization: "",
    category: "",
    civility: "",
    invitationMailLanguage: "fr",
    mailGreetingLabel: "",
    invitedThisEdition: "oui",
    notes: "",
    ...overrides,
  };
}

function createEmptyVipPortalContact(overrides = {}) {
  return { firstName: "", lastName: "", email: "", phone: "", ...overrides };
}

function createEmptyVipPartnerPortalData(overrides = {}) {
  return {
    portalId: "",
    organizationName: "",
    contacts: [createEmptyVipPortalContact()],
    meetingContact: createEmptyVipPortalContact(DEFAULT_VIP_MEETING_CONTACT),
    vipPlacesCap: "",
    standardPlacesCap: "",
    companionsAllowed: true,
    companionsInQuota: false,
    accessPassword: "",
    notes: "",
    ...overrides,
  };
}

// Contacts d'un portail : liste « contacts » (prénom / nom séparés) ; les
// anciens portails n'ont qu'un contactName / contactEmail / contactPhone.
function getVipPortalContacts(portal = {}) {
  if (Array.isArray(portal.contacts) && portal.contacts.length) {
    return portal.contacts.map((contact) => createEmptyVipPortalContact(contact));
  }
  const legacyName = normalizeVipText(portal.contactName);
  if (!legacyName && !portal.contactEmail && !portal.contactPhone) return [];
  const [firstName = "", ...rest] = legacyName.split(/\s+/);
  return [
    createEmptyVipPortalContact({
      firstName,
      lastName: rest.join(" "),
      email: normalizeVipText(portal.contactEmail),
      phone: normalizeVipText(portal.contactPhone),
    }),
  ];
}

// Contact côté meeting affiché sur le portail (« Votre contact au meeting ») ;
// par défaut Margot, modifiable portail par portail dans l'admin.
const DEFAULT_VIP_MEETING_CONTACT = Object.freeze({
  firstName: "Margot",
  lastName: "Laporte",
  email: "margot.laporte@fla.lu",
  phone: "",
});

function getVipPortalMeetingContact(portal = {}) {
  const contact = portal.meetingContact || {};
  const hasContact = ["firstName", "lastName", "email", "phone"].some((key) => normalizeVipText(contact[key]));
  return createEmptyVipPortalContact(hasContact ? contact : DEFAULT_VIP_MEETING_CONTACT);
}

function normalizeVipPortalContacts(contacts = []) {
  return contacts
    .map((contact) => ({
      firstName: normalizeVipText(contact.firstName),
      lastName: normalizeVipText(contact.lastName),
      email: normalizeVipText(contact.email).toLowerCase(),
      phone: normalizeVipText(contact.phone),
    }))
    .filter((contact) => contact.firstName || contact.lastName || contact.email || contact.phone);
}

// Plafond saisi : vide = pas de limite (null), sinon entier >= 0.
function parseVipPlacesCap(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const number = Math.floor(Number(text));
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function normalizeVipPlacesCap(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

// Une entreprise = un seul portail, avec un ou deux modules :
// - Partenariat VIP (réglé dans VIP) : vipPlacesCap / standardPlacesCap ;
// - Business Race (réglé dans Business Race) : businessRaceVipCap / businessRaceStandardCap.
// Les anciens portails sans Business Race sont des partenaires VIP.
function portalHasVipModule(portal = {}) {
  if (portal.vipPartner === true) return true;
  if (portal.vipPartner === false) return false;
  return portal.businessRace !== true;
}

function normalizeModuleCap(value) {
  return normalizeVipPlacesCap(value) ?? 0;
}

// Plafonds par module, puis le total que voit l'entreprise (places cumulées).
// VIP du partenariat sans plafond = illimité, donc total illimité.
function getVipPortalCaps(portal = {}) {
  const hasVip = portalHasVipModule(portal);
  const hasBusinessRace = portal.businessRace === true;
  const partner = {
    vip: hasVip ? normalizeVipPlacesCap(portal.vipPlacesCap) : 0,
    standard: hasVip ? normalizeModuleCap(portal.standardPlacesCap) : 0,
  };
  const businessRace = {
    vip: hasBusinessRace ? normalizeModuleCap(portal.businessRaceVipCap) : 0,
    standard: hasBusinessRace ? normalizeModuleCap(portal.businessRaceStandardCap) : 0,
  };
  return {
    hasVip,
    hasBusinessRace,
    partner,
    businessRace,
    total: {
      vip: partner.vip === null ? null : partner.vip + businessRace.vip,
      standard: partner.standard + businessRace.standard,
    },
  };
}

// Types de places d'un portail. Places VIP : sans plafond = illimitées
// (comportement historique), plafond 0 = aucune. Places normales : proposées
// seulement quand un plafond est fixé (> 0).
function getVipPortalPlaceTypes(portal = {}) {
  const { total } = getVipPortalCaps(portal);
  const vipCap = total.vip;
  const standardCap = total.standard;
  const types = [];
  if (vipCap === null || vipCap > 0) types.push("vip");
  if (standardCap !== null && standardCap > 0) types.push("standard");
  return types.length ? types : ["vip"];
}

function getVipEntryPlaceType(entry = {}) {
  return entry.placeType === "standard" ? "standard" : "vip";
}

// Accompagnant : nommé, ou simplement annoncé (« + 1 », nom inconnu).
function vipEntryHasCompanion(entry = {}) {
  return Boolean(entry.hasCompanion) || Boolean(buildVipFullName({ firstName: entry.guestFirstName, lastName: entry.guestLastName }));
}

// Nombre de personnes d'une fiche : 1, + 1 avec un accompagnant, + 1 par enfant.
function countVipEntryPlaces(entry = {}) {
  return 1 + (vipEntryHasCompanion(entry) ? 1 : 0) + getVipEntryChildren(entry).length;
}

// Accompagnants autorisés sur un portail (1 par invité) ; oui par défaut.
function vipPortalAllowsCompanions(portal = {}) {
  return portal.companionsAllowed !== false;
}

// Mode des accompagnants d'un portail :
// - "none" : pas d'accompagnant ;
// - "extra" : 1 accompagnant par invitation, en plus du quota (RTL : 10 invitations = 20 places) ;
// - "included" : l'accompagnant prend une place du quota, qui compte alors des
//   personnes (CMCM : 45 places, +1 compris).
const VIP_COMPANION_MODES = ["none", "extra", "included"];

function getVipPortalCompanionMode(portal = {}) {
  if (!vipPortalAllowsCompanions(portal)) return "none";
  return portal.companionsInQuota ? "included" : "extra";
}

// Champs Firestore d'un mode (companionsAllowed / companionsInQuota).
function vipCompanionModeFields(mode) {
  return {
    companionsAllowed: mode !== "none",
    companionsInQuota: mode === "included",
  };
}

// Le quota compte des personnes (et non des invitations) quand les +1 y sont compris.
function vipPortalQuotaCountsPeople(portal = {}) {
  return getVipPortalCompanionMode(portal) === "included";
}

// Places du quota prises par une fiche : 1 par invitation, ou 1-2 personnes
// quand le quota compte des personnes.
function countVipEntryQuotaPlaces(portal = {}, entry = {}) {
  return vipPortalQuotaCountsPeople(portal) ? countVipEntryPlaces(entry) : 1;
}

// Par défaut le quota compte les invitations (invités principaux) ; chaque
// invitation peut amener 1 accompagnant si le portail l'autorise, donc un quota
// de 10 donne jusqu'à 20 places. En mode "included", le quota compte les
// personnes, +1 compris. `used` = places du quota prises, `seats` = personnes
// réellement inscrites, `unit` = "people" | "invitations".
function computeVipPortalPlaces(portal = {}, entries = []) {
  const used = { vip: 0, standard: 0 };
  const seats = { vip: 0, standard: 0 };
  entries.forEach((entry) => {
    const type = getVipEntryPlaceType(entry);
    used[type] += countVipEntryQuotaPlaces(portal, entry);
    seats[type] += countVipEntryPlaces(entry);
  });
  // VIP sans plafond = illimité (null) ; places normales sans plafond = aucune (0).
  const caps = getVipPortalCaps(portal).total;
  const remaining = {
    vip: caps.vip === null ? null : Math.max(0, caps.vip - used.vip),
    standard: caps.standard === null ? null : Math.max(0, caps.standard - used.standard),
  };
  const unit = vipPortalQuotaCountsPeople(portal) ? "people" : "invitations";
  return { used, seats, caps, remaining, unit };
}

// Places manquantes pour enregistrer `entry` (nouvelle fiche, ou fiche
// `excludeId` modifiée) dans le type `type` ; 0 quand elle tient dans le quota.
function computeVipMissingPlaces(portal = {}, entries = [], type = "vip", entry = {}, excludeId = "") {
  const cap = getVipPortalCaps(portal).total[type];
  if (cap === null) return 0;
  const usedByOthers = entries
    .filter((item) => item.id !== excludeId && getVipEntryPlaceType(item) === type)
    .reduce((sum, item) => sum + countVipEntryQuotaPlaces(portal, item), 0);
  return Math.max(0, usedByOthers + countVipEntryQuotaPlaces(portal, entry) - cap);
}

function buildVipPortalId(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Portail déjà existant pour une entreprise (une entreprise = un seul portail) :
// même identifiant, un nom qui contient l'autre (« BGL » / « BGL BNP Paribas »),
// un nom qui commence par ce qui est tapé, ou un e-mail de contact commun.
function findExistingPortal(portals = [], { organizationName = "", email = "" } = {}) {
  const slug = buildVipPortalId(organizationName);
  const mail = normalizeVipText(email).toLowerCase();
  if (!slug && !mail) return null;
  const padded = (value) => `-${value}-`;
  return (
    portals.find((portal) => slug && portal.id === slug) ||
    portals.find((portal) => {
      const other = buildVipPortalId(portal.organizationName || portal.id);
      return slug.length >= 3 && other.length >= 3 && (padded(other).includes(padded(slug)) || padded(slug).includes(padded(other)) || other.startsWith(slug));
    }) ||
    portals.find((portal) => mail && getVipPortalContacts(portal).some((contact) => normalizeVipText(contact.email).toLowerCase() === mail)) ||
    null
  );
}

// Lien unique de l'entreprise : celui du portail partenaire s'il a le module VIP,
// sinon celui de la Business Race (les deux adresses ouvrent la même page).
function buildCompanyPortalPath(portal = {}) {
  const id = encodeURIComponent(String(portal.id || "").trim());
  return portalHasVipModule(portal) ? `/vip/orga/${id}` : `/business-race/${id}`;
}

// Libellés courts du tour pour l'écran d'administration (listes, filtres).
const VIP_TOUR_SHORT_LABEL_KEYS = {
  coque: "vipTourShortCoque",
  coulisses: "vipTourShortCoulisses",
  none: "vipTourShortNone",
};

function createEmptyVipAdminRegistrationData(overrides = {}) {
  return {
    ...createEmptyVipFormData(),
    // Ajout manuel : pas de tour tant qu'on ne l'a pas choisi (avant, la
    // valeur par défaut « Coque » inscrivait tout le monde au tour sans le dire).
    vipTourChoice: "none",
    pickupPoint: "Accueil VIP",
    badgePrintStatus: "non_imprime",
    registrationStatus: "confirmed",
    ...overrides,
  };
}

// Invité cette année ? (« oui » / « non ») et invitation archivée : partagés
// entre le module VIP et les invitations à la conférence Athlete@Work.
function getInvitationCurrentEditionValue(invitation, activeEditionId) {
  const invitedByEdition =
    invitation?.invitedByEdition &&
    typeof invitation.invitedByEdition === "object" &&
    !Array.isArray(invitation.invitedByEdition)
      ? invitation.invitedByEdition
      : {};

  // Invitations créées avant le 10/12/2026 : le choix était enregistré sous une clé « invitedByEdition.2027 »
  // écrite telle quelle (pas imbriquée), d'où un « non » affiché dans la liste.
  const directValue = invitedByEdition?.[activeEditionId] ?? invitation?.[`invitedByEdition.${activeEditionId}`];
  if (String(directValue || "").trim()) {
    return String(directValue).trim().toLowerCase() === "non" ? "non" : "oui";
  }

  if (String(activeEditionId || "").trim() === "2027" && String(invitation?.invitedFor2027 || "").trim()) {
    return String(invitation.invitedFor2027).trim().toLowerCase() === "non" ? "non" : "oui";
  }

  return "non";
}

function isInvitationArchived(invitation) {
  return Boolean(invitation?.archivedAt || invitation?.isArchived);
}

export {
  getInvitationCurrentEditionValue,
  isInvitationArchived,
  VIP_TOUR_OPTIONS,
  VIP_TOUR_SHORT_LABEL_KEYS,
  VIP_INVITATION_CATEGORY_SUGGESTIONS,
  VIP_PICKUP_POINT_OPTIONS,
  buildVipRegistrationPayload,
  buildVipFullName,
  createEmptyVipFormData,
  createEmptyVipAdminRegistrationData,
  createEmptyVipInvitationData,
  createEmptyVipPartnerPortalData,
  createEmptyVipPortalContact,
  VIP_COMPANION_MODES,
  computeVipPortalPlaces,
  computeVipMissingPlaces,
  countVipEntryPlaces,
  VIP_MAX_CHILDREN,
  VIP_EXTRA_CHILDREN_CONTACT,
  createEmptyVipChild,
  normalizeVipChildren,
  getVipEntryChildren,
  formatVipChildLabel,
  countVipEntryQuotaPlaces,
  getVipPortalCompanionMode,
  vipCompanionModeFields,
  vipPortalQuotaCountsPeople,
  vipEntryHasCompanion,
  vipPortalAllowsCompanions,
  getVipEntryPlaceType,
  DEFAULT_VIP_MEETING_CONTACT,
  getVipPortalContacts,
  getVipPortalMeetingContact,
  getVipPortalPlaceTypes,
  getVipPortalCaps,
  portalHasVipModule,
  findExistingPortal,
  buildCompanyPortalPath,
  normalizeVipPlacesCap,
  normalizeVipPortalContacts,
  parseVipPlacesCap,
  findMatchingVipInvitation,
  findMatchingVipRegistration,
  buildVipPortalId,
  getVipPartnerPortalLabel,
  getVipTourChoiceLabel,
  normalizeVipComparableValue,
  normalizeVipText,
};
