// ── Désistement d'un bénévole ───────────────────────────────────────────────
// Margot, 16/12/2026 : plus d'étape « Confirmer ». Quand un bénévole se désiste
// depuis son espace (withdrawalRequestedAt), il est retiré tout de suite de ses
// équipes, et l'équipe est prévenue : remplaçant à trouver, badge à récupérer
// s'il est déjà imprimé. Même avertissement quand un admin clique « Désister ».
// Le retrait reprend côté serveur ce que font syncVolunteerAssignmentsTo
// TeamConfiguration et syncVolunteerAssignmentToUserProfile dans l'app.

import admin from "firebase-admin";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { notifyUsers, usersWithRoles } from "./notifications.js";

const REGION = "europe-west1";
const ADMIN_ROLES = ["admin", "gestionnaire"];
const CANCELLED = "Annulé";
const OFF_DAY_BADGE_SUFFIX = "--hors-jour-j"; // src/app/off-meeting-day.js

const firestore = () => admin.firestore();
const fullName = (data = {}) => [data.firstName, data.lastName].filter(Boolean).join(" ").trim();

export function getTeams(application = {}) {
  const list = Array.isArray(application.assignedRoles) && application.assignedRoles.length ? application.assignedRoles : [application.assignedRole];
  return [...new Set(list.map((name) => String(name || "").trim()).filter(Boolean))];
}

// "self" : le bénévole se désiste ; "admin" : un admin l'a désisté ; "" : rien.
export function getWithdrawalKind(before = {}, after = {}) {
  if (after.withdrawalRequestedAt && !before.withdrawalRequestedAt) return after.workflowStatus === CANCELLED ? "" : "self";
  const justCancelled = after.workflowStatus === CANCELLED && before.workflowStatus !== CANCELLED;
  return justCancelled && !after.withdrawalRequestedAt && getTeams(before).length ? "admin" : "";
}

export function buildApplicationPatch() {
  return {
    workflowStatus: CANCELLED,
    assignmentStatus: "En attente",
    assignedRole: "",
    assignedRoles: [],
    teamRole: "Bénévole",
    teamRoleAssignments: {},
    teamEmailSent: false,
  };
}

// Les rôles donnés à la main restent ; seuls ceux venus de l'équipe partent.
export function buildProfilePatch(user = {}) {
  const granted = Array.isArray(user.teamGrantedRoles) ? user.teamGrantedRoles : [];
  return {
    assignedRole: "",
    assignedTeams: [],
    leadTeams: [],
    teamRole: "Bénévole",
    assignmentStatus: "En attente",
    workflowStatus: CANCELLED,
    teamEmailSent: false,
    teamGrantedRoles: [],
    userTypes: (Array.isArray(user.userTypes) ? user.userTypes : []).filter((role) => !granted.includes(role)),
  };
}

export function hasPrintedBadge(volunteerOverrides = {}, ids = []) {
  return ids
    .filter(Boolean)
    .flatMap((id) => [id, `${id}${OFF_DAY_BADGE_SUFFIX}`])
    .map((id) => volunteerOverrides?.[id])
    .some((badge) => badge && !badge.destroyedAt && Boolean(badge.lastPrintedAt || ["Imprimé", "Imprimé à détruire"].includes(badge.printStatus)));
}

export function buildWithdrawalMessage({ name, teams, reason, printed }) {
  const list = teams.join(", ");
  const fr = [`${name} ne vient plus.`];
  const en = [`${name} is no longer coming.`];
  if (teams.length) {
    fr.push(`Retiré(e) de : ${list}. Il faut trouver un remplaçant.`);
    en.push(`Removed from: ${list}. A replacement is needed.`);
  }
  if (printed) {
    fr.push("Son badge est déjà imprimé : à retirer et à détruire (Accréditations › Badges).");
    en.push("Their badge is already printed: take it out and destroy it (Accreditations › Badges).");
  }
  if (reason) {
    fr.push(`Motif : ${reason}`);
    en.push(`Reason: ${reason}`);
  }
  return {
    title: teams.length
      ? { fr: "Désistement : remplaçant à trouver", en: "Withdrawal: replacement needed" }
      : { fr: "Désistement d'un bénévole", en: "Volunteer withdrawal" },
    body: { fr: fr.join(" "), en: en.join(" ") },
    path: teams.length ? "/app/equipes" : "/app/candidatures/tous",
  };
}

async function removeFromTeams(applicationId) {
  const db = firestore();
  const now = admin.firestore.FieldValue.serverTimestamp();
  const applicationRef = db.collection("volunteerApplications").doc(applicationId);
  const teamsRef = db.doc("appSettings/teamsConfiguration");
  const alertsRef = db.doc("appSettings/volunteerAlertLog");
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(applicationRef);
    const application = snapshot.data();
    // Demande annulée ou dossier déjà traité entre-temps : rien à faire.
    if (!application?.withdrawalRequestedAt || application.workflowStatus === CANCELLED) return null;
    const uid = String(application.uid || "");
    const userRef = uid ? db.collection("users").doc(uid) : null;
    const teamsSnapshot = await transaction.get(teamsRef);
    const userSnapshot = userRef ? await transaction.get(userRef) : null;

    const teams = getTeams(application);
    transaction.update(applicationRef, { ...buildApplicationPatch(), updatedAt: now });
    const assignments = teamsSnapshot.data()?.teamAssignments;
    if (Array.isArray(assignments)) {
      const kept = assignments.filter((entry) => ![applicationId, uid].filter(Boolean).includes(String(entry?.id || "")));
      if (kept.length !== assignments.length) transaction.update(teamsRef, { teamAssignments: kept, updatedAt: now });
    }
    if (userSnapshot?.exists) transaction.update(userRef, { ...buildProfilePatch(userSnapshot.data()), updatedAt: now });
    if (teams.length) {
      const createdAt = new Date();
      const roles = application.teamRoleAssignments || {};
      transaction.set(
        alertsRef,
        {
          entries: admin.firestore.FieldValue.arrayUnion({
            id: `volunteer-alert-${applicationId}-${createdAt.getTime()}`,
            volunteerId: applicationId,
            volunteerName: fullName(application),
            volunteerEmail: String(application.email || ""),
            previousRoles: teams,
            previousTeamRoleAssignments: Object.fromEntries(
              teams.map((team, index) => [team, String(roles[team] || (index === 0 ? application.teamRole : "") || "Bénévole")]),
            ),
            previousWorkflowStatus: String(application.workflowStatus || ""),
            alertType: "withdrawal",
            reason: ["Désistement depuis son espace.", String(application.withdrawalReason || "").trim()].filter(Boolean).join(" "),
            createdAt: createdAt.toISOString(),
          }),
          updatedAt: now,
        },
        { merge: true },
      );
    }
    return { application, teams };
  });
}

export const notifyVolunteerWithdrawal = onDocumentUpdated({ document: "volunteerApplications/{id}", region: REGION }, async (event) => {
  const before = event.data?.before?.data() || {};
  const after = event.data?.after?.data() || {};
  const kind = getWithdrawalKind(before, after);
  if (!kind) return;

  let teams = getTeams(before);
  if (kind === "self") {
    const removed = await removeFromTeams(event.params.id);
    if (!removed) return;
    teams = removed.teams;
  }
  const badges = (await firestore().doc("appSettings/accreditationConfiguration").get()).data()?.volunteerOverrides;
  await notifyUsers({
    users: await usersWithRoles(ADMIN_ROLES),
    type: "volunteer_application",
    ...buildWithdrawalMessage({
      name: fullName(after),
      teams,
      reason: kind === "self" ? String(after.withdrawalReason || "").trim() : "",
      printed: hasPrintedBadge(badges, [String(after.uid || ""), event.params.id]),
    }),
  });
});
