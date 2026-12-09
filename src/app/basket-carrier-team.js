// Équipe bénévole « Porte-panier » ↔ porte-paniers inscrits dans U12 / U14
// (Margot, 09/12/2026 : « relie le groupe porte panier des bénévoles aux
// portes panier inscrits dans u12/u14 »). Les enfants restent gérés dans
// U12 / U14 (demandes u14Requests de type porte_panier) ; l'équipe les montre
// et compte ceux qui sont retenus. Testé dans tests/basket-carrier-team.test.js.

import { normalizeTeamName } from "./team-linked-roles.js";

// « Porte-panier », « Porte-paniers », « Basket carriers », « Panier »…
function isBasketCarrierTeam(teamName) {
  return /\b(porte[\s-]?paniers?|paniers?|basket[\s-]?carriers?|baskets?)\b/.test(normalizeTeamName(teamName));
}

// Retenus = comptent dans l'équipe (confirmés par le parent ou en attente de
// sa réponse) ; les autres sont montrés à part, désistés et non retenus exclus.
const RETAINED = ["confirmed", "waiting-parent", "overdue"];
const ORDER = { confirmed: 0, "waiting-parent": 1, overdue: 2, "to-decide": 3, waitlist: 4, received: 5 };

// getStage : getU14ChildStage (u14-stage.js), passé en paramètre pour que ce
// module reste sans Firebase (testable sous Node).
function buildBasketCarrierRoster(requests = [], getStage) {
  const rows = requests
    .filter((request) => String(request?.requestType || "").trim().toLowerCase() === "porte_panier")
    .map((request) => ({ request, stage: getStage(request) }))
    .filter(({ stage }) => !["withdrawn", "rejected"].includes(stage.key))
    .map(({ request, stage }) => ({
      id: request.id,
      name:
        `${request.childFirstName || ""} ${request.childLastName || ""}`.trim() || request.childName || "?",
      club: request.club || "",
      category: request.category || request.childCategory || "",
      stage,
      retained: RETAINED.includes(stage.key),
    }))
    .sort((left, right) => (ORDER[left.stage.key] ?? 9) - (ORDER[right.stage.key] ?? 9) || left.name.localeCompare(right.name, "fr"));
  return { rows, retained: rows.filter((row) => row.retained).length };
}

export { buildBasketCarrierRoster, isBasketCarrierTeam };
