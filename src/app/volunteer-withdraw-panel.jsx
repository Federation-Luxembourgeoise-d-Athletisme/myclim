// Encadré « Me désister » de l'espace bénévole. Un bénévole qui ne peut plus
// venir le dit ici (withdrawalRequestedAt / Reason sur sa fiche). Le serveur
// (functions/src/volunteer-withdrawal.js) le retire aussitôt de ses équipes et
// prévient l'organisation : remplaçant à trouver, badge à récupérer.
import { useState } from "react";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/auth-context";
import { useLinksPageSettings } from "../site/site-hooks";
import { deriveVolunteerWorkflowStatus } from "./volunteer-helpers";
import { useVolunteerApplication } from "./volunteer-hooks";
import { useTr } from "./use-tr";

export function VolunteerWithdrawPanel() {
  const tr = useTr();
  const { currentUser } = useAuth();
  const { application } = useVolunteerApplication(currentUser?.uid);
  const { settings } = useLinksPageSettings();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const contactEmail = settings?.contactEmail || "";
  const contactLine = contactEmail ? (
    <>
      {tr("Une question ? Écrivez-nous à ", "Any question? Email us at ")}
      <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
    </>
  ) : null;

  if (!application) {
    return contactLine ? (
      <section className="panel volunteer-withdraw">
        <p className="volunteer-withdraw__text">{contactLine}</p>
      </section>
    ) : null;
  }

  const cancelled = deriveVolunteerWorkflowStatus(application) === "Annulé";
  const requested = Boolean(application.withdrawalRequestedAt);

  async function save(patch) {
    setBusy(true);
    setError("");
    try {
      await updateDoc(doc(db, "volunteerApplications", application.id), { ...patch, updatedAt: serverTimestamp() });
      setOpen(false);
    } catch {
      setError(tr("Impossible d'envoyer la demande pour le moment. Écrivez-nous par e-mail.", "The request could not be sent right now. Please email us."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel volunteer-withdraw">
      <div className="volunteer-withdraw__head">
        <h2>{tr("Vous ne pouvez plus venir ?", "Can't make it anymore?")}</h2>
        {cancelled ? (
          <p className="volunteer-withdraw__text">{tr("Votre désistement est enregistré et vous n'êtes plus dans une équipe. Merci de nous avoir prévenus. Si finalement vous pouvez venir, écrivez-nous.", "Your withdrawal is recorded and you are no longer in a team. Thank you for letting us know. If you can come after all, please email us.")}</p>
        ) : requested ? (
          <p className="volunteer-withdraw__text">
            {tr("Votre désistement est envoyé à l'organisation.", "Your withdrawal has been sent to the organisers.")}
          </p>
        ) : (
          <p className="volunteer-withdraw__text">
            {tr("Prévenez-nous dès que possible : vous serez retiré(e) de votre équipe et nous chercherons un remplaçant.", "Let us know as soon as possible: you will be removed from your team and we will look for a replacement.")}
          </p>
        )}
      </div>

      {!cancelled && !requested && !open ? (
        <button className="button button--danger-soft button--small" type="button" onClick={() => setOpen(true)}>
          {tr("Me désister", "Withdraw")}
        </button>
      ) : null}

      {!cancelled && !requested && open ? (
        <div className="volunteer-withdraw__form">
          <label className="volunteer-withdraw__field">
            <span>{tr("Motif (facultatif)", "Reason (optional)")}</span>
            <textarea rows={2} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </label>
          <div className="volunteer-withdraw__actions">
            <button
              className="button button--danger-soft button--small"
              type="button"
              disabled={busy}
              onClick={() => save({ withdrawalRequestedAt: serverTimestamp(), withdrawalReason: reason.trim() })}
            >
              {busy ? tr("Envoi…", "Sending…") : tr("Confirmer mon désistement", "Confirm my withdrawal")}
            </button>
            <button className="button button--secondary button--small" type="button" disabled={busy} onClick={() => setOpen(false)}>
              {tr("Annuler", "Cancel")}
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
      {contactLine ? <p className="volunteer-withdraw__contact">{contactLine}</p> : null}
    </section>
  );
}
