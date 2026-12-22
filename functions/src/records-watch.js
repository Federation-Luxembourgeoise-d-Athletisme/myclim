// ── Records : recherche automatique, chaque matin ──────────────────────────
// Lit les mêmes sources que le bouton « Rechercher les mises à jour »
// (/api/records du site : World Athletics, FLA, Wikipédia) et garde le résultat
// dans recordLookups/daily. Rien n'est enregistré dans les tables : l'onglet
// Animation › Records montre les différences à valider. Les gestionnaires sont
// prévenus seulement quand une ligne vraiment nouvelle apparaît.
/* global process */

import admin from "firebase-admin";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions";
import { notifyUsers, usersWithRoles } from "./notifications.js";

const DEFAULT_APP_BASE_URL = "https://cmcm-luxembourg-indoor-meeting.lu";
const SCOPES_PER_CALL = 18;

/** Monde, continents, Luxembourg, pays déjà suivis et pays des engagés, par paquets. */
export function lookupBatches(savedSets, athletes) {
  const codes = [...savedSets.map((set) => set.nation), ...athletes
    .filter((athlete) => !athlete.staffRole && String(athlete.status || "").toLowerCase() !== "out")
    .map((athlete) => athlete.nationality)].map((code) => String(code || "").trim().toUpperCase()).filter((code) => /^[A-Z]{3}$/.test(code));
  const scopes = ["world", "areas", ...[...new Set(["LUX", ...codes])].sort()];
  return Array.from({ length: Math.ceil(scopes.length / SCOPES_PER_CALL) }, (_, i) => scopes.slice(i * SCOPES_PER_CALL, (i + 1) * SCOPES_PER_CALL));
}

const signature = (record) => [record?.mark, record?.athlete, record?.date].map((v) => v || "").join("|");

/** Lignes différentes des tables enregistrées et pas encore trouvées la veille (sauf lignes corrigées à la main). */
export function newRows(savedSets, foundSets, previousSets) {
  const index = (sets) => new Map(sets.flatMap((set) => Object.entries(set.records || {}).map(([key, record]) => [`${set.id}|${key}`, record])));
  const saved = index(savedSets);
  const previous = index(previousSets);
  return [...index(foundSets)].filter(([id, record]) => !saved.get(id)?.manual && signature(record) !== signature(saved.get(id)) && signature(record) !== signature(previous.get(id))).map(([id]) => id);
}

export const recordsDailyLookup = onSchedule(
  { region: "europe-west1", schedule: "every day 06:00", timeZone: "Europe/Luxembourg", timeoutSeconds: 180 },
  async () => {
    const db = admin.firestore();
    const ref = db.collection("recordLookups").doc("daily");
    const [savedSnapshot, platform, previousSnapshot] = await Promise.all([
      db.collection("referenceRecords").get(), db.collection("appSettings").doc("platform").get(), ref.get(),
    ]);
    const savedSets = savedSnapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    const edition = String(platform.data()?.activeEdition || "").trim();
    const athletes = edition ? (await db.collection("athletes").where("editionId", "==", edition).get()).docs.map((entry) => entry.data()) : [];

    const base = String(process.env.APP_BASE_URL || DEFAULT_APP_BASE_URL).replace(/\/$/, "");
    const sets = [];
    const errors = [];
    for (const batch of lookupBatches(savedSets, athletes)) {
      try {
        const response = await fetch(`${base}/api/records?scopes=${batch.join(",")}`, { signal: AbortSignal.timeout(45_000) });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
        sets.push(...payload.sets);
        errors.push(...payload.errors);
      } catch (error) {
        errors.push(`${batch[0]}… : ${error.message}`);
      }
    }
    if (errors.length) logger.warn("Records lookup: some sources were not read", { errors });

    const before = JSON.parse(previousSnapshot.data()?.sets || "[]");
    // Une source en panne ce matin garde ce qu'elle avait donné la veille.
    const found = new Set(sets.map((set) => set.id));
    const kept = errors.length ? before.filter((set) => !found.has(set.id)) : [];
    const all = [...sets, ...kept];
    // En texte : les clés « 60m|W » et les listes imbriquées passent sans conversion.
    await ref.set({ sets: JSON.stringify(all), errors: errors.slice(0, 20), checkedAt: admin.firestore.FieldValue.serverTimestamp() });

    const fresh = newRows(savedSets, sets, before);
    logger.info("Records lookup done", { sets: sets.length, fresh: fresh.length, errors: errors.length });
    if (!fresh.length) return;
    await notifyUsers({
      users: await usersWithRoles(["admin", "gestionnaire"]),
      type: "record_update",
      title: { fr: "Records à vérifier", en: "Records to check" },
      body: {
        fr: `La recherche de ce matin a trouvé ${fresh.length} ligne(s) nouvelle(s) dans les records.`,
        en: `This morning's search found ${fresh.length} new record row(s).`,
      },
      path: "/app/animation/records",
    });
  },
);
