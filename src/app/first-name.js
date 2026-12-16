// Majuscule forcée sur les prénoms (Margot, 16/12/2026 : des bénévoles
// s'inscrivent sans majuscule). On ne touche qu'à la première lettre de chaque
// partie (« marie-anne » → « Marie-Anne ») ; le reste est gardé tel quel
// (« McKenna »). Les particules au milieu restent en minuscules
// (« Maria de Lurdes »). Les noms de famille ne sont jamais modifiés : « de
// Souza » et « De Souza » existent tous les deux.
const PARTICLES = new Set(["da", "das", "de", "del", "di", "do", "dos", "du", "e", "la", "van", "von", "y"]);

function capitalizeFirstName(value) {
  return String(value || "")
    .trim()
    .replace(/[^\s-]+/gu, (part, offset) =>
      offset > 0 && PARTICLES.has(part) ? part : part.charAt(0).toLocaleUpperCase("fr") + part.slice(1),
    );
}

// Formulaire entier : firstName, parentFirstName, guardianFirstName… et les enfants.
function withCapitalizedFirstNames(formData = {}) {
  return Object.fromEntries(
    Object.entries(formData).map(([key, value]) => {
      if (/firstName$/i.test(key) && typeof value === "string") return [key, capitalizeFirstName(value)];
      if (key === "children" && Array.isArray(value)) return [key, value.map(withCapitalizedFirstNames)];
      return [key, value];
    }),
  );
}

export { capitalizeFirstName, withCapitalizedFirstNames };
