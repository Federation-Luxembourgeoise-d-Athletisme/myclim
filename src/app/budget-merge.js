// Fusion d'un brouillon de budget avec la version la plus récente stockée.
//
// Le budget est un seul document Firestore : sans fusion, un enregistrement
// fait depuis un onglet ouvert depuis longtemps renvoyait tout le budget tel
// qu'il avait été chargé et effaçait ce qu'une autre personne avait enregistré
// entre-temps (ex. un réalisé saisi ailleurs). Ici on ne réapplique sur la
// version la plus récente que ce que l'utilisateur a réellement changé depuis
// qu'il a chargé le budget (base → brouillon).

const NUMERIC_FIELDS = new Set([
  "referenceForecast",
  "referenceActual",
  "currentForecast",
  "currentActual",
]);

const MERGE_FIELDS = [
  "section",
  "label",
  "details",
  "referenceForecast",
  "referenceActual",
  "currentForecast",
  "currentForecastFormula",
  "currentActual",
  "currentActualFormula",
  "actualReference",
  "comment",
  "isCustom",
];

const COLLECTION_KEYS = ["expenses", "revenues"];

function toNumber(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? Number(value.toFixed(4)) : null;
  const normalized = String(value).trim().replace(/\s+/g, "").replace(",", ".");
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(4)) : null;
}

function normalizeField(field, value) {
  if (NUMERIC_FIELDS.has(field)) return toNumber(value);
  if (field === "isCustom") return Boolean(value);
  return String(value ?? "").trim();
}

function sameField(field, left, right) {
  return normalizeField(field, left) === normalizeField(field, right);
}

function mergeCollection(baseRows = [], draftRows = [], latestRows = []) {
  const baseById = new Map(baseRows.map((row) => [row.id, row]));
  const draftById = new Map(draftRows.map((row) => [row.id, row]));
  const latestById = new Map(latestRows.map((row) => [row.id, row]));

  // Lignes que l'utilisateur a supprimées : elles disparaissent même si elles
  // existent encore dans la dernière version.
  const deletedIds = new Set(baseRows.filter((row) => !draftById.has(row.id)).map((row) => row.id));

  const mergedById = new Map();
  latestRows.forEach((latestRow) => {
    if (deletedIds.has(latestRow.id)) return;
    const baseRow = baseById.get(latestRow.id);
    const draftRow = draftById.get(latestRow.id);
    if (!baseRow || !draftRow) {
      mergedById.set(latestRow.id, { ...latestRow });
      return;
    }
    const merged = { ...latestRow };
    MERGE_FIELDS.forEach((field) => {
      if (!sameField(field, baseRow[field], draftRow[field])) merged[field] = draftRow[field];
    });
    mergedById.set(latestRow.id, merged);
  });

  // Lignes créées par l'utilisateur (absentes de sa base).
  draftRows.forEach((draftRow) => {
    if (!baseById.has(draftRow.id) && !latestById.has(draftRow.id)) mergedById.set(draftRow.id, { ...draftRow });
  });

  // Ordre : celui du brouillon (qui porte les déplacements de l'utilisateur),
  // puis les lignes ajoutées ailleurs, glissées après leur voisine d'origine.
  const order = draftRows.map((row) => row.id).filter((id) => mergedById.has(id));
  const placed = new Set(order);
  latestRows.forEach((latestRow, index) => {
    if (placed.has(latestRow.id) || !mergedById.has(latestRow.id)) return;
    let insertAt = 0;
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const position = order.indexOf(latestRows[previous].id);
      if (position >= 0) {
        insertAt = position + 1;
        break;
      }
    }
    order.splice(insertAt, 0, latestRow.id);
    placed.add(latestRow.id);
  });

  return order.map((id, index) => ({ ...mergedById.get(id), rowNumber: index + 1 }));
}

function mergeBudgetDraft(baseBudget, draftBudget, latestBudget) {
  if (!latestBudget) return draftBudget;
  if (!baseBudget) return draftBudget;

  const merged = { ...latestBudget };
  ["title", "meetingLevel", "referenceEditionId", "currentEditionId"].forEach((field) => {
    if (!sameField(field, baseBudget[field], draftBudget[field])) merged[field] = draftBudget[field];
  });
  COLLECTION_KEYS.forEach((key) => {
    merged[key] = mergeCollection(baseBudget[key], draftBudget[key], latestBudget[key]);
  });
  return merged;
}

// Plus longue sous-suite croissante : sert à repérer le minimum de lignes
// réellement déplacées (les autres ont seulement changé de numéro).
function longestIncreasingIndexes(values) {
  const tails = [];
  const tailIndexes = [];
  const previous = new Array(values.length).fill(-1);
  values.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (tails[middle] < value) low = middle + 1;
      else high = middle;
    }
    tails[low] = value;
    tailIndexes[low] = index;
    previous[index] = low > 0 ? tailIndexes[low - 1] : -1;
  });
  const kept = new Set();
  let cursor = tailIndexes[tails.length - 1] ?? -1;
  while (cursor >= 0) {
    kept.add(cursor);
    cursor = previous[cursor];
  }
  return kept;
}

// Changements à garder dans l'historique : les renumérotations automatiques
// (« Ordre » 53 → 54 sur toutes les lignes après un ajout) sont du bruit ; on
// ne garde qu'un changement « Déplacée » pour les lignes vraiment déplacées.
function buildHistoryChanges(originalBudget, nextBudget, changes = []) {
  const withoutRenumbering = changes.filter((change) => change.field !== "rowNumber");
  if (!originalBudget || !nextBudget) return withoutRenumbering;

  const moved = [];
  COLLECTION_KEYS.forEach((key) => {
    const originalIndex = new Map((originalBudget[key] || []).map((row, index) => [row.id, index]));
    const commonRows = (nextBudget[key] || []).filter((row) => originalIndex.has(row.id));
    const kept = longestIncreasingIndexes(commonRows.map((row) => originalIndex.get(row.id)));
    commonRows.forEach((row, index) => {
      if (kept.has(index)) return;
      moved.push({
        rowId: row.id,
        rowLabel: row.label,
        section: row.section,
        side: row.side,
        field: "moved",
        before: null,
        after: null,
      });
    });
  });

  return [...withoutRenumbering, ...moved];
}

export { buildHistoryChanges, mergeBudgetDraft };
