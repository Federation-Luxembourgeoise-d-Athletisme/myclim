// Groupes du Planning (Margot, 24/11/2026, maquette design/planning/maquette-planning-groupes.html) :
// une colonne n'est plus une équipe. On ASSIGNE des groupes à une colonne
// (groupes par défaut de ses activités) ou à une activité.
//
// Groupes :
//   « v:<id d'équipe bénévole> »            toute l'équipe bénévole
//   « v:<id d'équipe bénévole>/<sous-rôle> » un poste de l'équipe (Entrance › Desk)
//   « o:<id d'équipe organisation> »         une équipe de l'organisation
//
// Assignation enregistrée : { all: ["vol"|"org"], ids: [...], except: [...] }
//  - all    : familles entières (« Tous les bénévoles », « Toute l'organisation »),
//             y compris les équipes créées plus tard ;
//  - except : équipes décochées dans une famille entière ;
//  - ids    : groupes cochés un à un (équipes ou postes).
// null = pas de groupe (colonne) ou « groupes de la colonne » (activité).
// Règles pures, testées dans tests/planning-groups.test.js.

const FAMILY_IDS = ["vol", "org"];
// À partir de 60 % d'une famille cochée, on l'enregistre comme « toute la
// famille sauf… » : décocher deux équipes ne doit pas transformer
// « Tous les bénévoles » en liste figée.
const ALL_THRESHOLD = 0.6;

function cleanText(value) {
  return String(value ?? "").trim();
}

function normalizeName(value) {
  return cleanText(value)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function cleanIds(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(cleanText).filter((id) => /^[vo]:./.test(id)))];
}

function familyOf(groupId) {
  return String(groupId).startsWith("o:") ? "org" : "vol";
}

// « v:entrance/Desk » → « v:entrance » ; une équipe → elle-même.
function teamOf(groupId) {
  const id = String(groupId);
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(0, slash);
}

function volunteerGroupId(teamId, subRole = "") {
  return subRole ? `v:${teamId}/${subRole}` : `v:${teamId}`;
}

function orgGroupId(teamId) {
  return `o:${teamId}`;
}

// Catalogue des groupes : équipes bénévoles (avec leurs postes) puis équipes
// de l'organisation. teams : rôles de Configuration des équipes ; orgTeams :
// Équipes organisation.
function buildGroupCatalogue(teams = [], orgTeams = []) {
  const families = [
    {
      id: "vol",
      label: { fr: "Bénévoles", en: "Volunteers" },
      groups: teams
        .filter((team) => team?.id && cleanText(team.roleName))
        .map((team) => ({
          id: volunteerGroupId(team.id),
          name: cleanText(team.roleName),
          subs: [...new Set((team.subRoles || []).map(cleanText).filter(Boolean))].map((subRole) => ({
            id: volunteerGroupId(team.id, subRole),
            name: subRole,
          })),
        })),
    },
    {
      id: "org",
      label: { fr: "Organisation", en: "Organisation" },
      groups: orgTeams
        .filter((team) => team?.id && cleanText(team.name))
        .map((team) => ({ id: orgGroupId(team.id), name: cleanText(team.name), subs: [] })),
    },
  ];
  const byId = new Map();
  families.forEach((family) =>
    family.groups.forEach((group) => {
      byId.set(group.id, { ...group, family: family.id });
      group.subs.forEach((sub) => byId.set(sub.id, { ...sub, family: family.id, parent: group }));
    }),
  );
  return { families, byId };
}

// Nom lisible d'un groupe (« Entrance › Desk »), même s'il n'est plus dans le catalogue.
function groupLabel(groupId, catalogue) {
  const group = catalogue?.byId.get(groupId);
  if (group) return group.parent ? `${group.parent.name} › ${group.name}` : group.name;
  const id = String(groupId).slice(2);
  const slash = id.indexOf("/");
  return slash === -1 ? id : `${id.slice(0, slash)} › ${id.slice(slash + 1)}`;
}

function normalizeAssignment(raw) {
  if (!raw || typeof raw !== "object") return null;
  const all = [...new Set((Array.isArray(raw.all) ? raw.all : []).filter((family) => FAMILY_IDS.includes(family)))];
  const ids = cleanIds(raw.ids);
  const except = cleanIds(raw.except).filter((id) => all.includes(familyOf(id)));
  if (!all.length && !ids.length) return null;
  return { all, ids, except };
}

const EVERYONE = Object.freeze({ all: ["vol", "org"], ids: [], except: [] });

// L'activité (ou colonne) concerne-t-elle ce groupe ?
//  - un poste est concerné par ce qui vise toute son équipe ;
//  - une équipe entière (vue « Voir comme ») est concernée par ce qui vise un de ses postes.
function assignmentIncludes(assignment, groupId) {
  const value = normalizeAssignment(assignment);
  if (!value) return false;
  const team = teamOf(groupId);
  const isTeam = team === groupId;
  if (value.except.includes(groupId) || value.except.includes(team)) return false;
  if (value.ids.includes(groupId) || value.ids.includes(team)) return true;
  if (isTeam && value.ids.some((id) => teamOf(id) === groupId)) return true;
  return value.all.includes(familyOf(groupId));
}

function assignmentIncludesAny(assignment, groupIds = []) {
  return groupIds.some((groupId) => assignmentIncludes(assignment, groupId));
}

// Groupes cochés dans le sélecteur (équipes entières et postes) pour une assignation.
function selectionFromAssignment(assignment, catalogue) {
  const value = normalizeAssignment(assignment);
  const selected = new Set();
  if (!value) return selected;
  catalogue.families.forEach((family) => {
    if (!value.all.includes(family.id)) return;
    family.groups.forEach((group) => {
      if (!value.except.includes(group.id)) selected.add(group.id);
    });
  });
  value.ids.forEach((id) => {
    const team = teamOf(id);
    if (team !== id && selected.has(team)) return;
    selected.add(id);
  });
  return selected;
}

// Sélection → assignation enregistrée (forme « toute la famille sauf… » dès 60 %).
function assignmentFromSelection(selection, catalogue) {
  const selected = new Set(selection);
  const all = [];
  const except = [];
  const ids = [];
  catalogue.families.forEach((family) => {
    const teamIds = family.groups.map((group) => group.id);
    const checked = teamIds.filter((id) => selected.has(id));
    if (teamIds.length && checked.length >= Math.ceil(teamIds.length * ALL_THRESHOLD)) {
      all.push(family.id);
      teamIds.filter((id) => !selected.has(id)).forEach((id) => except.push(id));
      // Postes cochés d'une équipe décochée : gardés un à un.
      [...selected].filter((id) => teamOf(id) !== id && except.includes(teamOf(id))).forEach((id) => ids.push(id));
    } else {
      [...selected].filter((id) => familyOf(id) === family.id).forEach((id) => {
        const team = teamOf(id);
        if (team !== id && selected.has(team)) return;
        ids.push(id);
      });
    }
  });
  // Groupes qui ne sont plus dans le catalogue (équipe supprimée) : gardés tels quels.
  [...selected].filter((id) => !catalogue.byId.has(id) && !catalogue.byId.has(teamOf(id)) && !ids.includes(id)).forEach((id) => ids.push(id));
  return normalizeAssignment({ all, ids, except });
}

// Coche / décoche un groupe dans une sélection : cocher une équipe remplace
// ses postes ; quand tous les postes d'une équipe sont cochés, c'est l'équipe.
function toggleGroupInSelection(selection, groupId, on, catalogue) {
  const next = new Set(selection);
  const group = catalogue.byId.get(groupId);
  if (on) {
    next.add(groupId);
    (group?.subs || []).forEach((sub) => next.delete(sub.id));
  } else {
    next.delete(groupId);
  }
  const parent = group?.parent;
  if (parent && parent.subs.length && parent.subs.every((sub) => next.has(sub.id))) {
    parent.subs.forEach((sub) => next.delete(sub.id));
    next.add(parent.id);
  }
  return next;
}

function setFamilyInSelection(selection, familyId, on, catalogue) {
  const next = new Set(selection);
  const family = catalogue.families.find((item) => item.id === familyId);
  (family?.groups || []).forEach((group) => {
    group.subs.forEach((sub) => next.delete(sub.id));
    if (on) next.add(group.id);
    else next.delete(group.id);
  });
  return next;
}

// Résumé court : « Tout le monde », « Tous les bénévoles sauf Transport »,
// « Entrance › Desk », « Étudiants LUNEX »… lang : "fr" | "en".
function summarizeAssignment(assignment, catalogue, lang = "fr") {
  const value = normalizeAssignment(assignment);
  if (!value) return [];
  const en = lang !== "fr";
  if (value.all.length === 2 && !value.except.length && !value.ids.length) return [{ text: en ? "Everyone" : "Tout le monde", all: true }];
  const items = [];
  const allLabel = { vol: en ? "All volunteers" : "Tous les bénévoles", org: en ? "All organisation" : "Toute l'organisation" };
  FAMILY_IDS.forEach((family) => {
    if (!value.all.includes(family)) return;
    const missing = value.except.filter((id) => familyOf(id) === family).map((id) => groupLabel(id, catalogue));
    items.push({ text: missing.length ? `${allLabel[family]} ${en ? "except" : "sauf"} ${missing.join(", ")}` : allLabel[family], all: true });
  });
  value.ids.forEach((id) => items.push({ text: groupLabel(id, catalogue), all: false }));
  return items;
}

// Groupes d'un bénévole : ses équipes (noms d'Affectations) et, quand sa
// fonction porte le nom d'un poste de l'équipe, ce poste.
// assignments : [{ assignedRole, teamRole }].
function volunteerGroupIds(teams = [], assignments = []) {
  const ids = new Set();
  assignments.forEach((assignment) => {
    const team = teams.find((item) => normalizeName(item.roleName) === normalizeName(assignment?.assignedRole));
    if (!team) return;
    ids.add(volunteerGroupId(team.id));
    const subRole = (team.subRoles || []).find((name) => normalizeName(name) === normalizeName(assignment?.teamRole));
    if (subRole) ids.add(volunteerGroupId(team.id, subRole));
  });
  return [...ids];
}

// Chefs d'équipe bénévoles (Affectations), par id de groupe d'équipe :
// responsables proposés par défaut pour les briefings par groupe.
function teamLeadsByGroup(teams = [], teamAssignments = []) {
  const leads = {};
  teamAssignments.forEach((assignment) => {
    if (cleanText(assignment?.teamRole) !== "Chef d'équipe") return;
    const team = teams.find((item) => normalizeName(item.roleName) === normalizeName(assignment?.assignedRole));
    const name = [assignment?.firstName, assignment?.lastName].map(cleanText).filter(Boolean).join(" ");
    if (team && name) (leads[volunteerGroupId(team.id)] ||= []).push(name);
  });
  return leads;
}

export {
  ALL_THRESHOLD,
  EVERYONE,
  assignmentFromSelection,
  assignmentIncludes,
  assignmentIncludesAny,
  buildGroupCatalogue,
  familyOf,
  groupLabel,
  normalizeAssignment,
  orgGroupId,
  selectionFromAssignment,
  setFamilyInSelection,
  summarizeAssignment,
  teamLeadsByGroup,
  teamOf,
  toggleGroupInSelection,
  volunteerGroupId,
  volunteerGroupIds,
};
