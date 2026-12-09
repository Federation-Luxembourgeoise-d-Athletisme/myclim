// Formule d'appel des invitations VIP (Margot, 09/12/2026).
// Civilité choisie par invité : « M » (Monsieur), « Mme » (Madame) ou
// « none » (sans civilité). Jamais devinée à partir du prénom.
//   M / Mme + nom      → « Bonjour Monsieur Goergen, » / « Dear Mr Goergen, »
//   sans civilité      → « Bonjour Alex Goergen, »     / « Dear Alex Goergen, »
//   civilité non choisie → comme sans civilité
//   aucun nom          → « Madame, Monsieur, »         / « Dear Sir or Madam, »
// Un intitulé personnalisé (« Cher Comité directeur ») passe toujours avant.

export const VIP_CIVILITY_VALUES = ["M", "Mme", "none"];

export function normalizeVipCivility(value) {
  const text = String(value || "").trim();
  return VIP_CIVILITY_VALUES.includes(text) ? text : "";
}

export function buildVipGreeting({ civility, firstName, lastName, greetingLabel, language } = {}) {
  const english = String(language || "fr").trim().toLowerCase() === "en";
  const custom = String(greetingLabel || "").trim();
  const first = String(firstName || "").trim();
  const last = String(lastName || "").trim();
  const title = normalizeVipCivility(civility);

  let line;
  if (custom) {
    line = custom;
  } else if ((title === "M" || title === "Mme") && last) {
    line = english ? `Dear ${title === "M" ? "Mr" : "Ms"} ${last}` : `Bonjour ${title === "M" ? "Monsieur" : "Madame"} ${last}`;
  } else if ((title === "M" || title === "Mme") && !first) {
    line = english ? (title === "M" ? "Dear Sir" : "Dear Madam") : `Bonjour ${title === "M" ? "Monsieur" : "Madame"}`;
  } else if (first || last) {
    line = `${english ? "Dear" : "Bonjour"} ${[first, last].filter(Boolean).join(" ")}`;
  } else {
    line = english ? "Dear Sir or Madam" : "Madame, Monsieur";
  }
  return /[,;:]$/.test(line) ? line : `${line},`;
}
