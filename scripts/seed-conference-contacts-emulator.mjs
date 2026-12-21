// Données de test des invitations de la conférence Athlete@Work (édition 2027) :
// quelques fiches du carnet VIP (VIP, VIP non invité, archivée) et la page en ligne.
// NE TOURNE QUE SUR LES ÉMULATEURS Firebase (auth 9099 + firestore 8080).
//
//   node scripts/seed-conference-contacts-emulator.mjs
//
// Compte de test (émulateur uniquement) : gestionnaire.test@myclim.test /
// Gestionnaire-Test-2027 (rôle gestionnaire : ouvre /app/vip et /app/athlete-at-work).
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIRESTORE_EMULATOR_HOST) || !/^(127\.0\.0\.1|localhost):/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST)) {
  console.error("Refus : ce script ne s'utilise qu'avec les émulateurs locaux.");
  process.exit(1);
}

const PROJECT_ID = "myclim-5b5e5";
const EDITION = "2027";
const TEST_EMAIL = "gestionnaire.test@myclim.test";
const TEST_PASSWORD = "Gestionnaire-Test-2027";

initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();
const now = FieldValue.serverTimestamp();

const contact = (firstName, lastName, organization, email, vip, extra = {}) => ({
  firstName, lastName, organization, email, category: "", civility: "", invitationMailLanguage: "fr",
  invitedByEdition: { [EDITION]: vip }, archivedAt: null, invitationMailStatus: "not_sent", createdAt: now, updatedAt: now, ...extra,
});

const contacts = {
  "conftest-1": contact("Bob", "Seyler", "CMCM", "bob.seyler@example.test", "oui"),
  "conftest-2": contact("Claire", "Dupont", "Ville de Luxembourg", "claire.dupont@example.test", "oui"),
  "conftest-3": contact("Luc", "Kremer", "POST", "luc.kremer@example.test", "non"),
  "conftest-4": contact("Anna", "Weber", "BGL", "anna.weber@example.test", "oui", { archivedAt: now }),
};

const batch = db.batch();
batch.set(db.doc("appSettings/platform"), { activeEdition: EDITION }, { merge: true });
Object.entries(contacts).forEach(([id, data]) => batch.set(db.doc(`vipInvitations/${id}`), data));
batch.set(db.doc("siteContent/athleteAtWork"), {
  editionId: EDITION, open: true, theme: "Athlete as a Brand", date: "2027-01-15", start: "11:00", end: "12:30", room: "Coque",
  lunchOffered: true, speakers: [{ name: "Charel Grethen", title: "Finaliste olympique" }], moderators: [], programme: [], updatedAt: now,
});
await batch.commit();

let user;
try {
  user = await auth.getUserByEmail(TEST_EMAIL);
} catch {
  user = await auth.createUser({ email: TEST_EMAIL, password: TEST_PASSWORD, emailVerified: true, displayName: "Gestionnaire Test" });
}
await db.doc(`users/${user.uid}`).set(
  { firstName: "Gestionnaire", lastName: "Test", email: TEST_EMAIL, role: "gestionnaire", roles: ["gestionnaire"], userTypes: ["gestionnaire"], accountStatus: "actif", updatedAt: now },
  { merge: true },
);

console.log(`${Object.keys(contacts).length} fiches du carnet VIP et la page de la conférence ; compte ${TEST_EMAIL} prêt.`);
