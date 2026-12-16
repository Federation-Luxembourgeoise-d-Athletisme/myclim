import { getAppBaseUrl } from "./app-url";
import { buildVipGreeting } from "./vip-greeting";
import { buildVipParkingHtml, buildVipParkingText } from "./vip-parking";

function getMailFunctionUrl() {
  const env = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};
  const configuredUrl = String(env.VITE_MAIL_FUNCTION_URL || "").trim();
  return configuredUrl || "/.netlify/functions/send-transactional-mail";
}

function getMailRequestTimeoutMs() {
  const env = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};
  const configuredTimeout = Number(env.VITE_MAIL_REQUEST_TIMEOUT_MS || 8000);
  return Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 8000;
}

function getMeetingLogoUrl() {
  return `${getAppBaseUrl()}/cmcm-logo.png`;
}

function englishBox(content) {
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:8px 0 24px 0;border-collapse:collapse;">
      <tr>
        <td style="padding:20px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:16px;">
          <p style="margin:0 0 14px 0;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#6a7890;">English</p>
          ${content}
        </td>
      </tr>
    </table>`;
}

// hidePlatformFooter : pas de mention « MyCLIM volunteer platform » en pied de
// mail pour les invités VIP (Margot, 15/12/2026).
export function buildBrandedEmailShell({ title, preheader, content, hidePlatformFooter = false }) {
  return `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${title}</title>
      </head>
      <body style="margin:0;padding:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#10233f;">
        <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7fb;padding:24px 12px;">
          <tr>
            <td align="center">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border-radius:24px;overflow:hidden;">
                <tr>
                  <td style="background:linear-gradient(135deg,#0d6fb8 0%,#e30d25 100%);padding:32px 32px 24px 32px;text-align:center;">
                    <img src="${getMeetingLogoUrl()}" alt="CMCM Luxembourg Indoor Meeting" width="200" height="81" style="display:block;width:200px;max-width:100%;height:auto;margin:0 auto 16px auto;border:0;" />
                    <p style="margin:0;color:#dcecff;font-size:13px;letter-spacing:1.5px;text-transform:uppercase;">CMCM Luxembourg Indoor Meeting</p>
                    <h1 style="margin:12px 0 0 0;color:#ffffff;font-size:28px;line-height:1.2;">${title}</h1>
                  </td>
                </tr>
                <tr>
                  <td style="padding:32px;">
                    ${content}
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 32px 32px 32px;">
                    <p style="margin:0;padding-top:20px;border-top:1px solid #dbe4f0;color:#5d6b82;font-size:13px;line-height:1.6;">
                      CMCM Luxembourg Indoor Meeting${hidePlatformFooter ? "" : `<br />
                      MyCLIM volunteer platform`}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;
}

export async function enqueueTransactionalMail(payload) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), getMailRequestTimeoutMs());
  let response;

  try {
    response = await fetch(getMailFunctionUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Le service mail n'a pas répondu assez vite.");
    }

    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    let errorMessage = "Impossible d'envoyer le mail pour le moment.";

    try {
      const data = await response.json();
      errorMessage = data?.error || errorMessage;
    } catch {
      // Ignore parsing failures and use the default message.
    }

    throw new Error(errorMessage);
  }
}

// ─── Invitation admin ────────────────────────────────────────────────────────

// Invitation : on ne connaît pas la langue de la personne invitée, le message
// est donc en français puis en anglais (Margot, 12/11/2026 : les bénévoles et
// chefs d'équipe ne parlent pas tous français).
const INVITATION_ROLE_EN = [
  ["Chef d'équipe", "Team leader"],
  ["Bénévole", "Volunteer"],
  ["Membre de l'organisation", "Organisation member"],
  ["Gestionnaire", "Manager"],
];

function invitationRolesInEnglish(text) {
  return INVITATION_ROLE_EN.reduce((value, [fr, en]) => value.split(fr).join(en), text);
}

export function buildInvitationMail({ email, firstName, roles, activationUrl }) {
  const name = String(firstName || "").trim();
  const roleLabels = Array.isArray(roles) && roles.length ? roles.join(", ") : "Accès plateforme";
  const roleLabelsEn = Array.isArray(roles) && roles.length ? invitationRolesInEnglish(roles.join(", ")) : "Platform access";
  const paragraph = 'style="margin:0 0 14px 0;font-size:16px;line-height:1.7;"';
  const rolesBox = (text) => `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:14px 18px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:12px;font-size:15px;line-height:1.6;">
              ${text}
            </td>
          </tr>
        </table>`;

  return {
    type: "admin-invitation",
    to: email,
    subject: "Votre invitation MyCLIM / Your MyCLIM invitation",
    body: `Bonjour${name ? ` ${name}` : ""},

Un compte MyCLIM a été créé pour vous avec les accès suivants : ${roleLabels}.
Cliquez sur le lien ci-dessous pour activer votre compte et choisir votre mot de passe (valable 7 jours) :
${activationUrl}

---

Hello${name ? ` ${name}` : ""},

A MyCLIM account has been created for you with the following access: ${roleLabelsEn}.
Click the link below to activate your account and choose your password (valid for 7 days):
${activationUrl}

À bientôt / See you soon,
L'équipe CMCM Luxembourg Indoor Meeting / The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Votre invitation MyCLIM / Your MyCLIM invitation",
      preheader: "Activez votre compte MyCLIM / Activate your MyCLIM account.",
      content: `
        <p ${paragraph}>Bonjour${name ? ` ${name}` : ""},</p>
        <p ${paragraph}>Un compte <strong>MyCLIM</strong> a été créé pour vous avec les accès suivants&nbsp;:</p>
        ${rolesBox(roleLabels)}
        <p ${paragraph}>Activez votre compte et choisissez votre mot de passe avec le bouton ci-dessous. Ce lien est valable <strong>7 jours</strong>.</p>
        <hr style="border:0;border-top:1px solid #e3e9ef;margin:22px 0;" />
        <p ${paragraph}>Hello${name ? ` ${name}` : ""},</p>
        <p ${paragraph}>A <strong>MyCLIM</strong> account has been created for you with the following access:</p>
        ${rolesBox(roleLabelsEn)}
        <p ${paragraph}>Activate your account and choose your password with the button below. This link is valid for <strong>7 days</strong>.</p>
        <p style="margin:10px 0 28px 0;">
          <a href="${activationUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:999px;font-weight:700;font-size:15px;">
            Activer mon compte / Activate my account →
          </a>
        </p>
        <p style="margin:0 0 8px 0;font-size:13px;color:#5d6b82;">
          Si le bouton ne fonctionne pas, copiez ce lien / If the button does not work, copy this link:<br />
          <a href="${activationUrl}" style="color:#0f5f9c;word-break:break-all;">${activationUrl}</a>
        </p>
        <p style="margin:24px 0 0 0;font-size:15px;line-height:1.7;">
          À bientôt / See you soon,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting / The CMCM Luxembourg Indoor Meeting team</strong>
        </p>
      `,
    }),
  };
}

// ─── Compte créé (tous parcours) ────────────────────────────────────────────

export function buildAccountCreatedMail({ firstName, email }) {
  const displayName = String(firstName || "").trim() || "bonjour";
  const loginUrl = `${getAppBaseUrl()}/login`;

  return {
    type: "account-created",
    to: email,
    subject: "Votre compte MyCLIM a été créé / Your MyCLIM account has been created",
    body: `Bonjour ${displayName},

Merci d'avoir créé votre compte sur MyCLIM.

Vous retrouverez toutes les informations vous concernant durant le CMCM Luxembourg Indoor Meeting 2027 directement sur votre espace MyCLIM.

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

Hello ${displayName},

Thank you for creating your account on MyCLIM.

You will find all information about your participation in the CMCM Luxembourg Indoor Meeting 2027 directly in your MyCLIM space.

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Bienvenue sur MyCLIM",
      preheader: "Votre compte MyCLIM est prêt / Your MyCLIM account is ready.",
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour ${displayName},</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Merci d'avoir créé votre compte sur <strong>MyCLIM</strong>.
        </p>
        <p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">
          Vous retrouverez toutes les informations vous concernant durant le
          <strong>CMCM Luxembourg Indoor Meeting 2027</strong> directement sur votre espace MyCLIM.
        </p>
        <p style="margin:0 0 28px 0;">
          <a href="${loginUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Accéder à MyCLIM
          </a>
        </p>
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">Hello ${displayName},</p>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">
            Thank you for creating your account on <strong>MyCLIM</strong>.
          </p>
          <p style="margin:0;font-size:16px;line-height:1.7;">
            You will find all information about your participation in the
            <strong>CMCM Luxembourg Indoor Meeting 2027</strong> directly in your MyCLIM space.
          </p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// Keep old name as alias for backward compatibility
export function buildVolunteerAccountCreatedMail({ firstName, email }) {
  return buildAccountCreatedMail({ firstName, email });
}

// ─── Module bénévole complété ────────────────────────────────────────────────

export function buildVolunteerModuleCompletedMail({
  email,
  firstName,
  missionPreferences,
  availability,
  status,
}) {
  const displayName = String(firstName || "").trim() || "bonjour";
  const appUrl = `${getAppBaseUrl()}/app`;
  const prefList = Array.isArray(missionPreferences) && missionPreferences.length
    ? missionPreferences.join(", ")
    : "Not specified / Non renseigné";
  const prefListEn = Array.isArray(missionPreferences) && missionPreferences.length
    ? missionPreferences.join(", ")
    : "Not specified";
  const prefListFr = Array.isArray(missionPreferences) && missionPreferences.length
    ? missionPreferences.join(", ")
    : "Non renseigné";
  const availList = Array.isArray(availability) && availability.length
    ? availability.join(", ")
    : "Non renseigné";
  const availListEn = Array.isArray(availability) && availability.length
    ? availability.join(", ")
    : "Not specified";
  const statusLabel = status || "Candidature reçue";

  return {
    type: "volunteer-module-completed",
    to: email,
    subject: "Votre dossier bénévole MyCLIM a été enregistré / Your volunteer application has been saved",
    body: `Bonjour ${displayName},

Votre dossier bénévole a bien été enregistré sur MyCLIM.

Statut : ${statusLabel}
Préférences de mission : ${prefListFr}
Disponibilités : ${availList}

Vous retrouverez toutes les informations vous concernant durant le CMCM Luxembourg Indoor Meeting 2027 directement sur votre espace MyCLIM.

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

Hello ${displayName},

Your volunteer application has been saved on MyCLIM.

Status: ${statusLabel}
Mission preferences: ${prefListEn}
Availability: ${availListEn}

You will find all information about your participation in the CMCM Luxembourg Indoor Meeting 2027 directly in your MyCLIM space.

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Dossier bénévole enregistré",
      preheader: "Votre candidature bénévole a bien été reçue / Your volunteer application has been received.",
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour ${displayName},</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Votre <strong>dossier bénévole</strong> a bien été enregistré sur MyCLIM.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 28px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:20px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:16px;">
              <p style="margin:0 0 6px 0;font-size:14px;"><strong>Statut</strong></p>
              <p style="margin:0 0 16px 0;font-size:16px;">${statusLabel}</p>
              <p style="margin:0 0 6px 0;font-size:14px;"><strong>Préférences de mission</strong></p>
              <p style="margin:0 0 16px 0;font-size:16px;">${prefListFr}</p>
              <p style="margin:0 0 6px 0;font-size:14px;"><strong>Disponibilités</strong></p>
              <p style="margin:0;font-size:16px;">${availList}</p>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 28px 0;">
          <a href="${appUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Accéder à MyCLIM
          </a>
        </p>
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">Hello ${displayName},</p>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">
            Your <strong>volunteer application</strong> has been saved on MyCLIM.
          </p>
          <p style="margin:0 0 6px 0;font-size:14px;"><strong>Status</strong></p>
          <p style="margin:0 0 12px 0;font-size:16px;">${statusLabel}</p>
          <p style="margin:0 0 6px 0;font-size:14px;"><strong>Mission preferences</strong></p>
          <p style="margin:0 0 12px 0;font-size:16px;">${prefListEn}</p>
          <p style="margin:0 0 6px 0;font-size:14px;"><strong>Availability</strong></p>
          <p style="margin:0;font-size:16px;">${availListEn}</p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// ─── Module pré-programme complété ──────────────────────────────────────────

export function buildPreProgramAccountCreatedMail({ parentFirstName, parentEmail, children }) {
  const displayName = String(parentFirstName || "").trim() || "bonjour";
  const appUrl = `${getAppBaseUrl()}/app`;

  const childSummaryFr = Array.isArray(children) && children.length
    ? children.map((child) => {
        const childName = [child.firstName, child.lastName].filter(Boolean).join(" ").trim();
        return child.requestType === "porte_panier"
          ? `- ${childName} : demande porte-panier`
          : `- ${childName} : ${child.requestedEvent || "pré-programme"}`;
      }).join("\n")
    : "- Aucun enfant enregistré";

  const childSummaryEn = Array.isArray(children) && children.length
    ? children.map((child) => {
        const childName = [child.firstName, child.lastName].filter(Boolean).join(" ").trim();
        return child.requestType === "porte_panier"
          ? `- ${childName}: basket carrier request`
          : `- ${childName}: ${child.requestedEvent || "pre-programme"}`;
      }).join("\n")
    : "- No child registered";

  const childRows = Array.isArray(children) && children.length
    ? children.map((child) => {
        const childName = [child.firstName, child.lastName].filter(Boolean).join(" ").trim();
        const request = child.requestType === "porte_panier"
          ? "Porte-panier"
          : child.requestedEvent || "Pré-programme";
        return `<tr>
          <td style="padding:8px 0;border-bottom:1px solid #dbe4f0;font-size:15px;">${childName}</td>
          <td style="padding:8px 0;border-bottom:1px solid #dbe4f0;font-size:15px;text-align:right;">${request}</td>
        </tr>`;
      }).join("")
    : `<tr><td colspan="2" style="padding:8px 0;font-size:15px;color:#5d6b82;">Aucun enfant enregistré</td></tr>`;

  return {
    type: "preprogram-account-created",
    to: parentEmail,
    subject: "Votre dossier pré-programme MyCLIM a été enregistré / Your pre-programme application has been saved",
    body: `Bonjour ${displayName},

Merci d'avoir créé votre compte sur MyCLIM.
Votre dossier pré-programme a bien été enregistré.

Demandes reçues :
${childSummaryFr}

Vous retrouverez toutes les informations vous concernant durant le CMCM Luxembourg Indoor Meeting 2027 directement sur votre espace MyCLIM.

Bon à savoir : l'adulte qui accompagne chaque enfant a une entrée offerte pour le meeting, remise au moment où il dépose l'enfant.

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

Hello ${displayName},

Thank you for creating your account on MyCLIM.
Your pre-programme application has been saved.

Requests received:
${childSummaryEn}

You will find all information about your participation in the CMCM Luxembourg Indoor Meeting 2027 directly in your MyCLIM space.

Good to know: the adult accompanying each child gets a free entry to the meeting, handed over when the child is dropped off.

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Dossier pré-programme enregistré",
      preheader: "Votre compte parent MyCLIM est prêt / Your MyCLIM parent account is ready.",
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour ${displayName},</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Merci d'avoir créé votre compte sur <strong>MyCLIM</strong>.
          Votre <strong>dossier pré-programme</strong> a bien été enregistré.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 28px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:20px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:16px;">
              <p style="margin:0 0 14px 0;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#6a7890;">Demandes reçues</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                ${childRows}
              </table>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#1d6b38;">Bon à savoir : l'adulte qui accompagne chaque enfant a une entrée offerte pour le meeting, remise au moment où il dépose l'enfant.</p>
        <p style="margin:0 0 28px 0;">
          <a href="${appUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Accéder à MyCLIM
          </a>
        </p>
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">Hello ${displayName},</p>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">
            Thank you for creating your account on <strong>MyCLIM</strong>.
            Your <strong>pre-programme application</strong> has been saved.
          </p>
          <p style="margin:0 0 8px 0;font-size:14px;letter-spacing:1.4px;text-transform:uppercase;color:#6a7890;">Requests received</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            ${childRows}
          </table>
          <p style="margin:12px 0 0 0;font-size:16px;line-height:1.7;">
            You will find all information about your participation in the
            <strong>CMCM Luxembourg Indoor Meeting 2027</strong> directly in your MyCLIM space.
          </p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// ─── Courses nationales pré-programme ───────────────────────────────────────

export function buildNationalRaceRegistrationMail({ firstName, email, events }) {
  const displayName = String(firstName || "").trim() || "bonjour";
  const appUrl = `${getAppBaseUrl()}/app/mon-inscription`;
  const eventList = Array.isArray(events) && events.length ? events.join(" + ") : "-";

  return {
    type: "national-race-registration",
    to: email,
    subject: "Votre inscription aux courses nationales a été reçue / Your national race entry has been received",
    body: `Bonjour ${displayName},

Votre demande pour les courses nationales du pré-programme a bien été reçue (${eventList}).

Les courses nationales sont pilotées par la commission des athlètes : la sélection se fait sur base des performances, avec priorité aux licenciés luxembourgeois. Vous verrez la décision dans votre espace MyCLIM. Si vous êtes retenu(e), l'organisation se charge de votre engagement et vous recontactera.

Bon à savoir : une entrée adulte offerte pour le meeting vous est remise à votre arrivée.

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

Hello ${displayName},

Your entry request for the pre-programme national races has been received (${eventList}).

The national races are run by the athletes' commission: selection is based on performance, with priority given to Luxembourg licence holders. You will see the decision in your MyCLIM space. If selected, the organisers handle your entry and will contact you.

Good to know: you will receive a free adult entry to the meeting when you arrive.

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Demande reçue",
      preheader: "Courses nationales du pré-programme / Pre-programme national races",
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour ${displayName},</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Votre demande pour les <strong>courses nationales du pré-programme</strong> a bien été reçue : <strong>${eventList}</strong>.
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Les courses nationales sont pilotées par la <strong>commission des athlètes</strong> : la sélection se fait sur base des performances, avec priorité aux licenciés luxembourgeois.
          Si vous êtes retenu(e), l'organisation se charge de votre engagement et vous recontactera.
        </p>
        <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#1d6b38;">Bon à savoir : une entrée adulte offerte pour le meeting vous est remise à votre arrivée.</p>
        <p style="margin:0 0 28px 0;">
          <a href="${appUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Suivre ma demande
          </a>
        </p>
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">Hello ${displayName},</p>
          <p style="margin:0;font-size:16px;line-height:1.7;">
            Your entry request for the <strong>pre-programme national races</strong> has been received: <strong>${eventList}</strong>.
            The national races are run by the <strong>athletes' commission</strong>: selection is based on performance, with priority given to Luxembourg licence holders.
            If selected, the organisers handle your entry and will contact you.
          </p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

export function buildNationalRaceGuardianMail({ guardianFirstName, guardianEmail, athleteName, events }) {
  const displayName = String(guardianFirstName || "").trim() || "bonjour";
  const eventList = Array.isArray(events) && events.length ? events.join(" + ") : "-";

  return {
    type: "national-race-guardian-info",
    to: guardianEmail,
    subject: `Inscription de ${athleteName} aux courses nationales / ${athleteName}'s national race entry`,
    body: `Bonjour ${displayName},

${athleteName} s'est inscrit(e) aux courses nationales du pré-programme du CMCM Luxembourg Indoor Meeting (${eventList}) et vous a indiqué(e) comme représentant légal ayant donné son accord.

Si vous n'avez pas donné cet accord, merci de répondre à ce message : la demande sera annulée.

L'équipe CMCM Luxembourg Indoor Meeting

---

Hello ${displayName},

${athleteName} has entered the pre-programme national races of the CMCM Luxembourg Indoor Meeting (${eventList}) and named you as the legal guardian who gave consent.

If you did not give this consent, please reply to this email and the request will be cancelled.

The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Accord parental",
      preheader: `${athleteName} — courses nationales / national races`,
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour ${displayName},</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          <strong>${athleteName}</strong> s'est inscrit(e) aux courses nationales du pré-programme (<strong>${eventList}</strong>)
          et vous a indiqué(e) comme représentant légal ayant donné son accord.
        </p>
        <p style="margin:0 0 24px 0;font-size:16px;line-height:1.7;">
          Si vous n'avez pas donné cet accord, merci de répondre à ce message : la demande sera annulée.
        </p>
        ${englishBox(`
          <p style="margin:0;font-size:16px;line-height:1.7;">
            <strong>${athleteName}</strong> has entered the pre-programme national races (<strong>${eventList}</strong>)
            and named you as the legal guardian who gave consent. If you did not, please reply to this email and the request will be cancelled.
          </p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// ─── Affectation bénévole ────────────────────────────────────────────────────

// otherTeams : les autres équipes du bénévole, [{ name, role }], quand il est
// dans plusieurs équipes.
export function buildVolunteerRoleAssignmentMail({ email, firstName, assignedRole, teamRole, otherTeams = [] }) {
  const displayName = String(firstName || "").trim() || "bonjour";
  const appUrl = `${getAppBaseUrl()}/app`;
  const othersText = (Array.isArray(otherTeams) ? otherTeams : [])
    .filter((team) => team?.name)
    .map((team) => `${team.name} (${team.role || "Bénévole"})`)
    .join(", ");
  const othersLine = (label) => (othersText ? `\n${label}: ${othersText}` : "");
  const othersHtml = (label) =>
    othersText
      ? `<p style="margin:16px 0 6px 0;font-size:14px;"><strong>${label}</strong></p><p style="margin:0;font-size:16px;">${othersText}</p>`
      : "";

  return {
    type: "volunteer-role-assigned",
    to: email,
    subject: "Votre affectation bénévole MyCLIM / Your volunteer assignment",
    body: `Bonjour ${displayName},

Une affectation vient d'être préparée pour vous sur MyCLIM.

Rôle principal : ${assignedRole || "À confirmer"}
Fonction : ${teamRole || "Bénévole"}${othersLine("Autres équipes ")}

Connectez-vous à votre espace MyCLIM pour consulter les détails de mission et les informations utiles.

${appUrl}

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

Hello ${displayName},

A volunteer assignment has been prepared for you on MyCLIM.

Main role: ${assignedRole || "To be confirmed"}
Function: ${teamRole || "Volunteer"}${othersLine("Other teams")}

Log in to your MyCLIM space to view your mission details and useful information.

${appUrl}

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Votre affectation bénévole",
      preheader: "Une affectation a été préparée pour vous / An assignment has been prepared for you.",
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour ${displayName},</p>
        <p style="margin:0 0 22px 0;font-size:16px;line-height:1.7;">
          Une <strong>affectation bénévole</strong> vient d'être préparée pour vous sur MyCLIM.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 28px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:20px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:16px;">
              <p style="margin:0 0 10px 0;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#6a7890;">Votre mission</p>
              <p style="margin:0 0 6px 0;font-size:14px;"><strong>Rôle principal</strong></p>
              <p style="margin:0 0 16px 0;font-size:16px;">${assignedRole || "À confirmer"}</p>
              <p style="margin:0 0 6px 0;font-size:14px;"><strong>Fonction</strong></p>
              <p style="margin:0;font-size:16px;">${teamRole || "Bénévole"}</p>
              ${othersHtml("Autres équipes")}
            </td>
          </tr>
        </table>
        <p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">
          Connectez-vous à votre espace MyCLIM pour consulter les détails de mission et les informations utiles.
        </p>
        <p style="margin:0 0 28px 0;">
          <a href="${appUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Accéder à MyCLIM
          </a>
        </p>
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">Hello ${displayName},</p>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">
            A <strong>volunteer assignment</strong> has been prepared for you on MyCLIM.
          </p>
          <p style="margin:0 0 6px 0;font-size:14px;"><strong>Main role</strong></p>
          <p style="margin:0 0 12px 0;font-size:16px;">${assignedRole || "To be confirmed"}</p>
          <p style="margin:0 0 6px 0;font-size:14px;"><strong>Function</strong></p>
          <p style="margin:0 0 12px 0;font-size:16px;">${teamRole || "Volunteer"}</p>
          ${othersHtml("Other teams")}
          <p style="margin:0;font-size:16px;line-height:1.7;">
            Log in to your MyCLIM space to view your mission details and useful information.
          </p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// Texte libre (modifié dans Équipes bénévoles avant l'envoi) mis en page :
// paragraphes, liens cliquables, partie anglaise dans son encadré.
function plainTextToHtml(text) {
  const escape = (value) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return String(text || "")
    .trim()
    .split(/\n\s*\n/)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => {
      const inner = escape(paragraph.trim())
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0d6fb8;font-weight:700;">$1</a>')
        .replace(/\n/g, "<br />");
      return `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">${inner}</p>`;
    })
    .join("");
}

export function buildVolunteerAssignmentMailFromText({ email, subject, bodyFr, bodyEn }) {
  return {
    type: "volunteer-role-assigned",
    to: email,
    subject,
    body: [bodyFr, bodyEn].filter((part) => String(part || "").trim()).join("\n\n---\n\n"),
    html: buildBrandedEmailShell({
      title: "Votre affectation bénévole",
      preheader: "Une affectation a été préparée pour vous / An assignment has been prepared for you.",
      content: `${plainTextToHtml(bodyFr)}${String(bodyEn || "").trim() ? englishBox(plainTextToHtml(bodyEn)) : ""}`,
    }),
  };
}

// ─── Pré-programme U14 ───────────────────────────────────────────────────────

function formatMailDate(value, locale) {
  const date = value?.toDate?.() || (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// Libellés des courses U12/U14 (« U14 Filles - 60 m ») pour la partie anglaise.
function translateU14RaceLabel(raceLabel) {
  return String(raceLabel || "").replace(/Filles/g, "Girls").replace(/Garçons/g, "Boys");
}

export function escapeMailHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Mail envoyé au parent quand l'équipe U12/U14 retient son enfant (course ou
// porte-panier) : il doit confirmer dans « Mes enfants ». Le message rappelle
// le jour, le lieu, l'entrée offerte de l'accompagnant et les infos
// pratiques saisies dans le module (onglet Infos pratiques).
function buildU14AcceptanceMail({
  kind,
  parentEmail,
  parentFirstName,
  childName,
  raceLabel,
  eventDate,
  venue,
  editionYear,
  practicalInfo,
  confirmationDeadline,
}) {
  const appUrl = `${getAppBaseUrl()}/app/mes-enfants`;
  const isBasket = kind === "basket";
  const year = editionYear || "2027";
  const meetingName = `CMCM Luxembourg Indoor Meeting ${year}`;
  const greetingFr = parentFirstName ? `Bonjour ${parentFirstName},` : "Bonjour,";
  const greetingEn = parentFirstName ? `Hello ${parentFirstName},` : "Hello,";
  const roleFr = isBasket ? "Porte-panier" : raceLabel;
  const roleEn = isBasket ? "Basket carrier" : translateU14RaceLabel(raceLabel);
  const dateFr = formatMailDate(eventDate, "fr-LU");
  const dateEn = formatMailDate(eventDate, "en-GB");
  const place = venue || "Coque, Luxembourg";
  const practical = String(practicalInfo || "").trim();

  const introFr = isBasket
    ? `Bonne nouvelle : ${childName} est retenu(e) comme porte-panier pour le ${meetingName}.`
    : `Bonne nouvelle : ${childName} est retenu(e) pour le ${roleFr} du pré-programme du ${meetingName}.`;
  const introEn = isBasket
    ? `Good news: ${childName} has been selected as a basket carrier for the ${meetingName}.`
    : `Good news: ${childName} has been selected for the ${roleEn} of the ${meetingName} pre-programme.`;
  const deadlineFr = formatMailDate(confirmationDeadline, "fr-LU");
  const deadlineEn = formatMailDate(confirmationDeadline, "en-GB");
  const confirmFr = `Merci de confirmer sa participation ${deadlineFr ? `avant le ${deadlineFr}` : "dès que possible"} dans votre espace MyCLIM, rubrique « Mes enfants » : la place lui est réservée jusqu'à cette date, et d'autres enfants attendent sur liste d'attente. Si votre enfant ne peut finalement pas venir, indiquez-le au même endroit pour libérer la place.`;
  const confirmEn = `Please confirm their participation ${deadlineEn ? `by ${deadlineEn}` : "as soon as possible"} in your MyCLIM space, under "My children": the place is reserved for your child until then, and other children are on the waiting list. If your child can no longer come, say so in the same place to free the place.`;
  const entryFr = "L'adulte qui accompagne l'enfant a une entrée offerte pour le meeting, remise au moment où il dépose l'enfant.";
  const entryEn = "The adult accompanying the child gets a free entry to the meeting, handed over when the child is dropped off.";

  const detailRowsFr = [
    ["Enfant", childName],
    [isBasket ? "Rôle" : "Course", roleFr],
    ["Date", dateFr || "communiquée prochainement"],
    ["Lieu", place],
    ...(deadlineFr ? [["À confirmer avant le", deadlineFr]] : []),
  ];
  const detailRowsEn = [
    ["Child", childName],
    [isBasket ? "Role" : "Race", roleEn],
    ["Date", dateEn || "to be announced"],
    ["Venue", place],
    ...(deadlineEn ? [["Confirm by", deadlineEn]] : []),
  ];
  const detailsText = (rows, separator) => rows.map(([label, value]) => `${label}${separator}${value}`).join("\n");
  const detailsHtml = (rows) =>
    rows
      .map(
        ([label, value]) => `<tr>
          <td style="padding:6px 0;font-size:14px;color:#5d6b82;width:90px;vertical-align:top;">${label}</td>
          <td style="padding:6px 0;font-size:16px;font-weight:700;">${escapeMailHtml(value)}</td>
        </tr>`,
      )
      .join("");

  return {
    type: isBasket ? "u14-basket-accepted" : "u14-confirmation-request",
    to: parentEmail,
    subject: isBasket
      ? `${childName} est retenu(e) comme porte-panier – à confirmer / Selected as basket carrier – please confirm`
      : `${childName} est retenu(e) pour le ${roleFr} – à confirmer / Selected for the pre-programme – please confirm`,
    body: `${greetingFr}

${introFr}

${detailsText(detailRowsFr, " : ")}

${confirmFr}
${appUrl}

${entryFr}
${practical ? `\nInformations pratiques :\n${practical}\n` : ""}
À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

${greetingEn}

${introEn}

${detailsText(detailRowsEn, ": ")}

${confirmEn}
${appUrl}

${entryEn}

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: isBasket ? "Place retenue — porte-panier" : "Place retenue — pré-programme",
      preheader: `${introFr} / ${introEn}`,
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(greetingFr)}</p>
        <p style="margin:0 0 20px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(introFr)}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:16px 20px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:16px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${detailsHtml(detailRowsFr)}</table>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 20px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(confirmFr)}</p>
        <p style="margin:0 0 24px 0;">
          <a href="${appUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Confirmer la participation
          </a>
        </p>
        <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#1d6b38;">${escapeMailHtml(entryFr)}</p>
        ${
          practical
            ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:16px 20px;background:#fff8e6;border:1px solid #f3dfa8;border-radius:16px;">
              <p style="margin:0 0 8px 0;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#8a5a00;">Informations pratiques</p>
              <p style="margin:0;font-size:15px;line-height:1.7;white-space:pre-line;">${escapeMailHtml(practical)}</p>
            </td>
          </tr>
        </table>`
            : ""
        }
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(greetingEn)}</p>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(introEn)}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 12px 0;">${detailsHtml(detailRowsEn)}</table>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(confirmEn)}</p>
          <p style="margin:0;font-size:15px;line-height:1.7;color:#1d6b38;">${escapeMailHtml(entryEn)}</p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

export function buildU14PreprogramAcceptanceMail(params) {
  return buildU14AcceptanceMail({ ...params, kind: "race" });
}

export function buildU14BasketAcceptanceMail(params) {
  return buildU14AcceptanceMail({ ...params, kind: "basket" });
}


// Invitation à une place protégée : lien personnel vers le formulaire déjà
// rempli. La famille choisit la course et complète ses coordonnées.
export function buildU14ProtectedInviteMail({ parentEmail, childName, club, inviteUrl, deadline, eventDate, venue, editionYear }) {
  const meetingName = `CMCM Luxembourg Indoor Meeting ${editionYear || "2027"}`;
  const deadlineDate = deadline ? new Date(`${deadline}T12:00:00`) : null;
  const deadlineFr = formatMailDate(deadlineDate, "fr-LU");
  const deadlineEn = formatMailDate(deadlineDate, "en-GB");
  const dateFr = formatMailDate(eventDate, "fr-LU");
  const dateEn = formatMailDate(eventDate, "en-GB");
  const place = venue || "Coque, Luxembourg";
  const textFr = `Bonjour,

${childName}${club ? ` (${club})` : ""} est invité(e) à courir au pré-programme du ${meetingName}${dateFr ? `, le ${dateFr}` : ""} (${place}). Une place lui est réservée.

Pour la confirmer, complétez l'inscription avant le ${deadlineFr || "date indiquée"} avec ce lien personnel : vous choisissez la course (60 m, ou 60 m / 1000 m en U14) et indiquez vos coordonnées. L'inscription vaut confirmation.

${inviteUrl}

Sans inscription à cette date, la place est rendue aux autres enfants.
L'adulte qui accompagne l'enfant a une entrée offerte pour le meeting, remise au moment où il dépose l'enfant.`;
  const textEn = `Hello,

${childName}${club ? ` (${club})` : ""} is invited to race in the ${meetingName} pre-programme${dateEn ? ` on ${dateEn}` : ""} (${place}). A place is reserved for your child.

To confirm it, complete the registration by ${deadlineEn || "the stated date"} with this personal link: you choose the race (60 m, or 60 m / 1000 m for U14) and give your details. Registering confirms the place.

${inviteUrl}

Without a registration by that date, the place goes back to other children.
The adult accompanying the child gets a free entry to the meeting, handed over when the child is dropped off.`;

  return {
    type: "u14-protected-invitation",
    to: parentEmail,
    subject: `${childName} : une place vous est réservée au pré-programme / A place is reserved for your child`,
    body: `${textFr}\n\nÀ bientôt,\nL'équipe CMCM Luxembourg Indoor Meeting\n\n---\n\n${textEn}\n\nSee you soon,\nThe CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Une place vous est réservée",
      preheader: `${childName} — pré-programme ${meetingName}`,
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">Bonjour,</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          <strong>${escapeMailHtml(childName)}</strong>${club ? ` (${escapeMailHtml(club)})` : ""} est invité(e) à courir au pré-programme du
          <strong>${meetingName}</strong>${dateFr ? `, le <strong>${dateFr}</strong>` : ""} (${escapeMailHtml(place)}). Une place lui est réservée.
        </p>
        <p style="margin:0 0 22px 0;font-size:16px;line-height:1.7;">
          Pour la confirmer, complétez l'inscription <strong>avant le ${deadlineFr || "date indiquée"}</strong> : vous choisissez la course et indiquez vos coordonnées. L'inscription vaut confirmation.
        </p>
        <p style="margin:0 0 24px 0;">
          <a href="${inviteUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Confirmer la place
          </a>
        </p>
        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.7;color:#5d6b82;">Sans inscription à cette date, la place est rendue aux autres enfants.</p>
        <p style="margin:0 0 24px 0;font-size:15px;line-height:1.7;color:#1d6b38;">L'adulte qui accompagne l'enfant a une entrée offerte pour le meeting, remise au moment où il dépose l'enfant.</p>
        ${englishBox(`
          <p style="margin:0;font-size:16px;line-height:1.7;">
            <strong>${escapeMailHtml(childName)}</strong> is invited to race in the ${meetingName} pre-programme${dateEn ? ` on <strong>${dateEn}</strong>` : ""}.
            Complete the registration <strong>by ${deadlineEn || "the stated date"}</strong> with the button above to confirm the reserved place; you choose the race.
            The adult accompanying the child gets a free entry, handed over when the child is dropped off.
          </p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// « Merci, tout est ok » : envoyé quand la famille a confirmé la place
// (place générale confirmée dans « Mes enfants », ou place protégée prise
// avec le lien d'invitation), avec les informations pratiques.
export function buildU14ParticipationConfirmedMail({
  parentEmail,
  parentFirstName,
  childName,
  raceLabel,
  isBasket,
  eventDate,
  venue,
  editionYear,
  practicalInfo,
}) {
  const meetingName = `CMCM Luxembourg Indoor Meeting ${editionYear || "2027"}`;
  const roleFr = isBasket ? "porte-panier" : raceLabel;
  const roleEn = isBasket ? "basket carrier" : translateU14RaceLabel(raceLabel);
  const dateFr = formatMailDate(eventDate, "fr-LU");
  const dateEn = formatMailDate(eventDate, "en-GB");
  const place = venue || "Coque, Luxembourg";
  const practical = String(practicalInfo || "").trim();
  const greetingFr = parentFirstName ? `Bonjour ${parentFirstName},` : "Bonjour,";
  const greetingEn = parentFirstName ? `Hello ${parentFirstName},` : "Hello,";
  const introFr = `Merci, la participation de ${childName} est confirmée : tout est en ordre. ${isBasket ? "Rôle" : "Course"} : ${roleFr}${dateFr ? `, le ${dateFr}` : ""} (${place}).`;
  const introEn = `Thank you, ${childName}'s participation is confirmed: everything is in order. ${isBasket ? "Role" : "Race"}: ${roleEn}${dateEn ? `, on ${dateEn}` : ""} (${place}).`;
  const entryFr = "L'adulte qui accompagne l'enfant a une entrée offerte pour le meeting, remise au moment où il dépose l'enfant.";
  const entryEn = "The adult accompanying the child gets a free entry to the meeting, handed over when the child is dropped off.";
  const appUrl = `${getAppBaseUrl()}/app/mes-enfants`;

  return {
    type: "u14-participation-confirmed",
    to: parentEmail,
    subject: `Participation confirmée : ${childName} / Participation confirmed`,
    body: `${greetingFr}

${introFr}

${practical ? `Informations pratiques :\n${practical}\n\n` : "Les informations pratiques vous seront envoyées et resteront visibles dans votre espace MyCLIM.\n\n"}${entryFr}

Si votre enfant ne peut finalement pas venir, indiquez-le dans « Mes enfants » pour libérer la place : ${appUrl}

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting

---

${greetingEn}

${introEn}

${entryEn}

If your child can no longer come, say so under "My children" to free the place: ${appUrl}

See you soon,
The CMCM Luxembourg Indoor Meeting team`,
    html: buildBrandedEmailShell({
      title: "Participation confirmée",
      preheader: `${introFr} / ${introEn}`,
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(greetingFr)}</p>
        <p style="margin:0 0 20px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(introFr)}</p>
        ${
          practical
            ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:16px 20px;background:#fff8e6;border:1px solid #f3dfa8;border-radius:16px;">
              <p style="margin:0 0 8px 0;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#8a5a00;">Informations pratiques</p>
              <p style="margin:0;font-size:15px;line-height:1.7;white-space:pre-line;">${escapeMailHtml(practical)}</p>
            </td>
          </tr>
        </table>`
            : `<p style="margin:0 0 20px 0;font-size:15px;line-height:1.7;">Les informations pratiques vous seront envoyées et resteront visibles dans votre espace MyCLIM.</p>`
        }
        <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#1d6b38;">${escapeMailHtml(entryFr)}</p>
        <p style="margin:0 0 24px 0;font-size:14px;line-height:1.7;color:#5d6b82;">
          Si votre enfant ne peut finalement pas venir, indiquez-le dans <a href="${appUrl}">« Mes enfants »</a> pour libérer la place.
        </p>
        ${englishBox(`
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(greetingEn)}</p>
          <p style="margin:0 0 12px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(introEn)}</p>
          <p style="margin:0;font-size:15px;line-height:1.7;color:#1d6b38;">${escapeMailHtml(entryEn)}</p>
        `)}
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

export function buildVipInvitationMail({
  civility,
  email,
  firstName,
  greetingLabel,
  invitationUrl,
  language,
  lastName,
}) {
  const invitationLanguage = String(language || "fr").trim().toLowerCase() === "en" ? "en" : "fr";
  const vipUrl = String(invitationUrl || `${getAppBaseUrl()}/vip`).trim();
  const greetingWithComma = buildVipGreeting({ civility, firstName, lastName, greetingLabel, language: invitationLanguage });
  // Date et lieu (date ajoutée par Margot le 15/12/2026).
  const meetingPlaceFr = "le dimanche 17 janvier 2027, à la Coque, à Luxembourg";
  const meetingPlaceEn = "on Sunday 17 January 2027 at the Coque in Luxembourg";

  return {
    type: "vip-invitation",
    to: email,
    // Pour l'aperçu avant envoi (ignoré par le service mail).
    greeting: greetingWithComma,
    subject:
      invitationLanguage === "en"
        ? "VIP Invitation - CMCM Luxembourg Indoor Meeting"
        : "Invitation VIP - CMCM Luxembourg Indoor Meeting",
    body:
      invitationLanguage === "en"
        ? `${greetingWithComma}

The Luxembourg Athletics Federation is delighted to invite you to the CMCM Luxembourg Indoor Meeting.

The meeting will take place ${meetingPlaceEn}.
We would be pleased to welcome you for this major athletics event.

Doors open from 2:00 PM.
Please use the main entrance of the Arena, then go to the VIP desk.
The pre-programme starts at 2:41 PM and the international programme at 4:08 PM.

VIP tours at 2:15 PM:
At 2:15 PM, we offer you an exclusive guided tour of about 40 minutes, to choose from two options: "The Coque as you've never seen it", to discover the venue, or "Behind the scenes of the meeting", to see how the event works from the inside. You can choose your tour (or no tour) in the confirmation form.

${buildVipParkingText("en")}

Website: https://www.cmcm-luxembourg-indoor-meeting.lu

Please confirm your attendance using the link below:
${vipUrl}

Your invitation is valid for you, one companion and one child, whom you can add in the same form (children also need an entry). For more children, please contact events@fla.lu.

We look forward to welcoming you,
The CMCM Luxembourg Indoor Meeting team`
        : `${greetingWithComma}

La Fédération Luxembourgeoise d'Athlétisme est heureuse de vous inviter au CMCM Luxembourg Indoor Meeting.

Le meeting se déroulera ${meetingPlaceFr}.
Nous serions ravis de vous accueillir à cette occasion pour partager ensemble ce grand rendez-vous de l'athlétisme.

Les portes ouvrent à partir de 14h00.
Entrée par la porte principale de l'Arena, puis rendez-vous au bureau VIP.
Le pré-programme commencera à 14h41 et le programme international à 16h08.

Visites VIP à 14h15 :
À 14h15, nous vous proposons une visite guidée exclusive d'environ 40 minutes, au choix : « La Coque comme vous ne l'avez jamais vue », pour découvrir le bâtiment, ou « Les coulisses du meeting », pour découvrir l'envers du décor de l'événement. Vous choisissez votre visite (ou aucune) dans le formulaire de confirmation.

${buildVipParkingText("fr")}

Site internet : https://www.cmcm-luxembourg-indoor-meeting.lu

Merci de bien vouloir confirmer votre présence via le lien ci-dessous :
${vipUrl}

Votre invitation est valable pour vous, un accompagnant et un enfant, à ajouter dans le même formulaire (les enfants ont aussi besoin d'une entrée). Pour plus d'enfants, merci de contacter events@fla.lu.

À bientôt,
L'équipe CMCM Luxembourg Indoor Meeting`,
    html: buildBrandedEmailShell({
      hidePlatformFooter: true,
      title: invitationLanguage === "en" ? "VIP Invitation" : "Invitation VIP",
      preheader:
        invitationLanguage === "en"
          ? "Confirm your attendance for the CMCM Luxembourg Indoor Meeting."
          : "Confirmez votre présence au CMCM Luxembourg Indoor Meeting.",
      // Texte justifié (Margot, 15/12/2026) : le div englobant s'applique
      // aussi au bloc parking.
      content: `<div style="text-align:justify;">${
        invitationLanguage === "en"
          ? `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${greetingWithComma}</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          The <strong>Luxembourg Athletics Federation</strong> is delighted to invite you to the
          <strong>CMCM Luxembourg Indoor Meeting</strong>.
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          The meeting will take place <strong>${meetingPlaceEn}</strong>. We would be pleased to welcome you for this major athletics event.
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Doors open from <strong>2:00 PM</strong>.<br />
          Please use the <strong>main entrance of the Arena</strong>, then go to the <strong>VIP desk</strong>.<br />
          The pre-programme starts at <strong>2:41 PM</strong> and the international programme at <strong>4:08 PM</strong>.
        </p>
        <p style="margin:0 0 6px 0;font-size:16px;line-height:1.7;"><strong>VIP tours at 2:15 PM</strong></p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          At <strong>2:15 PM</strong>, we offer you an <strong>exclusive guided tour</strong> of about <strong>40 minutes</strong>, to choose from two options:
          <strong>“The Coque as you've never seen it”</strong>, to discover the venue, or <strong>“Behind the scenes of the meeting”</strong>, to see how the event works from the inside.
          You can choose your tour (or no tour) in the confirmation form.
        </p>
        ${buildVipParkingHtml("en")}
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Website:
          <a href="https://www.cmcm-luxembourg-indoor-meeting.lu" style="color:#0f5f9c;">
            www.cmcm-luxembourg-indoor-meeting.lu
          </a>
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Please confirm your attendance through the VIP form below. Your invitation is valid for you, one companion and one child (children also need an entry). For more children, please contact <a href="mailto:events@fla.lu">events@fla.lu</a>.
        </p>
        <p style="margin:0 0 28px 0;">
          <a href="${vipUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Confirm my attendance
          </a>
        </p>
        <p style="margin:0;font-size:15px;line-height:1.7;">
          Best regards,<br />
          <strong>The CMCM Luxembourg Indoor Meeting team</strong>
        </p>
      `
          : `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${greetingWithComma}</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          La <strong>Fédération Luxembourgeoise d'Athlétisme</strong> est heureuse de vous inviter au
          <strong>CMCM Luxembourg Indoor Meeting</strong>.
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Le meeting se déroulera <strong>${meetingPlaceFr}</strong>. Nous serions ravis de vous accueillir à cette occasion pour partager ensemble ce grand rendez-vous de l'athlétisme.
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Les portes ouvrent à partir de <strong>14h00</strong>.<br />
          Entrée par la <strong>porte principale de l'Arena</strong>, puis rendez-vous au <strong>bureau VIP</strong>.<br />
          Le pré-programme commencera à <strong>14h41</strong> et le programme international à <strong>16h08</strong>.
        </p>
        <p style="margin:0 0 6px 0;font-size:16px;line-height:1.7;"><strong>Visites VIP à 14h15</strong></p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          À <strong>14h15</strong>, nous vous proposons une <strong>visite guidée exclusive</strong> d'environ <strong>40 minutes</strong>, au choix :
          <strong>« La Coque comme vous ne l'avez jamais vue »</strong>, pour découvrir le bâtiment, ou <strong>« Les coulisses du meeting »</strong>, pour découvrir l'envers du décor de l'événement.
          Vous choisissez votre visite (ou aucune) dans le formulaire de confirmation.
        </p>
        ${buildVipParkingHtml("fr")}
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Site internet :
          <a href="https://www.cmcm-luxembourg-indoor-meeting.lu" style="color:#0f5f9c;">
            www.cmcm-luxembourg-indoor-meeting.lu
          </a>
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Merci de confirmer votre présence via le formulaire VIP ci-dessous. Votre invitation est valable pour vous, un accompagnant et un enfant (les enfants ont aussi besoin d'une entrée). Pour plus d'enfants, merci de contacter <a href="mailto:events@fla.lu">events@fla.lu</a>.
        </p>
         <p style="margin:0 0 28px 0;">
          <a href="${vipUrl}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">
            Confirmer ma présence
          </a>
        </p>
        <p style="margin:0;font-size:15px;line-height:1.7;">
          À bientôt,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `
      }</div>`,
    }),
  };
}

export function buildVipRegistrationConfirmationMail({ email, firstName, language }) {
  const confirmationLanguage = String(language || "fr").trim().toLowerCase();
  const displayName = String(firstName || "").trim();
  const appGreeting =
    confirmationLanguage === "en"
      ? displayName
        ? `Dear ${displayName},`
        : "Hello,"
      : confirmationLanguage === "de"
        ? displayName
          ? `Hallo ${displayName},`
          : "Hallo,"
        : displayName
          ? `Bonjour ${displayName},`
          : "Bonjour,";
  const vipUrl = `${getAppBaseUrl()}/vip`;

  if (confirmationLanguage === "en") {
    return {
      type: "vip-registration-confirmation",
      to: email,
      subject: "VIP registration confirmed - CMCM Luxembourg Indoor Meeting",
      body: `${appGreeting}

Your VIP registration for the CMCM Luxembourg Indoor Meeting has been recorded successfully.

Doors open from 2:00 PM.
Please use the main entrance of the Arena, then go to the VIP desk.
Tours start at 2:15 PM and last around 40 minutes.
The pre-programme starts at 2:41 PM and the international programme at 4:08 PM.

${buildVipParkingText("en")}

Website: https://www.cmcm-luxembourg-indoor-meeting.lu

If needed, you can use the following link again:
${vipUrl}

We look forward to welcoming you,
The CMCM Luxembourg Indoor Meeting team`,
      html: buildBrandedEmailShell({
        hidePlatformFooter: true,
        title: "VIP Registration Confirmed",
        preheader: "Your VIP registration has been recorded.",
        content: `
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${appGreeting}</p>
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
            Your VIP registration for the <strong>CMCM Luxembourg Indoor Meeting</strong> has been recorded successfully.
          </p>
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
            Doors open from <strong>2:00 PM</strong>.<br />
            Please use the <strong>main entrance of the Arena</strong>, then go to the <strong>VIP desk</strong>.<br />
            Tours start at <strong>2:15 PM</strong> and last around <strong>40 minutes</strong>.<br />
            The pre-programme starts at <strong>2:41 PM</strong> and the international programme at <strong>4:08 PM</strong>.
          </p>
        ${buildVipParkingHtml("en")}
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Website:
          <a href="https://www.cmcm-luxembourg-indoor-meeting.lu" style="color:#0f5f9c;">
            www.cmcm-luxembourg-indoor-meeting.lu
          </a>
        </p>
        <p style="margin:0;font-size:15px;line-height:1.7;">
          Best regards,<br />
          <strong>The CMCM Luxembourg Indoor Meeting team</strong>
          </p>
        `,
      }),
    };
  }

  if (confirmationLanguage === "de") {
    return {
      type: "vip-registration-confirmation",
      to: email,
      subject: "VIP-Anmeldung bestätigt - CMCM Luxembourg Indoor Meeting",
      body: `${appGreeting}

Ihre VIP-Anmeldung für das CMCM Luxembourg Indoor Meeting wurde erfolgreich gespeichert.

Einlass ab 14:00 Uhr.
Eingang über den Haupteingang der Arena, danach bitte zum VIP-Schalter.
Die Führungen beginnen um 14:15 Uhr und dauern etwa 40 Minuten.
Das Vorprogramm beginnt um 14:41 Uhr, das internationale Programm um 16:08 Uhr.

${buildVipParkingText("de")}

Website: https://www.cmcm-luxembourg-indoor-meeting.lu

Bei Bedarf können Sie folgenden Link erneut verwenden:
${vipUrl}

Wir freuen uns darauf, Sie begrüßen zu dürfen,
Das Team des CMCM Luxembourg Indoor Meeting`,
      html: buildBrandedEmailShell({
        hidePlatformFooter: true,
        title: "VIP-Anmeldung bestätigt",
        preheader: "Ihre VIP-Anmeldung wurde gespeichert.",
        content: `
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${appGreeting}</p>
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
            Ihre VIP-Anmeldung für das <strong>CMCM Luxembourg Indoor Meeting</strong> wurde erfolgreich gespeichert.
          </p>
          <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
            Einlass ab <strong>14:00 Uhr</strong>.<br />
            Eingang über den <strong>Haupteingang der Arena</strong>, danach bitte zum <strong>VIP-Schalter</strong>.<br />
            Die Führungen beginnen um <strong>14:15 Uhr</strong> und dauern etwa <strong>40 Minuten</strong>.<br />
            Das Vorprogramm beginnt um <strong>14:41 Uhr</strong>, das internationale Programm um <strong>16:08 Uhr</strong>.
          </p>
        ${buildVipParkingHtml("de")}
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Website:
          <a href="https://www.cmcm-luxembourg-indoor-meeting.lu" style="color:#0f5f9c;">
            www.cmcm-luxembourg-indoor-meeting.lu
          </a>
        </p>
        <p style="margin:0;font-size:15px;line-height:1.7;">
          Mit freundlichen Grüßen,<br />
          <strong>Das Team des CMCM Luxembourg Indoor Meeting</strong>
          </p>
        `,
      }),
    };
  }

  return {
    type: "vip-registration-confirmation",
    to: email,
    subject: "Confirmation d'inscription VIP - CMCM Luxembourg Indoor Meeting",
    body: `${appGreeting}

Votre inscription VIP pour le CMCM Luxembourg Indoor Meeting a bien été enregistrée.

Les portes ouvrent à partir de 14h00.
Entrée par la porte principale de l'Arena, puis rendez-vous au bureau VIP.
Les visites commencent à 14h15 et durent environ 40 min.
Le pré-programme commencera à 14h41 et le programme international à 16h08.

${buildVipParkingText("fr")}

Site internet : https://www.cmcm-luxembourg-indoor-meeting.lu

Au plaisir de vous accueillir,
L'équipe du CMCM Luxembourg Indoor Meeting`,
    html: buildBrandedEmailShell({
      hidePlatformFooter: true,
      title: "Inscription VIP confirmée",
      preheader: "Votre inscription VIP a bien été enregistrée.",
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${appGreeting}</p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Votre inscription VIP pour le <strong>CMCM Luxembourg Indoor Meeting</strong> a bien été enregistrée.
        </p>
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Les portes ouvrent à partir de <strong>14h00</strong>.<br />
          Entrée par la <strong>porte principale de l'Arena</strong>, puis rendez-vous au <strong>bureau VIP</strong>.<br />
          Les visites commencent à <strong>14h15</strong> et durent environ <strong>40 min</strong>.<br />
          Le pré-programme commencera à <strong>14h41</strong> et le programme international à <strong>16h08</strong>.
        </p>
        ${buildVipParkingHtml("fr")}
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">
          Site internet :
          <a href="https://www.cmcm-luxembourg-indoor-meeting.lu" style="color:#0f5f9c;">
            www.cmcm-luxembourg-indoor-meeting.lu
          </a>
        </p>
        <p style="margin:0;font-size:15px;line-height:1.7;">
          Au plaisir de vous accueillir,<br />
          <strong>L'équipe du CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// ─── Communiqué / annonce presse ────────────────────────────────────────────

export function buildPressAnnouncementMail({ email, name, subject, body }) {
  const displayName = String(name || "").trim();
  const greeting = displayName ? `Bonjour ${displayName},` : "Bonjour,";
  const htmlBody = String(body || "")
    .split(/\n\n+/)
    .map((para) => `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">${para.replace(/\n/g, "<br />")}</p>`)
    .join("");
  const plainBody = String(body || "");

  return {
    type: "press-announcement",
    to: email,
    subject: String(subject || "").trim() || "CMCM Luxembourg Indoor Meeting — Information presse",
    body: `${greeting}\n\n${plainBody}\n\nL'équipe CMCM Luxembourg Indoor Meeting`,
    html: buildBrandedEmailShell({
      title: String(subject || "Information presse").trim(),
      preheader: String(body || "").slice(0, 100).replace(/\n/g, " "),
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${greeting}</p>
        ${htmlBody}
        <p style="margin:24px 0 0 0;font-size:15px;line-height:1.7;">
          Cordialement,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>
      `,
    }),
  };
}

// ─── Accréditation presse ────────────────────────────────────────────────────

// Contact de l'équipe pour toutes les questions presse (même adresse que les
// autres rôles, cf. events@fla.lu).
const PRESS_CONTACT_EMAIL = "events@fla.lu";
const PRESS_MEDIA_CODE_URL =
  "https://ebu.ch/news/2026/06/new-ebu-guidelines-tackle-harmful-stereotypes-in-women-s-athletics-coverage";

// Briefing photographes obligatoire le jour du meeting (Plan Com 2027 :
// « Photographer Briefing », dimanche 14:00–14:15). Seulement dans le mail des
// photographes acceptés, pas des journalistes. À ajuster ici si l'horaire change.
const PHOTOGRAPHER_BRIEFING_TIME = "14:00 – 14:15";
const PHOTOGRAPHER_BRIEFING_PLACE_FR = "salle photographes";
const PHOTOGRAPHER_BRIEFING_PLACE_EN = "photographers' room";

const MAIL_P = "margin:0 0 18px 0;font-size:16px;line-height:1.7;";
const MAIL_P_EN = "margin:0 0 12px 0;font-size:16px;line-height:1.7;";
const MAIL_LABEL = "margin:0 0 6px 0;font-size:14px;";
const MAIL_VALUE = "margin:0 0 16px 0;font-size:16px;";
const MAIL_VALUE_LAST = "margin:0;font-size:16px;";

function pressGreeting(firstName) {
  const name = escapeMailHtml(String(firstName || "").trim());
  return {
    fr: name ? `Bonjour ${name},` : "Bonjour,",
    en: name ? `Hello ${name},` : "Hello,",
  };
}

function pressTypeLabels(requestType) {
  const isPhotographer = requestType === "photographer";
  return {
    typeFr: isPhotographer ? "Photographe" : "Presse",
    typeEn: isPhotographer ? "Photographer" : "Press",
    zonesFr: isPhotographer ? "Mixed Zone et Infield" : "Mixed Zone",
    zonesEn: isPhotographer ? "Mixed Zone and Infield" : "Mixed Zone",
  };
}

function pressInfoBox(rows) {
  const cells = rows
    .map(([label, value], index) => `
              <p style="${MAIL_LABEL}"><strong>${label}</strong></p>
              <p style="${index === rows.length - 1 ? MAIL_VALUE_LAST : MAIL_VALUE}">${value}</p>`)
    .join("");
  return `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 28px 0;border-collapse:collapse;">
          <tr>
            <td style="padding:20px;background:#f6f9fc;border:1px solid #dbe4f0;border-radius:16px;">${cells}
            </td>
          </tr>
        </table>`;
}

const PRESS_SIGNATURE_HTML = `
        <p style="margin:0;font-size:15px;line-height:1.7;">
          Cordialement / Kind regards,<br />
          <strong>L'équipe CMCM Luxembourg Indoor Meeting</strong>
        </p>`;

const PRESS_SIGNATURE_TEXT = `Cordialement / Kind regards,
L'équipe CMCM Luxembourg Indoor Meeting`;

export function buildPressRegistrationConfirmationMail({ email, firstName, requestType }) {
  const hello = pressGreeting(firstName);
  const helloText = {
    fr: String(firstName || "").trim() ? `Bonjour ${String(firstName).trim()},` : "Bonjour,",
    en: String(firstName || "").trim() ? `Hello ${String(firstName).trim()},` : "Hello,",
  };
  const { typeFr, typeEn, zonesFr, zonesEn } = pressTypeLabels(requestType);
  const contactLink = `<a href="mailto:${PRESS_CONTACT_EMAIL}">${PRESS_CONTACT_EMAIL}</a>`;

  return {
    type: "press-registration-confirmation",
    to: email,
    subject: "Demande d'accréditation presse reçue / Press accreditation request received",
    body: `${helloText.fr}

Votre demande d'accréditation presse a bien été reçue et est en cours d'examen.

Type de demande : ${typeFr}
Zones d'accès (si acceptée) : ${zonesFr}
Code de conduite médias : EBU Sport « Raising the Bar », accepté

Vous recevrez une réponse par e-mail dans les prochains jours. Pour toute question : ${PRESS_CONTACT_EMAIL}

---

${helloText.en}

Your press accreditation request has been received and is under review.

Request type: ${typeEn}
Access zones (if accepted): ${zonesEn}
Media code of conduct: EBU Sport "Raising the Bar", accepted

You will receive an answer by e-mail within the next few days. Any question: ${PRESS_CONTACT_EMAIL}

${PRESS_SIGNATURE_TEXT}`,
    html: buildBrandedEmailShell({
      title: "Demande d'accréditation presse",
      preheader: "Votre demande d'accréditation presse a bien été reçue / Your press accreditation request has been received.",
      content: `
        <p style="${MAIL_P}">${hello.fr}</p>
        <p style="${MAIL_P}">
          Votre <strong>demande d'accréditation presse</strong> a bien été reçue et est en cours d'examen.
        </p>
        ${pressInfoBox([
          ["Type de demande", typeFr],
          ["Zones d'accès (si acceptée)", zonesFr],
          ["Code de conduite médias", "EBU Sport « Raising the Bar », accepté"],
          ["Statut", "En cours d'examen"],
        ])}
        <p style="${MAIL_P}">
          Vous recevrez une réponse par e-mail dans les prochains jours. Pour toute question : ${contactLink}.
        </p>
        ${englishBox(`
          <p style="${MAIL_P_EN}">${hello.en}</p>
          <p style="${MAIL_P_EN}">
            Your <strong>press accreditation request</strong> has been received and is under review.
          </p>
          <p style="${MAIL_LABEL}"><strong>Request type</strong></p>
          <p style="${MAIL_VALUE}">${typeEn}</p>
          <p style="${MAIL_LABEL}"><strong>Access zones (if accepted)</strong></p>
          <p style="${MAIL_VALUE}">${zonesEn}</p>
          <p style="${MAIL_LABEL}"><strong>Media code of conduct</strong></p>
          <p style="${MAIL_VALUE}">EBU Sport "Raising the Bar", accepted</p>
          <p style="${MAIL_LABEL}"><strong>Status</strong></p>
          <p style="${MAIL_VALUE}">Under review</p>
          <p style="margin:0;font-size:16px;line-height:1.7;">
            You will receive an answer by e-mail within the next few days. Any question: ${contactLink}.
          </p>
        `)}
        ${PRESS_SIGNATURE_HTML}
      `,
    }),
  };
}

// Décision sur une demande presse. eventDate / venue viennent de l'édition
// active (Statistiques › Éditions), comme pour les mails U14 : rien n'est
// écrit en dur ici. Le badge se retire à l'accueil Staff de la Coque
// (accueil bénévoles, juges et presse, cf. plan de la Coque).
export function buildPressRegistrationDecisionMail({
  email,
  firstName,
  requestType,
  decision,
  rejectionComment,
  eventDate,
  venue,
  editionYear,
}) {
  const hello = pressGreeting(firstName);
  const plainName = String(firstName || "").trim();
  const helloText = { fr: plainName ? `Bonjour ${plainName},` : "Bonjour,", en: plainName ? `Hello ${plainName},` : "Hello," };
  const { typeFr, typeEn, zonesFr, zonesEn } = pressTypeLabels(requestType);
  const contactLink = `<a href="mailto:${PRESS_CONTACT_EMAIL}">${PRESS_CONTACT_EMAIL}</a>`;
  const meetingName = editionYear ? `CMCM Luxembourg Indoor Meeting ${editionYear}` : "CMCM Luxembourg Indoor Meeting";

  if (decision === "accepted") {
    const dateFr = formatMailDate(eventDate, "fr-LU");
    const dateEn = formatMailDate(eventDate, "en-GB");
    const place = escapeMailHtml(venue || "Coque, Luxembourg");
    const deskFr = "Accueil Staff (accueil bénévoles, juges et presse), où les badges sont retirés";
    const deskEn = "Staff desk (volunteers, judges and press welcome), where badges are collected";
    const codeLinkFr = `<a href="${PRESS_MEDIA_CODE_URL}">lignes directrices EBU Sport « Raising the Bar »</a>`;
    const codeLinkEn = `<a href="${PRESS_MEDIA_CODE_URL}">EBU Sport "Raising the Bar" guidelines</a>`;
    const hasBriefing = requestType === "photographer";
    const briefingStart = PHOTOGRAPHER_BRIEFING_TIME.split(" ")[0];
    const badgeFr = hasBriefing
      ? `La présence au briefing photographes est obligatoire : merci d'arriver assez tôt pour retirer votre badge avant ${briefingStart}. Votre badge est nominatif : merci de le retirer muni d'une pièce d'identité et de le porter de façon visible pendant tout le meeting.`
      : "Votre badge est nominatif : merci de le retirer à votre arrivée, muni d'une pièce d'identité, et de le porter de façon visible pendant tout le meeting.";
    const badgeEn = hasBriefing
      ? `Attending the photographers' briefing is mandatory: please arrive early enough to collect your badge before ${briefingStart}. Your badge is personal: please collect it with an ID and wear it visibly throughout the meeting.`
      : "Your badge is personal: please collect it on arrival with an ID and wear it visibly throughout the meeting.";

    const rowsFr = [
      ["Type d'accréditation", typeFr],
      ["Zones d'accès", zonesFr],
      ...(dateFr ? [["Date", dateFr]] : []),
      ["Lieu", place],
      ["Retrait du badge", deskFr],
      ...(hasBriefing ? [["Briefing photographes obligatoire", `${PHOTOGRAPHER_BRIEFING_TIME}, le jour du meeting, ${PHOTOGRAPHER_BRIEFING_PLACE_FR}`]] : []),
    ];

    return {
      type: "press-registration-accepted",
      to: email,
      subject: `Accréditation presse acceptée / Press accreditation accepted — ${meetingName}`,
      body: `${helloText.fr}

Votre demande d'accréditation presse a été acceptée pour le ${meetingName}.

Type d'accréditation : ${typeFr}
Zones d'accès : ${zonesFr}
${dateFr ? `Date : ${dateFr}\n` : ""}Lieu : ${venue || "Coque, Luxembourg"}
Retrait du badge : ${deskFr}
${hasBriefing ? `Briefing photographes obligatoire : ${PHOTOGRAPHER_BRIEFING_TIME}, le jour du meeting, ${PHOTOGRAPHER_BRIEFING_PLACE_FR}\n` : ""}
${badgeFr}
Rappel : vous vous êtes engagé(e) à respecter les lignes directrices EBU Sport « Raising the Bar » (${PRESS_MEDIA_CODE_URL}).
Pour toute question : ${PRESS_CONTACT_EMAIL}

---

${helloText.en}

Your press accreditation request has been accepted for the ${meetingName}.

Accreditation type: ${typeEn}
Access zones: ${zonesEn}
${dateEn ? `Date: ${dateEn}\n` : ""}Venue: ${venue || "Coque, Luxembourg"}
Badge collection: ${deskEn}
${hasBriefing ? `Mandatory photographers' briefing: ${PHOTOGRAPHER_BRIEFING_TIME}, on meeting day, ${PHOTOGRAPHER_BRIEFING_PLACE_EN}\n` : ""}
${badgeEn}
Reminder: you agreed to follow the EBU Sport "Raising the Bar" guidelines (${PRESS_MEDIA_CODE_URL}).
Any question: ${PRESS_CONTACT_EMAIL}

${PRESS_SIGNATURE_TEXT}`,
      html: buildBrandedEmailShell({
        title: "Accréditation presse acceptée",
        preheader: "Votre accréditation presse a été acceptée / Your press accreditation has been accepted.",
        content: `
        <p style="${MAIL_P}">${hello.fr}</p>
        <p style="${MAIL_P}">
          Votre <strong>demande d'accréditation presse</strong> a été <strong>acceptée</strong> pour le
          <strong>${meetingName}</strong>.
        </p>
        ${pressInfoBox(rowsFr)}
        <p style="${MAIL_P}">${badgeFr}</p>
        <p style="${MAIL_P}">
          Rappel : vous vous êtes engagé(e) à respecter les ${codeLinkFr} dans toutes les images, vidéos et contenus produits pendant le meeting.
        </p>
        <p style="${MAIL_P}">Pour toute question : ${contactLink}.</p>
        ${englishBox(`
          <p style="${MAIL_P_EN}">${hello.en}</p>
          <p style="${MAIL_P_EN}">
            Your <strong>press accreditation request</strong> has been <strong>accepted</strong> for the
            <strong>${meetingName}</strong>.
          </p>
          <p style="${MAIL_LABEL}"><strong>Accreditation type</strong></p>
          <p style="${MAIL_VALUE}">${typeEn}</p>
          <p style="${MAIL_LABEL}"><strong>Access zones</strong></p>
          <p style="${MAIL_VALUE}">${zonesEn}</p>
          ${dateEn ? `<p style="${MAIL_LABEL}"><strong>Date</strong></p>
          <p style="${MAIL_VALUE}">${dateEn}</p>` : ""}
          <p style="${MAIL_LABEL}"><strong>Venue</strong></p>
          <p style="${MAIL_VALUE}">${place}</p>
          <p style="${MAIL_LABEL}"><strong>Badge collection</strong></p>
          <p style="${MAIL_VALUE}">${deskEn}</p>
          ${hasBriefing ? `<p style="${MAIL_LABEL}"><strong>Mandatory photographers' briefing</strong></p>
          <p style="${MAIL_VALUE}">${PHOTOGRAPHER_BRIEFING_TIME}, on meeting day, ${PHOTOGRAPHER_BRIEFING_PLACE_EN}</p>` : ""}
          <p style="${MAIL_P_EN}">${badgeEn}</p>
          <p style="${MAIL_P_EN}">
            Reminder: you agreed to follow the ${codeLinkEn} in all images, videos and content produced during the meeting.
          </p>
          <p style="margin:0;font-size:16px;line-height:1.7;">Any question: ${contactLink}.</p>
        `)}
        ${PRESS_SIGNATURE_HTML}
      `,
      }),
    };
  }

  const reasonText = String(rejectionComment || "").trim();
  const reasonHtml = escapeMailHtml(reasonText).replace(/\n/g, "<br />");

  return {
    type: "press-registration-rejected",
    to: email,
    subject: `Demande d'accréditation presse / Press accreditation request — ${meetingName}`,
    body: `${helloText.fr}

Merci pour votre intérêt pour le ${meetingName}. Nous avons bien étudié votre demande d'accréditation presse (${typeFr}).

Nous sommes au regret de ne pas pouvoir y donner suite pour cette édition.${reasonText ? `\n\nMotif : ${reasonText}` : ""}

Pour toute question : ${PRESS_CONTACT_EMAIL}

---

${helloText.en}

Thank you for your interest in the ${meetingName}. We have reviewed your press accreditation request (${typeEn}).

We regret that we are unable to grant it for this edition.${reasonText ? `\n\nReason: ${reasonText}` : ""}

Any question: ${PRESS_CONTACT_EMAIL}

${PRESS_SIGNATURE_TEXT}`,
    html: buildBrandedEmailShell({
      title: "Demande d'accréditation presse",
      preheader: "Suite donnée à votre demande d'accréditation presse / Answer to your press accreditation request.",
      content: `
        <p style="${MAIL_P}">${hello.fr}</p>
        <p style="${MAIL_P}">
          Merci pour votre intérêt pour le <strong>${meetingName}</strong>. Nous avons bien étudié votre
          <strong>demande d'accréditation presse</strong> (${typeFr}).
        </p>
        <p style="${MAIL_P}">
          Nous sommes au regret de ne pas pouvoir y donner suite pour cette édition.
        </p>
        ${reasonText ? pressInfoBox([["Motif", reasonHtml]]) : ""}
        <p style="${MAIL_P}">Pour toute question : ${contactLink}.</p>
        ${englishBox(`
          <p style="${MAIL_P_EN}">${hello.en}</p>
          <p style="${MAIL_P_EN}">
            Thank you for your interest in the <strong>${meetingName}</strong>. We have reviewed your
            <strong>press accreditation request</strong> (${typeEn}).
          </p>
          <p style="${MAIL_P_EN}">
            We regret that we are unable to grant it for this edition.
          </p>
          ${reasonText ? `<p style="${MAIL_P_EN}"><strong>Reason:</strong> ${reasonHtml}</p>` : ""}
          <p style="margin:0;font-size:16px;line-height:1.7;">Any question: ${contactLink}.</p>
        `)}
        ${PRESS_SIGNATURE_HTML}
      `,
    }),
  };
}

// ─── Décomptes (remboursements) ──────────────────────────────────────────────

function formatEuro(value) {
  return `${Number(value || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

// À Margot : un décompte vient d'être envoyé (l'Excel rempli est en pièce jointe).
export function buildExpenseClaimSubmittedMail({ to, ownerName, ownerEmail, reason, toPay, receipts = [], trackingUrl }) {
  const receiptLinks = receipts
    .map((receipt) => `<li><a href="${escapeMailHtml(receipt.fileUrl)}">${escapeMailHtml(receipt.fileName)}</a></li>`)
    .join("");
  return {
    type: "expense-claim-submitted",
    to,
    subject: `Décompte à vérifier — ${ownerName} — ${formatEuro(toPay)}`,
    body: `${ownerName} (${ownerEmail}) a envoyé un décompte.\nMotif : ${reason}\nMontant à payer : ${formatEuro(toPay)}\nJustificatifs : ${receipts.length}\n\nLe décompte rempli est en pièce jointe. Suivi : ${trackingUrl}`,
    html: buildBrandedEmailShell({
      title: "Décompte à vérifier",
      preheader: `${ownerName} — ${formatEuro(toPay)}`,
      content: `
        <p style="margin:0 0 14px 0;font-size:16px;line-height:1.7;"><strong>${escapeMailHtml(ownerName)}</strong> (${escapeMailHtml(ownerEmail)}) a envoyé un décompte.</p>
        <p style="margin:0 0 6px 0;font-size:15px;">Motif : ${escapeMailHtml(reason)}</p>
        <p style="margin:0 0 14px 0;font-size:15px;">Montant à payer : <strong>${escapeMailHtml(formatEuro(toPay))}</strong></p>
        <p style="margin:0 0 6px 0;font-size:15px;">Justificatifs (${receipts.length}) :</p>
        <ul style="margin:0 0 16px 18px;padding:0;font-size:15px;">${receiptLinks}</ul>
        <p style="margin:0 0 16px 0;font-size:15px;">Le décompte rempli (modèle FLA) est en pièce jointe.</p>
        <p style="margin:0;"><a href="${escapeMailHtml(trackingUrl)}" style="font-weight:700;">Ouvrir le suivi des décomptes</a></p>
      `,
    }),
  };
}

// À la personne : un décompte préparé l'attend dans son espace.
export function buildExpenseClaimPresetMail({ to, firstName, reason, byName, url }) {
  const greeting = firstName ? `Bonjour ${firstName},` : "Bonjour,";
  return {
    type: "expense-claim-preset",
    to,
    subject: "Un décompte à compléter vous attend — CMCM Luxembourg Indoor Meeting",
    body: `${greeting}\n\n${byName} a préparé un décompte pour vous (${reason}). Complétez votre adresse et votre IBAN, ajoutez vos justificatifs, puis renvoyez-le : ${url}\n\nL'équipe CMCM Luxembourg Indoor Meeting`,
    html: buildBrandedEmailShell({
      title: "Un décompte à compléter",
      preheader: reason,
      content: `
        <p style="margin:0 0 18px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(greeting)}</p>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">${escapeMailHtml(byName)} a préparé un décompte pour vous : <strong>${escapeMailHtml(reason)}</strong>.</p>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">Complétez votre adresse et votre IBAN, ajoutez vos justificatifs, puis renvoyez-le depuis votre espace.</p>
        <p style="margin:0 0 20px 0;"><a href="${escapeMailHtml(url)}" style="font-weight:700;">Ouvrir mes décomptes</a></p>
        <p style="margin:0;font-size:15px;line-height:1.7;">Cordialement,<br /><strong>L'équipe CMCM Luxembourg Indoor Meeting</strong></p>
      `,
    }),
  };
}
