import { capitalizeFirstName } from "./first-name.js";
import { buildUserSearchTokens } from "./invite-helpers";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { arrayUnion, doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { getWorkflowStatusClass } from "./common-helpers";
import {
  TEAM_CONFIGURATION_DOC_PATH,
  VOLUNTEER_ALERT_LOG_DOC_PATH,
  volunteerWorkflowStatusOptions,
} from "./seed-data";
import { mapVolunteerApplicationToAdminVolunteer } from "./volunteer-helpers";
import { buildAddTeamPatch, buildRemoveTeamPatch, buildTeamBoard, suggestTeams, wasInformedOfTeam } from "./volunteer-assignment-helpers";
import { useVolunteerAlertLog, useVolunteerApplicationsList } from "./volunteer-hooks";
import { defaultTeamRoles, normalizeSubRoles, normalizeTeamConfigurationPayload } from "./team-config";
import { db } from "../services/firebase";
import { useLanguage } from "./language-context";
import { SupportVolunteersTable } from "./support-volunteers-table";
import { ATHLETE_SHUTTLE_TEAM_NAME, isAthleteShuttleTeam } from "./team-linked-roles";
import { useOrganisationTeams } from "./organisation-hooks";
import { listOrganisationVolunteerLeads } from "./organisation-teams";

const DEFAULT_LIST_PAGE_SIZE = 10;

const LANGUAGE_CODES = {
  français: "FR",
  anglais: "EN",
  allemand: "DE",
  luxembourgeois: "LU",
  portugais: "PT",
  italien: "IT",
  espagnol: "ES",
  néerlandais: "NL",
};

// Codes courts pour la liste dense (FR EN LU…) ; le nom complet reste en infobulle.
function getLanguageCode(language) {
  const name = String(language || "").trim();
  return LANGUAGE_CODES[name.toLowerCase()] || name.slice(0, 3);
}

// view : onglet affiché quand la page est un onglet de Candidatures ou
// d'Équipes & affectations ("meeting", "assigned-posts", "support",
// "alerts") ; sans view, la page garde ses propres onglets.
// initialStatusFilter : filtre de statut au chargement (onglet « À traiter »).
// Domaines de messagerie qui n'existent qu'en .com : « icloud.lu » & co sont des
// fautes de frappe (le mail rebondit). Renvoie l'adresse corrigée à proposer.
const COM_ONLY_MAIL_DOMAINS = ["icloud", "gmail", "hotmail", "outlook", "yahoo", "live", "me", "mac"];

function getSuspiciousEmailHint(email) {
  const match = String(email || "").trim().match(/^([^@\s]+)@([a-z]+)\.(lu|fr|de|be)$/i);
  if (!match) return "";
  const [, local, domain, tld] = match;
  const name = domain.toLowerCase();
  if (!COM_ONLY_MAIL_DOMAINS.includes(name)) return "";
  // hotmail.fr / outlook.fr / yahoo.fr / live.fr / hotmail.de… existent : seul .lu (et icloud/gmail/me/mac partout) est faux.
  if (tld.toLowerCase() !== "lu" && !["icloud", "gmail", "me", "mac"].includes(name)) return "";
  return `${local}@${name}.com`;
}

function VolunteersPage(props) {
  const {
    initialStatusFilter,
    Panel,
    syncVolunteerAssignmentToUserProfile,
    syncVolunteerAssignmentsToTeamConfiguration,
    view,
  } = props;
  const { t } = useLanguage();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || "Tous");
  const [volunteerSortMode, setVolunteerSortMode] = useState("alphabetical");
  const [localVolunteerView, setActiveVolunteerView] = useState("meeting");
  const activeVolunteerView = view || localVolunteerView;
  const [assignedRoleFilter, setAssignedRoleFilter] = useState("Tous");
  const [teamRoleFilter, setTeamRoleFilter] = useState("Tous");
  const [mailFilter, setMailFilter] = useState("Tous");
  // Filtres du tableau : équipe ("Tous", "__none__" = sans équipe, ou nom), langue, préférence.
  const [teamFilter, setTeamFilter] = useState("Tous");
  const [languageFilter, setLanguageFilter] = useState("Tous");
  const [preferenceFilter, setPreferenceFilter] = useState("Tous");
  const [selectedVolunteerId, setSelectedVolunteerId] = useState(null);
  const [volunteers, setVolunteers] = useState([]);
  const [teamRoleConfigs, setTeamRoleConfigs] = useState(defaultTeamRoles);
  const [volunteerActionStatus, setVolunteerActionStatus] = useState(null);
  // Correction du contact d'une fiche (faute de frappe dans l'e-mail…) : { id, email, phone }.
  const [contactDraft, setContactDraft] = useState(null);
  const [contactSaving, setContactSaving] = useState(false);
  const [fixingNames, setFixingNames] = useState(false);
  const [visibleListCountByKey, setVisibleListCountByKey] = useState({});
  const {
    applications: volunteerApplications,
    loading: volunteerApplicationsLoading,
    error: volunteerApplicationsError,
  } = useVolunteerApplicationsList(true);
  const {
    entries: volunteerAlertEntries,
    loading: volunteerAlertLogLoading,
    error: volunteerAlertLogError,
  } = useVolunteerAlertLog(true);

  function clearVolunteerActionStatus() {
    setVolunteerActionStatus(null);
  }

  function setVolunteerErrorStatus(message, detail = "") {
    setVolunteerActionStatus({ tone: "error", message, detail });
  }

  function getActionErrorDetail(error) {
    const rawMessage = String(error?.message || error?.code || "").trim();
    if (!rawMessage) {
      return "Aucun détail technique supplémentaire n'a été renvoyé.";
    }

    if (rawMessage.toLowerCase().includes("permission")) {
      return "Accès refusé par Firebase. Vérifie les règles Firestore ou les droits du compte connecté.";
    }

    if (rawMessage.toLowerCase().includes("network")) {
      return "Erreur réseau pendant la synchronisation avec Firebase.";
    }

    return rawMessage;
  }

  function getVisibleListItems(listKey, items) {
    const visibleCount = visibleListCountByKey[listKey] ?? DEFAULT_LIST_PAGE_SIZE;
    return items.slice(0, visibleCount);
  }

  function canShowMoreListItems(listKey, items) {
    const visibleCount = visibleListCountByKey[listKey] ?? DEFAULT_LIST_PAGE_SIZE;
    return items.length > visibleCount;
  }

  function showMoreListItems(listKey) {
    setVisibleListCountByKey((current) => ({
      ...current,
      [listKey]: (current[listKey] ?? DEFAULT_LIST_PAGE_SIZE) + DEFAULT_LIST_PAGE_SIZE,
    }));
  }

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setVolunteers(volunteerApplications.map((application) => mapVolunteerApplicationToAdminVolunteer(application)));
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [volunteerApplications]);

  useEffect(() => {
    const teamsConfigurationRef = doc(db, ...TEAM_CONFIGURATION_DOC_PATH);

    const unsubscribe = onSnapshot(
      teamsConfigurationRef,
      (snapshot) => {
        const nextRoles = snapshot.exists()
          ? normalizeTeamConfigurationPayload(snapshot.data()).roles
          : defaultTeamRoles;
        setTeamRoleConfigs(nextRoles);
      },
      () => {
        setTeamRoleConfigs(defaultTeamRoles);
      },
    );

    return unsubscribe;
  }, []);

  const getVolunteerAssignedRoles = useCallback((volunteer) => {
    return normalizeSubRoles(
      Array.isArray(volunteer.assignedRoles)
        ? volunteer.assignedRoles
        : volunteer.assignedRole
          ? [volunteer.assignedRole]
          : [],
    );
  }, []);

  const getVolunteerTeamRoleAssignments = useCallback(
    (volunteer, assignedRoles = getVolunteerAssignedRoles(volunteer)) => {
      const rawAssignments =
        volunteer?.teamRoleAssignments && typeof volunteer.teamRoleAssignments === "object"
          ? volunteer.teamRoleAssignments
          : {};
      const normalizedAssignments = {};

      assignedRoles.forEach((assignedRole, index) => {
        normalizedAssignments[assignedRole] =
          String(
            rawAssignments[assignedRole] ||
              (index === 0 ? volunteer.teamRole : "") ||
              "Bénévole",
          ) || "Bénévole";
      });

      return normalizedAssignments;
    },
    [getVolunteerAssignedRoles],
  );

  const getVolunteerTeamRoleForAssignedRole = useCallback(
    (volunteer, assignedRole) => getVolunteerTeamRoleAssignments(volunteer)[assignedRole] || "Bénévole",
    [getVolunteerTeamRoleAssignments],
  );

  function buildVolunteerAlertEntry(volunteer, reason, alertType = "withdrawal") {
    const previousRoles = getVolunteerAssignedRoles(volunteer);
    return {
      id: `volunteer-alert-${volunteer.id}-${Date.now()}`,
      volunteerId: volunteer.id,
      volunteerName: `${volunteer.firstName} ${volunteer.lastName}`.trim(),
      volunteerEmail: volunteer.email || "",
      previousRoles,
      previousTeamRoleAssignments: getVolunteerTeamRoleAssignments(volunteer, previousRoles),
      previousWorkflowStatus: volunteer.workflowStatus || "",
      alertType,
      reason: String(reason || "").trim(),
      createdAt: new Date().toISOString(),
    };
  }

  async function appendVolunteerAlertEntry(entry) {
    try {
      await setDoc(
        doc(db, ...VOLUNTEER_ALERT_LOG_DOC_PATH),
        {
          entries: arrayUnion(entry),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch (error) {
      console.error("Impossible d'enregistrer l'alerte bénévole.", error);
    }
  }

  async function persistVolunteerPatchWithAlerts(id, patch, options = {}) {
    const volunteer = volunteers.find((entry) => entry.id === id);
    if (!volunteer) return;

    const previousRoles = getVolunteerAssignedRoles(volunteer);
    const nextAssignedRoles = normalizeSubRoles(
      Array.isArray(patch?.assignedRoles)
        ? patch.assignedRoles
        : patch?.assignedRole
          ? [patch.assignedRole]
          : previousRoles,
    );
    const nextWorkflowStatus = String(patch?.workflowStatus || volunteer.workflowStatus || "").trim();
    const shouldCreateAlert =
      previousRoles.length > 0 &&
      (
        nextWorkflowStatus === "Annulé" ||
        (previousRoles.length > 0 && nextAssignedRoles.length === 0)
      );

    if (shouldCreateAlert) {
      const alertReason =
        options.alertReason ||
        (nextWorkflowStatus === "Annulé"
          ? "Bénévole retiré des affectations."
          : "Dernière affectation retirée.");
      await appendVolunteerAlertEntry(
        buildVolunteerAlertEntry(
          volunteer,
          alertReason,
          nextWorkflowStatus === "Annulé" ? "withdrawal" : "assignment_removed",
        ),
      );
    }

    await persistVolunteerPatch(id, patch);
  }

  function buildNextVolunteerState(volunteer, patch) {
    return {
      ...volunteer,
      ...patch,
    };
  }

  const filteredVolunteers = useMemo(() => {
    return volunteers.filter((volunteer) => {
      const haystack = [
        volunteer.firstName,
        volunteer.lastName,
        volunteer.email,
        ...getVolunteerAssignedRoles(volunteer),
      ]
        .join(" ")
        .toLowerCase();

      const matchesSearch = haystack.includes(search.toLowerCase());
      const matchesStatus =
        statusFilter === "Tous" || volunteer.workflowStatus === statusFilter;
      const assignedRoles = getVolunteerAssignedRoles(volunteer);
      const matchesTeam =
        teamFilter === "Tous" ||
        (teamFilter === "__none__" ? assignedRoles.length === 0 : assignedRoles.includes(teamFilter));
      const matchesLanguage =
        languageFilter === "Tous" || (volunteer.languages || []).includes(languageFilter);
      const matchesPreference =
        preferenceFilter === "Tous" || (volunteer.missionPreferences || []).includes(preferenceFilter);

      return matchesSearch && matchesStatus && matchesTeam && matchesLanguage && matchesPreference;
    });
  }, [
    getVolunteerAssignedRoles,
    languageFilter,
    preferenceFilter,
    search,
    statusFilter,
    teamFilter,
    volunteers,
  ]);

  const languageOptions = useMemo(
    () =>
      [...new Set(volunteers.flatMap((volunteer) => volunteer.languages || []))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "fr")),
    [volunteers],
  );

  const preferenceOptions = useMemo(
    () =>
      [...new Set(volunteers.flatMap((volunteer) => volunteer.missionPreferences || []))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "fr")),
    [volunteers],
  );

  const hasSheetFilters =
    search !== "" ||
    statusFilter !== (initialStatusFilter || "Tous") ||
    teamFilter !== "Tous" ||
    languageFilter !== "Tous" ||
    preferenceFilter !== "Tous";

  function resetSheetFilters() {
    setSearch("");
    setStatusFilter(initialStatusFilter || "Tous");
    setTeamFilter("Tous");
    setLanguageFilter("Tous");
    setPreferenceFilter("Tous");
  }

  const compactRoleOptions = useMemo(() => {
    return [...new Set(volunteers.flatMap((volunteer) => getVolunteerAssignedRoles(volunteer)))].sort((a, b) =>
      a.localeCompare(b),
    );
  }, [getVolunteerAssignedRoles, volunteers]);

  const compactTeamRoleOptions = useMemo(() => {
    return [
      ...new Set(
        volunteers.flatMap((volunteer) =>
          getVolunteerAssignedRoles(volunteer).map((assignedRole) =>
            getVolunteerTeamRoleForAssignedRole(volunteer, assignedRole),
          ),
        ),
      ),
    ].sort((a, b) => a.localeCompare(b));
  }, [getVolunteerAssignedRoles, getVolunteerTeamRoleForAssignedRole, volunteers]);

  const compactAssignmentGroups = useMemo(() => {
    const sortedVolunteers = [...filteredVolunteers].sort((leftVolunteer, rightVolunteer) => {
      const lastNameComparison = String(leftVolunteer.lastName || "").localeCompare(
        String(rightVolunteer.lastName || ""),
        "fr",
        { sensitivity: "base" },
      );

      if (lastNameComparison !== 0) return lastNameComparison;

      const firstNameComparison = String(leftVolunteer.firstName || "").localeCompare(
        String(rightVolunteer.firstName || ""),
        "fr",
        { sensitivity: "base" },
      );

      if (firstNameComparison !== 0) return firstNameComparison;

      return String(leftVolunteer.id || "").localeCompare(String(rightVolunteer.id || ""));
    });

    return teamRoleConfigs
      .map((roleConfig) => {
        const members = sortedVolunteers.filter((volunteer) => {
          const assignedRoles = getVolunteerAssignedRoles(volunteer);
          if (!assignedRoles.includes(roleConfig.roleName)) return false;

          const teamRole = getVolunteerTeamRoleForAssignedRole(volunteer, roleConfig.roleName);
          const matchesTeamRole = teamRoleFilter === "Tous" || teamRole === teamRoleFilter;
          const matchesMail =
            mailFilter === "Tous" ||
            (mailFilter === "Informés" ? volunteer.teamEmailSent : !volunteer.teamEmailSent);

          return matchesTeamRole && matchesMail;
        });

        return {
          roleName: roleConfig.roleName,
          neededCount: Number(roleConfig.neededCount || 0),
          assignedCount: members.length,
          missingCount: Math.max(Number(roleConfig.neededCount || 0) - members.length, 0),
          members,
        };
      })
      .filter((group) => {
        const matchesAssignedRole =
          assignedRoleFilter === "Tous" || group.roleName === assignedRoleFilter;

        return matchesAssignedRole && (group.members.length > 0 || group.neededCount > 0);
      });
  }, [
    assignedRoleFilter,
    filteredVolunteers,
    getVolunteerAssignedRoles,
    getVolunteerTeamRoleForAssignedRole,
    mailFilter,
    teamRoleConfigs,
    teamRoleFilter,
  ]);

  const meetingVolunteers = useMemo(() => {
    function compareByName(leftVolunteer, rightVolunteer) {
      const lastNameComparison = String(leftVolunteer.lastName || "").localeCompare(
        String(rightVolunteer.lastName || ""),
        "fr",
        { sensitivity: "base" },
      );
      if (lastNameComparison !== 0) return lastNameComparison;

      const firstNameComparison = String(leftVolunteer.firstName || "").localeCompare(
        String(rightVolunteer.firstName || ""),
        "fr",
        { sensitivity: "base" },
      );
      if (firstNameComparison !== 0) return firstNameComparison;

      return String(leftVolunteer.id || "").localeCompare(String(rightVolunteer.id || ""));
    }

    if (volunteerSortMode === "team") {
      return [...filteredVolunteers].sort((leftVolunteer, rightVolunteer) => {
        const leftRole = getVolunteerAssignedRoles(leftVolunteer)[0] || "";
        const rightRole = getVolunteerAssignedRoles(rightVolunteer)[0] || "";
        const roleComparison = leftRole.localeCompare(rightRole, "fr", { sensitivity: "base" });
        if (roleComparison !== 0) return roleComparison;
        return compareByName(leftVolunteer, rightVolunteer);
      });
    }

    return [...filteredVolunteers].sort(compareByName);
  }, [filteredVolunteers, getVolunteerAssignedRoles, volunteerSortMode]);

  const supportVolunteers = filteredVolunteers.filter(
    (volunteer) =>
      volunteer.supportAvailability &&
      volunteer.supportAvailability !== "Pas d'aide complémentaire indiquée",
  );
  const filteredVolunteerAlertEntries = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return volunteerAlertEntries.filter((entry) => {
      if (!normalizedSearch) return true;
      const haystack = [
        entry.volunteerName,
        entry.volunteerEmail,
        ...(entry.previousRoles || []),
        ...Object.values(entry.previousTeamRoleAssignments || {}),
        entry.reason,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedSearch);
    });
  }, [search, volunteerAlertEntries]);

  const effectiveSelectedVolunteerId =
    selectedVolunteerId && volunteers.some((volunteer) => volunteer.id === selectedVolunteerId)
      ? selectedVolunteerId
      : null;
  const selectedVolunteer =
    volunteers.find((volunteer) => volunteer.id === effectiveSelectedVolunteerId) ?? null;
  const visibleMeetingVolunteers = getVisibleListItems("meeting-volunteers", meetingVolunteers);
  const visibleCompactAssignmentGroups = getVisibleListItems("compact-assignment-groups", compactAssignmentGroups);
  const visibleVolunteerAlertEntries = getVisibleListItems("volunteer-alerts", filteredVolunteerAlertEntries);
  const visibleSupportVolunteers = getVisibleListItems("support-volunteers", supportVolunteers);

  async function persistVolunteerPatch(id, patch) {
    const volunteer = volunteers.find((entry) => entry.id === id);
    const nextVolunteer = volunteer ? buildNextVolunteerState(volunteer, patch) : null;

    setVolunteers((current) =>
      current.map((volunteer) => (volunteer.id === id ? { ...volunteer, ...patch } : volunteer)),
    );

    try {
      await updateDoc(doc(db, "volunteerApplications", id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      return nextVolunteer;
    } catch (error) {
      console.error("Impossible de mettre à jour la candidature bénévole.", error);
      throw error;
    }
  }

  // Prénom / nom corrigés partout : candidature, équipe et compte MyCLIM.
  async function renameVolunteer(volunteer, patch) {
    const next = await persistVolunteerPatch(volunteer.id, patch);
    if (getVolunteerAssignedRoles(volunteer).length) await syncVolunteerAssignmentsToTeamConfiguration(next);
    if (!volunteer.uid) return;
    const userRef = doc(db, "users", volunteer.uid);
    const userSnapshot = await getDoc(userRef);
    if (!userSnapshot.exists()) return;
    const { firstName, lastName } = next;
    await updateDoc(userRef, {
      firstName,
      lastName,
      searchTokens: buildUserSearchTokens({ firstName, lastName, email: userSnapshot.data().email }),
      updatedAt: serverTimestamp(),
    });
  }

  const namesToFix = volunteers.filter((volunteer) => capitalizeFirstName(volunteer.firstName) !== volunteer.firstName);

  async function fixFirstNames() {
    const list = namesToFix.map((volunteer) => ({ volunteer, firstName: capitalizeFirstName(volunteer.firstName) }));
    const preview = list.map(({ volunteer, firstName }) => `${volunteer.firstName} → ${firstName} ${volunteer.lastName}`).join("\n");
    if (!list.length || !window.confirm(`${t("fixFirstNamesConfirm")}\n\n${preview}`)) return;
    clearVolunteerActionStatus();
    setFixingNames(true);
    try {
      // L'un après l'autre : chaque correction réécrit la liste des équipes.
      for (const { volunteer, firstName } of list) await renameVolunteer(volunteer, { firstName });
      setVolunteerActionStatus({ tone: "success", message: t("fixFirstNamesDone").replace("{count}", list.length) });
    } catch (error) {
      setVolunteerErrorStatus(t("volunteerContactSaveError"), getActionErrorDetail(error));
    } finally {
      setFixingNames(false);
    }
  }

  async function saveContactDraft(event) {
    event.preventDefault();
    if (!contactDraft) return;
    const email = contactDraft.email.trim();
    const phone = contactDraft.phone.trim();
    setContactSaving(true);
    try {
      const volunteer = volunteers.find((entry) => entry.id === contactDraft.id);
      const firstName = capitalizeFirstName(contactDraft.firstName);
      const lastName = contactDraft.lastName.trim();
      const renamed = volunteer && (firstName !== volunteer.firstName || lastName !== volunteer.lastName);
      const patch = { email, phone, ...(renamed ? { firstName, lastName } : {}) };
      if (renamed) await renameVolunteer(volunteer, patch);
      else await persistVolunteerPatch(contactDraft.id, patch);
      setContactDraft(null);
      setVolunteerActionStatus({ tone: "success", message: t("volunteerContactSaved") });
    } catch (error) {
      setVolunteerErrorStatus(t("volunteerContactSaveError"), getActionErrorDetail(error));
    } finally {
      setContactSaving(false);
    }
  }

  async function syncVolunteerInternalAssignmentState(nextVolunteer, options = {}) {
    if (!nextVolunteer) return;

    try {
      await Promise.all([
        syncVolunteerAssignmentsToTeamConfiguration(nextVolunteer),
        syncVolunteerAssignmentToUserProfile(nextVolunteer),
      ]);
    } catch (error) {
      console.error("Impossible de synchroniser l'affectation interne du bénévole.", error);
      setVolunteerErrorStatus(
        options.message ||
          "L'affectation a bien ete enregistree, mais la synchronisation interne complementaire a echoue.",
        getActionErrorDetail(error),
      );
    }
  }

  async function persistVolunteerPatchAndSync(id, patch, options = {}) {
    try {
      const nextVolunteer = await persistVolunteerPatch(id, patch);
      await syncVolunteerInternalAssignmentState(nextVolunteer, options);
      return nextVolunteer;
    } catch (error) {
      setVolunteerErrorStatus(
        options.persistenceErrorMessage || "La mise a jour du benevole a echoue.",
        getActionErrorDetail(error),
      );
      return null;
    }
  }

  async function persistVolunteerPatchWithAlertsAndSync(id, patch, options = {}) {
    try {
      await persistVolunteerPatchWithAlerts(id, patch, options);
      const volunteer = volunteers.find((entry) => entry.id === id);
      const nextVolunteer = volunteer ? buildNextVolunteerState(volunteer, patch) : null;
      await syncVolunteerInternalAssignmentState(nextVolunteer, options);
      return nextVolunteer;
    } catch (error) {
      setVolunteerErrorStatus(
        options.persistenceErrorMessage || "La mise a jour du benevole a echoue.",
        getActionErrorDetail(error),
      );
      return null;
    }
  }

  // Affectation directe depuis le tableau : mêmes règles que Équipes &
  // affectations › Affectations (statut « Affecté », e-mail à renvoyer,
  // alerte quand la dernière équipe est retirée, synchro équipes + profil).
  const teamBoard = useMemo(() => buildTeamBoard(teamRoleConfigs, volunteers), [teamRoleConfigs, volunteers]);

  function fillVolunteerNote(key, volunteer, teamName) {
    return t(key)
      .replace("{name}", `${volunteer.firstName} ${volunteer.lastName}`.trim())
      .replace("{team}", teamName);
  }

  async function addVolunteerToTeam(volunteer, teamName) {
    const patch = teamName ? buildAddTeamPatch(volunteer, teamName) : null;
    if (!patch) return;
    clearVolunteerActionStatus();
    const next = await persistVolunteerPatchAndSync(volunteer.id, patch, {
      persistenceErrorMessage: t("sheetAssignError"),
    });
    if (next) {
      setVolunteerActionStatus({ tone: "success", message: fillVolunteerNote("sheetAssignedNote", volunteer, teamName) });
    }
  }

  async function removeVolunteerFromTeam(volunteer, teamName) {
    const patch = buildRemoveTeamPatch(volunteer, teamName);
    if (!patch) return;
    // Le retrait n'envoie aucun e-mail : on demande confirmation, avec un
    // avertissement si la personne a déjà été informée de cette équipe.
    const informed = wasInformedOfTeam(volunteer, teamName);
    if (!window.confirm(fillVolunteerNote(informed ? "sheetRemoveInformedConfirm" : "sheetRemoveConfirm", volunteer, teamName))) return;
    clearVolunteerActionStatus();
    const lastTeam = patch.assignedRoles.length === 0;
    if (informed && !lastTeam) {
      // La dernière équipe retirée est déjà journalisée par persistVolunteerPatchWithAlerts.
      await appendVolunteerAlertEntry(
        buildVolunteerAlertEntry(volunteer, `Retrait de l'équipe ${teamName} (déjà informé(e) par e-mail).`, "assignment_removed"),
      );
    }
    const next = await persistVolunteerPatchWithAlertsAndSync(volunteer.id, patch, {
      alertReason: lastTeam ? `Retrait de l'équipe ${teamName}${informed ? " (déjà informé(e) par e-mail)" : ""}.` : "",
      persistenceErrorMessage: t("sheetAssignError"),
    });
    if (next) {
      setVolunteerActionStatus(
        informed
          ? { tone: "warning", message: fillVolunteerNote("sheetRemovedInformedNote", volunteer, teamName) }
          : { tone: "success", message: fillVolunteerNote("sheetRemovedNote", volunteer, teamName) },
      );
    }
  }

  function getStatusLabel(status) {
    switch (status) {
      case "Candidature reçue":
        return t("statusReceived");
      case "Affecté":
        return t("statusAssigned");
      case "Informé":
        return t("statusInformed");
      case "Annulé":
        return t("statusCancelled");
      default:
        return status;
    }
  }

  function formatVolunteerTimestamp(value) {
    if (!value) return null;
    const date = typeof value?.toDate === "function" ? value.toDate() : new Date(value);
    return Number.isNaN(date.getTime())
      ? null
      : date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  }

  function formatVolunteerRequestAge(value) {
    if (!value) return null;
    const date = typeof value?.toDate === "function" ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const startOfDay = (input) => new Date(input.getFullYear(), input.getMonth(), input.getDate()).getTime();
    const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);
    return days <= 0 ? t("requestedTodayLabel") : t("requestedDaysAgoLabel").replace("{count}", days);
  }

  function getVolunteerStatusHistoryTitle(volunteer) {
    const lines = [t("statusBadgeTooltip")];
    if (volunteer.firstAssignedRole) {
      lines.push(t("initialAssignmentLabel").replace("{role}", volunteer.firstAssignedRole));
    }
    const lastMailSentAt = formatVolunteerTimestamp(volunteer.lastMailSentAt);
    if (lastMailSentAt) {
      lines.push(
        t("lastMailSentLabel").replace("{date}", lastMailSentAt).replace("{role}", volunteer.lastMailSentRole || "-"),
      );
    }
    return lines.join("\n");
  }

  async function updateVolunteerStatus(id, nextStatus) {
    clearVolunteerActionStatus();
    const volunteer = volunteers.find((entry) => entry.id === id);
    if (!volunteer) return;

    if (nextStatus === "Annulé" || nextStatus === "Candidature reçue") {
      const leftTeams = getVolunteerAssignedRoles(volunteer);
      const next = await persistVolunteerPatchWithAlertsAndSync(id, {
        workflowStatus: nextStatus,
        // Le désistement traite (ou annule) la demande envoyée par le bénévole.
        withdrawalRequestedAt: null,
        withdrawalReason: "",
        assignedRole: "",
        assignedRoles: [],
        teamRole: "Bénévole",
        teamRoleAssignments: {},
        teamEmailSent: false,
        assignmentStatus: "En attente",
      }, {
        alertReason:
          nextStatus === "Annulé"
            ? "Bénévole marqué comme désisté / annulé."
            : "Bénévole repassé sans affectation active.",
        message:
          "Le statut a bien ete mis a jour, mais la synchronisation interne complete a echoue.",
        persistenceErrorMessage: "Impossible de mettre a jour le statut du benevole.",
      });
      if (next && nextStatus === "Annulé" && leftTeams.length) {
        setVolunteerActionStatus({
          tone: "warning",
          message: fillVolunteerNote("withdrawnReplacementNote", volunteer, leftTeams.join(", ")),
        });
      }
      return;
    }

    if (nextStatus === "Affecté") {
      await persistVolunteerPatchAndSync(id, { workflowStatus: nextStatus, teamEmailSent: false }, {
        message:
          "Le statut a bien ete mis a jour, mais la synchronisation interne complete a echoue.",
        persistenceErrorMessage: "Impossible de mettre a jour le statut du benevole.",
      });
      return;
    }

    await persistVolunteerPatchAndSync(id, { workflowStatus: nextStatus }, {
      message:
        "Le statut a bien ete mis a jour, mais la synchronisation interne complete a echoue.",
      persistenceErrorMessage: "Impossible de mettre a jour le statut du benevole.",
    });
  }

  // Équipe des navettes athlètes (nom libre, reconnue par team-linked-roles).
  const shuttleEntry = teamBoard.find((entry) => isAthleteShuttleTeam(entry.team.roleName)) || null;
  const shuttleTeamName = shuttleEntry?.team.roleName || "";
  // Équipe affichée en tête d'Autour du meeting : chefs (organisation +
  // bénévoles chefs) et membres, retirables ici (elle n'est plus dans
  // Équipes bénévoles).
  const { teams: organisationTeams } = useOrganisationTeams(activeVolunteerView === "support");
  const shuttleTeam = useMemo(() => {
    if (!shuttleEntry) return null;
    const organisationLeads = (listOrganisationVolunteerLeads(organisationTeams)[shuttleEntry.team.id] || []).map((lead) => `${lead.firstName} ${lead.lastName}`.trim());
    const volunteerLeads = shuttleEntry.members.filter((member) => member.memberRole === "Chef d'équipe").map((member) => member.volunteer);
    return {
      name: shuttleEntry.team.roleName,
      leads: [...organisationLeads, ...volunteerLeads.map((volunteer) => `${volunteer.firstName} ${volunteer.lastName}`.trim())],
      members: shuttleEntry.members.filter((member) => member.memberRole !== "Chef d'équipe").map((member) => member.volunteer),
    };
  }, [shuttleEntry, organisationTeams]);

  // Tâche « Athlete shuttle » sur un créneau : la personne rejoint aussi
  // l'équipe Athlete shuttle (rôles navettes, Mon équipe…). Retirer la tâche
  // ne la retire pas de l'équipe : cela se fait dans Équipes bénévoles.
  async function updateSupportTask(id, slot, task) {
    const volunteer = volunteers.find((entry) => entry.id === id);
    if (!volunteer) return;
    const supportTasks = { ...(volunteer.supportTasks ?? {}), [slot]: task };
    const teamPatch = task === ATHLETE_SHUTTLE_TEAM_NAME && shuttleTeamName ? buildAddTeamPatch(volunteer, shuttleTeamName) : null;
    if (!teamPatch) {
      persistVolunteerPatch(id, { supportTasks });
      return;
    }
    clearVolunteerActionStatus();
    const next = await persistVolunteerPatchAndSync(id, { supportTasks, ...teamPatch }, { persistenceErrorMessage: t("sheetAssignError") });
    if (next) {
      setVolunteerActionStatus({ tone: "success", message: fillVolunteerNote("sheetAssignedNote", volunteer, shuttleTeamName) });
    }
  }

  return (
    <div className="page">
      {/* Autour du meeting : ni en-tête ni légende des statuts (compact, 08/12/2026). */}
      {activeVolunteerView === "support" ? null : (
        <section className="page-header">
          <div>
            <p className="eyebrow">Admin</p>
            <h1>{t("adminVolPageTitle")}</h1>
            <p>{t("adminVolPageSubtitle")}</p>
          </div>
        </section>
      )}
      {volunteerApplicationsError ? <p className="status-note status-note--error">{volunteerApplicationsError}</p> : null}
      {volunteerAlertLogError ? <p className="status-note status-note--error">{volunteerAlertLogError}</p> : null}
      {volunteerApplicationsLoading ? <p className="status-note">Chargement des candidatures bénévoles...</p> : null}
      {volunteerAlertLogLoading ? <p className="status-note">Chargement des alertes bénévoles...</p> : null}
      {volunteerActionStatus ? (
        <div className={`status-note status-note--${["error", "warning"].includes(volunteerActionStatus.tone) ? volunteerActionStatus.tone : "success"}`}>
          <strong>{volunteerActionStatus.message}</strong>
          {volunteerActionStatus.detail ? <div className="status-note__detail">{volunteerActionStatus.detail}</div> : null}
        </div>
      ) : null}

      {/* Légende compacte : le détail de chaque statut est en infobulle. */}
      <div className="status-legend-compact" hidden={activeVolunteerView === "support"}>
        <span className={getWorkflowStatusClass("Candidature reçue")} title={t("statusReceivedDesc")}>{t("statusReceived")}</span>
        <span className={getWorkflowStatusClass("Affecté")} title={t("statusAssignedDesc")}>{t("statusAssigned")}</span>
        <span className={getWorkflowStatusClass("Informé")} title={t("statusInformedDesc")}>{t("statusInformed")}</span>
        <span className={getWorkflowStatusClass("Annulé")} title={t("statusCancelledDesc")}>{t("statusCancelledLabel")}</span>
      </div>

      <Panel
        title={
          activeVolunteerView === "meeting"
            ? t("tabMeetingVolunteers")
            : activeVolunteerView === "assigned-posts"
              ? t("panelTitleAllAssignedPosts")
              : activeVolunteerView === "alerts"
                ? t("panelTitleAlerts")
              : t("tabMeetingSupport")
        }
        subtitle={
          activeVolunteerView === "meeting"
            ? t("meetingViewSubtitle")
            : activeVolunteerView === "assigned-posts"
              ? t("panelSubtitleAssignedPosts")
              : activeVolunteerView === "alerts"
                ? t("panelSubtitleAlerts")
              : t("panelSubtitleSupport")
        }
      >
        <div className="admin-subtabs" style={view ? { display: "none" } : undefined}>
          <button
            className={`admin-subtab ${activeVolunteerView === "meeting" ? "admin-subtab--active" : ""}`}
            type="button"
            onClick={() => setActiveVolunteerView("meeting")}
          >
            {t("tabMeetingVolunteers")} ({filteredVolunteers.length})
          </button>
          <button
            className={`admin-subtab ${activeVolunteerView === "assigned-posts" ? "admin-subtab--active" : ""}`}
            type="button"
            onClick={() => setActiveVolunteerView("assigned-posts")}
          >
            {t("tabAssignedPosts")} (
            {compactAssignmentGroups.reduce((total, group) => total + group.members.length, 0)})
          </button>
          <button
            className={`admin-subtab ${activeVolunteerView === "support" ? "admin-subtab--active" : ""}`}
            type="button"
            onClick={() => setActiveVolunteerView("support")}
          >
            {t("tabMeetingSupport")} ({supportVolunteers.length})
          </button>
          <button
            className={`admin-subtab ${activeVolunteerView === "alerts" ? "admin-subtab--active" : ""}`}
            type="button"
            onClick={() => setActiveVolunteerView("alerts")}
          >
            {t("tabAlerts")} ({filteredVolunteerAlertEntries.length})
          </button>
        </div>

        <div className="admin-toolbar admin-toolbar--compact">
          <label className="field">
            <span>{t("searchLabel")}</span>
            <input
              placeholder={t("searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="field">
            <span>{t("statusFilterLabel")}</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="Tous">{t("allLabel")}</option>
              {volunteerWorkflowStatusOptions.map((option) => (
                <option key={option} value={option}>{getStatusLabel(option)}</option>
              ))}
            </select>
          </label>
          {activeVolunteerView === "meeting" ? (
            <>
              <label className="field">
                <span>{t("teamFilterLabel")}</span>
                <select value={teamFilter} onChange={(event) => setTeamFilter(event.target.value)}>
                  <option value="Tous">{t("allLabel")}</option>
                  <option value="__none__">{t("noTeamOption")}</option>
                  {compactRoleOptions.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("languageFilterLabel")}</span>
                <select value={languageFilter} onChange={(event) => setLanguageFilter(event.target.value)}>
                  <option value="Tous">{t("allLabel")}</option>
                  {languageOptions.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("preferenceFilterLabel")}</span>
                <select value={preferenceFilter} onChange={(event) => setPreferenceFilter(event.target.value)}>
                  <option value="Tous">{t("allLabel")}</option>
                  {preferenceOptions.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("sortModeLabel")}</span>
                <select value={volunteerSortMode} onChange={(event) => setVolunteerSortMode(event.target.value)}>
                  <option value="alphabetical">{t("sortAlphabetical")}</option>
                  <option value="team">{t("sortByTeam")}</option>
                </select>
              </label>
              <span className="sheet-toolbar-count">
                {t("sheetVolunteerCount")
                  .replace("{count}", filteredVolunteers.length)
                  .replace("{total}", volunteers.length)}
                {hasSheetFilters ? (
                  <button className="sheet-link" type="button" onClick={resetSheetFilters}>
                    {t("resetFilters")}
                  </button>
                ) : null}
              </span>
              {namesToFix.length ? (
                <button className="button button--secondary button--small" type="button" disabled={fixingNames} onClick={fixFirstNames}>
                  {t("fixFirstNamesButton").replace("{count}", namesToFix.length)}
                </button>
              ) : null}
              <NavLink className="sheet-toolbar-link" to="/app/equipes">
                {t("editInAssignments")}
              </NavLink>
            </>
          ) : null}
          {activeVolunteerView === "assigned-posts" ? (
            <>
              <label className="field">
                <span>Poste attribué</span>
                <select value={assignedRoleFilter} onChange={(event) => setAssignedRoleFilter(event.target.value)}>
                  <option>Tous</option>
                  {compactRoleOptions.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Rôle dans l'équipe</span>
                <select value={teamRoleFilter} onChange={(event) => setTeamRoleFilter(event.target.value)}>
                  <option>Tous</option>
                  {compactTeamRoleOptions.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Mail équipe</span>
                <select value={mailFilter} onChange={(event) => setMailFilter(event.target.value)}>
                  <option>Tous</option>
                  <option>À informer</option>
                  <option>Informés</option>
                </select>
              </label>
            </>
          ) : null}
        </div>

        {selectedVolunteer ? (
          <div className="volunteer-detail-card">
            <div className="volunteer-detail-card__head">
              <h3>
                {selectedVolunteer.firstName} {selectedVolunteer.lastName} ({selectedVolunteer.age} {t("ageUnit")})
              </h3>
              <span className={getWorkflowStatusClass(selectedVolunteer.workflowStatus)}>
                {getStatusLabel(selectedVolunteer.workflowStatus)}
              </span>
              <button
                className="button button--secondary button--small"
                type="button"
                onClick={() => setSelectedVolunteerId(null)}
              >
                {t("volunteerDetailClose")}
              </button>
            </div>

            <div className="volunteer-detail-grid">
              <div>
                <strong>{t("volunteerDetailContact")}</strong>
                {contactDraft && contactDraft.id === selectedVolunteer.id ? (
                  <form className="volunteer-contact-edit" onSubmit={saveContactDraft}>
                    <input
                      required
                      value={contactDraft.firstName}
                      onChange={(event) => setContactDraft((current) => ({ ...current, firstName: event.target.value }))}
                      aria-label={t("fieldFirstName")}
                      placeholder={t("fieldFirstName")}
                      autoFocus
                    />
                    <input
                      required
                      value={contactDraft.lastName}
                      onChange={(event) => setContactDraft((current) => ({ ...current, lastName: event.target.value }))}
                      aria-label={t("fieldLastName")}
                      placeholder={t("fieldLastName")}
                    />
                    <input
                      type="email"
                      required
                      value={contactDraft.email}
                      onChange={(event) => setContactDraft((current) => ({ ...current, email: event.target.value }))}
                      aria-label={t("colEmail")}
                    />
                    <input
                      type="tel"
                      value={contactDraft.phone}
                      onChange={(event) => setContactDraft((current) => ({ ...current, phone: event.target.value }))}
                      aria-label={t("colPhone")}
                    />
                    {getSuspiciousEmailHint(contactDraft.email) ? (
                      <small className="volunteer-contact-edit__hint">
                        {t("volunteerContactSuspicious").replace("{suggestion}", getSuspiciousEmailHint(contactDraft.email))}
                      </small>
                    ) : null}
                    <div className="volunteer-contact-edit__actions">
                      <button className="button button--small" type="submit" disabled={contactSaving}>
                        {t("volunteerContactSave")}
                      </button>
                      <button
                        className="button button--secondary button--small"
                        type="button"
                        onClick={() => setContactDraft(null)}
                        disabled={contactSaving}
                      >
                        {t("volunteerContactCancel")}
                      </button>
                    </div>
                  </form>
                ) : (
                  <p>
                    {selectedVolunteer.email} · {selectedVolunteer.phone}{" "}
                    <button
                      className="volunteer-contact-edit__link"
                      type="button"
                      onClick={() =>
                        setContactDraft({
                          id: selectedVolunteer.id,
                          firstName: selectedVolunteer.firstName || "",
                          lastName: selectedVolunteer.lastName || "",
                          email: selectedVolunteer.email || "",
                          phone: selectedVolunteer.phone || "",
                        })
                      }
                    >
                      {t("volunteerContactEdit")}
                    </button>
                  </p>
                )}
              </div>
              <div>
                <strong>{t("volunteerDetailLanguages")}</strong>
                <p>{selectedVolunteer.languages.join(", ")}</p>
              </div>
              <div>
                <strong>{t("volunteerDetailMeetingRole")}</strong>
                <p>
                  {getVolunteerAssignedRoles(selectedVolunteer)
                    .map(
                      (assignedRole) =>
                        `${assignedRole} (${getVolunteerTeamRoleForAssignedRole(selectedVolunteer, assignedRole)})`,
                    )
                    .join(", ") || t("volunteerNotAssigned")}
                </p>
              </div>
              <div>
                <strong>{t("volunteerDetailSunday")}</strong>
                <p>{selectedVolunteer.sundayAvailability}</p>
              </div>
              <div>
                <strong>{t("volunteerDetailSupport")}</strong>
                <p>{selectedVolunteer.supportAvailability}</p>
              </div>
            </div>
          </div>
        ) : null}

        {activeVolunteerView === "meeting" ? (
          <div className="section-stack">
            <div className="table-wrap table-wrap--sheet">
              <table className="data-table data-table--sheet">
                <thead>
                  <tr>
                    <th>{t("colVolunteer")}</th>
                    <th>{t("colTeams")}</th>
                    <th>{t("colRequestDate")}</th>
                    <th>{t("colEmail")}</th>
                    <th>{t("colPhone")}</th>
                    <th>{t("colLanguages")}</th>
                    <th>{t("colStatus")}</th>
                    <th>{t("colPreferences")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visibleMeetingVolunteers.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="table-empty-state">
                        {t("emptyMeetingVolunteers")}
                      </td>
                    </tr>
                  ) : null}
                  {visibleMeetingVolunteers.map((volunteer, index) => {
                    const primaryRole = getVolunteerAssignedRoles(volunteer)[0] || "";
                    const previousVolunteer = visibleMeetingVolunteers[index - 1];
                    const previousRole = previousVolunteer ? getVolunteerAssignedRoles(previousVolunteer)[0] || "" : null;
                    const showGroupDivider = volunteerSortMode === "team" && primaryRole !== previousRole;
                    return (
                    <Fragment key={volunteer.id}>
                      {showGroupDivider ? (
                        <tr className="table-group-row">
                          <td colSpan={9}>
                            <strong>{primaryRole || t("unassignedGroupLabel")}</strong>
                          </td>
                        </tr>
                      ) : null}
                      <tr>
                        <td className="sheet-name">
                          <button className="sheet-link" type="button" onClick={() => setSelectedVolunteerId(volunteer.id)}>
                            {volunteer.lastName} {volunteer.firstName}
                          </button>
                          {Number.isFinite(volunteer.age) ? <span className="sheet-muted"> {volunteer.age} {t("ageUnit")}</span> : null}
                        </td>
                        <td className="sheet-teams">
                          <SheetTeamCell
                            volunteer={volunteer}
                            assignedRoles={getVolunteerAssignedRoles(volunteer)}
                            getMemberRole={(assignedRole) => getVolunteerTeamRoleForAssignedRole(volunteer, assignedRole)}
                            teamBoard={teamBoard}
                            onAdd={(teamName) => addVolunteerToTeam(volunteer, teamName)}
                            onRemove={(teamName) => removeVolunteerFromTeam(volunteer, teamName)}
                            t={t}
                          />
                        </td>
                        <td className="sheet-nowrap" title={formatVolunteerTimestamp(volunteer.submittedAt) || undefined}>
                          {formatVolunteerRequestAge(volunteer.submittedAt) || <span className="sheet-muted">—</span>}
                        </td>
                        <td className="sheet-ellipsis" title={volunteer.email}>{volunteer.email}</td>
                        <td className="sheet-nowrap">{volunteer.phone}</td>
                        <td className="sheet-nowrap" title={volunteer.languages.join(", ")}>
                          {volunteer.languages.map(getLanguageCode).join(" ")}
                        </td>
                        <td className="sheet-nowrap">
                          <span
                            className={`sheet-status ${getWorkflowStatusClass(volunteer.workflowStatus)}`}
                            title={getVolunteerStatusHistoryTitle(volunteer)}
                          >
                            {getStatusLabel(volunteer.workflowStatus)}
                          </span>
                          {volunteer.withdrawalRequestedAt && volunteer.workflowStatus !== "Annulé" ? (
                            <span
                              className="sheet-status sheet-status--withdraw"
                              title={[t("withdrawalRequestedHint"), volunteer.withdrawalReason].filter(Boolean).join(" — ")}
                            >
                              {t("withdrawalRequestedLabel")}
                            </span>
                          ) : null}
                        </td>
                        <td className="sheet-ellipsis sheet-muted" title={volunteer.missionPreferences.join(", ")}>
                          {volunteer.missionPreferences.join(", ")}
                        </td>
                        <td className="sheet-nowrap sheet-actions">
                          {volunteer.workflowStatus === "Annulé" ? (
                            <button type="button" onClick={() => updateVolunteerStatus(volunteer.id, "Candidature reçue")}>
                              {t("reactivateShort")}
                            </button>
                          ) : (
                            <>
                              <button
                                className="sheet-actions__danger"
                                type="button"
                                onClick={() => updateVolunteerStatus(volunteer.id, "Annulé")}
                              >
                                {t("cancelShort")}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {canShowMoreListItems("meeting-volunteers", meetingVolunteers) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("meeting-volunteers")}
                >
                  {t("showMoreButton")}
                </button>
              </div>
            ) : null}
          </div>
        ) : activeVolunteerView === "assigned-posts" ? (
          <div className="section-stack">
            <div className="section-intro">
              <h3>Vue compacte des affectations</h3>
              <p>
                Chaque bloc correspond à un rôle avec le besoin, le nombre déjà attribué et le
                manque restant, puis les bénévoles affectés triés par nom de famille.
              </p>
            </div>

            <div className="table-wrap table-wrap--compact">
              <table className="data-table data-table--admin data-table--compact">
                <thead>
                  <tr>
                    <th>Rôle / Bénévole</th>
                    <th>Besoin</th>
                    <th>Attribués</th>
                    <th>Manque</th>
                    <th>Poste</th>
                    <th>Rôle équipe</th>
                    <th>Statut</th>
                    <th>Mail</th>
                    <th>Dimanche</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCompactAssignmentGroups.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="table-empty-state">
                        Aucun poste à afficher pour le moment.
                      </td>
                    </tr>
                  ) : null}
                  {visibleCompactAssignmentGroups.map((group) => (
                    <Fragment key={group.roleName}>
                      <tr className="compact-group-row">
                        <td>
                          <strong>{group.roleName}</strong>
                        </td>
                        <td>{group.neededCount}</td>
                        <td>{group.assignedCount}</td>
                        <td>{group.missingCount}</td>
                        <td colSpan={5}>
                          {group.missingCount > 0
                            ? `${group.missingCount} personne(s) encore à trouver`
                            : "Équipe complète"}
                        </td>
                      </tr>
                      {group.members.map((volunteer) => (
                        <tr key={`${group.roleName}-${volunteer.id}`}>
                          <td>
                            <div className="compact-volunteer-cell">
                              <button
                                className="name-link-button"
                                type="button"
                                onClick={() => setSelectedVolunteerId(volunteer.id)}
                              >
                                {volunteer.lastName} {volunteer.firstName}
                              </button>
                              <span>{volunteer.age} {t("ageUnit")}</span>
                            </div>
                          </td>
                          <td />
                          <td />
                          <td />
                          <td>{group.roleName}</td>
                          <td>{getVolunteerTeamRoleForAssignedRole(volunteer, group.roleName)}</td>
                          <td>{volunteer.workflowStatus}</td>
                          <td>{volunteer.teamEmailSent ? "Informé" : "À informer"}</td>
                          <td>{volunteer.sundayAvailability}</td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {canShowMoreListItems("compact-assignment-groups", compactAssignmentGroups) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("compact-assignment-groups")}
                >
                  {t("showMoreButton")}
                </button>
              </div>
            ) : null}
          </div>
        ) : activeVolunteerView === "alerts" ? (
          <div className="section-stack">
            <div className="section-intro">
              <h3>Historique des retraits et désistements</h3>
              <p>
                Chaque entrée conserve l'affectation initiale au moment du retrait pour permettre aux
                gestionnaires de suivre les postes à remplacer et les badges potentiellement déjà imprimés.
              </p>
            </div>

            <div className="table-wrap">
              <table className="data-table data-table--admin">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Bénévole</th>
                    <th>Postes initiaux</th>
                    <th>Rôles équipe</th>
                    <th>Statut avant retrait</th>
                    <th>Type d'alerte</th>
                    <th>Motif</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleVolunteerAlertEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.createdAt ? new Date(entry.createdAt).toLocaleString("fr-FR") : "-"}</td>
                      <td>
                        <div className="table-stack">
                          <strong>{entry.volunteerName || "-"}</strong>
                          <span>{entry.volunteerEmail || "Sans e-mail"}</span>
                        </div>
                      </td>
                      <td>{entry.previousRoles.join(", ") || "Aucun poste"}</td>
                      <td>
                        {Object.entries(entry.previousTeamRoleAssignments || {})
                          .map(([roleName, teamRole]) => `${roleName}: ${teamRole}`)
                          .join(", ") || "Aucun"}
                      </td>
                      <td>
                        <span className={getWorkflowStatusClass(entry.previousWorkflowStatus)}>
                          {entry.previousWorkflowStatus || "Inconnu"}
                        </span>
                      </td>
                      <td>{entry.alertType === "withdrawal" ? "Désistement / annulation" : "Retrait d'affectation"}</td>
                      <td>{entry.reason || "—"}</td>
                    </tr>
                  ))}
                  {!filteredVolunteerAlertEntries.length ? (
                    <tr>
                      <td colSpan="7" className="table-empty-state">Aucune alerte d'affectation enregistrée pour le moment.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {canShowMoreListItems("volunteer-alerts", filteredVolunteerAlertEntries) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("volunteer-alerts")}
                >
                  {t("showMoreButton")}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="section-stack">
            <SupportVolunteersTable
              allVolunteers={supportVolunteers}
              getAssignedTeams={getVolunteerAssignedRoles}
              shuttleTeamName={shuttleTeamName}
              shuttleTeam={shuttleTeam}
              onRemoveFromShuttle={(volunteer) => removeVolunteerFromTeam(volunteer, shuttleTeamName)}
              volunteers={visibleSupportVolunteers}
              onOpen={setSelectedVolunteerId}
              onTask={updateSupportTask}
            />
            {canShowMoreListItems("support-volunteers", supportVolunteers) ? (
              <div className="list-progressive-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  onClick={() => showMoreListItems("support-volunteers")}
                >
                  {t("showMoreButton")}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </Panel>
    </div>
  );
}

// Cellule « Équipe(s) » du tableau Candidatures : une pastille par équipe
// (retirer avec ×) et un petit menu « + Équipe », suggestions en tête.
function SheetTeamCell({ volunteer, assignedRoles, getMemberRole, teamBoard, onAdd, onRemove, t }) {
  const [busy, setBusy] = useState(false);
  const cancelled = volunteer.workflowStatus === "Annulé";
  const isAssigned = (teamName) => assignedRoles.some((name) => name.toLowerCase() === String(teamName).toLowerCase());
  const suggestions = cancelled ? [] : suggestTeams(volunteer, teamBoard);
  const suggestedNames = new Set(suggestions.map((suggestion) => suggestion.teamName));
  const otherTeams = teamBoard
    .filter((entry) => !isAssigned(entry.team.roleName) && !suggestedNames.has(entry.team.roleName))
    .sort((left, right) => left.team.roleName.localeCompare(right.team.roleName, "fr"));

  async function run(action) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-teams__inner">
      {assignedRoles.map((assignedRole) => {
        const memberRole = getMemberRole(assignedRole);
        const removeLabel = t("sheetRemoveTeam").replace("{team}", assignedRole);
        return (
          <span className="sheet-team-chip" key={assignedRole} title={memberRole}>
            {assignedRole}
            {memberRole && memberRole !== "Bénévole" ? <span className="sheet-muted"> · {memberRole}</span> : null}
            {cancelled ? null : (
              <button
                type="button"
                className="sheet-team-chip__remove"
                disabled={busy}
                aria-label={removeLabel}
                title={removeLabel}
                onClick={() => run(() => onRemove(assignedRole))}
              >
                ×
              </button>
            )}
          </span>
        );
      })}
      {cancelled ? (
        assignedRoles.length === 0 ? <span className="sheet-muted">—</span> : null
      ) : (
        <SheetTeamPicker
          label={assignedRoles.length ? "+" : t("sheetAddTeamShort")}
          disabled={busy}
          options={[
            ...suggestions
              .map((suggestion) => teamBoard.find((item) => item.team.roleName === suggestion.teamName))
              .filter(Boolean)
              .map((entry) => ({ entry, suggested: true })),
            ...otherTeams.map((entry) => ({ entry, suggested: false })),
          ]}
          onPick={(teamName) => run(() => onAdd(teamName))}
          t={t}
        />
      )}
    </div>
  );
}

function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

// Petit menu « + Équipe » avec recherche : on tape quelques lettres, flèches
// pour choisir, Entrée pour affecter, Échap pour fermer. Le menu est en
// position fixe pour ne pas être coupé par le défilement du tableau.
function SheetTeamPicker({ label, disabled, options, onPick, t }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState(null);
  const buttonRef = useRef(null);
  const popoverRef = useRef(null);

  const filtered = useMemo(() => {
    const needle = normalizeSearchText(query.trim());
    return needle ? options.filter((option) => normalizeSearchText(option.entry.team.roleName).includes(needle)) : options;
  }, [options, query]);

  useEffect(() => {
    if (!open) return undefined;
    function close(event) {
      if (popoverRef.current?.contains(event.target) || buttonRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    function closeOnScroll(event) {
      if (popoverRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", close);
    window.addEventListener("scroll", closeOnScroll, true);
    window.addEventListener("resize", closeOnScroll);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", closeOnScroll, true);
      window.removeEventListener("resize", closeOnScroll);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = buttonRef.current.getBoundingClientRect();
    const width = 240;
    const spaceBelow = window.innerHeight - rect.bottom;
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      ...(spaceBelow < 280 ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      width,
    });
    setQuery("");
    setActiveIndex(0);
    setOpen(true);
  }

  function pick(option) {
    if (!option) return;
    setOpen(false);
    onPick(option.entry.team.roleName);
  }

  function onKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(filtered[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="sheet-team-add"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t("sheetAddTeam")}
        onClick={toggle}
      >
        {label}
      </button>
      {open && position ? (
        <div ref={popoverRef} className="sheet-team-picker" style={position} role="dialog" aria-label={t("sheetAddTeam")}>
          <input
            autoFocus
            className="sheet-team-picker__search"
            type="search"
            value={query}
            placeholder={t("sheetSearchTeam")}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
          />
          <ul className="sheet-team-picker__list" role="listbox">
            {filtered.length === 0 ? <li className="sheet-team-picker__empty">{t("sheetNoTeamMatch")}</li> : null}
            {filtered.map((option, index) => {
              const { entry } = option;
              return (
                <li
                  key={entry.team.roleName}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={`sheet-team-picker__option${index === activeIndex ? " is-active" : ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(option);
                  }}
                >
                  <span className="sheet-team-picker__name">{entry.team.roleName}</span>
                  {option.suggested ? <span className="sheet-team-picker__tag">{t("sheetSuggestedTag")}</span> : null}
                  {entry.needed > 0 ? (
                    <span className={`sheet-team-picker__count${entry.missing > 0 ? "" : " is-full"}`}>
                      {entry.placed}/{entry.needed}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </>
  );
}

export { VolunteersPage };
