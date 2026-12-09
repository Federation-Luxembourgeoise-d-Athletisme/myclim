import { useMemo, useState } from "react";
import { useTr } from "./use-tr";
import { buildVipFullName } from "./vip-helpers";
import "./vip-invitation-preview.css";

// Invitations VIP : aperçu avant l'envoi (Margot, 09/12/2026). À gauche les
// destinataires, à droite l'e-mail exact tel qu'il partira pour la personne
// choisie. Chaque invité reçoit son propre e-mail, seul en « À » : personne
// ne voit les adresses des autres.

export function VipInvitationPreviewDialog({ invitations, buildMail, sending, onCancel, onSend }) {
  const tr = useTr();
  const [previewId, setPreviewId] = useState(invitations[0]?.id || "");
  const hasEmail = (invitation) => Boolean(String(invitation.email || "").trim());
  const withEmail = invitations.filter(hasEmail);
  const skipped = invitations.length - withEmail.length;
  const resent = withEmail.filter((invitation) => invitation.invitationMailStatus === "sent").length;
  const single = invitations.length === 1;

  const current = invitations.find((invitation) => invitation.id === previewId) || invitations[0];
  const mail = useMemo(() => (current ? buildMail(current) : null), [current, buildMail]);
  const nameOf = (invitation) => buildVipFullName(invitation) || invitation.organization || invitation.email || "—";

  const notes = [
    skipped ? tr(`${skipped} sans e-mail, ignoré(s)`, `${skipped} without e-mail, skipped`) : "",
    resent ? tr(`${resent} déjà invité(s), renvoi`, `${resent} already invited, sent again`) : "",
  ].filter(Boolean);

  return (
    <div className="vmp" role="dialog" aria-modal="true" aria-label={tr("Aperçu de l'invitation", "Invitation preview")}>
      <div className={`vmp__box${single ? " vmp__box--single" : ""}`}>
        <header className="vmp__head">
          <h2>{tr("Aperçu de l'invitation", "Invitation preview")}</h2>
          <button className="vmp__x" type="button" aria-label={tr("Fermer", "Close")} onClick={onCancel} disabled={sending}>×</button>
        </header>

        <div className="vmp__body">
          {single ? null : (
            <nav className="vmp__list" aria-label={tr("Destinataires", "Recipients")}>
              <p className="vmp__list-title">{tr(`Destinataires · ${withEmail.length}`, `Recipients · ${withEmail.length}`)}</p>
              {invitations.map((invitation) => (
                <button
                  key={invitation.id}
                  type="button"
                  className={`vmp__row${invitation.id === current?.id ? " is-active" : ""}${hasEmail(invitation) ? "" : " is-off"}`}
                  onClick={() => setPreviewId(invitation.id)}
                >
                  <span className="vmp__row-name">{nameOf(invitation)}</span>
                  <span className="vmp__row-mail">{hasEmail(invitation) ? invitation.email : tr("Pas d'e-mail", "No e-mail")}</span>
                </button>
              ))}
            </nav>
          )}

          {mail ? (
            <section className="vmp__mail">
              <div className="vmp__fields">
                <div><span>{tr("À", "To")}</span>{mail.to || <em>{tr("pas d'e-mail", "no e-mail")}</em>}</div>
                <div><span>{tr("Objet", "Subject")}</span><strong>{mail.subject}</strong></div>
              </div>
              <iframe className="vmp__frame" title={tr("Contenu de l'e-mail", "E-mail content")} srcDoc={mail.html} sandbox="allow-same-origin" />
            </section>
          ) : null}
        </div>

        <footer className="vmp__foot">
          <p className="vmp__note">
            {single
              ? tr("Envoi individuel à cette seule adresse.", "Sent to this address only.")
              : tr("Chaque invité reçoit son propre e-mail : les adresses des autres restent invisibles.", "Each guest gets their own e-mail: the other addresses stay hidden.")}
            {notes.length ? <span className="vmp__warn"> · {notes.join(" · ")}</span> : null}
          </p>
          <button className="vmp__btn" type="button" onClick={onCancel} disabled={sending}>
            {tr("Annuler", "Cancel")}
          </button>
          <button className="vmp__btn vmp__btn--primary" type="button" disabled={!withEmail.length || sending} onClick={onSend}>
            {sending
              ? tr("Envoi…", "Sending…")
              : single
                ? tr("Envoyer", "Send")
                : tr(`Envoyer ${withEmail.length} invitations`, `Send ${withEmail.length} invitations`)}
          </button>
        </footer>
      </div>
    </div>
  );
}
