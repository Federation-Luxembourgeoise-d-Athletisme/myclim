// Panneau « Personne sans candidature » (Affectations) : la création est
// dans direct-assignment.js.
import { useEffect, useState } from "react";
import { useTr } from "./use-tr";
import { searchUserAccounts } from "./organisation-hooks";
import { LEAD_ROLE, MEMBER_ROLE, createDirectMember, findActiveUserByEmail } from "./direct-assignment";

const EMPTY = { firstName: "", lastName: "", email: "", teamName: "", memberRole: LEAD_ROLE };

// canInvite : admin ou gestionnaire — envoie le lien d'activation (rôles bénévoles seulement).
// initialTeamName : équipe déjà choisie (ouvert depuis une équipe).
function DirectTeamLeadPanel({ teams, editionId, canInvite, syncTeams, syncProfile, onClose, initialTeamName = "" }) {
  const tr = useTr();
  const [form, setForm] = useState({ ...EMPTY, teamName: initialTeamName });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  // Compte MyCLIM déjà existant pour l'e-mail saisi : on le relie, sans lien.
  const [account, setAccount] = useState({ email: "", user: null });
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState([]);
  const typedEmail = form.email.trim().toLowerCase();
  const existingUser = account.email === typedEmail ? account.user : null;
  const checking = /^\S+@\S+\.\S+$/.test(typedEmail) && account.email !== typedEmail;

  useEffect(() => {
    if (!/^\S+@\S+\.\S+$/.test(typedEmail)) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      findActiveUserByEmail(typedEmail)
        .then((user) => !cancelled && setAccount({ email: typedEmail, user }))
        .catch(() => !cancelled && setAccount({ email: typedEmail, user: null }));
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [typedEmail]);

  useEffect(() => {
    if (search.trim().length < 2) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchUserAccounts(search)
        .then((users) => !cancelled && setMatches(users))
        .catch(() => !cancelled && setMatches([]));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search]);

  function pickAccount(user) {
    const email = String(user.email || "").toLowerCase();
    setForm({ ...form, firstName: user.firstName || "", lastName: user.lastName || "", email });
    setAccount({ email, user });
    setSearch("");
    setMatches([]);
  }

  async function submit(event) {
    event.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim() || !form.teamName) {
      setResult({ tone: "error", text: tr("Prénom, nom, e-mail et équipe sont nécessaires.", "First name, last name, e-mail and team are required.") });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const outcome = await createDirectMember(
        { ...form, editionId, canInvite },
        { teams: syncTeams, profile: syncProfile },
      );
      const who = `${form.firstName.trim()} ${form.lastName.trim()}`;
      const isLead = form.memberRole === LEAD_ROLE;
      const asFr = `${isLead ? "chef d'équipe" : "bénévole"} de ${form.teamName}`;
      const asEn = `${isLead ? "team lead" : "volunteer"} in ${form.teamName}`;
      const mail = form.email.trim().toLowerCase();
      if (outcome.linked) {
        setResult({
          tone: "success",
          text: tr(
            `${who} : ${asFr} (compte existant, aucun e-mail envoyé).${isLead ? " « Mon équipe » est disponible à sa prochaine connexion." : ""}`,
            `${who}: ${asEn} (existing account, no e-mail sent).${isLead ? " “My team” is available at their next login." : ""}`,
          ),
        });
      } else if (outcome.invited) {
        setResult({
          tone: outcome.mailSent ? "success" : "warning",
          text: outcome.mailSent
            ? tr(`${who} : ${asFr}. Lien d'activation envoyé à ${mail} (valable 7 jours).`, `${who}: ${asEn}. Activation link sent to ${mail} (valid 7 days).`)
            : tr(`${who} : ${asFr}, mais l'e-mail n'est pas parti : partagez ce lien.`, `${who}: ${asEn}, but the e-mail did not go out: share this link.`),
          link: outcome.activationUrl,
        });
      } else {
        setResult({ tone: "warning", text: tr(`${who} : ${asFr}. Un admin doit lui envoyer le lien d'activation (Utilisateurs & rôles › Inviter).`, `${who}: ${asEn}. An admin must send the activation link (Users & roles › Invite).`) });
      }
      setForm({ ...EMPTY, teamName: initialTeamName });
    } catch (createError) {
      console.error(createError);
      setResult({
        tone: "error",
        text:
          createError.message === "already-applied"
            ? tr("Cette personne a déjà une fiche bénévole cette année : ajoutez-la depuis la carte de l'équipe ci-dessous.", "This person already has a volunteer file this year: add them from the team card below.")
            : tr("La fiche n'a pas pu être créée. Réessayez dans un instant.", "The file could not be created. Try again in a moment."),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="assign-lead" onSubmit={submit}>
      <div className="assign-lead__head">
        <strong>{tr("Personne sans candidature", "Person without application")}</strong>
        <span>{tr("Sa fiche bénévole est créée déjà affectée : pas de formulaire à remplir.", "Their volunteer file is created already assigned: no form to fill in.")}</span>
        <button aria-label={tr("Fermer", "Close")} className="assign-lead__close" type="button" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="assign-lead__search">
        <input
          aria-label={tr("Chercher un compte existant", "Search an existing account")}
          placeholder={tr("Déjà un compte MyCLIM ? Cherchez son nom ou son e-mail…", "Already a MyCLIM account? Search their name or e-mail…")}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            if (event.target.value.trim().length < 2) setMatches([]);
          }}
        />
        {matches.length ? (
          <ul className="assign-lead__results">
            {matches.map((user) => (
              <li key={user.id}>
                <button type="button" onClick={() => pickAccount(user)}>
                  <strong>{[user.firstName, user.lastName].filter(Boolean).join(" ") || user.email}</strong>
                  <span>{user.email}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="assign-lead__fields">
        <input aria-label={tr("Prénom", "First name")} placeholder={tr("Prénom", "First name")} value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} />
        <input aria-label={tr("Nom", "Last name")} placeholder={tr("Nom", "Last name")} value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
        <input aria-label="E-mail" placeholder="E-mail" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <select aria-label={tr("Fonction", "Function")} value={form.memberRole} onChange={(event) => setForm({ ...form, memberRole: event.target.value })}>
          <option value={LEAD_ROLE}>{tr("Chef d'équipe", "Team lead")}</option>
          <option value={MEMBER_ROLE}>{tr("Bénévole", "Volunteer")}</option>
        </select>
        <select aria-label={tr("Équipe", "Team")} value={form.teamName} onChange={(event) => setForm({ ...form, teamName: event.target.value })}>
          <option value="">{tr("Équipe…", "Team…")}</option>
          {teams.map((team) => (
            <option key={team.id} value={team.roleName}>
              {team.roleName}
            </option>
          ))}
        </select>
        <button className="button button--primary" disabled={busy || checking} type="submit">
          {busy
            ? tr("Enregistrement…", "Saving…")
            : existingUser
              ? form.memberRole === LEAD_ROLE
                ? tr("Nommer chef d'équipe", "Make team lead")
                : tr("Affecter", "Assign")
              : canInvite
                ? tr("Créer et envoyer le lien", "Create and send link")
                : tr("Créer la fiche", "Create file")}
        </button>
      </div>
      {typedEmail && !checking ? (
        <p className="assign-lead__hint">
          {existingUser
            ? tr(
                `Compte existant (${[existingUser.firstName, existingUser.lastName].filter(Boolean).join(" ") || existingUser.email}) : la personne est affectée directement, sans lien ni e-mail.`,
                `Existing account (${[existingUser.firstName, existingUser.lastName].filter(Boolean).join(" ") || existingUser.email}): the person is assigned directly, no link or e-mail.`,
              )
            : canInvite
              ? tr("Pas encore de compte avec cet e-mail : un lien d'activation lui sera envoyé.", "No account with this e-mail yet: an activation link will be sent.")
              : tr("Pas encore de compte avec cet e-mail : un admin devra lui envoyer le lien d'activation.", "No account with this e-mail yet: an admin will need to send the activation link.")}
        </p>
      ) : null}
      {result ? (
        <p className={`assign-status assign-status--${result.tone}`}>
          {result.text}
          {result.link ? (
            <>
              {" "}
              <code className="assign-lead__link">{result.link}</code>{" "}
              <button className="button button--secondary" type="button" onClick={() => navigator.clipboard?.writeText(result.link)}>
                {tr("Copier", "Copy")}
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </form>
  );
}

export { DirectTeamLeadPanel };
