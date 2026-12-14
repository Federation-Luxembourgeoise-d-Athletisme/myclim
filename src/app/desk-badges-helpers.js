// Logique pure des badges remis à un poste de caisse (voir desk-badges.js),
// testée dans tests/desk-badges.test.js.

function normalizeKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function deskBadgeDocId(editionId, badgeKey) {
  return `${editionId}__${String(badgeKey).replace(/\//g, "_")}`;
}

// Poste d'une boîte : celui réglé, sinon la boîte « VIP » va au poste
// « vip » (Entrée VIP, poste par défaut de la caisse) s'il existe.
function getPostForBox(box, storageLocationPosts = {}, posts = []) {
  if (!box) return "";
  if (Object.prototype.hasOwnProperty.call(storageLocationPosts, box)) {
    const postId = storageLocationPosts[box];
    return posts.some((post) => post.id === postId) ? postId : "";
  }
  return normalizeKey(box) === "vip" && posts.some((post) => post.id === "vip") ? "vip" : "";
}

const time = (value) => {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

// Compare les badges du module (rows : toutes les lignes du guichet, imprimés
// ou non) aux fiches publiées. Renvoie :
// - writes : fiches à créer / mettre à jour / retirer d'un poste ;
// - handOvers : badges remis à la caisse que le module doit noter « Remis ».
// Pure.
function planDeskBadgeSync({ rows, existing, editionId, postForBox }) {
  const existingById = new Map(existing.map((record) => [record.id, record]));
  const writes = [];
  const handOvers = [];
  const seen = new Set();

  rows.forEach((row) => {
    const id = deskBadgeDocId(editionId, row.key);
    seen.add(id);
    const current = existingById.get(id);
    const printed = row.step === "done" || row.step === "given";
    const postId = printed ? postForBox(row.location) : "";

    if (!postId) {
      // Plus à remettre à un poste : on retire la fiche du poste (sans la
      // supprimer, pour garder la trace d'une remise).
      if (current && current.postId) writes.push({ id, data: { postId: "" } });
      return;
    }

    // Remise faite à la caisse (après la dernière impression) : le module la reprend.
    const cashHandedOver = Boolean(current?.handedOverAt) && time(current.handedOverAt) >= time(row.printedAt);
    if (row.step === "done" && cashHandedOver) handOvers.push({ row, record: current });

    const handedOverAt =
      row.step === "given" ? current?.handedOverAt || row.handedOverAt || new Date().toISOString() : cashHandedOver ? current.handedOverAt : null;
    const data = {
      editionId,
      badgeKey: row.key,
      name: row.name || "",
      kind: row.kind || "",
      role: row.role || "",
      box: row.location,
      postId,
      printedAt: row.printedAt || "",
      handedOverAt,
    };
    if (!handedOverAt) {
      data.handedOverBy = "";
      data.handedOverPostName = "";
    }
    const changed = !current || Object.entries(data).some(([field, value]) => (current[field] ?? null) !== (value ?? null));
    if (changed) writes.push({ id, data });
  });

  return { writes, handOvers, seen };
}

export { deskBadgeDocId, getPostForBox, normalizeKey, planDeskBadgeSync };
