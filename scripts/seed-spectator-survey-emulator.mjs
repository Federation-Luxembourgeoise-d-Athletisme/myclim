// Questionnaire spectateurs + feedback live : données pour tester en local.
// NE TOURNE QUE SUR LES ÉMULATEURS Firebase (auth 9099 + firestore 8080).
//
//   node scripts/seed-spectator-survey-emulator.mjs
//
// Compte de test (émulateur uniquement) : enquete.lunex@myclim.test / Enquete-Lunex-2027
// (gestionnaire, comme les étudiants LUNEX : mode enquêteur /app/enquete et
// page Durabilité). Données : ~150 réponses fictives (enquêteurs + en ligne)
// et une vingtaine de feedbacks pour l'édition active.
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIRESTORE_EMULATOR_HOST) || !/^(127\.0\.0\.1|localhost):/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST)) {
  console.error("Refus : ce script ne s'utilise qu'avec les émulateurs locaux.");
  process.exit(1);
}

const PROJECT_ID = "myclim-5b5e5";
const TEST_EMAIL = "enquete.lunex@myclim.test";
const TEST_PASSWORD = "Enquete-Lunex-2027";

initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();

const platform = await db.doc("appSettings/platform").get();
const editionId = String(platform.data()?.activeEdition || "2027");

let user;
try {
  user = await auth.getUserByEmail(TEST_EMAIL);
} catch {
  user = await auth.createUser({ email: TEST_EMAIL, password: TEST_PASSWORD, emailVerified: true, displayName: "Zoé Enquête" });
}
await db.doc(`users/${user.uid}`).set({
  firstName: "Zoé",
  lastName: "Enquête",
  email: TEST_EMAIL,
  role: "gestionnaire",
  roles: ["gestionnaire"],
  userTypes: ["gestionnaire"],
  accountStatus: "actif",
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });

// Tirage reproductible.
let seed = 42;
const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
const pick = (weights) => {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (const [key, weight] of Object.entries(weights)) { r -= weight; if (r <= 0) return key; }
  return Object.keys(weights)[0];
};
const maybe = (p, value) => (rnd() < p ? value : undefined);
const clean = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));

const interviewers = [
  { uid: user.uid, name: "Zoé Enquête" },
  { uid: "fake-interviewer-2", name: "Fadil (test)" },
  { uid: "fake-interviewer-3", name: "Étudiant 3 (test)" },
];
const start = new Date("2027-01-17T13:45:00+01:00").getTime();

function tripAnswers() {
  const mode = pick({ car: 52, pt: 27, walk: 8, bike: 6, taxi: 3, plane: 2, moto: 1, other: 1 });
  const noticed = ["cups", "bins", "food"].filter(() => rnd() < 0.45);
  return clean({
    from: pick({ lu: 78, fr: 9, be: 4, de: 6, oth: 3 }),
    mode,
    carPeople: mode === "car" ? pick({ 1: 15, 2: 40, 3: 22, 4: 16, 5: 7 }) : undefined,
    bikePark: mode === "bike" ? pick({ y: 3, n: 1, dk: 2 }) : undefined,
    info: pick({ y: 32, n: 68 }),
    noticed: noticed.length ? noticed : ["none"],
    age: pick({ u16: 6, 16: 20, 25: 18, 35: 31, 50: 17, 65: 7, pns: 1 }),
  });
}

const batch = db.batch();
for (let i = 0; i < 120; i += 1) {
  const interviewer = interviewers[i % interviewers.length];
  const at = new Date(start + i * 95000);
  batch.set(db.collection("spectatorSurveys").doc(`seed-int-${i}`), {
    editionId, source: "interviewer", answers: tripAnswers(), lang: "en",
    interviewerUid: interviewer.uid, interviewerName: interviewer.name,
    moment: at.getHours() < 15 ? "before" : at.getHours() < 17 ? "during" : "after",
    place: pick({ queue: 3, hall: 3, bar: 2, stands: 1 }),
    savedAt: at.toISOString(), createdAt: Timestamp.fromDate(at),
  });
}
const ideas = ["Navette depuis la gare", "More bike parking signs", "Annoncer le tram dans le mail du billet", "Plus de poubelles de tri près des tribunes", "Mehr vegetarisches Essen"];
for (let i = 0; i < 34; i += 1) {
  const answers = tripAnswers();
  const knew = pick({ y: 3, n: 7 });
  const ease = Number(pick({ 5: 12, 4: 13, 3: 6, 2: 2, 1: 1 }));
  Object.assign(answers, clean({
    knew,
    where: knew === "y" ? ["web", "social", "posters", "announce"].filter(() => rnd() < 0.4) : undefined,
    used: (answers.noticed || []).filter((v) => v !== "none" && rnd() < 0.6),
    air: pick({ y: 2, n: 8 }),
    daily: ["active", "plastic", "sort"].filter(() => rnd() < 0.3),
    access: pick({ y: 1, n: 12, pns: 1 }),
    ease,
    easeHow: ease <= 3 ? maybe(0.7, "Plus de panneaux vers les tribunes") : undefined,
    welcome: Number(pick({ 5: 20, 4: 10, 3: 3, 2: 1 })),
    report: Number(pick({ 5: 6, 4: 8, 3: 10, 2: 6, 1: 4 })),
    practice: pick({ club: 3, fun: 4, no: 6 }),
    inspired: pick({ y: 5, maybe: 4, n: 3 }),
    clubsInfo: pick({ y: 1, n: 3 }),
    gender: pick({ w: 5, m: 5, x: 1, pns: 1 }),
    idea: maybe(0.15, ideas[i % ideas.length]),
  }));
  delete answers.info;
  answers.info = pick({ y: 3, n: 7 });
  const at = new Date(start + 3 * 3600000 + i * 600000);
  batch.set(db.collection("spectatorSurveys").doc(`seed-online-${i}`), {
    editionId, source: "online", answers: clean(answers), lang: pick({ en: 3, fr: 5, de: 2 }), createdAt: Timestamp.fromDate(at),
  });
}
const feedback = [
  "Great atmosphere!", "Super ambiance", "More food choice please", "Tolle Stimmung", "Queue at the bar too long",
  "Plus de choix à manger", "Amazing races, great atmosphere", "Speaker super", "Bigger screen for results", "Toiletten zu weit",
  "Well organised, thank you", "Très bien organisé", "More seats near the finish", "Ambiance top, bravo", "Music between races",
  "Parking difficile", "Great volunteers", "Bénévoles super sympas", "Le parking c'était de la merde",
];
feedback.forEach((text, i) => {
  const blocked = /merde/.test(text);
  batch.set(db.collection("liveFeedback").doc(`seed-fb-${i}`), {
    editionId, text, lang: /[éèà]|ambiance|super|parking/i.test(text) ? "fr" : /Stimmung|Toiletten/.test(text) ? "de" : "en",
    hidden: blocked, autoBlocked: blocked, createdAt: Timestamp.fromDate(new Date(start + i * 7 * 60000)),
  });
});
await batch.commit();

console.log(`Questionnaire spectateurs (édition ${editionId}) : 120 réponses enquêteurs, 34 en ligne, ${feedback.length} feedbacks ; compte ${TEST_EMAIL} prêt.`);
