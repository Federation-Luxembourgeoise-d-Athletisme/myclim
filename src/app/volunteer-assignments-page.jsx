import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { arrayUnion, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { TEAM_CONFIGURATION_DOC_PATH, VOLUNTEER_ALERT_LOG_DOC_PATH, platformRoleOptions } from "./seed-data";
import { defaultTeamRoles, getAvailableTeamRoles, normalizeTeamConfigurationPayload } from "./team-config";
import { mapVolunteerApplicationToAdminVolunteer } from "./volunteer-helpers";
import { useVolunteerAlertLog, useVolunteerApplicationsList } from "./volunteer-hooks";
import { useAuth } from "../context/auth-context";
import { getVolunteerRoleOptionNames, useActiveEdition, useVolunteerRoleOptions } from "./edition";
import { getActiveRoles } from "./navigation";
import { DirectTeamLeadPanel } from "./team-lead-direct";
import { LEAD_ROLE, MEMBER_ROLE, createDirectMember } from "./direct-assignment";
import { TeamAddPicker } from "./team-add-picker";
import { useTr } from "./use-tr";
import { isAthleteShuttleTeam, rolesLinkedToTeam } from "./team-linked-roles";
import { isOffMeetingDayTeam } from "./off-meeting-day";
import { AssignmentMailDialog } from "./assignment-mail-dialog";
import { ASSIGNMENT_MAIL_DOC_PATH, fillAssignmentMail, normalizeAssignmentMail } from "./volunteer-assignment-mail";
import { getAppBaseUrl } from "../services/app-url";
import { buildBasketCarrierRoster, isBasketCarrierTeam } from "./basket-carrier-team";
import { useU14RequestsList } from "./u14-hooks";
import { useOrganisationTeams } from "./organisation-hooks";
import { listOrganisationVolunteerLeads } from "./organisation-teams";
import { getU14ChildStage } from "./u14-stage";
import "./teams-workspace.css";
import {
  REPLACEMENT_ROLE,
  TEAM_LEAD_ROLE,
  buildAddTeamPatch,
  buildMemberRolePatch,
  buildRemoveTeamPatch,
  buildRenameTeamPatch,
  buildTeamBoard,
  getAssignedTeams,
  getMemberRole,
  getStatusAfterInform,
  listReplacementsNeeded,
  needsInforming,
  sameName,
  wasInformedOfTeam,
} from "./volunteer-assignment-helpers";

// Équipes & affectations › Équipes bénévoles : une seule page pour régler
// les équipes et les composer (Margot, 08/12/2026 : « on arrive pas à tout
// faire sur une seule page ? », maquette design/equipes). À gauche les
// équipes, au centre l'équipe choisie (réglages sur place, membres, ajout),
// à droite les bénévoles à placer, ceux qui veulent cette équipe d'abord.
// L'équipe choisie est dans l'adresse (?equipe=…) : on reste dessus. Sur
// téléphone : la liste des équipes, puis l'équipe (← Toutes les équipes).
// Remplace les anciens onglets Affectations et Récapitulatif.

const ROLE_LABELS = Object.fromEntries(platformRoleOptions.map((role) => [role.value, role.label]));

const DRAG_TYPE = "text/x-myclim-volunteer";
// Glisser une équipe dans la liste pour changer leur ordre (Margot, 10/12/2026).
const TEAM_DRAG_TYPE = "text/x-myclim-team";

function fullName(volunteer, fallback = "Sans nom") {
  return `${volunteer.firstName} ${volunteer.lastName}`.trim() || volunteer.email || fallback;
}

function isSundayConfirmed(volunteer) {
  return String(volunteer.sundayAvailability || "").startsWith("Oui");
}

// Même entrée que la vue Candidatures : l'onglet Alertes et les
// accréditations s'en servent quand un bénévole perd sa dernière équipe.
function buildRemovalAlert(volunteer, reason) {
  const now = new Date();
  return {
    id: `volunteer-alert-${volunteer.id}-${now.getTime()}`,
    volunteerId: volunteer.id,
    volunteerName: fullName(volunteer),
    volunteerEmail: volunteer.email || "",
    previousRoles: getAssignedTeams(volunteer),
    previousTeamRoleAssignments: volunteer.teamRoleAssignments || {},
    previousWorkflowStatus: volunteer.workflowStatus || "",
    alertType: "assignment_removed",
    reason,
    createdAt: now.toISOString(),
  };
}

function describeError(error) {
  return error?.message ? ` (${error.message})` : "";
}

export function VolunteerAssignmentsPage({
  loadMailQueueModule,
  syncVolunteerAssignmentToUserProfile,
  syncVolunteerAssignmentsToTeamConfiguration,
}) {
  const tr = useTr();
  // Nom affiché dans l'interface (le journal d'alertes garde « Sans nom »).
  const nameOf = (volunteer) => fullName(volunteer, tr("Sans nom", "No name"));
  const { applications, loading, error } = useVolunteerApplicationsList(true);
  const { userProfile } = useAuth();
  const isAdmin = getActiveRoles(userProfile).includes("admin");
  // Admins et gestionnaires envoient le lien d'activation (rôles bénévoles seulement, cf. firestore.rules).
  const canInvite = isAdmin || getActiveRoles(userProfile).includes("gestionnaire");
  const { activeEditionId } = useActiveEdition(true);
  const [leadPanelOpen, setLeadPanelOpen] = useState(false);
  const [teams, setTeams] = useState(defaultTeamRoles);
  const [optimistic, setOptimistic] = useState({});
  const [search, setSearch] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [sundayOnly, setSundayOnly] = useState(false);
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [dropTeam, setDropTeam] = useState("");
  const [draggedTeamId, setDraggedTeamId] = useState("");
  const [teamDropSlot, setTeamDropSlot] = useState(null);
  const [status, setStatus] = useState(null);
  const [sending, setSending] = useState(false);
  // Bénévoles de l'envoi en cours d'aperçu (fenêtre « E-mail d'affectation »).
  const [mailDialog, setMailDialog] = useState(null);
  const [mailTemplate, setMailTemplate] = useState(() => normalizeAssignmentMail(null));
  const [searchParams, setSearchParams] = useSearchParams();
  const [teamSearch, setTeamSearch] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [poolOpen, setPoolOpen] = useState(false);
  const [teamsReady, setTeamsReady] = useState(false);

  useEffect(
    () =>
      onSnapshot(
        doc(db, ...ASSIGNMENT_MAIL_DOC_PATH),
        (snapshot) => setMailTemplate(normalizeAssignmentMail(snapshot.exists() ? snapshot.data() : null)),
        () => setMailTemplate(normalizeAssignmentMail(null)),
      ),
    [],
  );

  useEffect(
    () =>
      onSnapshot(
        doc(db, ...TEAM_CONFIGURATION_DOC_PATH),
        (snapshot) => {
          setTeams(snapshot.exists() ? normalizeTeamConfigurationPayload(snapshot.data()).roles : defaultTeamRoles);
          setTeamsReady(true);
        },
        () => setTeams(defaultTeamRoles),
      ),
    [],
  );

  // Les changements s'affichent tout de suite ; la liste Firestore les
  // confirme ensuite (l'état optimiste est alors abandonné).
  const volunteers = useMemo(
    () =>
      applications.map((application) => {
        const volunteer = mapVolunteerApplicationToAdminVolunteer(application);
        return optimistic[volunteer.id] ? { ...volunteer, ...optimistic[volunteer.id] } : volunteer;
      }),
    [applications, optimistic],
  );
  useEffect(() => {
    const timeoutId = window.setTimeout(() => setOptimistic({}), 0);
    return () => window.clearTimeout(timeoutId);
  }, [applications]);

  // Porte-paniers inscrits dans U12 / U14 : montrés dans l'équipe bénévole
  // « Porte-panier », les enfants retenus comptent dans ses places.
  const { requests: u14Requests } = useU14RequestsList(true);
  const basketRoster = useMemo(() => buildBasketCarrierRoster(u14Requests, (request) => getU14ChildStage(request)), [u14Requests]);
  // Chefs venus des équipes organisation (« Chef·fe de » dans Équipes
  // organisation, p. ex. étudiants LUNEX) : comptés comme chefs de l'équipe
  // bénévole sans en être membres.
  const { teams: organisationTeams } = useOrganisationTeams(true);
  const organisationLeadsByRole = useMemo(() => listOrganisationVolunteerLeads(organisationTeams), [organisationTeams]);
  const board = useMemo(
    () =>
      // Athlete transport (navettes athlètes) : gérée dans Autour du meeting
      // (Margot, 09/12/2026), pas dans la liste des équipes du dimanche.
      buildTeamBoard(teams.filter((team) => !isAthleteShuttleTeam(team.roleName)), volunteers).map((entry) => {
        // Un chef organisation déjà membre bénévole de l'équipe n'est montré
        // (et compté) qu'une fois : sa ligne bénévole suffit.
        const memberKeys = new Set(
          entry.members.flatMap(({ volunteer }) => [
            `${volunteer.firstName} ${volunteer.lastName}`.trim().toLowerCase(),
            (volunteer.email || "").trim().toLowerCase(),
          ]).filter(Boolean),
        );
        const organisationLeads = (organisationLeadsByRole[entry.team.id] || []).filter(
          (lead) =>
            !memberKeys.has(`${lead.firstName} ${lead.lastName}`.trim().toLowerCase()) &&
            !memberKeys.has((lead.email || "").trim().toLowerCase()),
        );
        const leads = entry.leads + organisationLeads.length;
        const next = {
          ...entry,
          organisationLeads,
          leads,
          missingLeads: Math.max(entry.expectedLeads - leads, 0),
          missingLead: entry.expectedLeads > 0 && leads < entry.expectedLeads,
        };
        if (!isBasketCarrierTeam(entry.team.roleName)) return next;
        const placed = entry.placed + basketRoster.retained;
        return { ...next, basketChildren: basketRoster.rows, placed, missing: Math.max(entry.needed - placed, 0) };
      }),
    [teams, volunteers, basketRoster, organisationLeadsByRole],
  );
  const activeVolunteers = useMemo(() => volunteers.filter((volunteer) => volunteer.workflowStatus !== "Annulé"), [volunteers]);
  const toInform = useMemo(() => activeVolunteers.filter(needsInforming), [activeVolunteers]);
  // Désistements dont la place est encore vide : à remplacer.
  const { entries: alertEntries } = useVolunteerAlertLog(true);
  const replacementsNeeded = useMemo(() => listReplacementsNeeded(alertEntries, board, volunteers), [alertEntries, board, volunteers]);
  const totals = useMemo(
    () =>
      board
        .filter((entry) => !entry.team.offMeetingDay)
        .reduce(
        (sum, entry) => ({
          needed: sum.needed + entry.needed,
          placed: sum.placed + Math.min(entry.placed, entry.needed || entry.placed),
          missing: sum.missing + entry.missing,
        }),
        { needed: 0, placed: 0, missing: 0 },
      ),
    [board],
  );

  const languageOptions = useMemo(
    () => [...new Set(activeVolunteers.flatMap((volunteer) => volunteer.languages))].sort((a, b) => a.localeCompare(b, "fr")),
    [activeVolunteers],
  );

  const pool = useMemo(() => {
    const query = search.trim().toLowerCase();
    return activeVolunteers
      .filter((volunteer) => getAssignedTeams(volunteer).length === 0)
      .filter((volunteer) => !query || `${fullName(volunteer)} ${volunteer.email}`.toLowerCase().includes(query))
      .filter((volunteer) => !languageFilter || volunteer.languages.includes(languageFilter))
      .filter((volunteer) => !sundayOnly || isSundayConfirmed(volunteer))
      .sort((left, right) => `${left.lastName} ${left.firstName}`.localeCompare(`${right.lastName} ${right.firstName}`, "fr"));
  }, [activeVolunteers, languageFilter, search, sundayOnly]);

  const unassignedCount = activeVolunteers.filter((volunteer) => getAssignedTeams(volunteer).length === 0).length;
  const teamNeedle = teamSearch.trim().toLowerCase();
  const visibleBoard = board
    .filter((entry) => !incompleteOnly || entry.missing > 0 || entry.missingLead)
    .filter((entry) => !teamNeedle || entry.team.roleName.toLowerCase().includes(teamNeedle));
  const teamsWithoutLead = board.filter((entry) => entry.missingLead).length;
  const leadsToAppoint = board.reduce((sum, entry) => sum + entry.missingLeads, 0);
  // Équipe choisie : celle de l'adresse, sinon la première (bureau). « picked »
  // sert au téléphone : sans équipe dans l'adresse, on montre la liste.
  const pickedId = searchParams.get("equipe") || "";
  const picked = board.some((entry) => entry.team.id === pickedId);
  const selectedEntry = board.find((entry) => entry.team.id === pickedId) || board[0] || null;
  const selectedTeamName = selectedEntry?.team.roleName || "";
  // À placer, pour l'équipe choisie : ceux qui l'ont demandée d'abord, puis
  // ceux qui parlent ses langues, puis les autres.
  const poolGroups = useMemo(() => {
    const required = (selectedEntry?.team.requiredLanguages || []).map((language) => language.toLowerCase());
    const ranked = pool.map((volunteer) => {
      const prefers = Boolean(selectedTeamName) && volunteer.missionPreferences.some((name) => sameName(name, selectedTeamName));
      const languages = volunteer.languages.map((language) => language.toLowerCase());
      const speaks = required.length > 0 && required.every((language) => languages.includes(language));
      return { volunteer, prefers, speaks };
    });
    return [
      { key: "prefers", label: tr(`Veulent ${selectedTeamName}`, `Want ${selectedTeamName}`), items: ranked.filter((item) => item.prefers) },
      { key: "speaks", label: tr("Parlent les langues de l'équipe", "Speak the team's languages"), items: ranked.filter((item) => !item.prefers && item.speaks) },
      { key: "others", label: tr("Autres, sans équipe", "Others, without a team"), items: ranked.filter((item) => !item.prefers && !item.speaks) },
    ];
  }, [pool, selectedEntry, selectedTeamName, tr]);
  const sortedActive = useMemo(
    () =>
      [...activeVolunteers].sort(
        (left, right) =>
          Number(getAssignedTeams(left).length > 0) - Number(getAssignedTeams(right).length > 0) ||
          `${left.lastName} ${left.firstName}`.localeCompare(`${right.lastName} ${right.firstName}`, "fr"),
      ),
    [activeVolunteers],
  );

  async function persist(volunteer, patch, alertReason = "") {
    if (!patch) return;
    setOptimistic((current) => ({ ...current, [volunteer.id]: { ...current[volunteer.id], ...patch } }));
    try {
      if (alertReason) {
        await setDoc(
          doc(db, ...VOLUNTEER_ALERT_LOG_DOC_PATH),
          {
            entries: arrayUnion(buildRemovalAlert(volunteer, alertReason)),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      }
      await updateDoc(doc(db, "volunteerApplications", volunteer.id), { ...patch, updatedAt: serverTimestamp() });
      const next = { ...volunteer, ...patch };
      await Promise.all([syncVolunteerAssignmentsToTeamConfiguration(next), syncVolunteerAssignmentToUserProfile(next)]);
      return true;
    } catch (persistError) {
      console.error("Impossible d'enregistrer l'affectation.", persistError);
      setOptimistic((current) => {
        const rest = { ...current };
        delete rest[volunteer.id];
        return rest;
      });
      setStatus({
        tone: "error",
        text: tr(
          `L'affectation de ${nameOf(volunteer)} n'a pas pu être enregistrée${describeError(persistError)}.`,
          `Could not save the assignment of ${nameOf(volunteer)}${describeError(persistError)}.`,
        ),
      });
      return false;
    }
  }

  function findVolunteer(id) {
    return volunteers.find((volunteer) => volunteer.id === id);
  }

  async function addToTeam(volunteerId, teamName, asLead = false) {
    const volunteer = findVolunteer(volunteerId);
    if (!volunteer || !teamName) return;
    const added = buildAddTeamPatch(volunteer, teamName);
    if (!added) return;
    const patch = asLead ? { ...added, ...buildMemberRolePatch({ ...volunteer, ...added }, teamName, LEAD_ROLE) } : added;
    setStatus(null);
    if (await persist(volunteer, patch)) {
      setStatus({ tone: "info", text: tr(`${nameOf(volunteer)} est affecté(e) à ${teamName}.`, `${nameOf(volunteer)} assigned to ${teamName}.`) });
    }
  }

  // Compte MyCLIM sans candidature, choisi dans la recherche d'une carte :
  // sa fiche bénévole est créée déjà affectée (fonction Bénévole), sans e-mail.
  async function addAccountToTeam(user, teamName, asLead = false) {
    setStatus(null);
    try {
      await createDirectMember(
        {
          firstName: user.firstName || "",
          lastName: user.lastName || "",
          email: user.email,
          teamName,
          editionId: activeEditionId,
          canInvite: false,
          memberRole: asLead ? LEAD_ROLE : MEMBER_ROLE,
          knownUser: user,
        },
        { teams: syncVolunteerAssignmentsToTeamConfiguration, profile: syncVolunteerAssignmentToUserProfile },
      );
      const userName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
      setStatus({
        tone: "info",
        text: tr(
          `${userName} est ajouté(e) à ${teamName} (fiche créée, aucun e-mail envoyé).`,
          `${userName} added to ${teamName} (record created, no e-mail sent).`,
        ),
      });
    } catch (addError) {
      console.error(addError);
      setStatus({
        tone: "error",
        text:
          addError.message === "already-applied"
            ? tr(
                "Cette personne a déjà une fiche bénévole cette année : cherchez-la par son nom.",
                "This person already has a volunteer record this year: search for them by name.",
              )
            : tr(
                `L'ajout à ${teamName} n'a pas pu être enregistré${describeError(addError)}.`,
                `Could not save the addition to ${teamName}${describeError(addError)}.`,
              ),
      });
    }
  }

  async function removeFromTeam(volunteer, teamName) {
    const patch = buildRemoveTeamPatch(volunteer, teamName);
    if (!patch) return;
    // Retirer une équipe n'envoie aucun e-mail : si la personne a déjà été
    // informée de cette équipe, on le rappelle avant et après.
    const informed = wasInformedOfTeam(volunteer, teamName);
    const question = informed
      ? tr(
          `${nameOf(volunteer)} a déjà reçu l'e-mail d'affectation pour ${teamName}.\n\nLe retrait n'envoie aucun e-mail : il faudra la/le prévenir vous-même.\n\nRetirer quand même ?`,
          `${nameOf(volunteer)} has already received the assignment e-mail for ${teamName}.\n\nRemoving sends no e-mail: you will need to tell them yourself.\n\nRemove anyway?`,
        )
      : tr(`Retirer ${nameOf(volunteer)} de ${teamName} ?`, `Remove ${nameOf(volunteer)} from ${teamName}?`);
    if (!window.confirm(question)) return;
    setStatus(null);
    const lastTeam = patch.assignedRoles.length === 0;
    const alertReason = lastTeam || informed
      ? `Retrait de l'équipe ${teamName}${informed ? " (déjà informé(e) par e-mail)" : ""}.`
      : "";
    if (await persist(volunteer, patch, alertReason)) {
      const base = lastTeam
        ? tr(
            `${nameOf(volunteer)} est retiré(e) de ${teamName} et revient dans « À affecter ».`,
            `${nameOf(volunteer)} removed from ${teamName} and back in "To assign".`,
          )
        : tr(`${nameOf(volunteer)} est retiré(e) de ${teamName}.`, `${nameOf(volunteer)} removed from ${teamName}.`);
      setStatus({
        tone: informed ? "warn" : "info",
        text: informed
          ? tr(
              `${base} Elle/il avait déjà été informé(e) : prévenez-la/le du changement.`,
              `${base} They had already been informed: let them know about the change.`,
            )
          : base,
      });
    }
  }

  function changeMemberRole(volunteer, teamName, memberRole) {
    setStatus(null);
    persist(volunteer, buildMemberRolePatch(volunteer, teamName, memberRole));
  }

  // Champs de l'e-mail d'affectation pour un bénévole ({équipe}, {fonction}…).
  function assignmentMailData(volunteer) {
    const [primaryTeam, ...otherTeams] = getAssignedTeams(volunteer);
    // Équipe hors jour J : dit dans l'e-mail (pas le dimanche du meeting).
    const mailName = (name) => (isOffMeetingDayTeam(name, teams) ? `${name} (hors jour J / not on meeting day)` : name);
    return {
      firstName: volunteer.firstName,
      team: mailName(primaryTeam),
      role: getMemberRole(volunteer, primaryTeam),
      otherTeams: otherTeams.map((name) => ({ name: mailName(name), role: getMemberRole(volunteer, name) })),
      link: `${getAppBaseUrl()}/app`,
    };
  }

  // Le bouton ouvre d'abord la fenêtre d'aperçu : on voit et on peut modifier
  // l'e-mail avant l'envoi.
  function sendAssignmentMails(list) {
    if (!list.length) return;
    setStatus(null);
    setMailDialog(list);
  }

  async function confirmAssignmentMails({ template, saveTemplate }) {
    const list = mailDialog || [];
    setMailDialog(null);
    if (!list.length) return;
    setSending(true);
    setStatus(null);
    const failures = [];
    let sent = 0;
    if (saveTemplate) {
      try {
        await setDoc(doc(db, ...ASSIGNMENT_MAIL_DOC_PATH), { ...normalizeAssignmentMail(template), updatedAt: serverTimestamp() });
      } catch (saveError) {
        failures.push(`${tr("texte non enregistré", "text not saved")}${describeError(saveError)}`);
      }
    }
    try {
      const { buildVolunteerAssignmentMailFromText, enqueueTransactionalMail } = await loadMailQueueModule();
      for (const volunteer of list) {
        try {
          const teamsOfVolunteer = getAssignedTeams(volunteer);
          const [primaryTeam] = teamsOfVolunteer;
          const primaryRole = getMemberRole(volunteer, primaryTeam);
          if (volunteer.email) {
            await enqueueTransactionalMail(
              buildVolunteerAssignmentMailFromText({
                email: volunteer.email,
                ...fillAssignmentMail(template, assignmentMailData(volunteer)),
              }),
            );
          }
          const ok = await persist(volunteer, {
            workflowStatus: getStatusAfterInform(volunteer),
            teamEmailSent: true,
            lastMailSentRole: primaryTeam,
            lastMailSentTeams: teamsOfVolunteer,
            lastMailSentTeamRole: primaryRole,
            lastMailSentAt: serverTimestamp(),
          });
          if (ok) sent += 1;
          else failures.push(nameOf(volunteer));
        } catch (mailError) {
          failures.push(`${nameOf(volunteer)}${describeError(mailError)}`);
        }
      }
    } catch (moduleError) {
      failures.push(`${tr("module e-mail", "e-mail module")}${describeError(moduleError)}`);
    }
    setSending(false);
    setStatus(
      failures.length
        ? {
            tone: "error",
            text: tr(
              `${sent} e-mail(s) envoyé(s), ${failures.length} échec(s) : ${failures.join(", ")}.`,
              `${sent} e-mail(s) sent, ${failures.length} failed: ${failures.join(", ")}.`,
            ),
          }
        : {
            tone: "info",
            text: tr(
              `${sent} e-mail(s) d'affectation envoyé(s). Ces bénévoles passent à « Informé ».`,
              `${sent} assignment e-mail(s) sent. These volunteers are now "Informed".`,
            ),
          },
    );
  }

  // Liste des équipes du formulaire bénévole (appSettings/platform), comme le
  // faisait l'ancienne page Équipes bénévoles : à jour après un ajout ou un
  // changement de nom.
  const publishedRoleOptions = useVolunteerRoleOptions();
  const teamRoleNames = useMemo(() => getVolunteerRoleOptionNames(teams), [teams]);
  useEffect(() => {
    if (!teamsReady || !teamRoleNames.length) return;
    if (JSON.stringify(teamRoleNames) === JSON.stringify(publishedRoleOptions)) return;
    setDoc(doc(db, "appSettings", "platform"), { volunteerRoleOptions: teamRoleNames }, { merge: true }).catch((publishError) =>
      console.warn("Unable to publish volunteer role options", publishError),
    );
  }, [teamsReady, teamRoleNames, publishedRoleOptions]);

  function selectTeam(teamId) {
    setSearchParams({ equipe: teamId });
    setSettingsOpen(false);
    setLeadPanelOpen(false);
    // Téléphone : l'équipe remplace la liste, on remonte en haut de l'équipe.
    if (window.matchMedia("(max-width: 760px)").matches) {
      window.requestAnimationFrame(() => document.querySelector(".tw-main")?.scrollIntoView({ block: "start" }));
    }
  }

  // Seules les équipes (roles) sont écrites : les compositions
  // (teamAssignments) restent tenues par la synchro des candidatures.
  async function saveRoles(nextRoles) {
    await setDoc(doc(db, ...TEAM_CONFIGURATION_DOC_PATH), { roles: nextRoles, updatedAt: serverTimestamp() }, { merge: true });
  }

  async function addTeam() {
    const names = new Set(teams.map((item) => item.roleName.trim().toLowerCase()));
    let suffix = teams.length + 1;
    let roleName = tr(`Nouvelle équipe ${suffix}`, `New team ${suffix}`);
    while (names.has(roleName.toLowerCase())) {
      suffix += 1;
      roleName = tr(`Nouvelle équipe ${suffix}`, `New team ${suffix}`);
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
    setStatus(null);
    try {
      await saveRoles([...teams, nextRole]);
      setSearchParams({ equipe: nextRole.id });
      setSettingsOpen(true);
    } catch (saveError) {
      setStatus({ tone: "error", text: tr(`L'équipe n'a pas pu être créée${describeError(saveError)}.`, `Could not create the team${describeError(saveError)}.`) });
    }
  }

  async function saveTeamSettings(team, draft, members) {
    if (!draft.roleName) return;
    if (teams.some((item) => item.id !== team.id && sameName(item.roleName, draft.roleName))) {
      setStatus({ tone: "error", text: tr(`Une équipe s'appelle déjà « ${draft.roleName} ».`, `A team is already called "${draft.roleName}".`) });
      return;
    }
    const renamed = draft.roleName !== team.roleName;
    setSettingsSaving(true);
    setStatus(null);
    try {
      await saveRoles(teams.map((item) => (item.id === team.id ? { ...item, ...draft } : item)));
      // Nouveau nom : les membres le suivent (même fonction, pas d'e-mail).
      if (renamed) {
        for (const { volunteer } of members) {
          await persist(volunteer, buildRenameTeamPatch(volunteer, team.roleName, draft.roleName));
        }
      }
      setSettingsOpen(false);
      setStatus({ tone: "info", text: tr(`Réglages de ${draft.roleName} enregistrés.`, `${draft.roleName} settings saved.`) });
    } catch (saveError) {
      setStatus({ tone: "error", text: tr(`Réglages non enregistrés${describeError(saveError)}.`, `Settings not saved${describeError(saveError)}.`) });
    } finally {
      setSettingsSaving(false);
    }
  }

  async function deleteTeam(team, memberCount) {
    if (memberCount > 0) return;
    if (!window.confirm(tr(`Supprimer l'équipe « ${team.roleName} » ?`, `Delete the team "${team.roleName}"?`))) return;
    setStatus(null);
    try {
      await saveRoles(teams.filter((item) => item.id !== team.id));
      setSearchParams({});
      setSettingsOpen(false);
      setStatus({ tone: "info", text: tr(`Équipe « ${team.roleName} » supprimée.`, `Team "${team.roleName}" deleted.`) });
    } catch (deleteError) {
      setStatus({ tone: "error", text: tr(`Suppression impossible${describeError(deleteError)}.`, `Could not delete${describeError(deleteError)}.`) });
    }
  }

  function onDragStart(event, volunteerId) {
    event.dataTransfer.setData(DRAG_TYPE, volunteerId);
    event.dataTransfer.effectAllowed = "copyMove";
  }

  // Ordre des équipes : celui du tableau « roles », repris partout (liste,
  // formulaire bénévole). L'équipe glissée se place avant ou après la cible.
  async function moveTeam(teamId, targetId, after) {
    if (!teamId || teamId === targetId) return;
    const moving = teams.find((item) => item.id === teamId);
    const rest = teams.filter((item) => item.id !== teamId);
    const targetIndex = rest.findIndex((item) => item.id === targetId);
    if (!moving || targetIndex < 0) return;
    const insertAt = after ? targetIndex + 1 : targetIndex;
    const nextRoles = [...rest.slice(0, insertAt), moving, ...rest.slice(insertAt)];
    if (nextRoles.every((item, index) => item.id === teams[index].id)) return;
    setTeams(nextRoles);
    setStatus(null);
    try {
      await saveRoles(nextRoles);
    } catch (saveError) {
      setStatus({ tone: "error", text: tr(`Ordre des équipes non enregistré${describeError(saveError)}.`, `Team order not saved${describeError(saveError)}.`) });
    }
  }

  function teamDragProps(teamId) {
    return {
      draggable: true,
      onDragStart: (event) => {
        event.dataTransfer.setData(TEAM_DRAG_TYPE, teamId);
        event.dataTransfer.effectAllowed = "move";
        setDraggedTeamId(teamId);
      },
      onDragEnd: () => {
        setDraggedTeamId("");
        setTeamDropSlot(null);
      },
    };
  }

  function teamDropProps(teamName, teamId) {
    return {
      onDragOver: (event) => {
        if (event.dataTransfer.types.includes(TEAM_DRAG_TYPE)) {
          if (!teamId) return;
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          const after = event.clientY > box.top + box.height / 2;
          if (teamDropSlot?.id !== teamId || teamDropSlot?.after !== after) setTeamDropSlot({ id: teamId, after });
          return;
        }
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        if (dropTeam !== teamName) setDropTeam(teamName);
      },
      onDragLeave: (event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setDropTeam("");
        if (teamDropSlot?.id === teamId) setTeamDropSlot(null);
      },
      onDrop: (event) => {
        event.preventDefault();
        setDropTeam("");
        if (event.dataTransfer.types.includes(TEAM_DRAG_TYPE)) {
          const slot = teamDropSlot;
          setTeamDropSlot(null);
          setDraggedTeamId("");
          moveTeam(event.dataTransfer.getData(TEAM_DRAG_TYPE), teamId, slot?.id === teamId ? slot.after : false);
          return;
        }
        addToTeam(event.dataTransfer.getData(DRAG_TYPE), teamName);
      },
    };
  }

  if (loading) return <p className="assign-empty">{tr("Chargement des bénévoles…", "Loading volunteers…")}</p>;
  if (error) return <p className="assign-status assign-status--error">{tr("Impossible de charger les candidatures.", "Could not load the applications.")}</p>;

  const entry = selectedEntry;
  const team = entry?.team;
  const memberRoles = team ? getAvailableTeamRoles(team) : [];
  const teamToInform = entry ? entry.members.filter((member) => needsInforming(member.volunteer)).map((member) => member.volunteer) : [];
  const shift = team ? String(team.shiftTime || "").split(" - ").map((part) => part.trim()) : [];
  const shiftLabel = shift[0] && shift[1] ? `${shift[0]} – ${shift[1]}` : shift[0] ? tr(`dès ${shift[0]}`, `from ${shift[0]}`) : "";
  const linkedRoles = team ? rolesLinkedToTeam(team.roleName) : [];

  return (
    <div className={`tw${picked ? " tw--picked" : ""}`}>
      <div className="tw-bar">
        <span className="tw-kpi"><b>{totals.needed}</b> {tr("places", "places")}</span>
        <span className="tw-kpi"><b>{totals.placed}</b> {tr("affectés", "assigned")}</span>
        <span className="tw-kpi tw-kpi--red"><b>{totals.missing}</b> {tr("manquants", "missing")}</span>
        <span className="tw-kpi tw-kpi--red"><b>{teamsWithoutLead}</b> {tr("sans chef", "without lead")}
          {leadsToAppoint > teamsWithoutLead ? <small> · {tr(`${leadsToAppoint} chefs à nommer`, `${leadsToAppoint} leads to appoint`)}</small> : null}
        </span>
        <span className="tw-kpi tw-kpi--amber"><b>{toInform.length}</b> {tr("à informer", "to inform")}</span>
        <button className="tw-btn tw-btn--red tw-bar__send" disabled={!toInform.length || sending} type="button" onClick={() => sendAssignmentMails(toInform)}>
          {sending ? tr("Envoi…", "Sending…") : tr(`Envoyer tous les e-mails (${toInform.length})`, `Send all e-mails (${toInform.length})`)}
        </button>
      </div>

      {replacementsNeeded.length ? (
        <div className="assign-status assign-status--error" role="alert">
          <strong>{tr(`Remplaçant à trouver (${replacementsNeeded.length})`, `Replacement needed (${replacementsNeeded.length})`)}</strong>
          {replacementsNeeded.map((item) => (
            <div key={item.key}>
              {item.name} {tr("s'est désisté(e) :", "withdrew:")}{" "}
              <button className="tw-link" type="button" onClick={() => selectTeam(item.teamId)}>{item.teamName}</button>
              {item.wasLead ? tr(" (chef d'équipe)", " (team lead)") : ""}
            </div>
          ))}
        </div>
      ) : null}

      {status ? <p className={`assign-status assign-status--${status.tone}`}>{status.text}</p> : null}

      {mailDialog ? (
        <AssignmentMailDialog
          getMailData={assignmentMailData}
          nameOf={nameOf}
          template={mailTemplate}
          volunteers={mailDialog}
          onCancel={() => setMailDialog(null)}
          onSend={confirmAssignmentMails}
        />
      ) : null}

      <div className="tw-grid">
        {/* Équipes */}
        <section className="tw-panel tw-teams">
          <div className="tw-ph">
            <h2>{tr("Équipes", "Teams")}</h2>
            <span className="tw-count">{board.length}</span>
            <button className="tw-btn tw-btn--sm tw-ph__end" type="button" onClick={addTeam}>{tr("+ Équipe", "+ Team")}</button>
          </div>
          <div className="tw-pad">
            <input className="tw-input" placeholder={tr("Chercher une équipe…", "Search a team…")} type="search" value={teamSearch} onChange={(event) => setTeamSearch(event.target.value)} />
          </div>
          <ul className="tw-tl">
            {visibleBoard.map((item) => {
              const leadNames = [
                ...item.organisationLeads.map((lead) => `${lead.firstName} ${lead.lastName}`.trim()),
                ...item.members.filter((member) => member.memberRole === TEAM_LEAD_ROLE).map((member) => nameOf(member.volunteer)),
              ];
              const replacements = item.members.filter((member) => member.memberRole === REPLACEMENT_ROLE).length;
              const expectedLeads = item.expectedLeads;
              return (
                <li key={item.team.id}>
                  <button
                    className={`tw-tl__item${item.team.id === team?.id ? " is-on" : ""}${dropTeam === item.team.roleName ? " is-drop" : ""}${draggedTeamId === item.team.id ? " is-dragged" : ""}${teamDropSlot?.id === item.team.id && draggedTeamId !== item.team.id ? (teamDropSlot.after ? " is-after" : " is-before") : ""}`}
                    type="button"
                    onClick={() => selectTeam(item.team.id)}
                    {...teamDragProps(item.team.id)}
                    {...teamDropProps(item.team.roleName, item.team.id)}
                  >
                    <span className="tw-tl__name">
                      {item.team.roleName}
                      {item.team.offMeetingDay ? <span className="tw-offday">{tr("Hors jour J", "Not meeting day")}</span> : null}
                    </span>
                    <span className={`tw-tl__fill${item.missing ? " is-miss" : " is-ok"}`}>
                      {item.placed}/{item.needed}
                      {replacements ? <small> +{replacements} {tr("rempl.", "sub.")}</small> : null}
                    </span>
                    <span className="tw-gauge"><i style={{ width: `${item.needed ? Math.min(100, (item.placed / item.needed) * 100) : 100}%` }} /></span>
                    <span className={`tw-tl__lead${item.missingLead ? " is-miss" : ""}`}>
                      {item.missingLead
                        ? item.leads === 0
                          ? expectedLeads > 1
                            ? tr(`● ${expectedLeads} chefs manquants`, `● ${expectedLeads} team leads missing`)
                            : tr("● chef manquant", "● no team lead")
                          : tr(`● chefs ${item.leads}/${expectedLeads} : ${leadNames.join(", ")}`, `● leads ${item.leads}/${expectedLeads}: ${leadNames.join(", ")}`)
                        : expectedLeads === 0
                          ? tr("pas de chef prévu", "no lead planned")
                          : `${tr("Chef", "Lead")} : ${leadNames.join(", ")}`}
                      {item.toInform ? <em>{item.toInform} {tr("à informer", "to inform")}</em> : null}
                    </span>
                  </button>
                </li>
              );
            })}
            {visibleBoard.length ? null : <li className="tw-empty">{tr("Aucune équipe.", "No team.")}</li>}
          </ul>
          <p className="tw-filter tw-org-muted">{tr("Glissez une équipe pour changer l'ordre.", "Drag a team to change the order.")}</p>
          <label className="tw-filter">
            <input checked={incompleteOnly} type="checkbox" onChange={(event) => setIncompleteOnly(event.target.checked)} />
            {tr("Seulement les incomplètes", "Only incomplete teams")}
          </label>
        </section>

        {/* Équipe choisie */}
        {entry ? (
          <section className={`tw-panel tw-main${dropTeam === team.roleName ? " is-drop" : ""}`} {...teamDropProps(team.roleName)}>
            <div className="tw-th">
              <button className="tw-back" type="button" onClick={() => setSearchParams({})}>
                ← {tr("Toutes les équipes", "All teams")}
              </button>
              <div className="tw-th__top">
                <h2>{team.roleName}</h2>
                {entry.missingLead ? (
                  <span className="tw-pill tw-pill--red">
                    {entry.expectedLeads > 1
                      ? tr(`Chefs ${entry.leads}/${entry.expectedLeads}`, `Leads ${entry.leads}/${entry.expectedLeads}`)
                      : tr("Chef manquant", "No team lead")}
                  </span>
                ) : null}
                {team.offMeetingDay ? (
                  <span className="tw-pill tw-pill--violet" title={tr("Pas compté le dimanche, pas dans les présences du jour J, badge bénévole à part (sans jour).", "Not counted on Sunday, not in meeting-day check-in, separate volunteer badge (no day).")}>
                    {tr("Hors jour J", "Not meeting day")}
                  </span>
                ) : null}
                {linkedRoles.length ? (
                  <span className="tw-pill tw-pill--blue">
                    {tr("Rôle lié", "Linked role")} : {linkedRoles.map((role) => ROLE_LABELS[role] || role).join(", ")}
                  </span>
                ) : null}
                <button className="tw-btn tw-btn--sm tw-th__end" type="button" onClick={() => setSettingsOpen((open) => !open)}>
                  {settingsOpen ? tr("Fermer les réglages", "Close settings") : tr("⚙ Réglages de l'équipe", "⚙ Team settings")}
                </button>
              </div>
              <div className="tw-meta">
                <span>{tr("Horaire", "Shift")} <b>{shiftLabel || "—"}</b></span>
                <span>{tr("Mise en place", "Setup")} <b>{team.setupTime || "—"}</b></span>
                <span>Briefing <b>{team.briefingTime || "—"}</b></span>
                <span>{tr("Langues", "Languages")} <b>{team.requiredLanguages.join(", ") || "—"}</b></span>
                <span>{tr("Chefs attendus", "Expected leads")} <b>{Number(team.expectedLeadCount) || 0}</b></span>
              </div>
              <TeamDescription key={team.id} text={team.teamInfo} />
              <div className="tw-prog">
                <span className="tw-gauge tw-gauge--big"><i style={{ width: `${entry.needed ? Math.min(100, (entry.placed / entry.needed) * 100) : 100}%` }} /></span>
                <span className={entry.missing ? "is-miss" : "is-ok"}>
                  {entry.placed}/{entry.needed} · {entry.missing ? tr(`manque ${entry.missing}`, `${entry.missing} missing`) : tr("complet", "full")}
                </span>
              </div>
            </div>

            {settingsOpen ? (
              <TeamSettingsForm
                key={team.id}
                team={team}
                memberCount={entry.members.length}
                saving={settingsSaving}
                onCancel={() => setSettingsOpen(false)}
                onDelete={() => deleteTeam(team, entry.members.length)}
                onSave={(draft) => saveTeamSettings(team, draft, entry.members)}
              />
            ) : null}

            {entry.missingLead && entry.members.length ? (
              <div className="tw-alert">
                <span>
                  {entry.expectedLeads > 1
                    ? tr(
                        `● ${entry.leads}/${entry.expectedLeads} chefs prévus — encore ${entry.missingLeads} à nommer :`,
                        `● ${entry.leads}/${entry.expectedLeads} planned leads — ${entry.missingLeads} more to appoint:`,
                      )
                    : tr("● Chef manquant — nommer :", "● No team lead — appoint:")}
                </span>
                <select
                  aria-label={tr("Nommer chef d'équipe", "Appoint team lead")}
                  value=""
                  onChange={(event) => {
                    const member = entry.members.find((item) => item.volunteer.id === event.target.value);
                    if (member) changeMemberRole(member.volunteer, team.roleName, TEAM_LEAD_ROLE);
                  }}
                >
                  <option value="">{tr("choisir un membre…", "pick a member…")}</option>
                  {entry.members.filter((member) => member.memberRole !== TEAM_LEAD_ROLE).map((member) => (
                    <option key={member.volunteer.id} value={member.volunteer.id}>{nameOf(member.volunteer)}</option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="tw-members">
              <div className="tw-row tw-row--head">
                <span>{tr("Membre", "Member")}</span>
                <span>{tr("Fonction", "Role")}</span>
                <span>{tr("E-mail", "E-mail")}</span>
                <span>{tr("Autres équipes", "Other teams")}</span>
                <span />
              </div>
              {entry.members.length || entry.organisationLeads.length ? null : (
                <p className="tw-empty">
                  {tr("Personne dans cette équipe. Ajoutez quelqu'un ci-dessous ou depuis « À placer ».", "No one in this team yet. Add someone below or from \"To place\".")}
                </p>
              )}
              {/* Chefs venus d'une équipe organisation : modifiés dans Équipes organisation. */}
              {entry.organisationLeads.map((lead) => (
                <div key={`org-${lead.teamId}-${lead.memberId}`} className="tw-row tw-row--org">
                  <span className="tw-row__name">
                    <strong>{`${lead.firstName} ${lead.lastName}`.trim()}</strong>
                    <small>{lead.teamName}</small>
                  </span>
                  <span className="tw-org-lead">{tr("Chef d'équipe", "Team lead")}</span>
                  <span className="tw-org-muted">{tr("Organisation", "Organisation")}</span>
                  <Link className="tw-org-muted" to="/app/equipes/organisation">{tr("Modifier", "Edit")}</Link>
                  <span />
                </div>
              ))}
              {/* Chefs d'abord, puis une fine séparation avant le reste de l'équipe. */}
              {[...entry.members]
                .sort((a, b) => (b.memberRole === TEAM_LEAD_ROLE) - (a.memberRole === TEAM_LEAD_ROLE))
                .map(({ volunteer, memberRole }, index, sorted) => {
                const otherTeams = getAssignedTeams(volunteer).filter((name) => !sameName(name, team.roleName));
                const hasLeads = entry.organisationLeads.length > 0 || sorted.some((item) => item.memberRole === TEAM_LEAD_ROLE);
                const firstOfTeam = memberRole !== TEAM_LEAD_ROLE && (index === 0 || sorted[index - 1].memberRole === TEAM_LEAD_ROLE);
                return (
                  <Fragment key={volunteer.id}>
                  {hasLeads && firstOfTeam ? (
                    <div className="tw-row-sep">{tr("Équipe", "Team")}</div>
                  ) : null}
                  <div className="tw-row">
                    <span className="tw-row__name">
                      <strong>{nameOf(volunteer)}</strong>
                      <small>{[volunteer.phone, volunteer.languages.join(", ")].filter(Boolean).join(" · ")}</small>
                    </span>
                    <select
                      aria-label={tr(`Fonction de ${nameOf(volunteer)}`, `Role of ${nameOf(volunteer)}`)}
                      className={memberRole === TEAM_LEAD_ROLE ? "is-lead" : ""}
                      value={memberRole}
                      onChange={(event) => changeMemberRole(volunteer, team.roleName, event.target.value)}
                    >
                      {[...new Set([...memberRoles, memberRole])].map((role) => <option key={role} value={role}>{role}</option>)}
                    </select>
                    <span>
                      {volunteer.teamEmailSent ? (
                        <span className="tw-pill tw-pill--green">{tr("Informé", "Informed")}</span>
                      ) : (
                        <span className="tw-pill tw-pill--amber">{tr("À informer", "To inform")}</span>
                      )}
                    </span>
                    <span className="tw-row__others">
                      {/* Ajouter à une autre équipe : depuis cette équipe-là (« Ajouter quelqu'un ») ou depuis la fiche (Candidatures), pas d'ici. */}
                      {otherTeams.length ? <small>{tr("Aussi", "Also")} : {otherTeams.join(", ")}</small> : null}
                    </span>
                    <button
                      aria-label={tr(`Retirer ${nameOf(volunteer)} de ${team.roleName}`, `Remove ${nameOf(volunteer)} from ${team.roleName}`)}
                      className="tw-x"
                      title={tr("Retirer de l'équipe", "Remove from team")}
                      type="button"
                      onClick={() => removeFromTeam(volunteer, team.roleName)}
                    >
                      ×
                    </button>
                  </div>
                  </Fragment>
                );
              })}
            </div>

            {entry.basketChildren ? (
              <div className="tw-kids">
                <div className="tw-kids__head">
                  <strong>{tr("Porte-paniers inscrits (U12 / U14)", "Registered basket carriers (U12 / U14)")}</strong>
                  <span className="tw-count">
                    {tr(`${basketRoster.retained} retenu(s) sur ${entry.basketChildren.length}`, `${basketRoster.retained} retained of ${entry.basketChildren.length}`)}
                  </span>
                  <Link className="tw-btn tw-btn--sm tw-ph__end" to="/app/u14/porte-panier">{tr("Gérer dans U12 / U14 →", "Manage in U12 / U14 →")}</Link>
                </div>
                {entry.basketChildren.length ? (
                  entry.basketChildren.map((child) => (
                    <div key={child.id} className={`tw-row tw-kids__row${child.retained ? "" : " is-pending"}`}>
                      <span className="tw-row__name">
                        <strong>{child.name}</strong>
                        <small>{[child.category, child.club].filter(Boolean).join(" · ")}</small>
                      </span>
                      <span className={`tw-pill tw-pill--${child.stage.key === "confirmed" ? "green" : child.retained ? "amber" : "blue"}`}>{child.stage.label}</span>
                      <small className="tw-kids__detail">{child.stage.detail}</small>
                    </div>
                  ))
                ) : (
                  <p className="tw-empty">{tr("Aucun porte-panier inscrit pour l'instant.", "No basket carrier registered yet.")}</p>
                )}
                <p className="tw-kids__note">
                  {tr(
                    "Les enfants retenus (confirmés ou en attente du parent) comptent dans les places de l'équipe. Inscriptions, choix et e-mails aux parents restent dans U12 / U14.",
                    "Retained children (confirmed or waiting for the parent) count in the team's places. Registrations, choices and e-mails to parents stay in U12 / U14.",
                  )}
                </p>
              </div>
            ) : null}

            <div className="tw-add">
              <TeamAddPicker
                getAssignedTeams={getAssignedTeams}
                teamName={team.roleName}
                volunteers={sortedActive}
                onAddAccount={addAccountToTeam}
                onAddVolunteer={addToTeam}
              />
              <button className="tw-btn tw-btn--sm" type="button" onClick={() => setLeadPanelOpen((open) => !open)}>
                {tr("+ Sans candidature", "+ Without application")}
              </button>
            </div>
            {leadPanelOpen ? (
              <DirectTeamLeadPanel
                key={team.id}
                editionId={activeEditionId}
                canInvite={canInvite}
                initialTeamName={team.roleName}
                syncProfile={syncVolunteerAssignmentToUserProfile}
                syncTeams={syncVolunteerAssignmentsToTeamConfiguration}
                teams={teams}
                onClose={() => setLeadPanelOpen(false)}
              />
            ) : null}

            <div className="tw-foot">
              <span>
                {entry.members.length} {tr("membre(s)", "member(s)")} · {teamToInform.length} {tr("à informer", "to inform")}
              </span>
              <button className="tw-btn tw-btn--pri" disabled={!teamToInform.length || sending} type="button" onClick={() => sendAssignmentMails(teamToInform)}>
                {tr(`Envoyer les e-mails de ${team.roleName} (${teamToInform.length})`, `Send ${team.roleName} e-mails (${teamToInform.length})`)}
              </button>
            </div>
          </section>
        ) : (
          <section className="tw-panel tw-main"><p className="tw-empty">{tr("Créez une première équipe avec « + Équipe ».", "Create a first team with \"+ Team\".")}</p></section>
        )}

        {/* À placer */}
        <section className={`tw-panel tw-pool${poolOpen ? " is-open" : ""}`}>
          <button className="tw-ph tw-pool__toggle" type="button" onClick={() => setPoolOpen((open) => !open)}>
            <h2>{tr("À placer", "To place")}</h2>
            <span className="tw-count">{unassignedCount}</span>
            <span className="tw-ph__end tw-pool__chev">{poolOpen ? "▲" : "▼"}</span>
          </button>
          <div className="tw-pool__body">
            <div className="tw-pad tw-pool__filters">
              <input className="tw-input" placeholder={tr("Chercher un bénévole…", "Search a volunteer…")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
              <select className="tw-input" value={languageFilter} onChange={(event) => setLanguageFilter(event.target.value)}>
                <option value="">{tr("Toutes les langues", "All languages")}</option>
                {languageOptions.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
              <label className="tw-filter tw-filter--plain">
                <input checked={sundayOnly} type="checkbox" onChange={(event) => setSundayOnly(event.target.checked)} />
                {tr("Dispos le dimanche", "Available on Sunday")}
              </label>
            </div>
            {pool.length ? null : <p className="tw-empty">{tr("Personne à placer avec ces filtres.", "No one to place with these filters.")}</p>}
            {poolGroups.map((group) =>
              group.items.length ? (
                <div key={group.key}>
                  <div className="tw-sg-h">{group.label}</div>
                  <ul className="tw-sg">
                    {group.items.map(({ volunteer, prefers }) => (
                      <li key={volunteer.id} draggable onDragStart={(event) => onDragStart(event, volunteer.id)}>
                        <span className="tw-sg__name">
                          {nameOf(volunteer)}
                          {isSundayConfirmed(volunteer) ? null : <span className="tw-pill tw-pill--amber">{tr("Pas dispo dim.", "Not Sun.")}</span>}
                        </span>
                        {team ? (
                          <button className="tw-btn tw-btn--sm" type="button" onClick={() => addToTeam(volunteer.id, team.roleName)}>
                            + {team.roleName}
                          </button>
                        ) : null}
                        <span className="tw-sg__meta">
                          {prefers ? <b>★ </b> : null}
                          {volunteer.languages.join(", ") || tr("Langues non renseignées", "Languages not given")}
                          {volunteer.missionPreferences.length ? ` · ${tr("préfère", "prefers")} ${volunteer.missionPreferences.join(", ")}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

const SETTINGS_LANGUAGES = ["Français", "Anglais", "Allemand", "Luxembourgeois"];

// Brève description de l'équipe (« Informations pour l'équipe ») sous
// l'en-tête (Margot, 10/12/2026) : coupée au-delà de DESCRIPTION_PREVIEW
// caractères, avec « plus » / « moins » pour l'agrandir.
const DESCRIPTION_PREVIEW = 220;

function TeamDescription({ text }) {
  const tr = useTr();
  const [expanded, setExpanded] = useState(false);
  const value = String(text || "").trim();
  if (!value) return null;
  const long = value.length > DESCRIPTION_PREVIEW;
  const shown = long && !expanded ? `${value.slice(0, DESCRIPTION_PREVIEW).replace(/\s+\S*$/, "")}…` : value;
  return (
    <p className="tw-desc">
      {shown}
      {long ? (
        <button className="tw-desc__more" type="button" onClick={() => setExpanded((open) => !open)}>
          {expanded ? tr("moins", "less") : tr("plus", "more")}
        </button>
      ) : null}
    </p>
  );
}

// Réglages de l'équipe, ouverts sur place (Margot, 08/12/2026 : on reste
// sur l'équipe, plus de va-et-vient entre Équipes bénévoles et Affectations).
function TeamSettingsForm({ team, memberCount, saving, onSave, onCancel, onDelete }) {
  const tr = useTr();
  const [shiftStart = "", shiftEnd = ""] = String(team.shiftTime || "").split(" - ").map((part) => part.trim());
  const [draft, setDraft] = useState(() => ({
    roleName: team.roleName,
    neededCount: team.neededCount,
    expectedLeadCount: team.expectedLeadCount,
    setupTime: team.setupTime,
    briefingTime: team.briefingTime,
    shiftStart,
    shiftEnd,
    requiredLanguages: team.requiredLanguages,
    teamInfo: team.teamInfo,
    offMeetingDay: Boolean(team.offMeetingDay),
  }));
  const set = (key) => (event) => setDraft({ ...draft, [key]: event.target.value });
  const languageLabels = {
    Français: tr("Français", "French"),
    Anglais: tr("Anglais", "English"),
    Allemand: tr("Allemand", "German"),
    Luxembourgeois: tr("Luxembourgeois", "Luxembourgish"),
  };

  function submit(event) {
    event.preventDefault();
    onSave({
      roleName: draft.roleName.trim(),
      neededCount: Math.max(0, Number(draft.neededCount) || 0),
      expectedLeadCount: Math.max(0, Number(draft.expectedLeadCount) || 0),
      setupTime: draft.setupTime,
      briefingTime: draft.briefingTime,
      shiftTime: draft.shiftStart || draft.shiftEnd ? `${draft.shiftStart} - ${draft.shiftEnd}`.trim() : "",
      requiredLanguages: draft.requiredLanguages,
      subRoles: [],
      teamInfo: draft.teamInfo,
      offMeetingDay: draft.offMeetingDay,
    });
  }

  return (
    <form className="tw-set" onSubmit={submit}>
      <div className="tw-set__grid">
        <label className="tw-set__wide">{tr("Nom de l'équipe", "Team name")}<input required value={draft.roleName} onChange={set("roleName")} /></label>
        <label>{tr("Besoin", "Needed")}<input min="0" type="number" value={draft.neededCount} onChange={set("neededCount")} /></label>
        <label>{tr("Chefs attendus", "Expected leads")}<input min="0" type="number" value={draft.expectedLeadCount} onChange={set("expectedLeadCount")} /></label>
        <label>{tr("Mise en place", "Setup")}<input type="time" value={draft.setupTime} onChange={set("setupTime")} /></label>
        <label>Briefing<input type="time" value={draft.briefingTime} onChange={set("briefingTime")} /></label>
        <label>{tr("Début", "Start")}<input type="time" value={draft.shiftStart} onChange={set("shiftStart")} /></label>
        <label>{tr("Fin", "End")}<input type="time" value={draft.shiftEnd} onChange={set("shiftEnd")} /></label>
        <div className="tw-set__full">
          <span>{tr("Langues demandées", "Required languages")}</span>
          <div className="tw-set__checks">
            {SETTINGS_LANGUAGES.map((language) => (
              <label key={language}>
                <input
                  checked={draft.requiredLanguages.includes(language)}
                  type="checkbox"
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      requiredLanguages: event.target.checked
                        ? [...draft.requiredLanguages, language]
                        : draft.requiredLanguages.filter((item) => item !== language),
                    })
                  }
                />
                {languageLabels[language]}
              </label>
            ))}
          </div>
        </div>
        <label className="tw-set__full tw-set__offday">
          <input checked={draft.offMeetingDay} type="checkbox" onChange={(event) => setDraft({ ...draft, offMeetingDay: event.target.checked })} />
          <span>
            <strong>{tr("Hors jour J", "Not on meeting day")}</strong>
            {tr(
              " — l'équipe ne travaille pas le dimanche (ex. navettes ven.–lun.) : pas comptée dans les places du dimanche ni dans les présences du jour J, badge bénévole à part, sans jour.",
              " — the team does not work on Sunday (e.g. Fri–Mon shuttles): not counted in Sunday places or meeting-day check-in, separate volunteer badge, no day.",
            )}
          </span>
        </label>
        <label className="tw-set__full">
          {tr("Informations pour l'équipe", "Information for the team")}
          <textarea rows="3" value={draft.teamInfo} placeholder={tr("Vide pour l'instant — consignes, missions, infos utiles pour cette équipe…", "Empty for now — instructions, tasks, useful info for this team…")} onChange={set("teamInfo")} />
        </label>
      </div>
      <div className="tw-set__actions">
        {/* Suppression seulement pour une équipe vide. */}
        {memberCount > 0 ? null : (
          <button className="tw-btn tw-btn--sm tw-btn--ghost-red" disabled={saving} type="button" onClick={onDelete}>
            {tr("Supprimer l'équipe", "Delete team")}
          </button>
        )}
        <span className="tw-grow" />
        <button className="tw-btn tw-btn--sm" disabled={saving} type="button" onClick={onCancel}>{tr("Annuler", "Cancel")}</button>
        <button className="tw-btn tw-btn--sm tw-btn--pri" disabled={saving} type="submit">{saving ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}</button>
      </div>
    </form>
  );
}
