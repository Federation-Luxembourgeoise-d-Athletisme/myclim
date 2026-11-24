// Planning (colonnes ≠ groupes) : données pour tester en local.
// NE TOURNE QUE SUR LES ÉMULATEURS Firebase (auth 9099 + firestore 8080).
//
//   node scripts/seed-planning-emulator.mjs
//
// Compte de test (émulateur uniquement) : admin.planning@myclim.test / Admin-Planning-2027
// Données : les 17 équipes bénévoles et 11 équipes organisation 2027 (noms
// réels, sans les membres), deux chefs d'équipe fictifs, et le samedi 2027 à
// l'ANCIEN format (colonnes = équipes, dont « Technique & installation »)
// pour vérifier la conversion à la lecture.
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
const TEST_EMAIL = "admin.planning@myclim.test";
const TEST_PASSWORD = "Admin-Planning-2027";

initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();

const roles = [
  ["role-transport", "Transport", ["Chauffeur entrainement", "runner", "reserve"]],
  ["role-warmup", "infield", []],
  ["role-callroom", "Tribune management", ["tribune S1", "reserve"]],
  ["role-1776194118650", "Runner U12/U14", ["Testeur"]],
  ["role-1780587829236", "Hurlde Team", []],
  ["role-1780648549422", "Patator Team", []],
  ["role-1780648817822", "Médical team", []],
  ["role-1780648870604", "VIP team", ["bar", "runner", "waiters", "reserve"]],
  ["role-1780648919937", "Porte-panier", []],
  ["role-1780649038749", "Speaker", []],
  ["role-1780649085286", "Coach U12/U14", []],
  ["role-1780649245977", "Antidoping", ["chaperon man", "chaperon woman"]],
  ["role-1780649284173", "Animation team", ["Lux booth", "Guidance public ext+ signing zone", "sport activites adults", "sport activites kids", "warm-up business race"]],
  ["role-1780649951156", "Entrance", ["drink card", "press-bénévoles", "runner", "desk", "guidance athlete", "VIP entrance", "reserve", "security- free ticket", "pre sale ticket-guidance"]],
  ["role-1780650534520", "Young reporter", ["adults", "kids"]],
  ["role-1780650590867", "Starting block", []],
  ["role-1789031573730", "Guides VIP", ["Coque", "Coulisses"]],
].map(([id, roleName, subRoles]) => ({ id, roleName, subRoles, description: "" }));

const orgTeams = [
  ["staff", "Staff FLA"], ["staff-meeting", "Staff meeting"], ["communication", "Communication"], ["lunex", "Étudiants LUNEX"],
  ["technique", "Technique & installation"], ["tv", "TV Production"], ["presentation", "Event presentation"], ["speakers", "Speakers (Athle.ch)"],
  ["org-b428020c", "Comité Directeur FLA"], ["org-edaec311", "Athle.ch"], ["org-6d30dc00", "CAB – Buvette"],
].map(([id, name]) => ({ id, name, description: "", modules: [], members: [] }));

// Samedi 2027 tel qu'il est en production (ancien format).
const A = (start, end, title, category, columns, people = "") => ({ start, end, title, category, columns, people });
const saturday = [
  A("09:00", "10:00", "Training Business Race JB + David", "race", ["org:staff"]),
  A("09:30", "10:00", "JUDGES' KIT DISTRIBUTION", "other", ["org:staff"]),
  A("10:00", "14:00", "Set Up Intercoms APEX", "other", ["org:technique"]),
  A("10:00", "11:00", "Judges Briefing Steffi, Lex, all Officials", "briefing", ["org:staff"]),
  A("10:00", "11:30", "Setup Athle.ch", "other", ["org:technique"]),
  A("10:30", "13:00", "Athlete Training", "race", ["sub:role-1780649245977:chaperon man"]),
  A("12:00", "13:00", "MEAL", "meal", ["org:tv", "org:staff", "org:technique"]),
  A("13:00", "14:00", "Briefing TV", "briefing", ["org:tv", "org:staff"]),
  A("14:00", "15:00", "Test Scoreboards & Screens Sound! Coque, Athle.ch", "tech", ["org:technique"]),
  A("15:00", "15:30", "Test Lights & Follow Spot EP, Speakers, David, KNW", "tech", ["org:staff", "org:technique"]),
  A("15:30", "16:00", "GENERAL REHEARSAL Apex, EP, Speakers, Apart TV, Lights", "other", ["org:technique", "org:tv", "org:staff"]),
  A("08:30", "09:00", "TODAY's BRIEFING", "briefing", ["general"], "Task distribution + explanation"),
  A("09:00", "09:30", "Prepare accreditation and t-shirt", "accred", ["general"], "LUNEX (2)"),
  A("12:00", "12:30", "EATING BREAK", "other", ["general"], "Everyone"),
].map((activity, index) => ({ id: `seed-sat-${index}`, place: "", owner: "", note: "", allDay: false, ...activity }));

const writes = [
  ["appSettings/platform", { siteEditionYear: 2027 }],
  ["meetingEditions/2027", { year: 2027, date: "2027-01-17", visible: true }],
  ["appSettings/teamsConfiguration", {
    roles,
    teamAssignments: [
      { id: "lead-entrance", firstName: "Ana", lastName: "Costa", email: "ana@example.test", assignedRole: "Entrance", teamRole: "Chef d'équipe" },
      { id: "lead-vip", firstName: "Bruno", lastName: "Weber", email: "bruno@example.test", assignedRole: "VIP team", teamRole: "Chef d'équipe" },
    ],
  }],
  ["appSettings/organisationTeams", { teams: orgTeams }],
  ["meetingDayProgrammes/2027-saturday", { mode: "grid", visibleOrgTeamIds: ["tv", "technique", "staff"], activities: saturday }],
];
for (const [path, data] of writes) await db.doc(path).set(data);
await db.doc("meetingDayProgrammes/2027-sunday").delete();

let user;
try {
  user = await auth.getUserByEmail(TEST_EMAIL);
} catch {
  user = await auth.createUser({ email: TEST_EMAIL, password: TEST_PASSWORD, emailVerified: true, displayName: "Admin Planning" });
}
await db.doc(`users/${user.uid}`).set({
  firstName: "Admin",
  lastName: "Planning",
  email: TEST_EMAIL,
  role: "admin",
  roles: ["admin"],
  userTypes: ["admin"],
  accountStatus: "actif",
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });

console.log(`Planning : ${roles.length} équipes bénévoles, ${orgTeams.length} équipes organisation, samedi à l'ancien format ; compte ${TEST_EMAIL} prêt.`);
