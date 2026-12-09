// Compte de test pour la page Budget (édition 2027), pour tester deux
// enregistrements simultanés. NE TOURNE QUE SUR LES ÉMULATEURS Firebase.
//
//   node scripts/seed-budget-emulator.mjs
//
// Compte de test (émulateur uniquement) : budget.test@myclim.test /
// Budget-Test-2027 (rôle admin).
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIRESTORE_EMULATOR_HOST) || !/^(127\.0\.0\.1|localhost):/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST)) {
  console.error("Refus : ce script ne s'utilise qu'avec les émulateurs locaux.");
  process.exit(1);
}

const TEST_EMAIL = "budget.test@myclim.test";
const TEST_PASSWORD = "Budget-Test-2027";

initializeApp({ projectId: "myclim-5b5e5" });
const auth = getAuth();
const db = getFirestore();

let user;
try {
  user = await auth.getUserByEmail(TEST_EMAIL);
} catch {
  user = await auth.createUser({ email: TEST_EMAIL, password: TEST_PASSWORD, emailVerified: true, displayName: "Budget Test" });
}
await db.doc(`users/${user.uid}`).set(
  { firstName: "Budget", lastName: "Test", email: TEST_EMAIL, role: "admin", roles: ["admin"], userTypes: ["admin"], accountStatus: "actif", updatedAt: FieldValue.serverTimestamp() },
  { merge: true },
);
console.log(`OK : ${TEST_EMAIL} (admin)`);
