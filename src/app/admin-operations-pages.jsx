import { useEffect, useMemo, useRef, useState } from "react";
import { useTr } from "./use-tr";
import { NavLink } from "react-router-dom";
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { getActiveRoles } from "./navigation";
import { FileUpload } from "./file-upload";
import {
  ACCREDITATION_CONFIGURATION_DOC_PATH,
  BUDGET_INVOICE_CONFIGURATION_DOC_PATH,
  CERTIFICATE_CONFIGURATION_DOC_PATH,
  TEAM_CONFIGURATION_DOC_PATH,
  defaultTeamRoleOptions,
  platformRoleOptions,
  supportTaskDayOptions,
  supportTaskOptions,
} from "./seed-data";
import {
  buildAccreditationUsers,
} from "./accreditation-helpers";
import { splitTeamsByMeetingDay } from "./off-meeting-day";
import {
  buildParticipationCertificateMarkup,
  formatTimeForDisplay,
  getPresenceStatusClass,
  getPresenceStatusLabel,
  getRoundedParticipationHours,
  isPresenceLocked,
  normalizePresenceRecord,
} from "./presence-helpers";
import { getRoleLabel, mapVolunteerApplicationToAdminVolunteer } from "./volunteer-helpers";
import { useVolunteerApplicationsList } from "./volunteer-hooks";
import {
  defaultTeamAssignments,
  defaultTeamRoles,
  getVolunteerStableId,
  isLegacySeedAssignment,
  normalizeSubRoles,
  normalizeTeamConfigurationPayload,
} from "./team-config";
import {
  useAccreditationConfiguration,
  useBudgetInvoiceConfiguration,
  useCertificateConfiguration,
  useTeamConfiguration,
} from "./config-hooks";
import { buildUserIdentitySet, formatVolunteerApplicationStatus, getWorkflowStatusClass, isTeamLeadAssignment } from "./common-helpers";
import { normalizeComparableValue } from "./u14-helpers";
import { getVolunteerRoleOptionNames, useActiveEdition, useVolunteerRoleOptions } from "./edition";
import {
  buildSearchPrefixes,
  buildUserSearchTokens,
  extractRolesFromProfile,
  getDisplayName,
  normalizeSearchValue,
} from "./utils";
import { useAuth } from "../context/auth-context";
import { db } from "../services/firebase";

const DEFAULT_LIST_PAGE_SIZE = 10;

const ROLE_ACCESS_DESCRIPTIONS = {
  admin: "Accès complet à toute l'application, y compris cette page de gestion des rôles et les réglages sensibles. Seul un admin peut changer les rôles d'un autre compte.",
  meeting_director: "Pilotage du portail athlètes : import, fiches complètes, transport et historique des meetings. N'a pas accès aux bénévoles ni aux réglages.",
  budget: "Accès au module Budget (page dédiée) : suivi et modification du budget de l'édition active. N'inclut pas le dépôt de facture — celui-ci se gère séparément ci-dessous.",
  gestionnaire: "Accès opérationnel au pilotage quotidien : bénévoles, équipes, présences, accréditations, presse, VIP, pré-programme et Statistiques (base athlètes, résultats, records et Hall of Winners). N'a pas accès à cette page de gestion des rôles ni aux réglages du site web (sauf rôle supplémentaire).",
  gestionnaire_site: "Accès à la gestion du contenu du site public : actualités, partenaires, e-magazine et communiqués de presse.",
  chef_equipe: "Accès à \"Mon équipe\" : consulter les membres de son équipe et ajouter des documents utiles pour elle. Voit aussi les présences limitées à ses équipes.",
  benevole: "Accès à l'espace bénévole standard : dossier bénévole, mes affectations et mes documents.",
  parent_u14: "Accès à \"Mes enfants\" : suivi des inscriptions au pré-programme U12/U14 et au porte-panier.",
  commission_athletes: "Commission des athlètes : accès au module \"Courses nationales\" (demandes 60 m / 800 m, décisions, envoi des mails aux athlètes, export SELTEC). N'a pas accès aux U12/U14 ni aux bénévoles.",
  athlete_preprogram: "Accès à \"Mon inscription\" : suivi de sa demande aux courses nationales du pré-programme (60 m / 800 m).",
  chef_transport_athletes: "Responsable du transport : voit arrivées et départs des athlètes avec leur manager, et répartit les bénévoles transport. Inclut tout ce que voit un bénévole transport.",
  benevole_transport_athletes: "Bénévole transport : voit uniquement les arrivées des athlètes qu'il ou elle va chercher (nom, jour, heure, vol, provenance).",
  kine: "Accès à la page « Réservations kiné » : voir et gérer les créneaux de soins réservés par les athlètes.",
};

// Ordre d'affichage : du moins au plus puissant, pour que les accès sensibles
// soient toujours au même endroit (à droite) sur chaque ligne.
const ROLE_DISPLAY_ORDER = [
  "benevole",
  "parent_u14",
  "athlete_preprogram",
  "benevole_transport_athletes",
  "commission_athletes",
  "chef_equipe",
  "chef_transport_athletes",
  "kine",
  "gestionnaire_site",
  "budget",
  "gestionnaire",
  "meeting_director",
  "admin",
];

// Tout ce qui donne plus qu'un espace personnel : c'est la liste qu'un admin
// veut voir d'emblée (« qui a la main sur quoi ? »).
const ELEVATED_ROLE_VALUES = [
  "admin",
  "meeting_director",
  "gestionnaire",
  "budget",
  "gestionnaire_site",
  "chef_equipe",
  "kine",
  "chef_transport_athletes",
];

function getOrderedRoleOptions() {
  return [...platformRoleOptions].sort(
    (left, right) => ROLE_DISPLAY_ORDER.indexOf(left.value) - ROLE_DISPLAY_ORDER.indexOf(right.value),
  );
}

function sameRoleSet(left, right) {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((role) => rightSet.has(role));
}

// Un profil users/{id} est un vrai compte de connexion quand son id est l'uid
// Auth. accountStatus, lui, suit la candidature (bénévole / pré-programme) et
// ne dit rien sur la possibilité de se connecter.
function isLoginAccount(user) {
  return !user.uid || user.uid === user.id;
}

function formatProfileStatus(accountStatus) {
  const status = String(accountStatus || "active").trim().toLowerCase();
  if (status === "active") return null;
  if (status === "disabled") return { label: "Compte désactivé", tone: "danger" };
  if (status === "pre_programme_recu") return { label: "Inscription pré-programme reçue", tone: "neutral" };
  if (status === "candidature_recue") return { label: "Candidature bénévole reçue", tone: "neutral" };
  return { label: `Candidature bénévole : ${formatVolunteerApplicationStatus(status).toLowerCase()}`, tone: "neutral" };
}

function normalizeEmailKey(email) {
  return String(email || "").trim().toLowerCase();
}

function getTimestampMillis(value) {
  if (!value) return 0;
  if (typeof value?.toMillis === "function") return value.toMillis();

  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function compareUsersForCleanup(left, right) {
  // Le profil lié au compte Auth passe avant la date : sinon une fiche
  // orpheline touchée plus récemment ferait supprimer le vrai compte.
  const leftCompleted = Boolean(left.uid && left.id === left.uid);
  const rightCompleted = Boolean(right.uid && right.id === right.uid);
  if (leftCompleted !== rightCompleted) return rightCompleted ? 1 : -1;

  const leftUpdatedAt = Math.max(getTimestampMillis(left.updatedAt), getTimestampMillis(left.createdAt));
  const rightUpdatedAt = Math.max(getTimestampMillis(right.updatedAt), getTimestampMillis(right.createdAt));
  if (leftUpdatedAt !== rightUpdatedAt) return rightUpdatedAt - leftUpdatedAt;

  return String(right.id || "").localeCompare(String(left.id || ""), "fr");
}

function buildDuplicateUserGroups(users) {
  const usersByEmail = new Map();

  users.forEach((user) => {
    const emailKey = normalizeEmailKey(user.email);
    if (!emailKey) return;

    const group = usersByEmail.get(emailKey) ?? [];
    group.push(user);
    usersByEmail.set(emailKey, group);
  });

  return [...usersByEmail.entries()]
    .map(([email, entries]) => {
      const sortedEntries = [...entries].sort(compareUsersForCleanup);
      return {
        email,
        keptUser: sortedEntries[0] ?? null,
        removedUsers: sortedEntries.slice(1),
      };
    })
    .filter((group) => group.keptUser && group.removedUsers.length > 0)
    .sort((left, right) => left.email.localeCompare(right.email, "fr"));
}

// maintenance : "hide" (Utilisateurs & rôles) ou "only" (Réglages › Maintenance).
function RoleManagementPage(props) {
  const { AuthFormField, Panel, maintenance } = props;
  const { currentUser, deletePlatformUser, userProfile } = useAuth();
  const roles = getActiveRoles(userProfile);
  const hasAdminRole = roles.includes("admin");
  const orderedRoleOptions = useMemo(() => getOrderedRoleOptions(), []);
  const [users, setUsers] = useState([]);
  // Brouillons par compte, indépendants de la liste affichée : changer de
  // filtre ou de recherche ne fait plus perdre des cases cochées non sauvées.
  const [drafts, setDrafts] = useState({});
  const [search, setSearch] = useState("");
  const [selectedRoleGroup, setSelectedRoleGroup] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingUserIds, setSavingUserIds] = useState([]);
  const [deletingUserId, setDeletingUserId] = useState("");
  const [duplicateGroups, setDuplicateGroups] = useState([]);
  const [duplicatesLoading, setDuplicatesLoading] = useState(false);
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const {
    allowedUploaderRoles,
    allowedUploaderUserIds,
  } = useBudgetInvoiceConfiguration();
  const [invoicePermissionDraft, setInvoicePermissionDraft] = useState({
    allowedUploaderRoles: [],
    allowedUploaderUserIds: [],
  });
  const [invoicePermissionUsers, setInvoicePermissionUsers] = useState([]);
  const [selectedInvoicePermissionUserId, setSelectedInvoicePermissionUserId] = useState("");
  const [invoicePermissionStatus, setInvoicePermissionStatus] = useState("");
  const [isSavingInvoicePermissions, setIsSavingInvoicePermissions] = useState(false);
  const normalizedSearch = search.trim().toLowerCase();
  const searchTokens = useMemo(() => buildSearchPrefixes(search).slice(0, 10), [search]);
  const shouldSearch = searchTokens.length > 0;
  const queryLimit = shouldSearch ? 50 : selectedRoleGroup ? 100 : 200;
  const duplicateCount = useMemo(
    () => duplicateGroups.reduce((sum, group) => sum + group.removedUsers.length, 0),
    [duplicateGroups],
  );
  const invoicePermissionUsersById = useMemo(
    () => new Map(invoicePermissionUsers.map((user) => [user.id, user])),
    [invoicePermissionUsers],
  );
  const dirtyDrafts = useMemo(
    () => Object.values(drafts).filter((draft) => !sameRoleSet(draft.userTypes, draft.user.userTypes)),
    [drafts],
  );

  useEffect(() => {
    setInvoicePermissionDraft({
      allowedUploaderRoles,
      allowedUploaderUserIds,
    });
  }, [allowedUploaderRoles, allowedUploaderUserIds]);

  useEffect(() => {
    if (!hasAdminRole) return undefined;

    let isCancelled = false;

    async function loadInvoicePermissionUsers() {
      try {
        const snapshot = await getDocs(collection(db, "users"));
        if (isCancelled) return;

        const nextUsers = snapshot.docs
          .map((entry) => {
            const data = entry.data();
            return {
              id: entry.id,
              email: String(data.email || "").trim(),
              firstName: String(data.firstName || "").trim(),
              lastName: String(data.lastName || "").trim(),
            };
          })
          .sort((left, right) =>
            getDisplayName(left, left.email).localeCompare(getDisplayName(right, right.email), "fr", {
              sensitivity: "base",
            }),
          );

        setInvoicePermissionUsers(nextUsers);
      } catch {
        if (isCancelled) return;
        setInvoicePermissionStatus("Impossible de charger la liste des utilisateurs pour les permissions facture.");
      }
    }

    loadInvoicePermissionUsers();

    return () => {
      isCancelled = true;
    };
  }, [hasAdminRole]);

  useEffect(() => {
    if (!hasAdminRole) return undefined;

    let isCancelled = false;
    const loadingTimeoutId = window.setTimeout(() => {
      setLoading(true);
    }, 0);

    async function loadUsers() {
      try {
        const usersRef = collection(db, "users");
        // Sans recherche ni filtre : l'équipe avec des accès au-delà de
        // l'espace personnel, ce qu'un admin vient vérifier le plus souvent.
        const usersQuery = shouldSearch
          ? query(usersRef, where("searchTokens", "array-contains-any", searchTokens), limit(queryLimit))
          : selectedRoleGroup
            ? query(usersRef, where("userTypes", "array-contains", selectedRoleGroup), limit(queryLimit))
            : query(usersRef, where("userTypes", "array-contains-any", ELEVATED_ROLE_VALUES), limit(queryLimit));
        const snapshot = await getDocs(usersQuery);
        const docsToBackfill = snapshot.docs.filter((userSnapshot) => {
          const data = userSnapshot.data();
          return JSON.stringify(data.searchTokens || []) !== JSON.stringify(buildUserSearchTokens(data));
        });

        if (docsToBackfill.length) {
          await Promise.all(
            docsToBackfill.map((userSnapshot) =>
              updateDoc(doc(db, "users", userSnapshot.id), {
                searchTokens: buildUserSearchTokens(userSnapshot.data()),
                updatedAt: serverTimestamp(),
              }),
            ),
          );
        }

        const nextUsers = snapshot.docs
          .map((userSnapshot) => {
            const data = userSnapshot.data();

            return {
              id: userSnapshot.id,
              uid: data.uid || "",
              email: data.email || "",
              firstName: data.firstName || "",
              lastName: data.lastName || "",
              accountStatus: data.accountStatus || "active",
              userTypes: (() => {
                const nextRoles = extractRolesFromProfile(data);
                return nextRoles.length ? nextRoles : ["benevole"];
              })(),
            };
          })
          .filter((user) => {
            const matchesRoleGroup = selectedRoleGroup
              ? user.userTypes.includes(selectedRoleGroup)
              : true;
            if (!matchesRoleGroup) return false;
            if (!normalizedSearch) return true;

            const haystack = normalizeSearchValue([user.firstName, user.lastName, user.email].join(" "));
            return normalizedSearch
              .split(/\s+/)
              .filter(Boolean)
              .every((term) => haystack.includes(normalizeSearchValue(term)));
          })
          .sort((left, right) => {
            const leftName = `${left.firstName} ${left.lastName}`.trim() || left.email;
            const rightName = `${right.firstName} ${right.lastName}`.trim() || right.email;
            return leftName.localeCompare(rightName, "fr");
          });

        if (isCancelled) return;

        setUsers(nextUsers);
        setLoading(false);
      } catch {
        if (isCancelled) return;
        setStatusMessage("Impossible de charger la liste des utilisateurs.");
        setLoading(false);
      }
    }

    const timeoutId = window.setTimeout(loadUsers, shouldSearch ? 250 : 0);

    return () => {
      isCancelled = true;
      window.clearTimeout(loadingTimeoutId);
      window.clearTimeout(timeoutId);
    };
  }, [normalizedSearch, searchTokens, selectedRoleGroup, shouldSearch, hasAdminRole, queryLimit]);

  function getDraftRoles(user) {
    return drafts[user.id]?.userTypes ?? user.userTypes;
  }

  function toggleUserRole(user, roleValue) {
    const currentRoles = getDraftRoles(user);
    const hasRole = currentRoles.includes(roleValue);

    if (
      !hasRole &&
      roleValue === "admin" &&
      !window.confirm(
        `Donner le rôle Administrateur à ${getDisplayName(user, user.email)} ?\n\nIl ou elle aura accès à tout, y compris cette page et la suppression de comptes.`,
      )
    ) {
      return;
    }

    const nextRoles = hasRole
      ? currentRoles.filter((role) => role !== roleValue)
      : [...currentRoles, roleValue];
    const hasEditableRole = nextRoles.some((role) => platformRoleOptions.some((option) => option.value === role));

    setDrafts((current) => ({
      ...current,
      [user.id]: {
        user,
        userTypes: hasEditableRole ? nextRoles : [...nextRoles, "benevole"],
      },
    }));
  }

  function resetDraft(userId) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[userId];
      return next;
    });
  }

  async function saveUserRoles(user, userTypes) {
    if (user.id === currentUser?.uid && !userTypes.includes("admin")) {
      return "self-admin";
    }

    setSavingUserIds((current) => [...current, user.id]);

    try {
      await updateDoc(doc(db, "users", user.id), {
        userTypes,
        searchTokens: buildUserSearchTokens(user),
        rolesUpdatedAt: serverTimestamp(),
        rolesUpdatedBy: currentUser?.uid || "",
        updatedAt: serverTimestamp(),
      });
      setUsers((current) => current.map((entry) => (entry.id === user.id ? { ...entry, userTypes } : entry)));
      resetDraft(user.id);
      return "saved";
    } catch {
      return "failed";
    } finally {
      setSavingUserIds((current) => current.filter((id) => id !== user.id));
    }
  }

  async function saveDraft(draft) {
    setStatusMessage("");
    const result = await saveUserRoles(draft.user, draft.userTypes);
    const displayName = getDisplayName(draft.user, draft.user.email);
    setStatusMessage(
      result === "saved"
        ? `Rôles mis à jour pour ${displayName}.`
        : result === "self-admin"
          ? "Tu ne peux pas retirer ton propre rôle admin depuis cet écran."
          : `La mise à jour des rôles a échoué pour ${displayName}.`,
    );
  }

  async function saveAllDrafts() {
    setStatusMessage("");
    const results = await Promise.all(dirtyDrafts.map((draft) => saveUserRoles(draft.user, draft.userTypes)));
    const failedCount = results.filter((result) => result !== "saved").length;
    setStatusMessage(
      failedCount
        ? `${results.length - failedCount} compte(s) mis à jour, ${failedCount} en échec — ils restent marqués comme modifiés.`
        : `${results.length} compte(s) mis à jour.`,
    );
  }

  async function handleDeleteUser(user) {
    const displayName = getDisplayName(user, user.email);
    const confirmed = window.confirm(
      `Supprimer complètement ${displayName} ?\n\nCette action supprimera le compte Auth, le profil Firestore et les principales données liées.`,
    );

    if (!confirmed) return;

    setDeletingUserId(user.id);
    setStatusMessage("");

    try {
      const result = await deletePlatformUser(user.id, user.email);
      setUsers((current) => current.filter((entry) => entry.id !== user.id));
      resetDraft(user.id);
      setStatusMessage(
        `Utilisateur supprimé: ${displayName}. Auth supprimé: ${result?.authDeleted ? "oui" : result?.authMissing ? "déjà absent" : "non"}.`,
      );
    } catch (error) {
      console.error("La suppression complète de l'utilisateur a échoué.", error);
      setStatusMessage("La suppression complète de l'utilisateur a échoué.");
    } finally {
      setDeletingUserId("");
    }
  }

  async function analyzeDuplicateUsers() {
    setDuplicatesLoading(true);
    setStatusMessage("");

    try {
      const snapshot = await getDocs(collection(db, "users"));
      const nextDuplicateGroups = buildDuplicateUserGroups(
        snapshot.docs.map((userSnapshot) => ({
          id: userSnapshot.id,
          ...userSnapshot.data(),
        })),
      );

      setDuplicateGroups(nextDuplicateGroups);
      setStatusMessage(
        nextDuplicateGroups.length
          ? `${nextDuplicateGroups.length} adresse(s) e-mail en doublon trouvée(s), ${nextDuplicateGroups.reduce((sum, group) => sum + group.removedUsers.length, 0)} profil(s) orphelin(s) à nettoyer.`
          : "Aucun doublon Firestore détecté par adresse e-mail.",
      );
    } catch {
      setStatusMessage("Impossible d'analyser les doublons utilisateurs pour le moment.");
    } finally {
      setDuplicatesLoading(false);
    }
  }

  async function cleanupDuplicateUsers() {
    if (!duplicateGroups.length) {
      setStatusMessage("Aucun doublon à nettoyer.");
      return;
    }

    if (
      !window.confirm(
        `Archiver puis supprimer ${duplicateCount} profil(s) en doublon ?\n\nVérifie la colonne « Profil conservé » avant de confirmer.`,
      )
    ) {
      return;
    }

    setIsCleaningDuplicates(true);
    setStatusMessage("");

    try {
      for (const group of duplicateGroups) {
        const batch = writeBatch(db);

        group.removedUsers.forEach((user) => {
          batch.set(doc(db, "usersCleanupArchive", user.id), {
            ...user,
            originalDocId: user.id,
            cleanupEmail: group.email,
            keptUserId: group.keptUser.id,
            cleanupReason: "duplicate-email-orphan",
            archivedAt: serverTimestamp(),
          });
          batch.delete(doc(db, "users", user.id));
        });

        await batch.commit();
      }

      setUsers((current) => {
        const removedIds = new Set(
          duplicateGroups.flatMap((group) => group.removedUsers.map((user) => user.id)),
        );
        return current.filter((user) => !removedIds.has(user.id));
      });
      setStatusMessage(
        `${duplicateCount} profil(s) Firestore orphelin(s) archivé(s) dans usersCleanupArchive puis supprimé(s) de users.`,
      );
      setDuplicateGroups([]);
    } catch {
      setStatusMessage("Le nettoyage des doublons a échoué. Aucun nettoyage complet n'a été confirmé.");
    } finally {
      setIsCleaningDuplicates(false);
    }
  }

  function toggleInvoicePermissionRole(roleValue) {
    setInvoicePermissionDraft((current) => ({
      ...current,
      allowedUploaderRoles: current.allowedUploaderRoles.includes(roleValue)
        ? current.allowedUploaderRoles.filter((role) => role !== roleValue)
        : [...current.allowedUploaderRoles, roleValue],
    }));
  }

  function addInvoicePermissionUser() {
    if (!selectedInvoicePermissionUserId) return;

    setInvoicePermissionDraft((current) => ({
      ...current,
      allowedUploaderUserIds: current.allowedUploaderUserIds.includes(selectedInvoicePermissionUserId)
        ? current.allowedUploaderUserIds
        : [...current.allowedUploaderUserIds, selectedInvoicePermissionUserId],
    }));
    setSelectedInvoicePermissionUserId("");
  }

  function removeInvoicePermissionUser(userId) {
    setInvoicePermissionDraft((current) => ({
      ...current,
      allowedUploaderUserIds: current.allowedUploaderUserIds.filter((entry) => entry !== userId),
    }));
  }

  async function saveInvoicePermissions() {
    setIsSavingInvoicePermissions(true);
    setInvoicePermissionStatus("");

    try {
      await setDoc(
        doc(db, ...BUDGET_INVOICE_CONFIGURATION_DOC_PATH),
        {
          allowedUploaderRoles: invoicePermissionDraft.allowedUploaderRoles,
          allowedUploaderUserIds: invoicePermissionDraft.allowedUploaderUserIds,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      setInvoicePermissionStatus("Permissions de dépôt de facture enregistrées.");
    } catch {
      setInvoicePermissionStatus("La sauvegarde des permissions facture a échoué.");
    } finally {
      setIsSavingInvoicePermissions(false);
    }
  }

  if (!hasAdminRole) {
    return (
      <div className="page">
        <section className="page-header">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Rôles & accès</h1>
            <p>Cette page est réservée aux administrateurs.</p>
          </div>
        </section>
      </div>
    );
  }

  const listTitle = shouldSearch
    ? `Résultats pour « ${search.trim()} »`
    : selectedRoleGroup
      ? getRoleLabel(selectedRoleGroup)
      : "Équipe avec des accès élevés";
  const roleFilterOptions = [...orderedRoleOptions].reverse();

  const duplicatesPanel = (
    <details className="panel access-details" open={maintenance === "only"}>
      <summary>
        <h3>Maintenance : profils en doublon</h3>
        <p>Détecte les profils en double pour une même adresse e-mail et archive ceux qui ne sont pas liés au compte de connexion.</p>
      </summary>
      <div className="button-row">
        <button
          className="button button--secondary"
          type="button"
          disabled={duplicatesLoading || isCleaningDuplicates}
          onClick={analyzeDuplicateUsers}
        >
          {duplicatesLoading ? "Analyse..." : "Analyser les doublons"}
        </button>
        <button
          className="button button--danger-soft"
          type="button"
          disabled={!duplicateGroups.length || duplicatesLoading || isCleaningDuplicates}
          onClick={cleanupDuplicateUsers}
        >
          {isCleaningDuplicates ? "Nettoyage..." : "Archiver et supprimer les doublons"}
        </button>
      </div>
      <p className="panel-note">
        Règle : on garde le profil lié au compte de connexion (sinon le plus récent) et on archive les autres dans
        `usersCleanupArchive` avant suppression.
      </p>
      {duplicateGroups.length ? (
        <div className="table-wrap">
          <table className="data-table data-table--admin">
            <thead>
              <tr>
                <th>Email</th>
                <th>Profil conservé</th>
                <th>Profils supprimés</th>
              </tr>
            </thead>
            <tbody>
              {duplicateGroups.map((group) => (
                <tr key={group.email}>
                  <td>{group.email}</td>
                  <td>
                    <strong>{getDisplayName(group.keptUser, group.email)}</strong>
                    <br />
                    <span className="panel-note">{group.keptUser.id}</span>
                  </td>
                  <td>
                    {group.removedUsers.map((user) => (
                      <div key={user.id}>
                        <strong>{getDisplayName(user, group.email)}</strong>
                        <br />
                        <span className="panel-note">{user.id}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </details>
  );
  if (maintenance === "only") return duplicatesPanel;

  return (
    <div className="page access-page">
      <section className="page-header">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Rôles & accès</h1>
          <p>
            Qui peut faire quoi dans MyCLIM. Un compte peut cumuler plusieurs rôles : chaque rôle ajoute des accès, il
            n'en retire jamais.
          </p>
        </div>
      </section>

      <Panel title={listTitle} subtitle={`${users.length} compte(s)${users.length >= queryLimit ? ` — liste limitée à ${queryLimit}, affine la recherche` : ""}`}>
        <div className="access-toolbar">
          <AuthFormField label="Rechercher une personne">
            <input
              autoFocus
              placeholder="Nom, prénom ou mail"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </AuthFormField>
          <div className="access-filter" role="group" aria-label="Filtrer par rôle">
            <button
              className={`access-filter__chip${selectedRoleGroup ? "" : " is-active"}`}
              type="button"
              onClick={() => setSelectedRoleGroup("")}
            >
              {shouldSearch ? "Tous les rôles" : "Accès élevés"}
            </button>
            {roleFilterOptions.map((roleOption) => (
              <button
                key={`filter-${roleOption.value}`}
                className={`access-filter__chip${selectedRoleGroup === roleOption.value ? " is-active" : ""}`}
                type="button"
                onClick={() => setSelectedRoleGroup(roleOption.value)}
              >
                {roleOption.label}
              </button>
            ))}
          </div>
        </div>

        {statusMessage ? <p className="panel-note access-status">{statusMessage}</p> : null}
        {loading ? <p className="panel-note">Chargement des comptes...</p> : null}
        {!loading && !users.length ? (
          <p className="panel-note">Aucun compte ne correspond à cette recherche.</p>
        ) : null}

        {users.length ? (
          <ul className="access-list">
            {users.map((user) => {
              const draftRoles = getDraftRoles(user);
              const isDirty = !sameRoleSet(draftRoles, user.userTypes);
              const isSelf = user.id === currentUser?.uid;
              const isSaving = savingUserIds.includes(user.id);
              const profileStatus = formatProfileStatus(user.accountStatus);

              return (
                <li key={user.id} className={`access-row${isDirty ? " access-row--dirty" : ""}`}>
                  <div className="access-row__person">
                    <strong>
                      {getDisplayName(user, user.email)}
                      {isSelf ? <span className="access-badge access-badge--self">toi</span> : null}
                    </strong>
                    <span className="access-row__email">{user.email || "E-mail non renseigné"}</span>
                    {!isLoginAccount(user) || profileStatus ? (
                      <div className="access-row__badges">
                        {!isLoginAccount(user) ? (
                          <span
                            className="access-badge access-badge--warn"
                            title="Ce profil n'est pas lié à un compte de connexion. Lance l'analyse des doublons en bas de page."
                          >
                            Fiche sans connexion
                          </span>
                        ) : null}
                        {profileStatus ? (
                          <span className={`access-badge access-badge--${profileStatus.tone}`}>{profileStatus.label}</span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="access-row__roles" role="group" aria-label={`Rôles de ${getDisplayName(user, user.email)}`}>
                    {orderedRoleOptions.map((roleOption) => {
                      const isOn = draftRoles.includes(roleOption.value);
                      const isLocked = isSelf && roleOption.value === "admin" && isOn;
                      return (
                        <button
                          key={`${user.id}-${roleOption.value}`}
                          aria-pressed={isOn}
                          className={`access-chip${isOn ? " is-on" : ""}${roleOption.value === "admin" ? " access-chip--admin" : ""}`}
                          disabled={isLocked || isSaving}
                          title={isLocked ? "Tu ne peux pas retirer ton propre rôle administrateur." : ROLE_ACCESS_DESCRIPTIONS[roleOption.value]}
                          type="button"
                          onClick={() => toggleUserRole(user, roleOption.value)}
                        >
                          {roleOption.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="access-row__actions">
                    {isDirty ? (
                      <>
                        <button className="button button--secondary button--small" type="button" disabled={isSaving} onClick={() => resetDraft(user.id)}>
                          Annuler
                        </button>
                        <button
                          className="button button--primary button--small"
                          type="button"
                          disabled={isSaving}
                          onClick={() => saveDraft(drafts[user.id])}
                        >
                          {isSaving ? "Enregistrement..." : "Enregistrer"}
                        </button>
                      </>
                    ) : (
                      <button
                        className="access-row__delete"
                        type="button"
                        disabled={deletingUserId === user.id || isSelf}
                        title={isSelf ? "Tu ne peux pas supprimer ton propre compte." : "Supprime le compte de connexion et le profil"}
                        onClick={() => handleDeleteUser(user)}
                      >
                        {deletingUserId === user.id ? "Suppression..." : "Supprimer le compte"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        {dirtyDrafts.length ? (
          <div className="access-savebar" role="status">
            <span>
              {dirtyDrafts.length} compte(s) modifié(s), pas encore enregistré(s)
            </span>
            <div className="button-row">
              <button className="button button--secondary button--small" type="button" onClick={() => setDrafts({})}>
                Tout annuler
              </button>
              <button
                className="button button--primary button--small"
                type="button"
                disabled={savingUserIds.length > 0}
                onClick={saveAllDrafts}
              >
                {savingUserIds.length ? "Enregistrement..." : "Tout enregistrer"}
              </button>
            </div>
          </div>
        ) : null}
      </Panel>

      <details className="panel access-details">
        <summary>
          <h3>Comprendre les rôles</h3>
          <p>Ce que chaque rôle ouvre. Survoler un rôle dans la liste affiche aussi sa description.</p>
        </summary>
        <dl className="detail-list">
          {orderedRoleOptions.map((roleOption) => (
            <div key={roleOption.value}>
              <dt>{roleOption.label}</dt>
              <dd>{ROLE_ACCESS_DESCRIPTIONS[roleOption.value]}</dd>
            </div>
          ))}
        </dl>
        <p className="panel-note">
          Un compte garde toujours au moins un rôle : si tu retires tout, il redevient « Bénévole ». Les rôles transport
          peuvent être donnés ici ou par invitation ; l'affectation d'un bénévole à l'équipe Transport (page Équipes) les
          ajoute aussi, et ne retire que ceux qu'elle a elle-même ajoutés. Le statut de
          candidature affiché sous le nom ne change rien aux accès : la personne peut se connecter dans tous les cas.
        </p>
      </details>

      <Panel
        title="Dépôt de facture"
        subtitle="Autorisation à part, indépendante des rôles : choisis quels rôles peuvent déposer des factures dans l'onglet Documents, et ajoute si besoin des personnes précises."
      >
        <div className="section-stack">
          <div className="access-row__roles">
            {orderedRoleOptions.map((roleOption) => {
              const isOn = invoicePermissionDraft.allowedUploaderRoles.includes(roleOption.value);
              return (
                <button
                  key={`invoice-${roleOption.value}`}
                  aria-pressed={isOn}
                  className={`access-chip${isOn ? " is-on" : ""}`}
                  type="button"
                  onClick={() => toggleInvoicePermissionRole(roleOption.value)}
                >
                  {roleOption.label}
                </button>
              );
            })}
          </div>

          <div className="field">
            <span>Personne spécifique</span>
            <div className="document-team-picker">
              <select
                value={selectedInvoicePermissionUserId}
                onChange={(event) => setSelectedInvoicePermissionUserId(event.target.value)}
              >
                <option value="">Ajouter une personne</option>
                {invoicePermissionUsers
                  .filter((user) => !invoicePermissionDraft.allowedUploaderUserIds.includes(user.id))
                  .map((user) => (
                    <option key={user.id} value={user.id}>
                      {getDisplayName(user, user.email)}{user.email ? ` · ${user.email}` : ""}
                    </option>
                  ))}
              </select>
              <button
                className="button button--secondary"
                type="button"
                disabled={!selectedInvoicePermissionUserId}
                onClick={addInvoicePermissionUser}
              >
                Ajouter
              </button>
            </div>
          </div>

          {invoicePermissionDraft.allowedUploaderUserIds.length ? (
            <div className="document-tag-list">
              {invoicePermissionDraft.allowedUploaderUserIds.map((userId) => {
                const user = invoicePermissionUsersById.get(userId);
                const label = user ? `${getDisplayName(user, user.email)}${user.email ? ` · ${user.email}` : ""}` : userId;

                return (
                  <button
                    key={`invoice-user-${userId}`}
                    className="document-tag document-tag--removable"
                    type="button"
                    onClick={() => removeInvoicePermissionUser(userId)}
                  >
                    {label} ×
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="panel-note">Aucune personne spécifique ajoutée pour le moment.</p>
          )}

          <div className="button-row">
            <button
              className="button button--primary"
              type="button"
              disabled={isSavingInvoicePermissions}
              onClick={saveInvoicePermissions}
            >
              {isSavingInvoicePermissions ? "Sauvegarde..." : "Enregistrer les permissions facture"}
            </button>
          </div>

          <p className="panel-note">
            Les administrateurs gardent toujours l'accès au dépôt et au classement des factures.
          </p>
          {invoicePermissionStatus ? <p className="panel-note">{invoicePermissionStatus}</p> : null}
        </div>
      </Panel>

      {maintenance === "hide" ? null : duplicatesPanel}
    </div>
  );
}

function TeamsPage(props) {
  // view : "configuration", "overview" ou "support" quand la page est un
  // onglet d'Équipes & affectations ; sans view, elle garde ses onglets.
  const { AuthFormField, DataTable, Panel, view } = props;
  const tr = useTr();
  const {
    applications: volunteerApplications,
    loading: volunteerApplicationsLoading,
    error: volunteerApplicationsError,
  } = useVolunteerApplicationsList(true);
  const [roles, setRoles] = useState(defaultTeamRoles);
  const [selectedRoleId, setSelectedRoleId] = useState(defaultTeamRoles[0]?.id ?? "");
  const [localTeamTab, setActiveTeamTab] = useState("configuration");
  const activeTeamTab = view || localTeamTab;
  const [teamAssignments, setTeamAssignments] = useState(defaultTeamAssignments);
  const [supportTasks, setSupportTasks] = useState(() => normalizeTeamConfigurationPayload({}).supportTasks);
  const [subRoleDraft, setSubRoleDraft] = useState("");
  const [teamsLoading, setTeamsLoading] = useState(true);
  const [teamsStatus, setTeamsStatus] = useState("");
  const lastPersistedTeamsRef = useRef("");
  const teamsReadyRef = useRef(false);

  const selectedRole = roles.find((role) => role.id === selectedRoleId) ?? roles[0];
  const availableVolunteers = useMemo(
    () => volunteerApplications.map((application) => mapVolunteerApplicationToAdminVolunteer(application)),
    [volunteerApplications],
  );

  useEffect(() => {
    if (!availableVolunteers.length) return undefined;

    const volunteerByIdentity = new Map();

    availableVolunteers.forEach((volunteer) => {
      const stableId = getVolunteerStableId(volunteer);
      const fullName = `${volunteer.firstName} ${volunteer.lastName}`.trim().toLowerCase();
      const email = String(volunteer.email || "").trim().toLowerCase();

      [stableId, email, fullName]
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean)
        .forEach((value) => volunteerByIdentity.set(value, volunteer));
    });

    const timeoutId = window.setTimeout(() => {
      setTeamAssignments((current) => {
        let hasChanges = false;
        const nextAssignments = current
          .map((member) => {
            const matchedVolunteer =
              volunteerByIdentity.get(String(member.id || "").trim().toLowerCase()) ||
              volunteerByIdentity.get(String(member.email || "").trim().toLowerCase()) ||
              volunteerByIdentity.get(`${member.firstName} ${member.lastName}`.trim().toLowerCase());

            if (!matchedVolunteer) {
              if (isLegacySeedAssignment(member)) {
                hasChanges = true;
                return null;
              }

              return member;
            }

            const stableId = getVolunteerStableId(matchedVolunteer);
            const nextMember = {
              ...member,
              assignmentEntryId:
                member.assignmentEntryId || (stableId && member.assignedRoleId ? `${stableId}::${member.assignedRoleId}` : ""),
              id: stableId,
              firstName: matchedVolunteer.firstName,
              lastName: matchedVolunteer.lastName,
              email: matchedVolunteer.email,
              phone: matchedVolunteer.phone,
              languages: matchedVolunteer.languages,
              workflowStatus: matchedVolunteer.workflowStatus,
            };

            if (JSON.stringify(nextMember) !== JSON.stringify(member)) {
              hasChanges = true;
            }

            return nextMember;
          })
          .filter(Boolean);

        return hasChanges ? nextAssignments : current;
      });
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [availableVolunteers]);

  useEffect(() => {
    const teamsConfigurationRef = doc(db, ...TEAM_CONFIGURATION_DOC_PATH);

    const unsubscribe = onSnapshot(
      teamsConfigurationRef,
      (snapshot) => {
        const nextData = snapshot.exists()
          ? normalizeTeamConfigurationPayload(snapshot.data())
          : {
              roles: defaultTeamRoles,
              teamAssignments: defaultTeamAssignments,
              supportTasks: normalizeTeamConfigurationPayload({}).supportTasks,
            };
        const serializedPayload = JSON.stringify(nextData);

        lastPersistedTeamsRef.current = serializedPayload;
        teamsReadyRef.current = true;
        setRoles(nextData.roles);
        setTeamAssignments(nextData.teamAssignments);
        setSupportTasks(nextData.supportTasks);
        setSelectedRoleId((current) =>
          nextData.roles.some((role) => role.id === current) ? current : nextData.roles[0]?.id ?? "",
        );
        setTeamsLoading(false);
        setTeamsStatus("");
      },
      () => {
        teamsReadyRef.current = true;
        setTeamsLoading(false);
        setTeamsStatus("syncError");
      },
    );

    return unsubscribe;
  }, []);

  // Préférences du formulaire bénévole : la liste publique des équipes
  // (appSettings/platform.volunteerRoleOptions) n'était recopiée qu'à une
  // modification des équipes, jamais au chargement ni après un changement
  // d'édition — en production elle n'existait pas, le formulaire n'offrait
  // donc aucun choix. On la remet en phase dès que cette page est ouverte.
  const publishedRoleOptions = useVolunteerRoleOptions();
  const teamRoleNames = useMemo(() => getVolunteerRoleOptionNames(roles), [roles]);
  useEffect(() => {
    if (teamsLoading || !teamRoleNames.length) return;
    if (JSON.stringify(teamRoleNames) === JSON.stringify(publishedRoleOptions)) return;
    setDoc(doc(db, "appSettings", "platform"), { volunteerRoleOptions: teamRoleNames }, { merge: true })
      .catch((error) => console.warn("Unable to publish volunteer role options", error));
  }, [teamsLoading, teamRoleNames, publishedRoleOptions]);

  useEffect(() => {
    if (!teamsReadyRef.current) return undefined;

    const payload = { roles, teamAssignments, supportTasks };
    const serializedPayload = JSON.stringify(payload);

    if (serializedPayload === lastPersistedTeamsRef.current) {
      return undefined;
    }

    let cancelled = false;

    setTeamsStatus("saving");

    setDoc(
      doc(db, ...TEAM_CONFIGURATION_DOC_PATH),
      {
        ...payload,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    )
      .then(() => {
        if (cancelled) return;
        lastPersistedTeamsRef.current = serializedPayload;
        setTeamsStatus("saved");
        // Les noms d'équipes (sans données personnelles) sont recopiés sur le
        // document public par l'effet ci-dessus, qui suit `roles`.
      })
      .catch(() => {
        if (cancelled) return;
        setTeamsStatus("saveError");
      });

    return () => {
      cancelled = true;
    };
  }, [roles, teamAssignments, supportTasks]);

  const roleStats = useMemo(
    () =>
      roles.map((role) => {
        const members = teamAssignments.filter((member) => member.assignedRoleId === role.id);
        const leaders = members.filter((member) => member.teamRole === "Chef d'équipe").length;
        const replacements = members.filter((member) => member.teamRole === "Remplaçant").length;
        const activeMembers = members.filter((member) => member.teamRole !== "Remplaçant").length;
        const remaining = Math.max(role.neededCount - activeMembers, 0);
        const leadGap = Math.max(role.expectedLeadCount - leaders, 0);

        return {
          roleName: role.roleName,
          neededCount: role.neededCount,
          expectedLeadCount: role.expectedLeadCount,
          activeMembers,
          leaders,
          replacements,
          remaining,
          leadGap,
        };
      }),
    [roles, teamAssignments],
  );

  const selectedRoleMembers = useMemo(
    () => teamAssignments.filter((member) => member.assignedRoleId === selectedRole?.id),
    [selectedRole, teamAssignments],
  );

  // Statut stocké sous forme de clé, traduit au rendu (les effets ne
  // dépendent ainsi pas de tr).
  const teamsStatusLabels = {
    syncError: tr("Impossible de synchroniser les équipes pour le moment.", "Unable to sync teams right now."),
    saving: tr("Enregistrement des équipes...", "Saving teams..."),
    saved: tr("Équipes enregistrées.", "Teams saved."),
    saveError: tr(
      "L'enregistrement des équipes a échoué. Réessayez dans un instant.",
      "Saving teams failed. Please try again in a moment.",
    ),
  };
  const teamsStatusText = teamsStatusLabels[teamsStatus] || teamsStatus;
  const overviewRows = roleStats.map((stats) => ({
    ...stats,
    status:
      stats.remaining === 0 && stats.leadGap === 0
        ? tr("Objectif idéal atteint", "Target reached")
        : tr(
            `${stats.remaining} pers. et ${stats.leadGap} chef(s) manquants à l'idéal`,
            `${stats.remaining} people and ${stats.leadGap} lead(s) short of target`,
          ),
  }));
  // Les langues restent stockées en français ; seul le libellé est traduit.
  const languageLabels = {
    Français: tr("Français", "French"),
    Anglais: tr("Anglais", "English"),
    Allemand: tr("Allemand", "German"),
    Luxembourgeois: tr("Luxembourgeois", "Luxembourgish"),
  };

  function updateRole(field, value) {
    setRoles((current) =>
      current.map((role) => (role.id === selectedRole.id ? { ...role, [field]: value } : role)),
    );
  }

  function updateRoleName(value) {
    setRoles((current) =>
      current.map((role) => (role.id === selectedRole.id ? { ...role, roleName: value } : role)),
    );
    setTeamAssignments((current) =>
      current.map((member) =>
        member.assignedRoleId === selectedRole.id ? { ...member, assignedRole: value } : member,
      ),
    );
  }

  function toggleRoleLanguage(language) {
    const languages = selectedRole.requiredLanguages.includes(language)
      ? selectedRole.requiredLanguages.filter((item) => item !== language)
      : [...selectedRole.requiredLanguages, language];

    updateRole("requiredLanguages", languages);
  }

  function updateRoleShiftBoundary(boundary, value) {
    const [start = "", end = ""] = String(selectedRole.shiftTime || "").split(" - ");
    const nextShiftTime = boundary === "start" ? `${value} - ${end}` : `${start} - ${value}`;
    updateRole("shiftTime", nextShiftTime.trim());
  }

  function addSubRole() {
    const nextSubRole = subRoleDraft.trim();

    if (!selectedRole || !nextSubRole) return;
    if (defaultTeamRoleOptions.some((roleOption) => roleOption.toLowerCase() === nextSubRole.toLowerCase())) {
      return;
    }
    if (selectedRole.subRoles.some((subRole) => subRole.toLowerCase() === nextSubRole.toLowerCase())) {
      return;
    }

    updateRole("subRoles", [...selectedRole.subRoles, nextSubRole]);
    setSubRoleDraft("");
  }

  function removeSubRole(subRoleToRemove) {
    if (!selectedRole) return;

    updateRole(
      "subRoles",
      selectedRole.subRoles.filter((subRole) => subRole !== subRoleToRemove),
    );
  }

  function addRole() {
    const existingNames = new Set(roles.map((role) => role.roleName.trim().toLowerCase()));
    let suffix = roles.length + 1;
    let roleName = `Nouvelle équipe ${suffix}`;

    while (existingNames.has(roleName.trim().toLowerCase())) {
      suffix += 1;
      roleName = `Nouvelle équipe ${suffix}`;
    }

    const nextRole = {
      id: `role-${Date.now()}`,
      roleName,
      neededCount: 1,
      expectedLeadCount: 1,
      requiredLanguages: [],
      briefingTime: "",
      setupTime: "",
      shiftTime: "",
      leaderName: "",
      leaderContact: "",
      allowLeaderDocuments: false,
      teamInfo: "",
      teamInfoPlaceholder: "Décrivez ici les consignes, missions et informations utiles pour cette équipe.",
      documents: [],
      subRoles: [],
    };

    setRoles((current) => [...current, nextRole]);
    setSelectedRoleId(nextRole.id);
  }

  function addSupportTask() {
    setSupportTasks((current) => [
      ...current,
      {
        id: `support-task-${Date.now()}`,
        day: "Vendredi",
        startTime: "",
        endTime: "",
        taskLabel: supportTaskOptions[0] || "",
      },
    ]);
  }

  function updateSupportTaskConfig(taskId, field, value) {
    setSupportTasks((current) =>
      current.map((task) => (task.id === taskId ? { ...task, [field]: value } : task)),
    );
  }

  function removeSupportTask(taskId) {
    setSupportTasks((current) => current.filter((task) => task.id !== taskId));
  }

  return (
    <div className="page">
      <section className="page-header">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>{tr("Gestion des équipes", "Team management")}</h1>
          <p>
            {tr(
              "Paramétrez ici chaque rôle opérationnel: besoin, langues, horaires et informations à transmettre à l'équipe.",
              "Set up each operational role here: headcount, languages, times and information to pass on to the team.",
            )}
          </p>
        </div>
      </section>
      {volunteerApplicationsError ? <p className="status-note">{volunteerApplicationsError}</p> : null}
      <div className="admin-subtabs" style={view ? { display: "none" } : undefined}>
        <button
          className={`admin-subtab ${activeTeamTab === "configuration" ? "admin-subtab--active" : ""}`}
          type="button"
          onClick={() => setActiveTeamTab("configuration")}
        >
          {tr("Paramétrage & composition", "Setup & composition")}
        </button>
        <button
          className={`admin-subtab ${activeTeamTab === "overview" ? "admin-subtab--active" : ""}`}
          type="button"
          onClick={() => setActiveTeamTab("overview")}
        >
          {tr("Récapitulatif équipes", "Team overview")}
        </button>
        <button
          className={`admin-subtab ${activeTeamTab === "support" ? "admin-subtab--active" : ""}`}
          type="button"
          onClick={() => setActiveTeamTab("support")}
        >
          {tr("Autour du meeting", "Around the meeting")}
        </button>
      </div>

      {activeTeamTab === "configuration" ? (
        selectedRole ? (
          <section className="teams-pro">
            {teamsLoading || volunteerApplicationsLoading || teamsStatus ? (
              <p className="teams-pro__status">
                {teamsLoading || volunteerApplicationsLoading ? tr("Chargement des équipes…", "Loading teams…") : teamsStatusText}
              </p>
            ) : null}
            <div className="teams-pro__layout">
              <aside className="teams-pro__list">
                <div className="teams-pro__head">
                  <h3>
                    {tr("Équipes", "Teams")} <span className="teams-pro__count">{roles.length}</span>
                  </h3>
                  <button className="teams-pro__add" type="button" onClick={addRole}>
                    {tr("+ Ajouter", "+ Add")}
                  </button>
                </div>
                <table className="data-table data-table--sheet teams-pro__table">
                  <thead>
                    <tr>
                      <th>{tr("Équipe", "Team")}</th>
                      <th title={tr("Bénévoles placés / besoin (hors remplaçants)", "Volunteers assigned / needed (excluding replacements)")}>
                        {tr("Placés", "Assigned")}
                      </th>
                      <th title={tr("Chefs d'équipe placés / attendus", "Team leads assigned / expected")}>{tr("Chefs", "Leads")}</th>
                      <th>{tr("Poste", "Shift")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map((role, roleIndex) => {
                      const stats = roleStats.at(roleIndex);
                      return (
                        <tr
                          key={role.id}
                          className={role.id === selectedRole.id ? "teams-pro__row--active" : ""}
                          onClick={() => setSelectedRoleId(role.id)}
                        >
                          <td className="sheet-name">
                            <button className="sheet-link" type="button" onClick={() => setSelectedRoleId(role.id)}>
                              {role.roleName}
                            </button>
                          </td>
                          <td className={`sheet-nowrap ${stats?.remaining ? "teams-pro__miss" : "teams-pro__ok"}`}>
                            {stats?.activeMembers ?? 0}/{role.neededCount}
                          </td>
                          <td className={`sheet-nowrap ${stats?.leadGap ? "teams-pro__miss" : "teams-pro__ok"}`}>
                            {stats?.leaders ?? 0}/{role.expectedLeadCount}
                          </td>
                          <td className="sheet-nowrap sheet-muted">{role.shiftTime || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </aside>

              <div className="teams-pro__detail">
                <div className="teams-pro__head">
                  <h3>{selectedRole.roleName || tr("Équipe sans nom", "Unnamed team")}</h3>
                  <span className="sheet-muted">
                    {selectedRoleMembers.filter((member) => member.teamRole !== "Remplaçant").length}/
                    {selectedRole.neededCount} {tr("placés", "assigned")} ·{" "}
                    {selectedRoleMembers.filter((member) => member.teamRole === "Chef d'équipe").length}/
                    {selectedRole.expectedLeadCount} {tr("chef(s)", "lead(s)")}
                  </span>
                </div>

                <div className="teams-pro__form">
                  <label className="teams-pro__field teams-pro__field--wide">
                    <span>{tr("Nom de l'équipe", "Team name")}</span>
                    <input value={selectedRole.roleName} onChange={(event) => updateRoleName(event.target.value)} />
                  </label>
                  <label className="teams-pro__field">
                    <span>{tr("Besoin (pers.)", "Needed (people)")}</span>
                    <input
                      min="0"
                      type="number"
                      value={selectedRole.neededCount}
                      onChange={(event) => updateRole("neededCount", Number(event.target.value))}
                    />
                  </label>
                  <label className="teams-pro__field">
                    <span>{tr("Chefs attendus", "Expected leads")}</span>
                    <input
                      min="0"
                      type="number"
                      value={selectedRole.expectedLeadCount}
                      onChange={(event) => updateRole("expectedLeadCount", Number(event.target.value))}
                    />
                  </label>
                  <label className="teams-pro__field">
                    <span>Briefing</span>
                    <input
                      type="time"
                      value={selectedRole.briefingTime}
                      onChange={(event) => updateRole("briefingTime", event.target.value)}
                    />
                  </label>
                  <label className="teams-pro__field">
                    <span>{tr("Mise en place", "Setup")}</span>
                    <input
                      type="time"
                      value={selectedRole.setupTime}
                      onChange={(event) => updateRole("setupTime", event.target.value)}
                    />
                  </label>
                  <label className="teams-pro__field">
                    <span>{tr("Début du poste", "Shift start")}</span>
                    <input
                      type="time"
                      value={String(selectedRole.shiftTime || "").split(" - ")[0] || ""}
                      onChange={(event) => updateRoleShiftBoundary("start", event.target.value)}
                    />
                  </label>
                  <label className="teams-pro__field">
                    <span>{tr("Fin du poste", "Shift end")}</span>
                    <input
                      type="time"
                      value={String(selectedRole.shiftTime || "").split(" - ")[1] || ""}
                      onChange={(event) => updateRoleShiftBoundary("end", event.target.value)}
                    />
                  </label>
                  <div className="teams-pro__field teams-pro__field--full">
                    <span>{tr("Langues demandées", "Required languages")}</span>
                    <div className="teams-pro__checks">
                      {["Français", "Anglais", "Allemand", "Luxembourgeois"].map((language) => (
                        <label key={language}>
                          <input
                            checked={selectedRole.requiredLanguages.includes(language)}
                            type="checkbox"
                            onChange={() => toggleRoleLanguage(language)}
                          />
                          {languageLabels[language] || language}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="teams-pro__field teams-pro__field--full">
                    <span>{tr("Sous-rôles (repère, ne bloque aucune affectation)", "Sub-roles (for reference, never blocks an assignment)")}</span>
                    <div className="teams-pro__subroles">
                      {selectedRole.subRoles.map((subRole) => (
                        <button
                          key={`${selectedRole.id}-${subRole}`}
                          className="teams-pro__tag"
                          title={tr("Retirer ce sous-rôle", "Remove this sub-role")}
                          type="button"
                          onClick={() => removeSubRole(subRole)}
                        >
                          {subRole} ×
                        </button>
                      ))}
                      <input
                        placeholder={tr("+ sous-rôle (Entrée pour ajouter)", "+ sub-role (Enter to add)")}
                        value={subRoleDraft}
                        onBlur={addSubRole}
                        onChange={(event) => setSubRoleDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addSubRole();
                          }
                        }}
                      />
                    </div>
                  </div>
                  <label className="teams-pro__field teams-pro__field--full">
                    <span>{tr("Informations pour l'équipe", "Information for the team")}</span>
                    <textarea
                      placeholder={selectedRole.teamInfoPlaceholder || tr("Informations générales pour l'équipe", "General information for the team")}
                      rows="3"
                      value={selectedRole.teamInfo}
                      onChange={(event) => updateRole("teamInfo", event.target.value)}
                    />
                  </label>
                </div>

                <div className="teams-pro__head teams-pro__head--section">
                  <h3>
                    {tr("Composition", "Members")} <span className="teams-pro__count">{selectedRoleMembers.length}</span>
                  </h3>
                  <NavLink className="sheet-toolbar-link" to="/app/equipes/affectations">
                    {tr("Modifier dans Affectations →", "Edit in Assignments →")}
                  </NavLink>
                </div>
                <div className="table-wrap table-wrap--sheet">
                  <table className="data-table data-table--sheet">
                    <thead>
                      <tr>
                        <th>{tr("Membre", "Member")}</th>
                        <th>{tr("Fonction", "Role")}</th>
                        <th>{tr("Statut", "Status")}</th>
                        <th>{tr("E-mail", "Email")}</th>
                        <th>{tr("Téléphone", "Phone")}</th>
                        <th>{tr("Langues", "Languages")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedRoleMembers.length === 0 ? (
                        <tr>
                          <td className="sheet-muted" colSpan={6}>
                            {tr("Personne dans cette équipe pour l'instant.", "No one in this team yet.")}
                          </td>
                        </tr>
                      ) : null}
                      {[...selectedRoleMembers]
                        .sort(
                          (left, right) =>
                            Number(right.teamRole === "Chef d'équipe") - Number(left.teamRole === "Chef d'équipe") ||
                            `${left.lastName} ${left.firstName}`.localeCompare(`${right.lastName} ${right.firstName}`, "fr"),
                        )
                        .map((member) => (
                          <tr key={member.assignmentEntryId || `${member.id}-${member.assignedRoleId}`}>
                            <td className="sheet-name">
                              {member.lastName} {member.firstName}
                            </td>
                            <td className="sheet-nowrap">{member.teamRole}</td>
                            <td className="sheet-nowrap">
                              <span className={`sheet-status ${getWorkflowStatusClass(member.workflowStatus)}`}>
                                {member.workflowStatus}
                              </span>
                            </td>
                            <td className="sheet-ellipsis" title={member.email}>
                              {member.email}
                            </td>
                            <td className="sheet-nowrap">{member.phone}</td>
                            <td className="sheet-ellipsis" title={member.languages.join(", ")}>
                              {member.languages.join(", ")}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>
        ) : null
      ) : activeTeamTab === "overview" ? (
        <section>
          <Panel
            title={tr("Récapitulatif des équipes", "Team overview")}
            subtitle={tr(
              "Vue rapide des objectifs idéaux, des personnes déjà affectées et des écarts restants.",
              "Quick view of target headcounts, people already assigned and remaining gaps.",
            )}
          >
            <DataTable
              columns={[
                { key: "roleName", label: tr("Équipe", "Team") },
                { key: "neededCount", label: tr("Pers. idéales", "Target people") },
                { key: "expectedLeadCount", label: tr("Chefs idéaux", "Target leads") },
                { key: "activeMembers", label: tr("Affectés", "Assigned") },
                { key: "leaders", label: tr("Chefs réels", "Actual leads") },
                { key: "replacements", label: tr("Remplaçants", "Replacements") },
                { key: "remaining", label: tr("Écart pers.", "People gap") },
                { key: "leadGap", label: tr("Écart chefs", "Lead gap") },
                { key: "status", label: tr("Statut", "Status") },
              ]}
              rows={overviewRows}
            />
          </Panel>
        </section>
      ) : (
        <section className="admin-stack">
          {teamsLoading ? <p className="status-note">{tr("Chargement des tâches autour du meeting...", "Loading tasks around the meeting...")}</p> : null}
          {teamsStatus ? <p className="status-note">{teamsStatusText}</p> : null}
          <Panel
            title={tr("Tâches autour du meeting", "Tasks around the meeting")}
            subtitle={tr(
              "Paramétrez ici les créneaux de support avant, pendant ou après le meeting : jour, plage horaire et tâche.",
              "Set up support slots before, during or after the meeting: day, time range and task.",
            )}
          >
            <div className="support-config-toolbar">
              <button className="button button--primary" type="button" onClick={addSupportTask}>
                {tr("Ajouter un créneau", "Add a slot")}
              </button>
            </div>

            <div className="table-wrap">
              <table className="data-table data-table--admin support-config-table">
                <thead>
                  <tr>
                    <th>{tr("Jour", "Day")}</th>
                    <th>{tr("Début", "Start")}</th>
                    <th>{tr("Fin", "End")}</th>
                    <th>{tr("Intitulé de la tâche", "Task")}</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {supportTasks.map((task) => (
                    <tr key={task.id}>
                      <td>
                        <select
                          value={task.day}
                          onChange={(event) => updateSupportTaskConfig(task.id, "day", event.target.value)}
                        >
                          <option value="">{tr("Choisir", "Choose")}</option>
                          {supportTaskDayOptions.map((day) => (
                            <option key={`${task.id}-${day}`}>{day}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="time"
                          value={task.startTime}
                          onChange={(event) => updateSupportTaskConfig(task.id, "startTime", event.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          value={task.endTime}
                          onChange={(event) => updateSupportTaskConfig(task.id, "endTime", event.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          list={`support-task-suggestions-${task.id}`}
                          value={task.taskLabel}
                          placeholder={tr("Décrire la tâche", "Describe the task")}
                          onChange={(event) => updateSupportTaskConfig(task.id, "taskLabel", event.target.value)}
                        />
                        <datalist id={`support-task-suggestions-${task.id}`}>
                          {supportTaskOptions.map((option) => (
                            <option key={`${task.id}-${option}`} value={option} />
                          ))}
                        </datalist>
                      </td>
                      <td>
                        <button
                          className="button button--secondary"
                          type="button"
                          onClick={() => removeSupportTask(task.id)}
                        >
                          {tr("Supprimer", "Delete")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </section>
      )}
    </div>
  );
}

function PresencePage(props) {
  const { Panel, formatDateTimeForDisplay, getTimestampMs } = props;
  const { signatoryName, signatoryTitle, signatureImageUrl } = useCertificateConfiguration();
  const { currentUser, userProfile } = useAuth();
  // Page aussi utilisée par les chefs d'équipe : elle suit la langue de l'app.
  const tr = useTr();
  const teamRoleLabel = (value) => tr(value, { "Chef d'équipe": "Team leader", "Bénévole": "Volunteer", "Remplaçant": "Substitute" }[value] || value);
  const notChecked = () => tr("Non pointé", "Not checked in");
  const activeRoles = getActiveRoles(userProfile);
  const canManageAllTeams = activeRoles.includes("admin") || activeRoles.includes("gestionnaire");
  const { roles, teamAssignments, loading: teamsLoading, error: teamsError } = useTeamConfiguration();
  const { activeEditionId } = useActiveEdition(true);
  const { volunteerOverrides } = useAccreditationConfiguration(roles);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [activePresenceTab, setActivePresenceTab] = useState(canManageAllTeams ? "welcome" : "departures");
  const [arrivalDrafts, setArrivalDrafts] = useState({});
  const [departureDrafts, setDepartureDrafts] = useState({});
  const [visibleListCountByKey, setVisibleListCountByKey] = useState({});
  const actorId = String(currentUser?.uid || userProfile?.uid || "").trim();
  const userIdentitySet = useMemo(
    () => buildUserIdentitySet(userProfile, currentUser),
    [buildUserIdentitySet, currentUser, userProfile],
  );

  // Bénévoles des équipes que je dirige (chef d'équipe sans rôle de gestion).
  const leadMemberIdsKey = useMemo(() => {
    if (canManageAllTeams) return "";
    const leadRoleIds = new Set(
      teamAssignments
        .filter(
          (assignment) =>
            isTeamLeadAssignment(assignment) &&
            [assignment.id, assignment.email, `${assignment.firstName} ${assignment.lastName}`.trim()]
              .map((value) => String(value || "").trim().toLowerCase())
              .some((value) => value && userIdentitySet.has(value)),
        )
        .map((assignment) => assignment.assignedRoleId),
    );
    roles
      .filter((role) => userIdentitySet.has(String(role.leaderName || "").trim().toLowerCase()))
      .forEach((role) => leadRoleIds.add(role.id));
    return [...new Set(teamAssignments.filter((assignment) => leadRoleIds.has(assignment.assignedRoleId)).map((assignment) => assignment.id))]
      .filter(Boolean)
      .sort()
      .join("|");
  }, [canManageAllTeams, isTeamLeadAssignment, roles, teamAssignments, userIdentitySet]);

  useEffect(() => {
    if (canManageAllTeams) {
      return onSnapshot(
        collection(db, "users"),
        (snapshot) => {
          setUsers(
            snapshot.docs.map((userSnapshot) => ({
              id: userSnapshot.id,
              ...userSnapshot.data(),
            })),
          );
          setUsersLoading(false);
          setUsersError("");
        },
        () => {
          setUsers([]);
          setUsersLoading(false);
          setUsersError(tr("Impossible de charger les présences pour le moment.", "Attendance could not be loaded right now."));
        },
      );
    }
    // Chef d'équipe : un abonnement par bénévole de ses équipes. Un profil
    // refusé ou inexistant (bénévole sans compte) est simplement ignoré.
    const ids = leadMemberIdsKey ? leadMemberIdsKey.split("|") : [];
    const byId = {};
    let pending = ids.length;
    const publish = () => setUsers(Object.values(byId));
    const settle = () => {
      pending -= 1;
      if (pending <= 0) setUsersLoading(false);
    };
    if (!ids.length) {
      setUsers([]);
      setUsersLoading(false);
      return undefined;
    }
    setUsersError("");
    const unsubscribers = ids.map((id) => {
      let first = true;
      return onSnapshot(
        doc(db, "users", id),
        (snapshot) => {
          if (snapshot.exists()) byId[id] = { id: snapshot.id, ...snapshot.data() };
          else delete byId[id];
          publish();
          if (first) {
            first = false;
            settle();
          }
        },
        () => {
          delete byId[id];
          publish();
          if (first) {
            first = false;
            settle();
          }
        },
      );
    });
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [canManageAllTeams, leadMemberIdsKey]);

  // Présences du jour J : sans les équipes hors jour J (Athlete shuttle…).
  const meetingDayRoles = useMemo(() => roles.filter((role) => !role.offMeetingDay), [roles]);
  const allVolunteers = useMemo(
    () =>
      buildAccreditationUsers(users, teamAssignments).filter((volunteer) => {
        const teams = volunteer.assignedRoles || [];
        return !teams.length || splitTeamsByMeetingDay(teams, roles).meetingDay.length > 0;
      }),
    [buildAccreditationUsers, roles, teamAssignments, users],
  );
  const myAssignments = useMemo(
    () =>
      teamAssignments.filter((member) =>
        [member.id, member.email, `${member.firstName} ${member.lastName}`.trim()]
          .map((value) => String(value || "").trim().toLowerCase())
          .some((value) => value && userIdentitySet.has(value)),
      ),
    [teamAssignments, userIdentitySet],
  );
  const myLeadAssignments = useMemo(
    () => myAssignments.filter((assignment) => isTeamLeadAssignment(assignment)),
    [isTeamLeadAssignment, myAssignments],
  );
  const myLeadRoleIds = useMemo(
    () =>
      roles
        .filter(
          (role) =>
            userIdentitySet.has(String(role.leaderName || "").trim().toLowerCase()) ||
            myLeadAssignments.some((assignment) => assignment.assignedRoleId === role.id),
        )
        .map((role) => role.id),
    [myLeadAssignments, roles, userIdentitySet],
  );
  const availableRoles = useMemo(() => {
    if (canManageAllTeams) return meetingDayRoles;

    const visibleRoleIds = new Set([...myLeadAssignments.map((assignment) => assignment.assignedRoleId), ...myLeadRoleIds]);
    return meetingDayRoles.filter((role) => visibleRoleIds.has(role.id));
  }, [canManageAllTeams, meetingDayRoles, myLeadAssignments, myLeadRoleIds]);

  const effectiveSelectedRoleId = availableRoles.some((role) => role.id === selectedRoleId)
    ? selectedRoleId
    : canManageAllTeams
      ? ""
      : availableRoles[0]?.id ?? "";
  const selectedRole = availableRoles.find((role) => role.id === effectiveSelectedRoleId) ?? null;
  const visibleVolunteers = useMemo(() => {
    if (canManageAllTeams) return allVolunteers;

    const allowedRoleIds = new Set(availableRoles.map((role) => role.id));
    return allVolunteers.filter((volunteer) =>
      teamAssignments.some(
        (assignment) => assignment.id === volunteer.id && allowedRoleIds.has(assignment.assignedRoleId),
      ),
    );
  }, [allVolunteers, availableRoles, canManageAllTeams, teamAssignments]);

  const volunteersWithTeams = useMemo(
    () =>
      visibleVolunteers.map((volunteer) => {
        const assignments = teamAssignments.filter((assignment) => assignment.id === volunteer.id);
        const teamNames = splitTeamsByMeetingDay(
          normalizeSubRoles(assignments.map((assignment) => assignment.assignedRole).filter(Boolean)),
          roles,
        ).meetingDay;
        const scopedAssignments = selectedRole
          ? assignments.filter((assignment) => assignment.assignedRoleId === selectedRole.id)
          : assignments;
        const scopedTeamRole =
          scopedAssignments[0]?.teamRole || assignments[0]?.teamRole || volunteer.teamRole || "Bénévole";

        return {
          ...volunteer,
          presence: normalizePresenceRecord(volunteer.presence),
          teamNames,
          scopedTeamRole,
          primaryTeam: teamNames[0] || volunteer.assignedRole || "En attente",
        };
      }),
    [normalizePresenceRecord, roles, selectedRole, teamAssignments, visibleVolunteers],
  );

  const normalizedSearch = normalizeSearchValue(search);
  const scopedVolunteers = useMemo(() => {
    if (!selectedRole) return volunteersWithTeams;
    return volunteersWithTeams.filter((volunteer) => volunteer.teamNames.includes(selectedRole.roleName));
  }, [selectedRole, volunteersWithTeams]);
  const filteredVolunteers = useMemo(
    () =>
      scopedVolunteers
      .filter((volunteer) => {
        if (!normalizedSearch) return true;
        const haystack = normalizeSearchValue(
          [
            volunteer.firstName,
            volunteer.lastName,
            volunteer.email,
            volunteer.primaryTeam,
            ...(volunteer.teamNames || []),
          ].join(" "),
        );
        return normalizedSearch
          .split(/\s+/)
          .filter(Boolean)
          .every((term) => haystack.includes(term));
      }),
    [normalizedSearch, scopedVolunteers],
  );
  const welcomeVolunteers = useMemo(
    () =>
      [...filteredVolunteers].sort((left, right) => {
        const leftPriority = left.presence.checkedInAt ? 1 : 0;
        const rightPriority = right.presence.checkedInAt ? 1 : 0;
        if (leftPriority !== rightPriority) return leftPriority - rightPriority;
        return String(`${left.lastName} ${left.firstName}`).localeCompare(
          String(`${right.lastName} ${right.firstName}`),
          "fr",
        );
      }),
    [filteredVolunteers],
  );
  const lunchVolunteers = useMemo(
    () =>
      filteredVolunteers.filter(
        (volunteer) => volunteer.presence.status === "present" || Boolean(volunteer.presence.checkedInAt),
      ),
    [filteredVolunteers],
  );
  const departureVolunteers = filteredVolunteers;

  const presentCount = volunteersWithTeams.filter((volunteer) => volunteer.presence.status === "present").length;
  const absentCount = Math.max(volunteersWithTeams.length - presentCount, 0);
  const lunchCount = volunteersWithTeams.filter((volunteer) => volunteer.presence.lunchCollectedAt).length;
  const completedCount = volunteersWithTeams.filter((volunteer) => volunteer.presence.missionCompletedAt).length;
  const selectedTeamPresentCount = departureVolunteers.filter((volunteer) => volunteer.presence.status === "present").length;
  const effectivePresenceTab = canManageAllTeams ? activePresenceTab : "departures";
  const visibleWelcomeVolunteers = welcomeVolunteers.slice(
    0,
    visibleListCountByKey["presence-welcome"] ?? DEFAULT_LIST_PAGE_SIZE,
  );
  const visibleLunchVolunteers = lunchVolunteers.slice(
    0,
    visibleListCountByKey["presence-lunch"] ?? DEFAULT_LIST_PAGE_SIZE,
  );
  const visibleDepartureVolunteers = departureVolunteers.slice(
    0,
    visibleListCountByKey["presence-departures"] ?? DEFAULT_LIST_PAGE_SIZE,
  );

  function canShowMoreListItems(listKey, items) {
    return items.length > (visibleListCountByKey[listKey] ?? DEFAULT_LIST_PAGE_SIZE);
  }

  function showMoreListItems(listKey) {
    setVisibleListCountByKey((current) => ({
      ...current,
      [listKey]: (current[listKey] ?? DEFAULT_LIST_PAGE_SIZE) + DEFAULT_LIST_PAGE_SIZE,
    }));
  }

  function formatPresenceDateForInput(value) {
    const timestamp = getTimestampMs(value);
    if (!timestamp) return "";
    const date = new Date(timestamp);
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
  }

  async function updateVolunteerPresence(volunteer, patch, successMessage) {
    if (!volunteer?.id) return;

    const currentPresence = normalizePresenceRecord(volunteer.presence);
    const nextPresence = normalizePresenceRecord({
      ...currentPresence,
      ...patch,
    });

    setIsSaving(true);

    try {
      await setDoc(
        doc(db, "users", volunteer.id),
        {
          presence: nextPresence,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setStatusMessage(successMessage);
    } catch (error) {
      console.error("Impossible de mettre à jour la présence.", error);
      setStatusMessage(tr("La mise à jour de présence a échoué.", "The attendance update failed."));
    } finally {
      setIsSaving(false);
    }
  }

  async function markVolunteerPresent(volunteer) {
    const now = new Date().toISOString();
    const currentPresence = normalizePresenceRecord(volunteer.presence);

    await updateVolunteerPresence(
      volunteer,
      {
        status: "present",
        checkedInAt: currentPresence.checkedInAt || now,
        checkedInBy: currentPresence.checkedInAt ? currentPresence.checkedInBy : actorId,
      },
      tr(`${volunteer.firstName} ${volunteer.lastName}`.trim() + " : présent·e.", `${volunteer.firstName} ${volunteer.lastName}`.trim() + " checked in."),
    );
  }

  function isBadgeHandedOver(volunteerId) {
    return Boolean(volunteerOverrides[volunteerId]?.handedOverAt);
  }

  async function setBadgeHandedOver(volunteerId, handedOver) {
    const existingOverride = volunteerOverrides[volunteerId] || {};
    const nextOverride = {
      ...existingOverride,
      handedOverAt: handedOver ? new Date().toISOString() : null,
      handedOverBy: handedOver ? actorId : "",
    };

    await setDoc(
      doc(db, ...ACCREDITATION_CONFIGURATION_DOC_PATH),
      {
        volunteerOverrides: {
          ...volunteerOverrides,
          [volunteerId]: nextOverride,
        },
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  // "Welcome pack" = badge remis (statut partagé avec l'écran Accréditation,
  // seule source de vérité pour "le badge a été donné") + t-shirt remis (suivi
  // uniquement ici, ça ne concerne pas l'accréditation).
  async function toggleWelcomePack(volunteer) {
    const currentPresence = normalizePresenceRecord(volunteer.presence);
    if (isPresenceLocked(currentPresence)) return;

    const hasWelcomePack = isBadgeHandedOver(volunteer.id) && Boolean(currentPresence.tshirtDeliveredAt);
    const nextHandedOver = !hasWelcomePack;
    const now = new Date().toISOString();

    await setBadgeHandedOver(volunteer.id, nextHandedOver);
    await updateVolunteerPresence(
      volunteer,
      {
        accreditationDeliveredAt: nextHandedOver ? currentPresence.accreditationDeliveredAt || now : null,
        accreditationDeliveredBy: nextHandedOver ? actorId : "",
        tshirtDeliveredAt: nextHandedOver ? currentPresence.tshirtDeliveredAt || now : null,
        tshirtDeliveredBy: nextHandedOver ? actorId : "",
      },
      nextHandedOver
        ? tr(`Welcome pack remis à ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Welcome pack given to ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`)
        : tr(`Welcome pack retiré pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Welcome pack removed for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`),
    );
  }

  async function markVolunteerAbsent(volunteer) {
    const currentPresence = normalizePresenceRecord(volunteer.presence);
    if (isPresenceLocked(currentPresence)) return;

    if (isBadgeHandedOver(volunteer.id)) {
      await setBadgeHandedOver(volunteer.id, false);
    }

    await updateVolunteerPresence(
      volunteer,
      {
        status: "absent",
        checkedInAt: null,
        checkedInBy: "",
        accreditationDeliveredAt: null,
        accreditationDeliveredBy: "",
        tshirtDeliveredAt: null,
        tshirtDeliveredBy: "",
        lunchCollectedAt: null,
        lunchCollectedBy: "",
        departureTime: "",
        departureRecordedAt: null,
        departureRecordedBy: "",
      },
      tr(`${volunteer.firstName} ${volunteer.lastName}`.trim() + " : de nouveau absent·e.", `${volunteer.firstName} ${volunteer.lastName}`.trim() + " marked absent again."),
    );
  }

  async function togglePresenceStamp(volunteer, field, successMessage) {
    const currentPresence = normalizePresenceRecord(volunteer.presence);
    if (isPresenceLocked(currentPresence)) return;
    const actorField = {
      accreditationDeliveredAt: "accreditationDeliveredBy",
      tshirtDeliveredAt: "tshirtDeliveredBy",
      lunchCollectedAt: "lunchCollectedBy",
    }[field];
    const nextValue = currentPresence[field] ? null : new Date().toISOString();

    await updateVolunteerPresence(
      volunteer,
      {
        [field]: nextValue,
        ...(actorField ? { [actorField]: nextValue ? actorId : "" } : {}),
      },
      successMessage,
    );
  }

  async function saveDepartureTime(volunteer, explicitValue) {
    const currentPresence = normalizePresenceRecord(volunteer.presence);
    if (isPresenceLocked(currentPresence)) return;

    const nextValue = String(explicitValue ?? departureDrafts[volunteer.id] ?? "").trim();
    setDepartureDrafts((current) => ({
      ...current,
      [volunteer.id]: nextValue,
    }));

    await updateVolunteerPresence(
      volunteer,
      {
        departureTime: nextValue,
        departureRecordedAt: nextValue ? new Date().toISOString() : null,
        departureRecordedBy: nextValue ? actorId : "",
      },
      nextValue
        ? tr(`Horaire de départ enregistré pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Departure time saved for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`)
        : tr(`Horaire de départ supprimé pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Departure time removed for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`),
    );
  }

  async function saveArrivalTime(volunteer, explicitValue) {
    const currentPresence = normalizePresenceRecord(volunteer.presence);
    if (isPresenceLocked(currentPresence) || !canManageAllTeams) return;

    const nextValue = String(explicitValue ?? arrivalDrafts[volunteer.id] ?? "").trim();
    setArrivalDrafts((current) => ({
      ...current,
      [volunteer.id]: nextValue,
    }));

    let nextCheckedInAt = null;
    if (nextValue) {
      const baseTimestamp = getTimestampMs(currentPresence.checkedInAt) || Date.now();
      const baseDate = new Date(baseTimestamp);
      const [hours, minutes] = nextValue.split(":").map((item) => Number(item));
      if (Number.isFinite(hours) && Number.isFinite(minutes)) {
        baseDate.setHours(hours, minutes, 0, 0);
        nextCheckedInAt = baseDate.toISOString();
      }
    }

    await updateVolunteerPresence(
      volunteer,
      {
        status: nextCheckedInAt ? "present" : currentPresence.status,
        checkedInAt: nextCheckedInAt,
        checkedInBy: nextCheckedInAt ? actorId : "",
      },
      nextCheckedInAt
        ? tr(`Horaire d'arrivée enregistré pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Arrival time saved for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`)
        : tr(`Horaire d'arrivée supprimé pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Arrival time removed for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`),
    );
  }

  async function completeMission(volunteer) {
    const currentPresence = normalizePresenceRecord(volunteer.presence);
    if (isPresenceLocked(currentPresence)) return;

    await updateVolunteerPresence(
      volunteer,
      {
        missionCompletedAt: new Date().toISOString(),
        missionCompletedBy: actorId,
      },
      tr(
        `Mission terminée pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}. La fiche est maintenant verrouillée.`,
        `Mission completed for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}. The record is now locked.`,
      ),
    );
  }

  function openCertificate(volunteer) {
    if (typeof window === "undefined") return;

    const roundedHours = getRoundedParticipationHours(volunteer.presence, getTimestampMs);
    if (!roundedHours) {
      setStatusMessage(tr("Le certificat nécessite une arrivée et un horaire de départ cohérents.", "The certificate needs a consistent arrival and departure time."));
      return;
    }

    const printWindow = window.open("", "_blank", "width=1100,height=850");
    if (!printWindow) return;

    const markup = buildParticipationCertificateMarkup({
      fullName: `${volunteer.firstName} ${volunteer.lastName}`.trim(),
      teamName: selectedRole?.roleName || volunteer.primaryTeam,
      roleLabel: volunteer.scopedTeamRole,
      roundedHours,
      signatory: signatoryName,
      signatoryTitle,
      signatureImageUrl,
      editionLabel: activeEditionId ? `Edition ${activeEditionId}` : "",
    });

    printWindow.document.write(markup);
    printWindow.document.close();
  }

  return (
    <div className="page">
      <section className="page-header">
        <div>
          <p className="eyebrow">{tr("Jour J", "Meeting day")}</p>
          <h1>{tr("Présences", "Attendance")}</h1>
          <p>{tr("Vue opérationnelle pour l'accueil, les sandwichs et les départs d'équipe.", "Check-in, sandwiches and team departures on the day.")}</p>
          {teamsLoading || usersLoading ? <p className="panel-note">{tr("Chargement des présences...", "Loading attendance...")}</p> : null}
          {teamsError || usersError ? <p className="panel-note">{teamsError || usersError}</p> : null}
          {statusMessage ? <p className="panel-note">{statusMessage}</p> : null}
          {isSaving ? <p className="panel-note">{tr("Sauvegarde en cours...", "Saving...")}</p> : null}
        </div>
      </section>

      <section className="metric-grid metric-grid--3">
        <article className="metric-card metric-card--accent">
          <span>{tr("Bénévoles visibles", "Visible volunteers")}</span>
          <strong>{volunteersWithTeams.length}</strong>
        </article>
        <article className="metric-card metric-card--warn">
          <span>{tr("Présents", "Present")}</span>
          <strong>{presentCount}</strong>
        </article>
        <article className="metric-card">
          <span>{tr("Sandwichs récupérés", "Sandwiches collected")}</span>
          <strong>{lunchCount}</strong>
        </article>
      </section>

      <Panel
        title={tr("Filtrer et rechercher", "Filter and search")}
        subtitle={
          canManageAllTeams
            ? tr("Les gestionnaires et administrateurs voient toutes les équipes.", "Managers and administrators see every team.")
            : tr("En tant que chef d'équipe, vous ne voyez que les équipes que vous dirigez.", "As a team leader, you only see the teams you lead.")
        }
      >
        <div className="presence-toolbar">
          <div className="presence-toolbar__filters">
            <label className="field">
              <span>{tr("Recherche", "Search")}</span>
              <input
                type="search"
                placeholder={tr("Nom, prénom, e-mail...", "Name, e-mail...")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className="field">
              <span>{tr("Équipe", "Team")}</span>
              <select value={effectiveSelectedRoleId} onChange={(event) => setSelectedRoleId(event.target.value)}>
                {canManageAllTeams ? <option value="">{tr("Toutes les équipes", "All teams")}</option> : null}
                {availableRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.roleName}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="team-selection-summary" aria-live="polite">
            <div className="team-summary-pill">
              <strong>{filteredVolunteers.length}</strong>
              <span>{tr("Résultats", "Results")}</span>
            </div>
            <div className="team-summary-pill">
              <strong>{selectedTeamPresentCount}</strong>
              <span>{tr("Présents", "Present")}</span>
            </div>
            <div className="team-summary-pill">
              <strong>{lunchVolunteers.filter((volunteer) => volunteer.presence.lunchCollectedAt).length}</strong>
              <span>{tr("Sandwichs pointés", "Sandwiches checked")}</span>
            </div>
            <div className="team-summary-pill">
              <strong>{departureVolunteers.filter((volunteer) => volunteer.presence.missionCompletedAt).length}</strong>
              <span>{tr("Missions terminées", "Missions completed")}</span>
            </div>
          </div>
        </div>
      </Panel>

      {canManageAllTeams ? (
        <div className="admin-subtabs" role="tablist" aria-label={tr("Navigation du module Présences", "Attendance sections")}>
          <button
            type="button"
            className={`admin-subtab ${effectivePresenceTab === "welcome" ? "admin-subtab--active" : ""}`}
            onClick={() => setActivePresenceTab("welcome")}
          >
            {tr("Accueil", "Check-in")}
          </button>
          <button
            type="button"
            className={`admin-subtab ${effectivePresenceTab === "lunch" ? "admin-subtab--active" : ""}`}
            onClick={() => setActivePresenceTab("lunch")}
          >
            {tr("Sandwichs", "Sandwiches")}
          </button>
          <button
            type="button"
            className={`admin-subtab ${effectivePresenceTab === "departures" ? "admin-subtab--active" : ""}`}
            onClick={() => setActivePresenceTab("departures")}
          >
            {tr("Départs équipes", "Team departures")}
          </button>
        </div>
      ) : null}

      {canManageAllTeams && effectivePresenceTab === "welcome" ? (
        <section className="panel-grid panel-grid--1">
          <Panel title={tr("Accueil bénévoles", "Volunteer check-in")} subtitle={tr("Tableau de check-in et pointage du welcome pack.", "Check-in and welcome pack tracking.")}>
            <div className="table-wrap">
              <table className="data-table data-table--admin">
                <thead>
                  <tr>
                    <th>{tr("Bénévole", "Volunteer")}</th>
                    <th>{tr("Équipe", "Team")}</th>
                    <th>{tr("Présence", "Status")}</th>
                    <th>{tr("Arrivée", "Arrival")}</th>
                    <th>Actions</th>
                    <th>Welcome pack</th>
                  </tr>
                </thead>
                <tbody>
                  {welcomeVolunteers.length ? (
                    visibleWelcomeVolunteers.map((volunteer) => {
                      const locked = isPresenceLocked(volunteer.presence);
                      return (
                        <tr key={volunteer.id} className={volunteer.presence.status === "present" ? "data-table__row--success" : ""}>
                          <td>
                            <div className="table-stack">
                              <strong>{`${volunteer.firstName} ${volunteer.lastName}`.trim() || volunteer.email}</strong>
                              <span>{volunteer.email || volunteer.phone || tr("Sans contact", "No contact")}</span>
                            </div>
                          </td>
                          <td>
                            <div className="table-stack">
                              <strong>{volunteer.primaryTeam === "En attente" ? tr("En attente", "Pending") : volunteer.primaryTeam}</strong>
                              <span>{teamRoleLabel(volunteer.scopedTeamRole)}</span>
                            </div>
                          </td>
                          <td>
                            <span className={getPresenceStatusClass(volunteer.presence.status, normalizeComparableValue)}>
                              {tr(getPresenceStatusLabel(volunteer.presence.status, normalizeComparableValue), volunteer.presence.status === "present" ? "Present" : "Absent")}
                            </span>
                          </td>
                          <td>{volunteer.presence.checkedInAt ? formatDateTimeForDisplay(volunteer.presence.checkedInAt) : notChecked()}</td>
                          <td>
                            <div className="presence-action-grid">
                              <button className="button button--secondary" type="button" disabled={locked} onClick={() => markVolunteerPresent(volunteer)}>
                                {tr("Présent", "Present")}
                              </button>
                              <button className="button button--ghost" type="button" disabled={locked} onClick={() => markVolunteerAbsent(volunteer)}>
                                Absent
                              </button>
                            </div>
                          </td>
                          <td>
                            <button
                              className="button button--primary"
                              type="button"
                              disabled={locked}
                              onClick={() => toggleWelcomePack(volunteer)}
                            >
                              {isBadgeHandedOver(volunteer.id) && volunteer.presence.tshirtDeliveredAt
                                ? tr("Remis", "Given")
                                : "Welcome pack"}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="6">{normalizedSearch ? tr("Aucun bénévole trouvé.", "No volunteer found.") : tr("Aucun bénévole sur ce périmètre.", "No volunteers here.")}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {canShowMoreListItems("presence-welcome", welcomeVolunteers) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("presence-welcome")}
                >
                  {tr("Afficher 10 de plus", "Show 10 more")}
                </button>
              </div>
            ) : null}
          </Panel>
        </section>
      ) : null}

      {canManageAllTeams && effectivePresenceTab === "lunch" ? (
        <section className="panel-grid panel-grid--1">
          <Panel title={tr("Sandwichs", "Sandwiches")} subtitle={tr("Pointage rapide des sandwichs remis aux bénévoles déjà arrivés.", "Quick check of sandwiches given to volunteers who have arrived.")}>
            <div className="table-wrap">
              <table className="data-table data-table--admin">
                <thead>
                  <tr>
                    <th>{tr("Bénévole", "Volunteer")}</th>
                    <th>{tr("Équipe", "Team")}</th>
                    <th>{tr("Arrivée", "Arrival")}</th>
                    <th>Sandwich</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {lunchVolunteers.length ? (
                    visibleLunchVolunteers.map((volunteer) => {
                      const locked = isPresenceLocked(volunteer.presence);
                      return (
                        <tr key={volunteer.id} className={volunteer.presence.lunchCollectedAt ? "data-table__row--success" : ""}>
                          <td>
                            <div className="table-stack">
                              <strong>{`${volunteer.firstName} ${volunteer.lastName}`.trim() || volunteer.email}</strong>
                              <span>{teamRoleLabel(volunteer.scopedTeamRole)}</span>
                            </div>
                          </td>
                          <td>{volunteer.primaryTeam === "En attente" ? tr("En attente", "Pending") : volunteer.primaryTeam}</td>
                          <td>{volunteer.presence.checkedInAt ? formatDateTimeForDisplay(volunteer.presence.checkedInAt) : notChecked()}</td>
                          <td>{volunteer.presence.lunchCollectedAt ? formatDateTimeForDisplay(volunteer.presence.lunchCollectedAt) : tr("Non récupéré", "Not collected")}</td>
                          <td>
                            <button
                              className="button button--secondary"
                              type="button"
                              disabled={locked}
                              onClick={() =>
                                togglePresenceStamp(
                                  volunteer,
                                  "lunchCollectedAt",
                                  tr(`Statut sandwich mis à jour pour ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`, `Sandwich status updated for ${`${volunteer.firstName} ${volunteer.lastName}`.trim()}.`),
                                )
                              }
                            >
                              {volunteer.presence.lunchCollectedAt ? tr("Annuler", "Undo") : tr("Sandwich remis", "Sandwich given")}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="5">{tr("Aucun bénévole présent à pointer pour les sandwichs.", "No volunteers present to check for sandwiches.")}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {canShowMoreListItems("presence-lunch", lunchVolunteers) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("presence-lunch")}
                >
                  {tr("Afficher 10 de plus", "Show 10 more")}
                </button>
              </div>
            ) : null}
          </Panel>
        </section>
      ) : null}

      {effectivePresenceTab === "departures" ? (
      <Panel
        title={tr("Départs d'équipe", "Team departures")}
        subtitle={tr(
          "Les chefs d'équipe et les gestionnaires enregistrent ici les départs et la fin de mission.",
          "Team leaders and managers record departures and the end of the mission here.",
        )}
      >
        {selectedRole || canManageAllTeams ? (
          <>
            <div className="table-wrap">
              <table className="data-table data-table--admin">
                <thead>
                  <tr>
                    <th>{tr("Bénévole", "Volunteer")}</th>
                    <th>{tr("Équipe", "Team")}</th>
                    <th>{tr("Présence", "Status")}</th>
                    <th>{tr("Arrivée", "Arrival")}</th>
                    <th>{tr("Départ", "Departure")}</th>
                    <th>Mission</th>
                    <th>{tr("Certificat", "Certificate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {departureVolunteers.length ? (
                    visibleDepartureVolunteers.map((volunteer) => {
                      const locked = isPresenceLocked(volunteer.presence);
                      const roundedHours = getRoundedParticipationHours(volunteer.presence, getTimestampMs);
                      return (
                        <tr key={volunteer.id} className={volunteer.presence.status === "present" ? "data-table__row--success" : ""}>
                          <td>
                            <div className="table-stack">
                              <strong>{`${volunteer.firstName} ${volunteer.lastName}`.trim() || volunteer.email}</strong>
                              <span>{volunteer.email || volunteer.phone || tr("Sans contact", "No contact")}</span>
                            </div>
                          </td>
                          <td>
                            <div className="table-stack">
                              <strong>{volunteer.primaryTeam === "En attente" ? tr("En attente", "Pending") : volunteer.primaryTeam}</strong>
                              <span>{teamRoleLabel(volunteer.scopedTeamRole)}</span>
                            </div>
                          </td>
                          <td>
                            <div className="table-stack">
                              <span className={getPresenceStatusClass(volunteer.presence.status, normalizeComparableValue)}>
                                {tr(getPresenceStatusLabel(volunteer.presence.status, normalizeComparableValue), volunteer.presence.status === "present" ? "Present" : "Absent")}
                              </span>
                              <span>{volunteer.presence.checkedInAt ? formatDateTimeForDisplay(volunteer.presence.checkedInAt) : notChecked()}</span>
                            </div>
                          </td>
                          <td>
                            {canManageAllTeams ? (
                              <div className="table-actions">
                                <input
                                  type="time"
                                  value={arrivalDrafts[volunteer.id] ?? formatPresenceDateForInput(volunteer.presence.checkedInAt)}
                                  disabled={locked}
                                  onChange={(event) =>
                                    setArrivalDrafts((current) => ({
                                      ...current,
                                      [volunteer.id]: event.target.value,
                                    }))
                                  }
                                  onBlur={(event) => saveArrivalTime(volunteer, event.target.value)}
                                />
                                <span>{volunteer.presence.checkedInAt ? formatDateTimeForDisplay(volunteer.presence.checkedInAt) : notChecked()}</span>
                              </div>
                            ) : (
                              <span>{volunteer.presence.checkedInAt ? formatDateTimeForDisplay(volunteer.presence.checkedInAt) : notChecked()}</span>
                            )}
                          </td>
                          <td>
                            <div className="table-actions">
                              <input
                                type="time"
                                value={departureDrafts[volunteer.id] ?? volunteer.presence.departureTime ?? ""}
                                disabled={locked}
                                onChange={(event) =>
                                  setDepartureDrafts((current) => ({
                                    ...current,
                                    [volunteer.id]: event.target.value,
                                  }))
                                }
                                onBlur={(event) => saveDepartureTime(volunteer, event.target.value)}
                              />
                              <span>{formatTimeForDisplay(volunteer.presence.departureTime)}</span>
                            </div>
                          </td>
                          <td>
                            <div className="table-actions">
                              <span>{locked
                                  ? tr(`Terminée le ${formatDateTimeForDisplay(volunteer.presence.missionCompletedAt)}`, `Completed on ${formatDateTimeForDisplay(volunteer.presence.missionCompletedAt)}`)
                                  : tr("En cours", "In progress")}</span>
                              <button
                                className="button button--primary"
                                type="button"
                                disabled={locked}
                                onClick={() => completeMission(volunteer)}
                              >
                                {tr("Mission terminée", "Mission completed")}
                              </button>
                            </div>
                          </td>
                          <td>
                            <div className="table-actions">
                              <span>{roundedHours ? `${roundedHours} h` : tr("Non calculable", "Not available")}</span>
                              <button
                                className="button button--secondary"
                                type="button"
                                disabled={!roundedHours}
                                onClick={() => openCertificate(volunteer)}
                              >
                                {tr("Générer", "Generate")}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="7">
                        {normalizedSearch
                          ? tr("Aucun bénévole ne correspond à cette recherche.", "No volunteer matches this search.")
                          : tr("Aucun bénévole visible sur ce périmètre.", "No volunteers here.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {canShowMoreListItems("presence-departures", departureVolunteers) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("presence-departures")}
                >
                  {tr("Afficher 10 de plus", "Show 10 more")}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <p className="panel-note">
            {canManageAllTeams
              ? tr("Aucune équipe n'est configurée pour le moment.", "No team is set up yet.")
              : tr("Aucune équipe que vous dirigez n'est liée à ce profil.", "No team you lead is linked to your profile.")}
          </p>
        )}
      </Panel>
      ) : null}
    </div>
  );
}

function CertificateSettingsPage(props) {
  const { AuthFormField, Panel } = props;
  const { signatoryName, signatoryTitle, signatureImageUrl, loading, error } = useCertificateConfiguration();
  const [form, setForm] = useState({ signatoryName: "", signatoryTitle: "", signatureImageUrl: "" });
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    if (loading) return;
    setForm({ signatoryName, signatoryTitle, signatureImageUrl });
  }, [loading, signatoryName, signatoryTitle, signatureImageUrl]);

  function handleFieldChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function handleSave(event) {
    event.preventDefault();
    setIsSaving(true);
    setStatusMessage("");

    try {
      await setDoc(
        doc(db, ...CERTIFICATE_CONFIGURATION_DOC_PATH),
        {
          signatoryName: form.signatoryName.trim(),
          signatoryTitle: form.signatoryTitle.trim(),
          signatureImageUrl: form.signatureImageUrl.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setStatusMessage("Réglages du certificat enregistrés.");
    } catch (saveError) {
      console.error("Impossible d'enregistrer les réglages du certificat.", saveError);
      setStatusMessage("Impossible d'enregistrer les réglages du certificat.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="page">
      <section className="page-header">
        <div>
          <p className="eyebrow">Réglages</p>
          <h1>Certificat de participation</h1>
          <p>Nom, titre et signature affichés sur le certificat remis aux bénévoles depuis "Départs équipes".</p>
        </div>
      </section>

      {loading ? <p className="panel-note">Chargement...</p> : null}
      {error ? <p className="panel-note">{error}</p> : null}

      <Panel
        title="Signataire du certificat"
        subtitle="Ces informations remplacent les valeurs par défaut sur tous les certificats générés, y compris ceux que les bénévoles téléchargent eux-mêmes."
      >
        <form className="auth-form auth-form--compact" onSubmit={handleSave}>
          <AuthFormField label="Nom du signataire">
            <input
              name="signatoryName"
              placeholder="Ex : Responsable bénévoles"
              value={form.signatoryName}
              onChange={handleFieldChange}
            />
          </AuthFormField>
          <AuthFormField label="Titre affiché sous le nom">
            <input
              name="signatoryTitle"
              placeholder="Ex : Head of CMCM Luxembourg Indoor Meeting"
              value={form.signatoryTitle}
              onChange={handleFieldChange}
            />
          </AuthFormField>
          <div className="field">
            <span>Image de signature (PNG)</span>
            <FileUpload
              value={form.signatureImageUrl}
              onChange={(url) => setForm((current) => ({ ...current, signatureImageUrl: url }))}
              accept="image/png"
              storagePath="certificate-signatures"
              label="Signature"
              helperText="PNG avec fond transparent recommandé · Max 20 Mo"
            />
          </div>
          {form.signatureImageUrl ? (
            <div className="accreditation-inline-panel">
              <strong>Aperçu</strong>
              <img
                src={form.signatureImageUrl}
                alt="Aperçu de la signature"
                style={{ maxWidth: "220px", maxHeight: "100px", objectFit: "contain" }}
              />
            </div>
          ) : null}
          {statusMessage ? <p className="panel-note panel-note--success">{statusMessage}</p> : null}
          <div className="panel-actions">
            <button className="button button--primary" type="submit" disabled={isSaving}>
              {isSaving ? "Enregistrement..." : "Enregistrer"}
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}

export { CertificateSettingsPage, PresencePage, RoleManagementPage, TeamsPage };
