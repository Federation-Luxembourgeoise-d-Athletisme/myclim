// Équipes bénévoles › e-mail d'affectation : texte modifiable avant l'envoi
// (Margot, 09/12/2026 : « voir le mail que j'envoie et le modifier »).
//
// Le texte est un modèle commun (appSettings/volunteerAssignmentMail) avec des
// champs remplis pour chaque bénévole. Une ligne qui contient {autres équipes}
// disparaît quand la personne n'a qu'une équipe. Règles pures, testées dans
// tests/volunteer-assignment-mail.test.js.

const ASSIGNMENT_MAIL_DOC_PATH = ["appSettings", "volunteerAssignmentMail"];

const ASSIGNMENT_MAIL_FIELDS = ["{prénom}", "{équipe}", "{fonction}", "{autres équipes}", "{lien}"];

const DEFAULT_ASSIGNMENT_MAIL = {
  subject: "Votre affectation bénévole MyCLIM / Your volunteer assignment",
  bodyFr: `Bonjour {prénom},

Une affectation vient d'être préparée pour vous sur MyCLIM.

Rôle principal : {équipe}
Fonction : {fonction}
Autres équipes : {autres équipes}

Connectez-vous à votre espace MyCLIM pour consulter les détails de mission et les informations utiles.

{lien}

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting`,
  bodyEn: `Hello {prénom},

A volunteer assignment has been prepared for you on MyCLIM.

Main role: {équipe}
Function: {fonction}
Other teams: {autres équipes}

Log in to your MyCLIM space to view your mission details and useful information.

{lien}

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
};

const ROLE_EN = { "Chef d'équipe": "Team leader", "Bénévole": "Volunteer", "Remplaçant": "Substitute" };

function normalizeAssignmentMail(data) {
  const text = (value, fallback) => (typeof value === "string" && value.trim() ? value : fallback);
  return {
    subject: text(data?.subject, DEFAULT_ASSIGNMENT_MAIL.subject),
    bodyFr: text(data?.bodyFr, DEFAULT_ASSIGNMENT_MAIL.bodyFr),
    bodyEn: text(data?.bodyEn, DEFAULT_ASSIGNMENT_MAIL.bodyEn),
  };
}

function isDefaultAssignmentMail(template) {
  const current = normalizeAssignmentMail(template);
  return ["subject", "bodyFr", "bodyEn"].every((key) => current[key] === DEFAULT_ASSIGNMENT_MAIL[key]);
}

function fillText(text, values) {
  return String(text || "")
    .split("\n")
    .filter((line) => !(line.includes("{autres équipes}") && !values["{autres équipes}"]))
    .map((line) => ASSIGNMENT_MAIL_FIELDS.reduce((result, field) => result.split(field).join(values[field] || ""), line))
    .join("\n");
}

// data : { firstName, team, role, otherTeams: [{ name, role }], link }
function fillAssignmentMail(template, data = {}) {
  const current = normalizeAssignmentMail(template);
  const others = (Array.isArray(data.otherTeams) ? data.otherTeams : []).filter((team) => team?.name);
  const base = {
    "{prénom}": String(data.firstName || "").trim(),
    "{équipe}": data.team || "",
    "{lien}": data.link || "",
  };
  const fr = {
    ...base,
    "{fonction}": data.role || "Bénévole",
    "{autres équipes}": others.map((team) => `${team.name} (${team.role || "Bénévole"})`).join(", "),
  };
  const en = {
    ...base,
    "{fonction}": ROLE_EN[data.role || "Bénévole"] || data.role,
    "{autres équipes}": others.map((team) => `${team.name} (${ROLE_EN[team.role || "Bénévole"] || team.role})`).join(", "),
  };
  return {
    subject: fillText(current.subject, fr).replace(/\s+/g, " ").trim(),
    bodyFr: fillText(current.bodyFr, fr).trim(),
    bodyEn: fillText(current.bodyEn, en).trim(),
  };
}

export {
  ASSIGNMENT_MAIL_DOC_PATH,
  ASSIGNMENT_MAIL_FIELDS,
  DEFAULT_ASSIGNMENT_MAIL,
  fillAssignmentMail,
  isDefaultAssignmentMail,
  normalizeAssignmentMail,
};
