import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../context/auth-context";
import { getActiveRoles } from "./navigation";
import {
  findUserAccountsByFirstName,
  grantMemberAccess,
  saveOrganisationTeams,
  searchUserAccounts,
  sendMemberInvitation,
  useMemberAccounts,
  useOrganisationTeams,
} from "./organisation-hooks";
import {
  ORGANISATION_ACCESS,
  ORGANISATION_MODULES,
  buildDefaultOrganisationTeams,
  getAccessOption,
  getMemberAccountStatus,
  memberDisplayName,
  normalizeKey,
  normalizeMember,
  parsePastedMembers,
  listOrganisationBadgeHolders,
  listOrganisationVipHolders,
  organisationPersonKey,
  VIP_BADGE_CATEGORY,
} from "./organisation-teams";
import { useAccreditationConfiguration, useTeamConfiguration } from "./config-hooks";
import { sortAccreditationZones } from "./accreditation-helpers";
import { MemberBadgePanel, TeamBadgeBar, VipMemberPanel } from "./organisation-badges-ui";
import { getHolderStatus, useVolunteerDuplicates, volunteerSummary } from "./organisation-badges";
import { useTr } from "./use-tr";

// Équipes & affectations › Équipes organisation : le staff, la communication,
// les étudiants LUNEX, Apex, la TV… (décision de Margot du 09/11/2026 :
// dans Équipes, à côté des équipes bénévoles). Un membre = prénom + nom,
// et un e-mail s'il a un compte MyCLIM (il voit alors les tâches de son
// équipe dans le Rétroplanning).
// Comptes (Margot, 12/11/2026) : chaque membre a un accès (pas de compte,
// Organisation, Staff FLA ou LUNEX Student) ; un admin peut lier un compte existant, lui
// donner le rôle qui va avec, ou envoyer un lien d'activation.

const SAVE_DELAY_MS = 700;

function newId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.().slice(0, 8) || Math.random().toString(36).slice(2, 10)}`;
}

const EMPTY_MEMBER = { firstName: "", lastName: "", email: "", phone: "", access: "" };

const STATUS_LABELS = {
  active: { fr: "Compte actif", en: "Active account" },
  "missing-role": { fr: "Compte sans cet accès", en: "Account lacks this access" },
  invited: { fr: "Lien envoyé", en: "Link sent" },
  none: { fr: "Pas encore de compte", en: "No account yet" },
  "no-access": { fr: "—", en: "—" },
};

// Libellés anglais des options d'accès / modules (organisation-teams.js garde le
// français, aussi utilisé ailleurs) : choisis à l'affichage selon la langue.
const ACCESS_LABELS_EN = {
  none: { label: "No account" },
  organisation: { label: "Organisation", help: "Own planning, deadlines and expense claims" },
  staff: { label: "FLA Staff", help: "Manager: all management except the budget" },
  lunex: { label: "LUNEX Student", help: "Manager: all management except the budget" },
  physio: { label: "Physio", help: "Physio page: athletes' treatment slots" },
};
const MODULE_LABELS_EN = {
  animation: {
    label: "Commentary",
    help: "Per-event sheets for the speaker, edition figures and Bronze / Silver comparisons (read only).",
  },
};
// Statuts d'impression des badges (organisation-badges.js), par libellé français.
const BADGE_STATUS_EN = {
  "À imprimer": "To print",
  Imprimé: "Printed",
  Remis: "Handed out",
  "À réimprimer": "To reprint",
  "À traiter": "To review",
};

function accessLabel(tr, option) {
  return tr(option.label, ACCESS_LABELS_EN[option.value]?.label || option.label);
}
function accessHelp(tr, option) {
  return option.help ? tr(option.help, ACCESS_LABELS_EN[option.value]?.help || option.help) : "";
}

// État du compte d'un membre, et l'action qui va avec (admin seulement).
function MemberAccountCell({ status, isAdmin, busy, onGrant, onSend }) {
  const tr = useTr();
  if (status === "no-email") return <span className="orgt-muted">{tr("E-mail manquant", "Email missing")}</span>;
  const statusLabel = STATUS_LABELS[status];
  return (
    <>
      <span className={`orgt-status orgt-status--${status}`}>{statusLabel ? tr(statusLabel.fr, statusLabel.en) : ""}</span>
      {isAdmin && status === "missing-role" ? (
        <button className="ath-link" disabled={busy} type="button" onClick={onGrant}>
          {tr("Donner l'accès", "Grant access")}
        </button>
      ) : null}
      {isAdmin && (status === "none" || status === "invited") ? (
        <button className="ath-link" disabled={busy} type="button" onClick={onSend}>
          {status === "invited" ? tr("Renvoyer", "Resend") : tr("Envoyer le lien", "Send link")}
        </button>
      ) : null}
    </>
  );
}

export function OrganisationTeamsPage() {
  const { userProfile } = useAuth();
  const tr = useTr();
  const isAdmin = getActiveRoles(userProfile).includes("admin");
  const { teams: remoteTeams, exists, loading, error } = useOrganisationTeams(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyMemberId, setBusyMemberId] = useState("");
  const [inviteResult, setInviteResult] = useState(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountResults, setAccountResults] = useState([]);
  const [draft, setDraft] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [newMember, setNewMember] = useState(EMPTY_MEMBER);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteResult, setPasteResult] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const [saveState, setSaveState] = useState("");
  const saveTimer = useRef(null);
  const saveVersion = useRef(0);

  const teams = useMemo(() => draft || remoteTeams, [draft, remoteTeams]);
  const selected = teams.find((team) => team.id === selectedId) || teams[0] || null;
  // Badges (maquette design/accreditation/maquette-equipes-orga-badges.html) :
  // zones et statuts d'impression lus dans Accréditations.
  const { roles: volunteerRoles } = useTeamConfiguration();
  const { zones: accreditationZones, volunteerOverrides } = useAccreditationConfiguration(volunteerRoles);
  const badgeZones = useMemo(() => sortAccreditationZones(accreditationZones || []), [accreditationZones]);
  const holdersByKey = useMemo(
    () => new Map(listOrganisationBadgeHolders(teams, badgeZones.map((zone) => zone.id)).map((holder) => [holder.key, holder])),
    [teams, badgeZones],
  );
  const { duplicates, keepAsOrganisation } = useVolunteerDuplicates(teams);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const selectedMember = selected?.members.find((member) => member.id === selectedMemberId) || selected?.members[0] || null;
  const holderOf = (member) => holdersByKey.get(organisationPersonKey(member)) || null;
  // Équipe au badge VIP : la colonne Badge montre le badge VIP (Accréditations › VIP).
  const vipHoldersByKey = useMemo(() => new Map(listOrganisationVipHolders(teams).map((holder) => [holder.key, holder])), [teams]);
  const isVipTeam = selected?.badgeCategory === VIP_BADGE_CATEGORY;
  const vipHolderOf = (member) => vipHoldersByKey.get(organisationPersonKey(member).replace(/^org:/, "orgvip:")) || null;
  const teamDuplicates = (selected?.members || [])
    .map((member) => ({ member, user: duplicates.get(organisationPersonKey(member)) }))
    .filter((item) => item.user);

  function keepAsVolunteer(member) {
    const key = organisationPersonKey(member);
    const teamNames = teams.filter((team) => team.members.some((item) => organisationPersonKey(item) === key)).map((team) => team.name);
    const name = memberDisplayName(member);
    const list = teamNames.join(", ");
    if (
      !window.confirm(
        tr(
          `Garder ${name} en bénévole ? Elle / il sera retiré·e de : ${list}. Son badge viendra de son rôle bénévole.`,
          `Keep ${name} as a volunteer? They will be removed from: ${list}. Their badge will come from their volunteer role.`,
        ),
      )
    )
      return;
    update((current) => current.map((team) => ({ ...team, members: team.members.filter((item) => organisationPersonKey(item) !== key) })));
  }
  const accounts = useMemberAccounts((selected?.members || []).map((member) => member.email), { canReadInvitations: isAdmin, refreshKey });
  // Sans choix : accès Organisation si un e-mail est saisi, LUNEX Student dans
  // l'équipe des étudiants LUNEX, sinon pas de compte.
  const newMemberAccess =
    newMember.access || (!newMember.email.trim() ? "none" : selected?.id === "lunex" ? "lunex" : "organisation");

  // Recherche d'un compte existant à lier (au moins 2 lettres).
  useEffect(() => {
    if (accountSearch.trim().length < 2) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchUserAccounts(accountSearch)
        .then((users) => !cancelled && setAccountResults(users))
        .catch(() => !cancelled && setAccountResults([]));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountSearch]);

  function statusOf(member) {
    return getMemberAccountStatus(member, {
      user: accounts.usersByEmail[member.email] || null,
      invitation: accounts.invitationsByEmail[member.email] || null,
    });
  }

  async function sendLink(member) {
    const option = getAccessOption(member.access);
    const label = accessLabel(tr, option);
    const warning =
      option.role === "gestionnaire"
        ? tr(`\n\n${label} = gestionnaire : accès à toute la gestion sauf le budget.`, `\n\n${label} = manager: access to all management except the budget.`)
        : "";
    const name = memberDisplayName(member);
    if (
      !window.confirm(
        tr(
          `Envoyer un lien d'activation à ${name} (${member.email}), accès « ${label} » ?${warning}`,
          `Send an activation link to ${name} (${member.email}) with "${label}" access?${warning}`,
        ),
      )
    )
      return;
    setBusyMemberId(member.id);
    try {
      const result = await sendMemberInvitation(member, accounts.invitationsByEmail[member.email]);
      setInviteResult({ ...result, name: memberDisplayName(member), email: member.email });
      setRefreshKey((value) => value + 1);
    } catch (sendError) {
      console.error(sendError);
      setInviteResult({ error: tr("L'invitation n'a pas pu être créée. Réessayez dans un instant.", "The invitation could not be created. Please try again shortly."), name: memberDisplayName(member) });
    } finally {
      setBusyMemberId("");
    }
  }

  async function giveAccess(member) {
    const option = getAccessOption(member.access);
    const user = accounts.usersByEmail[member.email];
    const label = accessLabel(tr, option);
    const warning =
      option.role === "gestionnaire"
        ? tr(` ${label} = gestionnaire : accès à toute la gestion sauf le budget.`, ` ${label} = manager: access to all management except the budget.`)
        : "";
    const name = memberDisplayName(member);
    if (!window.confirm(tr(`Ajouter l'accès « ${label} » au compte de ${name} ?${warning}`, `Add "${label}" access to ${name}'s account?${warning}`))) return;
    setBusyMemberId(member.id);
    try {
      await grantMemberAccess(user, member);
      setRefreshKey((value) => value + 1);
    } catch (grantError) {
      console.error(grantError);
      window.alert(tr("Le rôle n'a pas pu être ajouté.", "The role could not be added."));
    } finally {
      setBusyMemberId("");
    }
  }

  function linkAccount(user) {
    setNewMember({
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      email: String(user.email).toLowerCase(),
      phone: user.phone || "",
      access: "",
    });
    setAccountSearch("");
    setAccountResults([]);
  }

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  function update(mutator) {
    const next = mutator(structuredClone(teams));
    setDraft(next);
    setSaveState(tr("Enregistrement…", "Saving…"));
    saveVersion.current += 1;
    const version = saveVersion.current;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      try {
        await saveOrganisationTeams(next);
        if (version !== saveVersion.current) return;
        setSaveState(tr("Enregistré", "Saved"));
        setDraft(null);
      } catch (saveError) {
        console.error("Impossible d'enregistrer les équipes de l'organisation.", saveError);
        setSaveState(tr("L'enregistrement a échoué. Réessayez dans un instant.", "Saving failed. Please try again shortly."));
      }
    }, SAVE_DELAY_MS);
  }

  function updateTeam(teamId, patch) {
    update((current) => current.map((team) => (team.id === teamId ? { ...team, ...patch } : team)));
  }

  function updateMember(memberId, patch) {
    updateTeam(selected.id, {
      members: selected.members.map((member) => (member.id === memberId ? { ...member, ...patch } : member)),
    });
  }

  function addTeam() {
    const id = newId("org");
    // Champs badge inclus : sans eux, la barre « Badge de l'équipe » plantait
    // (badgeZoneIds manquant) dès l'ajout d'une équipe.
    update((current) => [
      ...current,
      { id, name: tr("Nouvelle équipe", "New team"), description: "", modules: [], badgeCategory: "organisation", badgeLabel: "", badgeZoneIds: [], members: [] },
    ]);
    setSelectedId(id);
  }

  function addMember(event) {
    event.preventDefault();
    if (!newMember.firstName.trim() && !newMember.lastName.trim()) return;
    updateTeam(selected.id, { members: [...selected.members, normalizeMember({ ...newMember, access: newMemberAccess, id: newId("m") })] });
    setNewMember(EMPTY_MEMBER);
  }

  // Liste collée depuis Excel : même accès par défaut qu'un ajout à la main.
  // Un nom collé sans e-mail est relié au compte MyCLIM qui porte exactement
  // ce prénom + nom (un seul résultat), ex. les étudiants LUNEX déjà inscrits.
  async function findAccountByName(member) {
    try {
      const sameName = (user) =>
        normalizeKey(`${user.firstName} ${user.lastName}`) === normalizeKey(`${member.firstName} ${member.lastName}`);
      let matches = (await searchUserAccounts(`${member.firstName} ${member.lastName}`)).filter(sameName);
      if (!matches.length) matches = (await findUserAccountsByFirstName(member.firstName)).filter(sameName);
      const unique = [...new Map(matches.map((user) => [String(user.email).toLowerCase(), user])).values()];
      if (unique.length === 1) return unique[0];
      // Plusieurs comptes au même nom (ex. un compte de test bénévole) : on
      // garde le seul compte gestionnaire / admin s'il y en a exactement un.
      const managers = unique.filter((user) => (user.userTypes || []).some((role) => role === "admin" || role === "gestionnaire"));
      return managers.length === 1 ? managers[0] : null;
    } catch {
      return null;
    }
  }

  // Membres déjà dans l'équipe sans e-mail : on cherche leur compte par nom.
  // Un compte qui est déjà gestionnaire / admin garde un accès Staff FLA (ou
  // LUNEX Student dans l'équipe LUNEX) ; sinon accès Organisation.
  async function linkExistingAccounts() {
    const team = selected;
    const candidates = team.members.filter((member) => !member.email);
    if (!candidates.length) return;
    setPasteBusy(true);
    const found = {};
    await Promise.all(
      candidates.map(async (member) => {
        const user = await findAccountByName(member);
        if (user) found[member.id] = user;
      }),
    );
    setPasteBusy(false);
    const linked = Object.keys(found).length;
    if (linked) {
      update((current) =>
        current.map((item) =>
          item.id !== team.id
            ? item
            : {
                ...item,
                members: item.members.map((member) => {
                  const user = found[member.id];
                  if (!user || member.email) return member;
                  const roles = Array.isArray(user.userTypes) ? user.userTypes : [];
                  const isManager = roles.includes("gestionnaire") || roles.includes("admin");
                  const access = team.id === "lunex" ? "lunex" : isManager ? "staff" : "organisation";
                  return { ...member, email: String(user.email).toLowerCase(), phone: member.phone || user.phone || "", access };
                }),
              },
        ),
      );
    }
    const missing = candidates.filter((member) => !found[member.id]).map(memberDisplayName);
    setPasteResult(
      tr(
        `${linked} relié(s) à leur compte dans « ${team.name} »${missing.length ? ` · sans compte trouvé : ${missing.join(", ")}` : ""}.`,
        `${linked} linked to their account in "${team.name}"${missing.length ? ` · no account found: ${missing.join(", ")}` : ""}.`,
      ),
    );
  }

  async function addPastedMembers() {
    const team = selected;
    const { toAdd, duplicates } = parsePastedMembers(pasteText, team.members);
    if (!toAdd.length) {
      setPasteResult(
        duplicates.length
          ? tr("Tout le monde est déjà dans l'équipe.", "Everyone is already in the team.")
          : tr("Aucune ligne lisible : Prénom, Nom (puis e-mail, téléphone…).", "No readable line: First name, Last name (then email, phone…)."),
      );
      return;
    }
    setPasteBusy(true);
    let linked = 0;
    const enriched = await Promise.all(
      toAdd.map(async (member) => {
        if (member.email) return member;
        const user = await findAccountByName(member);
        if (!user) return member;
        linked += 1;
        return { ...member, email: String(user.email).toLowerCase(), phone: member.phone || user.phone || "" };
      }),
    );
    setPasteBusy(false);
    const defaultAccess = (email) => (!email ? "none" : team.id === "lunex" ? "lunex" : "organisation");
    update((current) =>
      current.map((item) =>
        item.id === team.id
          ? { ...item, members: [...item.members, ...enriched.map((member) => normalizeMember({ ...member, access: defaultAccess(member.email), id: newId("m") }))] }
          : item,
      ),
    );
    setPasteResult(
      tr(
        `${toAdd.length} ajouté(s) dans « ${team.name} »${linked ? `, dont ${linked} relié(s) à leur compte` : ""}${duplicates.length ? `, ${duplicates.length} déjà présent(s) ignoré(s)` : ""}.`,
        `${toAdd.length} added to "${team.name}"${linked ? `, ${linked} linked to their account` : ""}${duplicates.length ? `, ${duplicates.length} already there skipped` : ""}.`,
      ),
    );
    setPasteText("");
    setPasteOpen(false);
  }

  const pastePreview = pasteOpen && pasteText.trim() && selected ? parsePastedMembers(pasteText, selected.members) : null;

  if (loading) return <p className="mdp-status">{tr("Chargement des équipes de l'organisation…", "Loading organisation teams…")}</p>;
  if (error) return <p className="mdp-status mdp-status--error">{error}</p>;

  if (!exists && !draft) {
    return (
      <section className="mdp-empty">
        <h3>{tr("Équipes de l'organisation", "Organisation teams")}</h3>
        <p>
          {tr(
            "Le staff, la communication, les étudiants LUNEX, Apex, la TV, les juges… Elles servent de colonnes au Planning et de périmètre au Rétroplanning. Partez des équipes de l'an dernier (fichier « Task and Organisation »), puis ajoutez les membres.",
            "Staff, communication, LUNEX students, Apex, TV, officials… They are the columns of the Planning and the scope of the Retro-planning. Start from last year's teams (\"Task and Organisation\" file), then add the members.",
          )}
        </p>
        <div className="mdp-empty__actions">
          <button className="button button--primary" type="button" onClick={() => update(() => buildDefaultOrganisationTeams())}>
            {tr("Créer les équipes de l'an dernier", "Create last year's teams")}
          </button>
          <button className="button button--secondary" type="button" onClick={addTeam}>
            {tr("Commencer vide", "Start empty")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="orgt">
      <div className="orgt-list">
        <div className="orgt-list__head">
          <strong>{tr(`${teams.length} équipes`, `${teams.length} teams`)}</strong>
          <span className="mdp-bar__save">{saveState}</span>
          <button className="ath-btn" type="button" onClick={addTeam}>
            {tr("+ Équipe", "+ Team")}
          </button>
        </div>
        <table className="data-table data-table--sheet orgt-table">
          <thead>
            <tr>
              <th>{tr("Équipe", "Team")}</th>
              <th className="orgt-num">{tr("Membres", "Members")}</th>
              <th>{tr("Chef(s)", "Lead(s)")}</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => {
              const leads = team.members.filter((member) => member.lead).map(memberDisplayName);
              return (
                <tr
                  key={team.id}
                  className={team.id === selected?.id ? "orgt-row--active" : ""}
                  onClick={() => setSelectedId(team.id)}
                >
                  <td className="orgt-name">{team.name}</td>
                  <td className="orgt-num">{team.members.length}</td>
                  <td className={leads.length ? "" : "orgt-muted"}>{leads.join(", ") || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected ? (
        <div className="orgt-detail">
          <div className="orgt-detail__form">
            <label className="mdp-field">
              <span>{tr("Nom de l'équipe", "Team name")}</span>
              <input value={selected.name} onChange={(event) => updateTeam(selected.id, { name: event.target.value })} />
            </label>
            <label className="mdp-field orgt-detail__desc">
              <span>{tr("Rôle / description", "Role / description")}</span>
              <input
                placeholder={tr("ex. installation de la Coque, intercoms…", "e.g. Coque set-up, intercoms…")}
                value={selected.description}
                onChange={(event) => updateTeam(selected.id, { description: event.target.value })}
              />
            </label>
            <fieldset className="orgt-modules">
              <legend>Modules</legend>
              {ORGANISATION_MODULES.map((module) => (
                <label key={module.value} title={tr(module.help, MODULE_LABELS_EN[module.value]?.help || module.help)}>
                  <input
                    type="checkbox"
                    checked={(selected.modules || []).includes(module.value)}
                    onChange={(event) => {
                      const current = selected.modules || [];
                      updateTeam(selected.id, {
                        modules: event.target.checked ? [...current, module.value] : current.filter((value) => value !== module.value),
                      });
                    }}
                  />
                  {tr(module.label, MODULE_LABELS_EN[module.value]?.label || module.label)}
                </label>
              ))}
            </fieldset>
            <button
              className="ath-link ath-link--danger orgt-detail__delete"
              type="button"
              onClick={() => {
                if (
                  !window.confirm(
                    tr(
                      `Supprimer l'équipe « ${selected.name} » ? Ses colonnes du Planning et son périmètre dans le Rétroplanning ne seront plus affichés.`,
                      `Delete the team "${selected.name}"? Its Planning columns and its Retro-planning scope will no longer be shown.`,
                    ),
                  )
                )
                  return;
                update((current) => current.filter((team) => team.id !== selected.id));
                setSelectedId("");
              }}
            >
              {tr("Supprimer l'équipe", "Delete team")}
            </button>
          </div>

          <TeamBadgeBar team={selected} zones={badgeZones} onChange={(patch) => updateTeam(selected.id, patch)} />

          {teamDuplicates.map(({ member, user }) => (
            <div key={member.id} className="orgb-alert">
              <span>
                <strong>{tr(`${memberDisplayName(member)} est aussi bénévole`, `${memberDisplayName(member)} is also a volunteer`)}</strong> (
                {volunteerSummary(user, tr)}).{" "}
                {tr(
                  "Une personne est bénévole ou organisation, pas les deux : choisissez d'où vient son badge.",
                  "A person is either a volunteer or organisation, not both: choose where their badge comes from.",
                )}
              </span>
              <button className="ath-btn ath-btn--primary" type="button" onClick={() => keepAsOrganisation(user)}>
                {tr("Garder en organisation", "Keep as organisation")}
              </button>
              <button className="ath-btn" type="button" onClick={() => keepAsVolunteer(member)}>
                {tr("Garder en bénévole", "Keep as volunteer")}
              </button>
            </div>
          ))}

          <div className="orgt-members-wrap">
          <table className="data-table data-table--sheet orgt-members">
            <colgroup>
              <col className="orgt-col-first" />
              <col className="orgt-col-last" />
              <col className="orgt-col-role" />
              <col className="orgt-col-size" />
              <col className="orgt-col-email" />
              <col className="orgt-col-phone" />
              <col className="orgt-col-access" />
              <col className="orgt-col-badge" />
              <col className="orgt-col-lead" />
              <col className="orgt-col-remove" />
            </colgroup>
            <thead>
              <tr>
                <th>{tr("Prénom", "First name")}</th>
                <th>{tr("Nom", "Last name")}</th>
                <th>{tr("Libellé badge", "Badge label")}</th>
                <th>{tr("Taille", "Size")}</th>
                <th>{tr("E-mail (compte MyCLIM)", "Email (MyCLIM account)")}</th>
                <th>{tr("Téléphone", "Phone")}</th>
                <th>{tr("Accès · compte", "Access · account")}</th>
                <th>{tr("Badge", "Badge")}</th>
                <th className="orgt-center">{tr("Chef", "Lead")}</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {selected.members.length === 0 ? (
                <tr>
                  <td className="orgt-muted" colSpan={10}>
                    {tr("Aucun membre. Ajoutez-les ci-dessous ; l'e-mail est facultatif.", "No members. Add them below; email is optional.")}
                  </td>
                </tr>
              ) : null}
              {selected.members.map((member) => (
                <tr
                  key={member.id}
                  className={member.id === selectedMember?.id ? "orgt-member--active" : ""}
                  onClick={() => setSelectedMemberId(member.id)}
                >
                  <td>
                    <input className="orgt-input" value={member.firstName} onChange={(event) => updateMember(member.id, { firstName: event.target.value })} />
                  </td>
                  <td>
                    <input className="orgt-input" value={member.lastName} onChange={(event) => updateMember(member.id, { lastName: event.target.value })} />
                  </td>
                  <td>
                    <input
                      className="orgt-input"
                      placeholder={isVipTeam ? selected.badgeLabel || selected.name : holderOf(member)?.defaultLabel || "—"}
                      title={tr("Libellé imprimé sous le nom ; vide = libellé de l'équipe", "Label printed under the name; empty = team label")}
                      value={member.role}
                      onChange={(event) => updateMember(member.id, { role: event.target.value })}
                    />
                  </td>
                  <td>
                    <select aria-label={tr("Taille de t-shirt", "T-shirt size")} className="orgt-input" value={member.size} onChange={(event) => updateMember(member.id, { size: event.target.value })}>
                      {["", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "XXXXL"].map((size) => (
                        <option key={size} value={size}>{size || "—"}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="orgt-input"
                      title={member.email}
                      type="email"
                      value={member.email}
                      onChange={(event) => updateMember(member.id, { email: event.target.value.trim().toLowerCase() })}
                    />
                  </td>
                  <td>
                    <input className="orgt-input" value={member.phone} onChange={(event) => updateMember(member.id, { phone: event.target.value })} />
                  </td>
                  <td>
                    <div className="orgt-access-cell">
                    <select
                      aria-label={tr("Accès", "Access")}
                      className="orgt-input orgt-access"
                      value={member.access}
                      onChange={(event) => updateMember(member.id, { access: event.target.value })}
                    >
                      {ORGANISATION_ACCESS.map((option) => (
                        <option key={option.value} title={accessHelp(tr, option)} value={option.value}>
                          {accessLabel(tr, option)}
                        </option>
                      ))}
                    </select>
                    <div className="orgt-account">
                    <MemberAccountCell
                      busy={busyMemberId === member.id}
                      isAdmin={isAdmin}
                      status={member.access === "none" ? "no-access" : !member.email ? "no-email" : statusOf(member)}
                      onGrant={() => giveAccess(member)}
                      onSend={() => sendLink(member)}
                    />
                    </div>
                    </div>
                  </td>
                  <td>
                    {(() => {
                      const status = getHolderStatus(isVipTeam ? vipHolderOf(member) : holderOf(member), volunteerOverrides);
                      if (isVipTeam) {
                        return (
                          <span className="orgt-vip-status" title={tr("Badge VIP, imprimé dans Accréditations › VIP", "VIP badge, printed in Accreditations › VIP")}>
                            <span className="orgb-pill orgb-pill--vip">VIP</span>
                            {status ? <span className={status.className}>{tr(status.label, BADGE_STATUS_EN[status.label] || status.label)}</span> : null}
                          </span>
                        );
                      }
                      return status ? <span className={status.className}>{tr(status.label, BADGE_STATUS_EN[status.label] || status.label)}</span> : <span className="orgt-muted">—</span>;
                    })()}
                  </td>
                  <td className="orgt-center">
                    <input
                      aria-label={tr("Chef d'équipe", "Team lead")}
                      checked={member.lead}
                      type="checkbox"
                      onChange={(event) => updateMember(member.id, { lead: event.target.checked })}
                    />
                  </td>
                  <td className="orgt-center">
                    <button
                      aria-label={tr(`Retirer ${memberDisplayName(member)}`, `Remove ${memberDisplayName(member)}`)}
                      className="ath-icon-btn ath-icon-btn--danger"
                      title={tr("Retirer de l'équipe", "Remove from team")}
                      type="button"
                      onClick={() => updateTeam(selected.id, { members: selected.members.filter((item) => item.id !== member.id) })}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          {isVipTeam ? (
            <VipMemberPanel
              member={selectedMember}
              holder={selectedMember ? vipHolderOf(selectedMember) : null}
              orgHolder={selectedMember ? holderOf(selectedMember) : null}
              status={selectedMember ? getHolderStatus(vipHolderOf(selectedMember), volunteerOverrides) : null}
              onChangeMember={(patch) => updateMember(selectedMember.id, patch)}
            />
          ) : (
          <MemberBadgePanel
            holder={selectedMember ? holderOf(selectedMember) : null}
            member={selectedMember}
            status={selectedMember ? getHolderStatus(holderOf(selectedMember), volunteerOverrides) : null}
            team={selected}
            volunteerRoles={volunteerRoles}
            zones={badgeZones}
            onChangeMember={(patch) => updateMember(selectedMember.id, patch)}
          />
          )}

          {inviteResult ? (
            <div className={`orgt-invite${inviteResult.error || !inviteResult.mailSent ? " orgt-invite--warn" : ""}`}>
              {inviteResult.error ? (
                <span>{inviteResult.error}</span>
              ) : (
                <>
                  <span>
                    {inviteResult.mailSent
                      ? tr(`Lien d'activation envoyé à ${inviteResult.email}.`, `Activation link sent to ${inviteResult.email}.`)
                      : tr(
                          `Invitation créée pour ${inviteResult.name}, mais l'e-mail n'est pas parti : partagez ce lien.`,
                          `Invitation created for ${inviteResult.name}, but the email was not sent: share this link.`,
                        )}{" "}
                    {tr("Valable 7 jours.", "Valid for 7 days.")}
                  </span>
                  <code>{inviteResult.activationUrl}</code>
                  <button className="ath-btn" type="button" onClick={() => navigator.clipboard?.writeText(inviteResult.activationUrl)}>
                    {tr("Copier le lien", "Copy link")}
                  </button>
                </>
              )}
              <button aria-label={tr("Fermer", "Close")} className="ath-icon-btn" type="button" onClick={() => setInviteResult(null)}>
                ✕
              </button>
            </div>
          ) : null}

          <div className="orgt-link">
            <input
              placeholder={tr("Lier un compte existant : nom ou e-mail…", "Link an existing account: name or email…")}
              value={accountSearch}
              onChange={(event) => {
                setAccountSearch(event.target.value);
                if (event.target.value.trim().length < 2) setAccountResults([]);
              }}
            />
            {accountResults.length ? (
              <ul className="orgt-link__results">
                {accountResults.map((user) => (
                  <li key={user.id}>
                    <button type="button" onClick={() => linkAccount(user)}>
                      <strong>{[user.firstName, user.lastName].filter(Boolean).join(" ") || user.email}</strong>
                      <span>{user.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <form className="orgt-add" onSubmit={addMember}>
            <input placeholder={tr("Prénom", "First name")} value={newMember.firstName} onChange={(event) => setNewMember({ ...newMember, firstName: event.target.value })} />
            <input placeholder={tr("Nom", "Last name")} value={newMember.lastName} onChange={(event) => setNewMember({ ...newMember, lastName: event.target.value })} />
            <input
              placeholder={tr("E-mail (facultatif)", "Email (optional)")}
              type="email"
              value={newMember.email}
              onChange={(event) => setNewMember({ ...newMember, email: event.target.value })}
            />
            <select
              aria-label={tr("Accès du nouveau membre", "New member's access")}
              value={newMemberAccess}
              onChange={(event) => setNewMember({ ...newMember, access: event.target.value })}
            >
              {ORGANISATION_ACCESS.map((option) => (
                <option key={option.value} value={option.value}>
                  {accessLabel(tr, option)}
                </option>
              ))}
            </select>
            <button className="ath-btn ath-btn--primary" type="submit">
              {tr("Ajouter", "Add")}
            </button>
          </form>
          <div className="orgt-paste">
            {pasteOpen ? (
              <>
                <textarea
                  autoFocus
                  placeholder={tr(
                    "Collez les lignes depuis Excel : Prénom ⇥ Nom (⇥ rôle, e-mail, téléphone… facultatifs). Une taille collée au nom, ex. « Ewerling (XL) », va dans Taille.",
                    "Paste rows from Excel: First name ⇥ Last name (⇥ role, email, phone… optional). A size attached to the name, e.g. \"Ewerling (XL)\", goes into Size.",
                  )}
                  rows={6}
                  value={pasteText}
                  onChange={(event) => setPasteText(event.target.value)}
                />
                <div className="orgt-paste__bar">
                  <span className="orgt-muted">
                    {pastePreview
                      ? tr(
                          `${pastePreview.toAdd.length} à ajouter dans « ${selected.name} »${pastePreview.duplicates.length ? ` · ${pastePreview.duplicates.length} déjà présent(s)` : ""}`,
                          `${pastePreview.toAdd.length} to add to "${selected.name}"${pastePreview.duplicates.length ? ` · ${pastePreview.duplicates.length} already there` : ""}`,
                        )
                      : tr(
                          "La 3e colonne devient le rôle ; les personnes déjà dans l'équipe sont ignorées.",
                          "The 3rd column becomes the role; people already in the team are skipped.",
                        )}
                  </span>
                  <button className="ath-btn" type="button" onClick={() => { setPasteOpen(false); setPasteText(""); }}>
                    {tr("Annuler", "Cancel")}
                  </button>
                  <button className="ath-btn ath-btn--primary" disabled={pasteBusy || !pastePreview?.toAdd.length} type="button" onClick={addPastedMembers}>
                    {pasteBusy ? tr("Recherche des comptes…", "Looking up accounts…") : tr(`Ajouter ${pastePreview?.toAdd.length || ""}`, `Add ${pastePreview?.toAdd.length || ""}`)}
                  </button>
                </div>
              </>
            ) : (
              <div className="orgt-paste__bar">
                <button className="ath-btn" type="button" onClick={() => { setPasteOpen(true); setPasteResult(""); }}>
                  {tr("Coller une liste", "Paste a list")}
                </button>
                {selected.members.some((member) => !member.email) ? (
                  <button className="ath-btn" disabled={pasteBusy} title={tr("Cherche le compte MyCLIM de chaque membre sans e-mail (même prénom + nom)", "Looks up the MyCLIM account of each member without email (same first + last name)")} type="button" onClick={linkExistingAccounts}>
                    {pasteBusy
                      ? tr("Recherche des comptes…", "Looking up accounts…")
                      : tr(
                          `Relier les comptes (${selected.members.filter((member) => !member.email).length} sans e-mail)`,
                          `Link accounts (${selected.members.filter((member) => !member.email).length} without email)`,
                        )}
                  </button>
                ) : null}
                {pasteResult ? <span className="orgt-muted">{pasteResult}</span> : null}
              </div>
            )}
          </div>
          {tr(
            <p className="orgt-hint">
              Accès <strong>Organisation</strong> : le membre voit son planning, les tâches de son équipe dans le Rétroplanning
              (et peut en changer le statut) et ses décomptes. <strong>Staff FLA</strong> et <strong>LUNEX Student</strong> : rôle gestionnaire, toute la gestion
              sauf le budget. <strong>Kiné</strong> : la page Kiné (créneaux de soins des athlètes), sans candidature bénévole. <strong>Modules</strong> : cochés pour l'équipe, ils s'ajoutent à l'accès de chaque membre qui a
              un compte (ex. <em>Animation</em> pour les speakers) et se retirent quand le membre quitte l'équipe.{" "}
              {isAdmin ? "« Envoyer le lien » crée son compte avec ces droits." : "Seul un admin peut envoyer les liens d'activation."}
            </p>,
            <p className="orgt-hint">
              <strong>Organisation</strong> access: the member sees their planning, their team&apos;s tasks in the Retro-planning
              (and can change their status) and their expense claims. <strong>FLA Staff</strong> and <strong>LUNEX Student</strong>: manager role, all
              management except the budget. <strong>Physio</strong>: the Physio page (athletes' treatment slots), without a volunteer application. <strong>Modules</strong>: ticked for the team, they are added to the access of every member with
              an account (e.g. <em>Commentary</em> for the speakers) and removed when the member leaves the team.{" "}
              {isAdmin ? "\"Send link\" creates their account with these rights." : "Only an admin can send activation links."}
            </p>,
          )}
        </div>
      ) : null}
    </section>
  );
}
