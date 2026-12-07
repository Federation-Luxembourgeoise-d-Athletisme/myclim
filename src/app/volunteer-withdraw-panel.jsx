// Encadré « Me désister » de l'espace bénévole. Un bénévole qui ne peut plus
// venir n'avait aucun moyen de le dire (ni bouton, ni contact) : il envoie ici
// une demande, enregistrée sur sa fiche (withdrawalRequestedAt / Reason). Les
// admins reçoivent une notification et voient la demande dans la liste des
// bénévoles, où ils confirment avec « Désister ».
import { useState } from "react";
import { deleteField, doc, serverTimestamp, updateDoc } from "firebase/firestore";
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
          <p className="volunteer-withdraw__text">{tr("Votre désistement est enregistré. Merci de nous avoir prévenus.", "Your withdrawal is recorded. Thank you for letting us know.")}</p>
        ) : requested ? (
          <p className="volunteer-withdraw__text">
            {tr("Votre demande de désistement a été envoyée à l'organisation. Elle sera confirmée sous peu.", "Your withdrawal request was sent to the organisers. It will be confirmed shortly.")}
          </p>
        ) : (
          <p className="volunteer-withdraw__text">
            {tr("Prévenez-nous dès que possible : nous pourrons vous remplacer dans votre équipe.", "Let us know as soon as possible so we can replace you in your team.")}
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

      {!cancelled && requested ? (
        <button
          className="button button--secondary button--small"
          type="button"
          disabled={busy}
          onClick={() => save({ withdrawalRequestedAt: deleteField(), withdrawalReason: deleteField() })}
        >
          {tr("Finalement je viens : annuler ma demande", "I can come after all: cancel my request")}
        </button>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
      {contactLine ? <p className="volunteer-withdraw__contact">{contactLine}</p> : null}
    </section>
  );
}
