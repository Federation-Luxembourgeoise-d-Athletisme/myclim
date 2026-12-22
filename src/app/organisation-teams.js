// Équipes de l'organisation (Équipes & affectations › Équipes organisation) :
// le staff, la communication, les étudiants LUNEX, Apex, la TV, les juges…
// Décision de Margot (09/11/2026) : elles vivent dans Équipes, à côté des
// équipes bénévoles ; un membre est un compte de l'app (e-mail) ou juste un
// prénom + nom. Elles servent de colonnes au Planning et de périmètre au
// Rétroplanning.
//
// Document Firestore : appSettings/organisationTeams
//   { teams: [{ id, name, description, members: [{ id, firstName, lastName, email, phone, lead, access }] }] }
//
// Accès d'un membre (Margot, 12/11/2026 : lier des comptes avec les droits
// qui vont bien, et leur envoyer un lien d'activation) :
//  - « none »         : pas de compte (juste un nom dans l'équipe) ;
//  - « organisation » : compte MyCLIM limité à Mon planning, Mes échéances
//                        et Mes décomptes (rôle « organisation ») ;
//  - « staff »        : Staff FLA, rôle « gestionnaire » (toute la gestion
//                        sauf le budget) ;
//  - « lunex »        : LUNEX Student, même rôle « gestionnaire » (Margot,
//                        12/11/2026 : les étudiants ne sont pas « Staff FLA »).
// Règles pures, testées dans tests/organisation-teams.test.js.

function normalizeKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@]+/g, " ")
    .trim();
}

// Équipes proposées au départ, d'après le fichier « Task and Organisation »
// de l'an dernier (périmètres des tâches et colonnes du vendredi/samedi).
// `aliases` sert uniquement à l'import de l'an dernier.
const DEFAULT_ORGANISATION_TEAMS = [
  { id: "staff", name: "Staff", aliases: ["staff", "conf athlete@work", "conf athlete work"] },
  { id: "communication", name: "Communication", aliases: ["communication"] },
  { id: "vip", name: "VIP", aliases: ["vip"] },
  { id: "juges", name: "Juges & officiels", aliases: ["juges", "officials", "judges"] },
  { id: "lunex", name: "Étudiants LUNEX", aliases: ["master lunex", "lunex", "lunex students"] },
  { id: "preprogramme", name: "Pré-programme", aliases: ["pre program", "pre programme", "pre programme zone d echauffement"] },
  { id: "benevoles", name: "Coordination bénévoles", aliases: ["volunteers"] },
  { id: "durabilite", name: "Durabilité", aliases: ["sustainability"] },
  { id: "apex", name: "Apex", aliases: ["apex"] },
  { id: "tv", name: "TV", aliases: ["tv"] },
  { id: "presentation", name: "Event presentation", aliases: ["event presentation"] },
  { id: "speakers", name: "Speakers (Athle.ch)", aliases: ["speakers athle ch", "speakers"] },
];

function cleanText(value) {
  return String(value || "").trim();
}

function cleanList(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(cleanText).filter(Boolean))];
}

// Badges des équipes organisation. « none » : pas de badge (les membres ne
// sortent pas dans Accréditations).
const DEFAULT_TEAM_BADGE_CATEGORY = "organisation";
const NO_BADGE_CATEGORY = "none";
// Badge VIP (Margot, 14/12/2026) : le comité directeur a le badge VIP, même sans
// inscription dans le module VIP. Ces équipes ne donnent pas de badge
// organisation ; leurs membres sortent dans Accréditations › VIP.
const VIP_BADGE_CATEGORY = "vip";

// Une personne peut être dans plusieurs équipes (une ligne par équipe) : un
// seul badge, retrouvé par son e-mail, sinon par prénom + nom.
function organisationPersonKey(member = {}) {
  const email = cleanText(member.email).toLowerCase();
  return email ? `org:${email}` : `org:${normalizeKey(`${member.firstName} ${member.lastName}`)}`;
}

function teamBadgeLabel(team = {}) {
  return cleanText(team.badgeLabel) || cleanText(team.name);
}

// Toutes les personnes de l'organisation qui ont un badge, une fois chacune.
// Couleur : Organisation dès qu'une de ses équipes l'est, sinon celle de sa
// première équipe avec badge. Libellé : le sien (colonne « Libellé badge »),
// sinon celui de l'équipe où elle est cheffe, sinon de sa première équipe.
// Zones : celles de toutes ses équipes, plus ses ajouts, moins ses retraits.
function listOrganisationBadgeHolders(teams = [], zoneOrder = []) {
  const byKey = new Map();
  teams.forEach((team) => {
    if (!team.badgeCategory || team.badgeCategory === NO_BADGE_CATEGORY || team.badgeCategory === VIP_BADGE_CATEGORY) return;
    (team.members || []).forEach((member) => {
      const key = organisationPersonKey(member);
      if (!key.replace("org:", "")) return;
      const entry = byKey.get(key) || { key, firstName: member.firstName, lastName: member.lastName, email: "", entries: [] };
      if (!entry.email && member.email) entry.email = member.email;
      entry.entries.push({ team, member });
      byKey.set(key, entry);
    });
  });
  const rank = (zoneId) => {
    const index = zoneOrder.indexOf(zoneId);
    return index === -1 ? zoneOrder.length : index;
  };
  return [...byKey.values()].map((entry) => {
    const teamsOfPerson = entry.entries.map(({ team }) => team);
    const members = entry.entries.map(({ member }) => member);
    const category = teamsOfPerson.some((team) => team.badgeCategory === "organisation") ? "organisation" : teamsOfPerson[0].badgeCategory;
    const ownLabel = members.map((member) => member.role).find(Boolean);
    const leadTeam = entry.entries.find(({ member }) => member.lead)?.team;
    const defaultLabel = teamBadgeLabel(leadTeam || teamsOfPerson[0]);
    const added = new Set(members.flatMap((member) => member.addZoneIds || []));
    const removed = new Set(members.flatMap((member) => member.removeZoneIds || []));
    const teamZones = new Set(teamsOfPerson.flatMap((team) => team.badgeZoneIds || []));
    const zoneIds = [...new Set([...teamZones, ...added])].filter((zoneId) => !removed.has(zoneId)).sort((a, b) => rank(a) - rank(b));
    return {
      key: entry.key,
      firstName: entry.firstName,
      lastName: entry.lastName,
      email: entry.email,
      teamIds: teamsOfPerson.map((team) => team.id),
      teamNames: teamsOfPerson.map((team) => team.name),
      category,
      label: ownLabel || defaultLabel,
      defaultLabel,
      hasOwnLabel: Boolean(ownLabel),
      zoneIds,
      teamZoneIds: [...teamZones],
      volunteerLeadRoleIds: [...new Set(members.flatMap((member) => member.volunteerLeadRoleIds || []))],
    };
  });
}

// Membres des équipes au badge VIP, une fois chacun. Clé distincte du badge
// organisation (« orgvip: ») : un membre du bureau a les deux badges.
// Libellé (sous le nom, à la place de l'entreprise) : le sien, sinon celui de l'équipe.
function listOrganisationVipHolders(teams = []) {
  const byKey = new Map();
  teams.forEach((team) => {
    if (team.badgeCategory !== VIP_BADGE_CATEGORY) return;
    (team.members || []).forEach((member) => {
      const personKey = organisationPersonKey(member);
      if (!personKey.replace("org:", "")) return;
      const key = personKey.replace(/^org:/, "orgvip:");
      const entry = byKey.get(key) || { key, firstName: cleanText(member.firstName), lastName: cleanText(member.lastName), email: "", labels: [], teamNames: [] };
      if (!entry.email && member.email) entry.email = cleanText(member.email);
      entry.labels.push(cleanText(member.role) || teamBadgeLabel(team));
      if (!entry.teamNames.includes(team.name)) entry.teamNames.push(team.name);
      byKey.set(key, entry);
    });
  });
  return [...byKey.values()]
    .map(({ labels, ...entry }) => ({ ...entry, label: labels[0] || "", zoneIds: [] }))
    .sort((left, right) => `${left.lastName} ${left.firstName}`.localeCompare(`${right.lastName} ${right.firstName}`, "fr"));
}

// Une personne est bénévole ou organisation, pas les deux : quelqu'un qui a un
// badge organisation (équipe avec badge) ne sort pas dans Accréditations ›
// Bénévoles & staff. Reconnu par son e-mail, sinon par prénom + nom.
function buildOrganisationBadgeMatcher(teams = []) {
  const emails = new Set();
  const names = new Set();
  listOrganisationBadgeHolders(teams).forEach((holder) => {
    const email = cleanText(holder.email).toLowerCase();
    if (email) emails.add(email);
    const name = normalizeKey(`${holder.firstName} ${holder.lastName}`);
    if (name.includes(" ")) names.add(name);
  });
  return (person = {}) => {
    const email = cleanText(person.email).toLowerCase();
    if (email && emails.has(email)) return true;
    const name = normalizeKey(`${person.firstName} ${person.lastName}`);
    return name.includes(" ") && names.has(name);
  };
}

// Chefs d'équipes bénévoles venus de l'organisation, par rôle bénévole.
function listOrganisationVolunteerLeads(teams = []) {
  const byRole = {};
  const seen = new Set();
  teams.forEach((team) =>
    (team.members || []).forEach((member) => {
      (member.volunteerLeadRoleIds || []).forEach((roleId) => {
        const key = `${roleId}|${organisationPersonKey(member)}`;
        if (seen.has(key)) return;
        seen.add(key);
        (byRole[roleId] ||= []).push({ teamId: team.id, teamName: team.name, memberId: member.id, firstName: member.firstName, lastName: member.lastName, email: member.email });
      });
    }),
  );
  return byRole;
}

// Badge déjà imprimé dont le libellé ou les zones ont changé depuis : à réimprimer.
function hasBadgeChangedSincePrint(holder = {}, printedSnapshot = {}) {
  const printedZones = [...(printedSnapshot.zoneIds || [])].sort().join("|");
  const currentZones = [...(holder.zoneIds || [])].sort().join("|");
  return cleanText(printedSnapshot.roleLabel) !== cleanText(holder.label) || printedZones !== currentZones;
}

const ORGANISATION_ACCESS = [
  { value: "none", label: "Pas de compte", role: "" },
  { value: "organisation", label: "Organisation", role: "organisation", help: "Son planning, ses échéances et ses décomptes" },
  { value: "staff", label: "Staff FLA", role: "gestionnaire", help: "Gestionnaire : toute la gestion sauf le budget" },
  { value: "lunex", label: "LUNEX Student", role: "gestionnaire", help: "Gestionnaire : toute la gestion sauf le budget" },
  // Kinés (Margot, 09/12/2026) : pas des bénévoles (pas de candidature ni
  // d'équipe bénévole) ; une équipe organisation « Kinés » leur donne la page Kiné.
  { value: "physio", label: "Kiné", role: "kine", help: "Page Kiné : créneaux de soins des athlètes" },
];

// Modules ouverts à toute une équipe (Margot, 12/11/2026 : l'accès des
// speakers Athle.ch se règle depuis le panneau organisation). Les modules
// cochés sont recopiés dans organisationMembers/{e-mail}.modules pour chaque
// membre qui a un compte : les règles Firestore et le menu les lisent là, donc
// retirer quelqu'un de l'équipe (ou décocher) lui retire l'accès.
const ORGANISATION_MODULES = [
  {
    value: "animation",
    label: "Animation",
    help: "Fiches par épreuve pour le micro, chiffres de l'édition et comparaisons Bronze / Silver, et l'écran En direct où l'équipe tape les résultats.",
  },
];

function normalizeModules(modules) {
  const allowed = new Set(ORGANISATION_MODULES.map((module) => module.value));
  return [...new Set((Array.isArray(modules) ? modules : []).filter((value) => allowed.has(value)))];
}

function getAccessOption(access) {
  return ORGANISATION_ACCESS.find((option) => option.value === access) || ORGANISATION_ACCESS[0];
}

// Où en est le compte d'un membre : « active » (compte qui a déjà le bon
// rôle), « missing-role » (compte existant sans ce rôle), « invited »
// (invitation en attente), « none » (rien encore) ou « no-access ».
function getMemberAccountStatus(member = {}, { user = null, invitation = null } = {}) {
  const option = getAccessOption(member.access);
  if (!option.role) return "no-access";
  if (user) {
    const roles = Array.isArray(user.userTypes) ? user.userTypes : [];
    const covered = roles.includes(option.role) || roles.includes("admin") || (option.role === "organisation" && roles.includes("gestionnaire"));
    return covered ? "active" : "missing-role";
  }
  if (invitation && invitation.status === "pending") {
    const expiresAt = invitation.expiresAt?.toDate ? invitation.expiresAt.toDate() : invitation.expiresAt ? new Date(invitation.expiresAt) : null;
    if (!expiresAt || expiresAt > new Date()) return "invited";
  }
  return "none";
}

function normalizeMember(member = {}) {
  const email = cleanText(member.email).toLowerCase();
  return {
    id: cleanText(member.id) || `m-${Math.random().toString(36).slice(2, 10)}`,
    firstName: cleanText(member.firstName),
    lastName: cleanText(member.lastName),
    email,
    phone: cleanText(member.phone),
    // Rôle dans l'équipe (« Photographe officiel », « Head of Transportation »…)
    // et taille de t-shirt, repris des listes collées (Margot, 18/11/2026).
    role: cleanText(member.role),
    size: cleanText(member.size).toUpperCase(),
    lead: Boolean(member.lead),
    // Badge (Margot, 18/11/2026, maquette design/accreditation/maquette-equipes-orga-badges.html) :
    // zones en plus / en moins pour cette personne seulement, et équipes
    // bénévoles dont elle est cheffe sans être bénévole (ids des rôles bénévoles).
    addZoneIds: cleanList(member.addZoneIds),
    removeZoneIds: cleanList(member.removeZoneIds),
    volunteerLeadRoleIds: cleanList(member.volunteerLeadRoleIds),
    // Sans choix explicite : un membre avec e-mail a un accès Organisation.
    access: ORGANISATION_ACCESS.some((option) => option.value === member.access) ? member.access : email ? "organisation" : "none",
  };
}

function normalizeOrganisationTeams(data = {}) {
  const seen = new Set();
  return (Array.isArray(data?.teams) ? data.teams : [])
    .filter((team) => team?.id && cleanText(team.name) && !seen.has(team.id) && seen.add(team.id))
    .map((team) => ({
      id: String(team.id),
      name: cleanText(team.name),
      description: cleanText(team.description),
      modules: normalizeModules(team.modules),
      // Badge de l'équipe : catégorie (bande de couleur, « none » = pas de
      // badge), libellé par défaut (vide = nom de l'équipe) et zones.
      badgeCategory: cleanText(team.badgeCategory) || DEFAULT_TEAM_BADGE_CATEGORY,
      badgeLabel: cleanText(team.badgeLabel),
      badgeZoneIds: cleanList(team.badgeZoneIds),
      members: (Array.isArray(team.members) ? team.members : []).map(normalizeMember),
    }));
}

function buildDefaultOrganisationTeams() {
  return DEFAULT_ORGANISATION_TEAMS.map(({ id, name }) => ({
    id,
    name,
    description: "",
    modules: id === "speakers" ? ["animation"] : [],
    badgeCategory: DEFAULT_TEAM_BADGE_CATEGORY,
    badgeLabel: "",
    badgeZoneIds: [],
    members: [],
  }));
}

function memberDisplayName(member = {}) {
  return [member.firstName, member.lastName].filter(Boolean).join(" ") || member.email || "—";
}

// Une équipe de l'an dernier (« Master Lunex », « Officials »…) retrouvée
// par son nom ou par un alias connu.
function findOrganisationTeam(teams = [], legacyName = "") {
  const key = normalizeKey(legacyName);
  if (!key) return null;
  const direct = teams.find((team) => normalizeKey(team.name) === key);
  if (direct) return direct;
  const known = DEFAULT_ORGANISATION_TEAMS.find((team) => team.aliases.includes(key));
  return known ? teams.find((team) => team.id === known.id) || null : null;
}

// E-mails des membres des équipes d'un périmètre : ce sont eux qui voient
// (et font avancer) les tâches de ce périmètre dans le Rétroplanning.
function getPerimeterEmails(teams = [], perimeterIds = []) {
  const emails = new Set();
  teams
    .filter((team) => perimeterIds.includes(team.id))
    .forEach((team) => team.members.forEach((member) => member.email && emails.add(member.email.toLowerCase())));
  return [...emails].sort();
}

// Noms des équipes d'un périmètre, recopiés sur la tâche : un membre qui
// n'a pas accès à la liste des équipes (e-mails du staff) les voit quand même.
function getPerimeterNames(teams = [], perimeterIds = []) {
  return perimeterIds.map((id) => teams.find((team) => team.id === id)?.name).filter(Boolean);
}

// Équipes de chaque membre, par e-mail : recopiées dans
// organisationMembers/{e-mail} pour que chacun retrouve SES équipes (Mon
// planning, filtre « Mes équipes ») sans lire la liste complète du staff.
function buildMembershipByEmail(teams = []) {
  const byEmail = {};
  teams.forEach((team) =>
    team.members.forEach((member) => {
      const email = String(member.email || "").trim().toLowerCase();
      if (!email) return;
      byEmail[email] = byEmail[email] || [];
      if (!byEmail[email].some((entry) => entry.id === team.id)) {
        byEmail[email].push({ id: team.id, name: team.name, lead: Boolean(member.lead) });
      }
    }),
  );
  return byEmail;
}

// Modules de chaque membre, par e-mail : réunion des modules de ses équipes.
// Un membre sans compte (accès « Pas de compte ») n'en reçoit aucun.
function buildModulesByEmail(teams = []) {
  const byEmail = {};
  teams.forEach((team) =>
    team.members.forEach((member) => {
      const email = String(member.email || "").trim().toLowerCase();
      if (!email || member.access === "none") return;
      byEmail[email] = normalizeModules([...(byEmail[email] || []), ...normalizeModules(team.modules)]).sort();
    }),
  );
  return byEmail;
}

// « Coller une liste » (Margot, 18/11/2026) : lignes copiées depuis Excel,
// Prénom puis Nom, puis n'importe quelles colonnes : une cellule avec « @ »
// est l'e-mail, une cellule de chiffres le téléphone, la première autre
// cellule le rôle. Une taille de t-shirt collée au nom (« Ewerling (XL) »)
// part dans la taille. Les personnes déjà dans l'équipe (même e-mail, ou même
// prénom + nom sans tenir compte des accents) sont écartées, comme les
// doublons du collage.
const SIZE_IN_NAME = /\s*\((X{0,4}S|M|X{0,4}L)\)\s*/i;

function takeSize(value) {
  const match = String(value || "").match(SIZE_IN_NAME);
  return { text: cleanText(String(value || "").replace(SIZE_IN_NAME, " ")), size: match ? match[1].toUpperCase() : "" };
}

function parsePastedMembers(text = "", existingMembers = []) {
  const nameKey = (member) => normalizeKey(`${member.firstName} ${member.lastName}`);
  const seenNames = new Set(existingMembers.map(nameKey).filter(Boolean));
  const seenEmails = new Set(existingMembers.map((member) => cleanText(member.email).toLowerCase()).filter(Boolean));
  const toAdd = [];
  const duplicates = [];
  String(text)
    .split(/\r?\n/)
    .map((line) => line.split(/\t|;/).map(cleanText))
    .filter((cells) => cells.some(Boolean))
    .forEach(([rawFirstName = "", rawLastName = "", ...rest]) => {
      if (normalizeKey(`${rawFirstName} ${rawLastName}`) === "prenom nom") return; // ligne d'en-tête
      const first = takeSize(rawFirstName);
      const last = takeSize(rawLastName);
      const firstName = first.text;
      const lastName = last.text;
      const isPhone = (cell) => !cell.includes("@") && /^\+?[\d\s./()-]{6,}$/.test(cell);
      const email = (rest.find((cell) => cell.includes("@")) || "").toLowerCase();
      const phone = rest.find(isPhone) || "";
      const role = rest.find((cell) => cell && !cell.includes("@") && !isPhone(cell)) || "";
      const member = { firstName, lastName, email, phone, role, size: last.size || first.size };
      const key = nameKey(member);
      if (!key) return;
      if (seenNames.has(key) || (email && seenEmails.has(email))) {
        duplicates.push(member);
        return;
      }
      seenNames.add(key);
      if (email) seenEmails.add(email);
      toAdd.push(member);
    });
  return { toAdd, duplicates };
}

export {
  DEFAULT_TEAM_BADGE_CATEGORY,
  buildOrganisationBadgeMatcher,
  NO_BADGE_CATEGORY,
  VIP_BADGE_CATEGORY,
  listOrganisationVipHolders,
  hasBadgeChangedSincePrint,
  listOrganisationBadgeHolders,
  listOrganisationVolunteerLeads,
  organisationPersonKey,
  teamBadgeLabel,
  parsePastedMembers,
  ORGANISATION_ACCESS,
  ORGANISATION_MODULES,
  buildModulesByEmail,
  normalizeModules,
  getAccessOption,
  getMemberAccountStatus,
  DEFAULT_ORGANISATION_TEAMS,
  buildMembershipByEmail,
  getPerimeterNames,
  buildDefaultOrganisationTeams,
  findOrganisationTeam,
  getPerimeterEmails,
  memberDisplayName,
  normalizeKey,
  normalizeMember,
  normalizeOrganisationTeams,
};
