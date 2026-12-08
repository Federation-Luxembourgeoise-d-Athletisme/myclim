import { useEffect, useMemo, useState } from "react";
import { arrayUnion, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { TEAM_CONFIGURATION_DOC_PATH, VOLUNTEER_ALERT_LOG_DOC_PATH } from "./seed-data";
import { defaultTeamRoles, getAvailableTeamRoles, normalizeTeamConfigurationPayload } from "./team-config";
import { mapVolunteerApplicationToAdminVolunteer } from "./volunteer-helpers";
import { useVolunteerApplicationsList } from "./volunteer-hooks";
import { useAuth } from "../context/auth-context";
import { useActiveEdition } from "./edition";
import { getActiveRoles } from "./navigation";
import { DirectTeamLeadPanel } from "./team-lead-direct";
import { LEAD_ROLE, MEMBER_ROLE, createDirectMember } from "./direct-assignment";
import { TeamAddPicker } from "./team-add-picker";
import { useTr } from "./use-tr";
import {
  buildAddTeamPatch,
  buildMemberRolePatch,
  buildRemoveTeamPatch,
  buildTeamBoard,
  getAssignedTeams,
  getMemberRole,
  getStatusAfterInform,
  needsInforming,
  suggestTeams,
  wasInformedOfTeam,
} from "./volunteer-assignment-helpers";

// Équipes & affectations › Affectations : le seul endroit où l'on affecte,
// change la fonction, retire et informe les bénévoles (maquette
// design/affectations, validée par Margot le 09/11/2026). Bénévoles à placer
// à gauche (glisser-déposer ou liste), équipes et leurs besoins à droite.

const DRAG_TYPE = "text/x-myclim-volunteer";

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
  const [preferenceFilter, setPreferenceFilter] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [sundayOnly, setSundayOnly] = useState(false);
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [dropTeam, setDropTeam] = useState("");
  const [status, setStatus] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(
    () =>
      onSnapshot(
        doc(db, ...TEAM_CONFIGURATION_DOC_PATH),
        (snapshot) =>
          setTeams(snapshot.exists() ? normalizeTeamConfigurationPayload(snapshot.data()).roles : defaultTeamRoles),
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

  const board = useMemo(() => buildTeamBoard(teams, volunteers), [teams, volunteers]);
  const activeVolunteers = useMemo(() => volunteers.filter((volunteer) => volunteer.workflowStatus !== "Annulé"), [volunteers]);
  const toInform = useMemo(() => activeVolunteers.filter(needsInforming), [activeVolunteers]);
  const totals = useMemo(
    () =>
      board.reduce(
        (sum, entry) => ({
          needed: sum.needed + entry.needed,
          placed: sum.placed + Math.min(entry.placed, entry.needed || entry.placed),
          missing: sum.missing + entry.missing,
        }),
        { needed: 0, placed: 0, missing: 0 },
      ),
    [board],
  );

  const preferenceOptions = useMemo(
    () => [...new Set(activeVolunteers.flatMap((volunteer) => volunteer.missionPreferences))].sort((a, b) => a.localeCompare(b, "fr")),
    [activeVolunteers],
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
      .filter((volunteer) => !preferenceFilter || volunteer.missionPreferences.includes(preferenceFilter))
      .filter((volunteer) => !languageFilter || volunteer.languages.includes(languageFilter))
      .filter((volunteer) => !sundayOnly || isSundayConfirmed(volunteer))
      .sort((left, right) => `${left.lastName} ${left.firstName}`.localeCompare(`${right.lastName} ${right.firstName}`, "fr"));
  }, [activeVolunteers, languageFilter, preferenceFilter, search, sundayOnly]);

  const unassignedCount = activeVolunteers.filter((volunteer) => getAssignedTeams(volunteer).length === 0).length;
  const visibleBoard = incompleteOnly ? board.filter((entry) => entry.missing > 0 || entry.missingLead) : board;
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

  async function sendAssignmentMails() {
    if (!toInform.length) return;
    if (
      !window.confirm(
        tr(
          `Envoyer l'e-mail d'affectation à ${toInform.length} bénévole(s) ?`,
          `Send the assignment e-mail to ${toInform.length} volunteer(s)?`,
        ),
      )
    )
      return;
    setSending(true);
    setStatus(null);
    const failures = [];
    let sent = 0;
    try {
      const { buildVolunteerRoleAssignmentMail, enqueueTransactionalMail } = await loadMailQueueModule();
      for (const volunteer of toInform) {
        try {
          const teamsOfVolunteer = getAssignedTeams(volunteer);
          const [primaryTeam, ...otherTeams] = teamsOfVolunteer;
          const primaryRole = getMemberRole(volunteer, primaryTeam);
          if (volunteer.email) {
            await enqueueTransactionalMail(
              buildVolunteerRoleAssignmentMail({
                email: volunteer.email,
                firstName: volunteer.firstName,
                assignedRole: primaryTeam,
                teamRole: primaryRole,
                otherTeams: otherTeams.map((name) => ({ name, role: getMemberRole(volunteer, name) })),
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

  function onDragStart(event, volunteerId) {
    event.dataTransfer.setData(DRAG_TYPE, volunteerId);
    event.dataTransfer.effectAllowed = "copyMove";
  }

  function teamDropProps(teamName) {
    return {
      onDragOver: (event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        if (dropTeam !== teamName) setDropTeam(teamName);
      },
      onDragLeave: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDropTeam("");
      },
      onDrop: (event) => {
        event.preventDefault();
        setDropTeam("");
        addToTeam(event.dataTransfer.getData(DRAG_TYPE), teamName);
      },
    };
  }

  if (loading) return <p className="assign-empty">{tr("Chargement des bénévoles…", "Loading volunteers…")}</p>;
  if (error) return <p className="assign-status assign-status--error">{tr("Impossible de charger les candidatures.", "Could not load the applications.")}</p>;

  return (
    <div className="assign">
      <div className="assign-bar">
        <span className="assign-kpi"><b>{totals.needed}</b> {tr("places", "places")}</span>
        <span className="assign-kpi"><b>{totals.placed}</b> {tr("affectés", "assigned")}</span>
        <span className="assign-kpi assign-kpi--warn"><b>{totals.missing}</b> {tr("manquants", "missing")}</span>
        <span className="assign-kpi assign-kpi--amber"><b>{toInform.length}</b> {tr("à informer", "to inform")}</span>
        <button className="button button--secondary assign-bar__lead" type="button" onClick={() => setLeadPanelOpen((open) => !open)}>
          {tr("+ Personne sans candidature", "+ Person without application")}
        </button>
        <button
          className="button button--primary assign-bar__send"
          disabled={!toInform.length || sending}
          type="button"
          onClick={sendAssignmentMails}
        >
          {sending
            ? tr("Envoi…", "Sending…")
            : tr(`Envoyer les e-mails d'affectation (${toInform.length})`, `Send assignment e-mails (${toInform.length})`)}
        </button>
      </div>

      {leadPanelOpen ? (
        <DirectTeamLeadPanel
          editionId={activeEditionId}
          canInvite={canInvite}
          syncProfile={syncVolunteerAssignmentToUserProfile}
          syncTeams={syncVolunteerAssignmentsToTeamConfiguration}
          teams={teams}
          onClose={() => setLeadPanelOpen(false)}
        />
      ) : null}

      {status ? <p className={`assign-status assign-status--${status.tone}`}>{status.text}</p> : null}

      <div className="assign-board">
        <aside className="assign-pool">
          <h3>{tr("À affecter", "To assign")} <span className="assign-count">{unassignedCount}</span></h3>
          <div className="assign-filters">
            <input placeholder={tr("Rechercher un nom", "Search a name")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            <select value={preferenceFilter} onChange={(event) => setPreferenceFilter(event.target.value)}>
              <option value="">{tr("Toutes les préférences", "All preferences")}</option>
              {preferenceOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            <select value={languageFilter} onChange={(event) => setLanguageFilter(event.target.value)}>
              <option value="">{tr("Toutes les langues", "All languages")}</option>
              {languageOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            <label className="assign-check">
              <input checked={sundayOnly} type="checkbox" onChange={(event) => setSundayOnly(event.target.checked)} />
              {tr("Seulement les dispos le dimanche", "Only available on Sunday")}
            </label>
          </div>
          {pool.length ? null : <p className="assign-empty">{tr("Personne à affecter avec ces filtres.", "No one to assign with these filters.")}</p>}
          {pool.map((volunteer) => {
            const suggestions = suggestTeams(volunteer, board);
            return (
              <article key={volunteer.id} className="assign-person" draggable onDragStart={(event) => onDragStart(event, volunteer.id)}>
                <div className="assign-person__name">
                  <strong>{nameOf(volunteer)}</strong>
                  {isSundayConfirmed(volunteer) ? null : <span className="status-pill status-pill--warn">{tr("Pas dispo dimanche", "Not available Sunday")}</span>}
                </div>
                <p className="assign-person__meta">
                  {volunteer.languages.join(", ") || tr("Langues non renseignées", "Languages not given")}
                  {volunteer.missionPreferences.length ? ` · ${tr("préfère", "prefers")} ${volunteer.missionPreferences.join(", ")}` : ""}
                </p>
                {suggestions.length ? (
                  <div className="assign-suggest">
                    {suggestions.map((suggestion) => (
                      <button
                        key={suggestion.teamName}
                        aria-label={tr(`Affecter ${nameOf(volunteer)} à ${suggestion.teamName}`, `Assign ${nameOf(volunteer)} to ${suggestion.teamName}`)}
                        className="assign-chip"
                        title={[
                          suggestion.prefers ? tr("préférence", "preference") : "",
                          suggestion.speaks ? tr("langues de l'équipe", "team languages") : "",
                        ]
                          .filter(Boolean)
                          .join(" + ")}
                        type="button"
                        onClick={() => addToTeam(volunteer.id, suggestion.teamName)}
                      >
                        + {suggestion.teamName}
                      </button>
                    ))}
                  </div>
                ) : null}
                <select aria-label={tr(`Affecter ${nameOf(volunteer)}`, `Assign ${nameOf(volunteer)}`)} value="" onChange={(event) => addToTeam(volunteer.id, event.target.value)}>
                  <option value="">{tr("Affecter à…", "Assign to…")}</option>
                  {board.map((entry) => (
                    <option key={entry.team.id} value={entry.team.roleName}>
                      {entry.team.roleName} {entry.missing ? tr(`(manque ${entry.missing})`, `(${entry.missing} missing)`) : tr("(complète)", "(full)")}
                    </option>
                  ))}
                </select>
              </article>
            );
          })}
          <p className="assign-note">
            {tr(
              "Glissez un bénévole sur une équipe, ou choisissez-la dans la liste. Un bénévole déjà affecté peut rejoindre une autre équipe depuis sa ligne (« + équipe »).",
              "Drag a volunteer onto a team, or pick it from the list. An assigned volunteer can join another team from their row (\"+ team\").",
            )}
          </p>
        </aside>

        <section className="assign-teams">
          <h3>
            {tr("Équipes", "Teams")} <span className="assign-count">{board.length}</span>
            <label className="assign-check assign-check--right">
              <input checked={incompleteOnly} type="checkbox" onChange={(event) => setIncompleteOnly(event.target.checked)} />
              {tr("Seulement les équipes incomplètes", "Only incomplete teams")}
            </label>
          </h3>
          <div className="assign-grid">
            {visibleBoard.map((entry) => {
              const { team } = entry;
              const memberRoles = getAvailableTeamRoles(team);
              const info = [
                team.shiftTime && tr(`Horaire ${team.shiftTime}`, `Shift ${team.shiftTime}`),
                team.briefingTime && `briefing ${team.briefingTime}`,
                team.requiredLanguages.length && team.requiredLanguages.join(", "),
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <article key={team.id} className={`assign-team${dropTeam === team.roleName ? " assign-team--drop" : ""}`} {...teamDropProps(team.roleName)}>
                  <div className="assign-team__head">
                    <strong>{team.roleName}</strong>
                    {entry.missingLead ? <span className="status-pill status-pill--danger">{tr("Chef manquant", "No team lead")}</span> : null}
                    <span className={`assign-team__need${entry.missing ? " assign-team__need--miss" : " assign-team__need--full"}`}>
                      {entry.placed}/{entry.needed}{entry.missing ? tr(` · manque ${entry.missing}`, ` · ${entry.missing} missing`) : ""}
                    </span>
                  </div>
                  <div className="assign-gauge"><i style={{ width: `${entry.needed ? Math.min(100, (entry.placed / entry.needed) * 100) : 100}%` }} /></div>
                  {info ? <p className="assign-team__info">{info}</p> : null}
                  {entry.members.length ? null : <p className="assign-empty">{tr("Personne pour l'instant.", "No one yet.")}</p>}
                  {entry.members.map(({ volunteer, memberRole }) => {
                    const otherTeams = getAssignedTeams(volunteer).filter((name) => name !== team.roleName);
                    const addableTeams = board.filter((other) => !getAssignedTeams(volunteer).includes(other.team.roleName));
                    return (
                      <div key={volunteer.id} className="assign-member">
                        <span className="assign-member__name">
                          {nameOf(volunteer)}
                          {otherTeams.length ? <small>{tr("aussi", "also")} {otherTeams.join(", ")}</small> : null}
                        </span>
                        <select aria-label={tr(`Fonction de ${nameOf(volunteer)}`, `Role of ${nameOf(volunteer)}`)} value={memberRole} onChange={(event) => changeMemberRole(volunteer, team.roleName, event.target.value)}>
                          {[...new Set([...memberRoles, memberRole])].map((role) => <option key={role} value={role}>{role}</option>)}
                        </select>
                        <span className={`status-pill ${volunteer.teamEmailSent ? "status-pill--ok" : "status-pill--warn"}`}>
                          {volunteer.teamEmailSent ? tr("Informé", "Informed") : tr("À informer", "To inform")}
                        </span>
                        <select
                          aria-label={tr(`Autre équipe pour ${nameOf(volunteer)}`, `Another team for ${nameOf(volunteer)}`)}
                          className="assign-member__more"
                          value=""
                          onChange={(event) => addToTeam(volunteer.id, event.target.value)}
                        >
                          <option value="">{tr("+ équipe", "+ team")}</option>
                          {addableTeams.map((other) => <option key={other.team.id} value={other.team.roleName}>{other.team.roleName}</option>)}
                        </select>
                        <button
                          aria-label={tr(`Retirer ${nameOf(volunteer)} de ${team.roleName}`, `Remove ${nameOf(volunteer)} from ${team.roleName}`)}
                          className="assign-member__remove"
                          title={tr("Retirer de l'équipe", "Remove from team")}
                          type="button" onClick={() => removeFromTeam(volunteer, team.roleName)}>
                          ×
                        </button>
                      </div>
                    );
                  })}
                  <TeamAddPicker
                    getAssignedTeams={getAssignedTeams}
                    teamName={team.roleName}
                    volunteers={sortedActive}
                    onAddAccount={addAccountToTeam}
                    onAddVolunteer={addToTeam}
                  />
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
