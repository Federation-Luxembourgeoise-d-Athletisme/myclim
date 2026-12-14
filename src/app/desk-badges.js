import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../services/firebase";

// Badges remis à un poste de caisse (Margot, 14/12/2026 : au guichet VIP, les
// bénévoles de la caisse VIP remettent aussi des badges rangés dans la boîte
// « VIP » ; tout doit être au même endroit que le check-in des invités).
//
// Une boîte du guichet peut être rattachée à un poste de caisse (Réglages ›
// Boîtes du guichet). Le module Accréditations publie alors les badges de
// cette boîte dans deskBadges/{édition__clé}, une petite fiche sans données
// d'accréditation (nom, type, libellé, boîte, poste) que les postes de caisse
// peuvent lire, et où ils notent la remise. Le module reprend ensuite ces
// remises dans ses propres données.

const DESK_BADGES_COLLECTION = "deskBadges";


async function applyDeskBadgeWrites(writes) {
  for (let start = 0; start < writes.length; start += 400) {
    const batch = writeBatch(db);
    writes.slice(start, start + 400).forEach(({ id, data }) => {
      batch.set(doc(db, DESK_BADGES_COLLECTION, id), { ...data, updatedAt: serverTimestamp() }, { merge: true });
    });
    await batch.commit();
  }
}

// Fiches publiées : d'une édition (module), ou d'un poste (caisse).
function useDeskBadges({ editionId, postId = null, enabled = true }) {
  const [badges, setBadges] = useState([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!enabled || !editionId) return undefined;
    const constraints = [where("editionId", "==", editionId)];
    if (postId) constraints.push(where("postId", "==", postId));
    return onSnapshot(
      query(collection(db, DESK_BADGES_COLLECTION), ...constraints),
      (snapshot) => {
        setBadges(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
        setLoaded(true);
      },
      (error) => {
        console.error("Desk badges load failed", error);
        setLoaded(true);
      },
    );
  }, [editionId, postId, enabled]);
  return { badges, loaded };
}

// Remise (ou annulation) d'un badge à un poste de caisse.
function setDeskBadgeHandedOver(badge, { handedOver, operator = "", postName = "" }) {
  return updateDoc(doc(db, DESK_BADGES_COLLECTION, badge.id), {
    handedOverAt: handedOver ? new Date().toISOString() : null,
    handedOverBy: handedOver ? operator : "",
    handedOverPostName: handedOver ? postName : "",
    updatedAt: serverTimestamp(),
  });
}

export { DESK_BADGES_COLLECTION, applyDeskBadgeWrites, setDeskBadgeHandedOver, useDeskBadges };
export { deskBadgeDocId, getPostForBox, normalizeKey as normalizeDeskName, planDeskBadgeSync } from "./desk-badges-helpers.js";
