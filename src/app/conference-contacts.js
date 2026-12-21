import { capitalizeFirstName } from "./first-name.js";
import { findMatchingVipInvitation, getInvitationCurrentEditionValue, isInvitationArchived } from "./vip-helpers.js";

// Invités de la conférence Athlete@Work, dans le carnet d'adresses VIP
// (vipInvitations) : une personne = une fiche, deux colonnes par édition.
//   invitedByEdition.{édition}     invitée au meeting en VIP (module VIP)
//   conferenceByEdition.{édition}  invitée à la conférence ; vide = comme VIP
//   conferenceAttended             éditions où elle est venue (« 2025 », « 2026 »)
// Chaque page envoie son e-mail : VIP › Invitations l'invitation au meeting,
// Conférence › Invitations l'invitation à la conférence.

const fold = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9@.]+/g, " ").trim();
const EMAIL = /^[^@\s<>"';,]+@[^@\s<>"';,]+\.[^@\s<>"';,]+$/;

function getConferenceInviteValue(contact, editionId) {
  const own = String(contact?.conferenceByEdition?.[editionId] || "").trim().toLowerCase();
  if (own === "oui" || own === "non") return own;
  return getInvitationCurrentEditionValue(contact, editionId);
}

/** Vrai quand la colonne Conférence n'a jamais été choisie : elle suit la colonne VIP. */
function conferenceFollowsVip(contact, editionId) {
  const own = String(contact?.conferenceByEdition?.[editionId] || "").trim().toLowerCase();
  return own !== "oui" && own !== "non";
}

function listConferenceVisits(contact) {
  const years = Array.isArray(contact?.conferenceAttended) ? contact.conferenceAttended : [];
  return [...new Set(years.map((year) => String(year).trim()).filter(Boolean))].sort();
}

function cleanEmail(value) {
  const email = String(value || "").trim().replace(/^mailto:/i, "").replace(/^[<"']+|[>"']+$/g, "").toLowerCase();
  return EMAIL.test(email) ? email : "";
}

// « Lex DAMIT » → prénom Lex, nom DAMIT : le mot en majuscules est le nom.
// Sinon le premier mot est le prénom. Les noms de famille sont gardés tels quels.
function splitDisplayName(display) {
  const words = String(display || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { firstName: "", lastName: "" };
  const isUpper = (word) => /\p{L}/u.test(word) && word === word.toLocaleUpperCase("fr");
  const upperAt = words.findIndex(isUpper);
  if (upperAt > 0 && words.slice(upperAt).every(isUpper)) {
    return { firstName: capitalizeFirstName(words.slice(0, upperAt).join(" ")), lastName: words.slice(upperAt).join(" ") };
  }
  return { firstName: capitalizeFirstName(words[0]), lastName: words.slice(1).join(" ") };
}

const HEADER_KEYS = [
  ["email", /mail/],
  ["firstName", /^pre ?nom|^first/],
  ["lastName", /^nom|^last|^name$|^surname/],
  ["organization", /compagnie|entreprise|organi|societe|company|employeur/],
  ["visits", /venu|edition|annee|year/],
];

function readHeader(cells) {
  const columns = {};
  cells.forEach((cell, index) => {
    const key = fold(cell);
    const found = HEADER_KEYS.find(([name, pattern]) => columns[name] === undefined && pattern.test(key));
    if (found) columns[found[0]] = index;
  });
  return columns.email === undefined ? null : columns;
}

const readVisits = (value) => (String(value || "").match(/20\d\d/g) || []);

/**
 * Ce que l'on colle : liste Outlook (« "Nom" <mail>; … »), adresses seules,
 * ou tableau Excel copié (en-têtes Nom, Prénom, Entreprise, Mail, Venu).
 * Retourne { rows: [{ firstName, lastName, organization, email, visits }], skipped: [texte] }.
 */
function parseContactList(input) {
  const lines = String(input || "").replace(/\r/g, "").split("\n");
  const headerAt = lines.findIndex((line) => line.includes("\t") && readHeader(line.split("\t")));
  const rows = [];
  const skipped = [];

  if (headerAt >= 0) {
    const columns = readHeader(lines[headerAt].split("\t"));
    lines.slice(headerAt + 1).forEach((line) => {
      if (!line.trim()) return;
      const cells = line.split("\t");
      const cell = (name) => (columns[name] === undefined ? "" : String(cells[columns[name]] || "").trim());
      const row = {
        firstName: capitalizeFirstName(cell("firstName")),
        lastName: cell("lastName"),
        organization: cell("organization"),
        email: cleanEmail(cell("email")),
        visits: readVisits(cell("visits")),
      };
      if (row.email) rows.push(row);
      else skipped.push([row.firstName, row.lastName, row.organization].filter(Boolean).join(" ") || line.trim());
    });
  } else {
    String(input || "").split(/[;\n,]+/).forEach((part) => {
      const piece = part.trim();
      if (!piece) return;
      const bracket = piece.match(/^(.*?)<([^>]+)>\s*$/);
      const email = cleanEmail(bracket ? bracket[2] : piece);
      if (!email) {
        skipped.push(piece);
        return;
      }
      const display = bracket ? bracket[1].trim().replace(/^["']|["']$/g, "").trim() : "";
      const name = display && !display.includes("@") ? splitDisplayName(display) : { firstName: "", lastName: "" };
      rows.push({ ...name, organization: "", email, visits: [] });
    });
  }

  // Une adresse collée deux fois ne compte qu'une fois (on garde la plus complète).
  const byEmail = new Map();
  rows.forEach((row) => {
    const current = byEmail.get(row.email);
    if (!current) byEmail.set(row.email, row);
    else byEmail.set(row.email, {
      firstName: current.firstName || row.firstName,
      lastName: current.lastName || row.lastName,
      organization: current.organization || row.organization,
      email: row.email,
      visits: [...new Set([...current.visits, ...row.visits])],
    });
  });
  return { rows: [...byEmail.values()], skipped };
}

/**
 * Ce que l'import va faire, avant d'écrire quoi que ce soit.
 * year : édition où ces personnes sont venues, pour les lignes sans colonne « Venu ».
 */
function planContactImport(rows, contacts, editionId, year = "") {
  const plan = { create: [], update: [], already: [], archived: [] };
  const seen = new Set();
  rows.forEach((row) => {
    const visits = [...new Set([...(row.visits || []), ...(year ? [String(year)] : [])])].sort();
    const match = findMatchingVipInvitation(contacts, row);
    if (match && seen.has(match.id)) return;
    if (match) seen.add(match.id);
    if (!match) {
      plan.create.push({ ...row, visits });
      return;
    }
    if (isInvitationArchived(match)) {
      plan.archived.push({ row, contact: match });
      return;
    }
    const known = listConferenceVisits(match);
    const newVisits = visits.filter((visit) => !known.includes(visit));
    const invited = getConferenceInviteValue(match, editionId) === "oui" && !conferenceFollowsVip(match, editionId);
    // Champs vides de la fiche complétés, jamais écrasés.
    const fill = Object.fromEntries(["firstName", "lastName", "organization", "email"]
      .filter((field) => !String(match[field] || "").trim() && String(row[field] || "").trim())
      .map((field) => [field, row[field]]));
    if (invited && !newVisits.length && !Object.keys(fill).length) plan.already.push({ row, contact: match });
    else plan.update.push({ row, contact: match, visits: newVisits, fill });
  });
  return plan;
}

/** Nouvelle fiche du carnet : invitée à la conférence, pas au meeting en VIP. */
function buildConferenceContact(row, editionId) {
  return {
    firstName: row.firstName || "",
    lastName: row.lastName || "",
    organization: row.organization || "",
    email: row.email,
    category: "",
    civility: "",
    invitationMailLanguage: "fr",
    mailGreetingLabel: "",
    notes: "",
    invitedByEdition: { [editionId]: "non" },
    conferenceByEdition: { [editionId]: "oui" },
    conferenceAttended: row.visits || [],
    addedFrom: "conference",
    archivedAt: null,
    archivedReason: "",
    invitationMailStatus: "not_sent",
  };
}

export {
  buildConferenceContact,
  cleanEmail,
  conferenceFollowsVip,
  getConferenceInviteValue,
  listConferenceVisits,
  parseContactList,
  planContactImport,
  splitDisplayName,
};
