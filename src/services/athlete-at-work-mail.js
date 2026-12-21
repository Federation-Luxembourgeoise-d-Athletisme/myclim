import { getAppBaseUrl } from "./app-url";
import { buildBrandedEmailShell, escapeMailHtml } from "./mailQueue";
import { buildVipGreeting } from "./vip-greeting";
import { formatConferenceDate, formatConferenceTime, getConferenceBannerPath, getConferencePlace, getSpokenLanguage, listConferenceTopics, pickConferenceText } from "../app/athlete-at-work";

// E-mails de la conférence Athlete@Work : invitation (envoyée aux invités VIP)
// et confirmation d'inscription. page : la version en ligne de la page
// d'invitation (siteContent/athleteAtWork), pour que l'e-mail dise la même chose.

const P = 'style="margin:0 0 18px 0;font-size:16px;line-height:1.7;"';
const isEnglish = (language) => String(language || "fr").trim().toLowerCase() !== "fr";

function conferenceFacts(page, en) {
  const language = en ? "en" : "fr";
  const people = (list) => (list || []).map((person) => {
    const title = pickConferenceText(person, "title", language);
    return title ? `${person.name} (${title})` : person.name;
  });
  return {
    theme: pickConferenceText(page, "theme", language),
    date: formatConferenceDate(page.date, language),
    time: en
      ? `${formatConferenceTime(page.start, "en")} to ${formatConferenceTime(page.end, "en")}`
      : `de ${formatConferenceTime(page.start, "fr")} à ${formatConferenceTime(page.end, "fr")}`,
    place: getConferencePlace(page),
    spoken: getSpokenLanguage(page, language),
    speakers: people(page.speakers),
    moderators: people(page.moderators),
  };
}

function factLines(facts, en) {
  return [
    facts.theme ? [en ? "Theme" : "Thème", facts.theme] : null,
    ["Date", `${facts.date}, ${facts.time}`],
    [en ? "Venue" : "Lieu", facts.place],
    facts.spoken ? [en ? "Language" : "Langue", facts.spoken] : null,
    facts.speakers.length ? [en ? "With" : "Avec", facts.speakers.join(", ")] : null,
    facts.moderators.length ? [en ? "Moderator" : "Animation", facts.moderators.join(", ")] : null,
  ].filter(Boolean);
}

// Invitation seulement : les sujets, puis chaque intervenant avec son parcours.
function presentation(page, en) {
  const language = en ? "en" : "fr";
  const topics = listConferenceTopics(page, language);
  const speakers = (page.speakers || []).map((speaker) => ({
    name: speaker.name,
    title: pickConferenceText(speaker, "title", language),
    bio: pickConferenceText(speaker, "bio", language),
  }));
  const topicsTitle = en ? "What you will hear" : "Ce que vous allez entendre";
  const speakersTitle = en ? "On stage" : "Sur scène";
  const heading = (value) => `<h2 style="margin:0 0 10px 0;font-size:18px;line-height:1.4;color:#10233f;">${value}</h2>`;
  return {
    text: [
      topics.length ? `${topicsTitle}\n${topics.map((topic) => `- ${topic}`).join("\n")}` : "",
      speakers.length ? `${speakersTitle}\n\n${speakers.map(({ name, title, bio }) => [title ? `${name}, ${title}` : name, bio].filter(Boolean).join("\n")).join("\n\n")}` : "",
    ].filter(Boolean),
    html: [
      topics.length ? `${heading(topicsTitle)}
        <ul style="margin:0 0 22px 0;padding-left:20px;font-size:16px;line-height:1.6;">${topics.map((topic) => `<li style="margin:0 0 6px 0;">${escapeMailHtml(topic)}</li>`).join("")}</ul>` : "",
      speakers.length ? `${heading(speakersTitle)}${speakers.map(({ name, title, bio }) => `
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;"><strong style="font-size:16px;">${escapeMailHtml(name)}</strong>${title ? `<br /><span style="color:#5d6b82;">${escapeMailHtml(title)}</span>` : ""}${bio ? `<br />${escapeMailHtml(bio)}` : ""}</p>`).join("")}` : "",
    ].join(""),
  };
}

// Bannière de la campagne en tête de l'e-mail. Le texte qui suit dit tout ce
// qu'elle montre : beaucoup de messageries bloquent les images au départ.
function bannerHtml(page, facts, en) {
  const path = getConferenceBannerPath(page.editionId);
  if (!path) return "";
  const alt = [en ? "Athlete@Work conference" : "Conférence Athlete@Work", facts.theme, facts.date].filter(Boolean).join(" · ");
  return `<p style="margin:0 0 24px 0;"><img src="${getAppBaseUrl()}${path}" alt="${escapeMailHtml(alt)}" width="576" style="display:block;width:100%;max-width:576px;height:auto;border:0;border-radius:12px;" /></p>`;
}

const factsHtml = (lines) => `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0;border-collapse:collapse;background:#f6f9fc;border:1px solid #dbe4f0;">
    ${lines.map(([label, value]) => `<tr>
      <td style="padding:8px 8px 8px 16px;width:84px;vertical-align:top;font-size:14px;line-height:1.6;color:#5d6b82;">${label}</td>
      <td style="padding:8px 16px 8px 8px;font-size:15px;line-height:1.6;font-weight:700;">${escapeMailHtml(value)}</td>
    </tr>`).join("")}
  </table>`;

const factsText = (lines, en) => lines.map(([label, value]) => `${label}${en ? "" : " "}: ${value}`).join("\n");

export function buildConferenceInvitationMail({ page, invitation, url }) {
  const en = isEnglish(invitation.invitationMailLanguage);
  const facts = conferenceFacts(page, en);
  // Les intervenants ont leur propre bloc dans l'invitation.
  const lines = factLines({ ...facts, speakers: [] }, en);
  const details = presentation(page, en);
  const greeting = buildVipGreeting({
    civility: invitation.civility,
    firstName: invitation.firstName,
    lastName: invitation.lastName,
    greetingLabel: invitation.mailGreetingLabel,
    language: en ? "en" : "fr",
  });
  const intro = en
    ? "The Luxembourg Athletics Federation is delighted to invite you to the Athlete@Work conference, which opens the CMCM Luxembourg Indoor Meeting weekend."
    : "La Fédération Luxembourgeoise d'Athlétisme a le plaisir de vous inviter à la conférence Athlete@Work, qui ouvre le week-end du CMCM Luxembourg Indoor Meeting.";
  const about = pickConferenceText(page, "intro", en ? "en" : "fr") || (en
    ? "Athlete@Work brings elite sport and the business world together: what athletes learn in competition, and what we can all use at work."
    : "Athlete@Work rapproche le sport de haut niveau et le monde de l'entreprise : ce que les athlètes apprennent en compétition, et ce qui peut servir à chacun au travail.");
  const lunch = page.lunchOffered
    ? en
      ? "The conference is followed by a lunch offered by the Federation. Please tell us in the form if you will join."
      : "La conférence est suivie d'un lunch offert par la Fédération. Merci d'indiquer dans le formulaire si vous y participez."
    : "";
  const action = en ? "Register" : "Je m'inscris";
  const closing = en ? "We look forward to welcoming you," : "Au plaisir de vous accueillir,";
  const team = en ? "The CMCM Luxembourg Indoor Meeting team" : "L'équipe CMCM Luxembourg Indoor Meeting";
  const question = en ? "Any questions?" : "Une question ?";

  return {
    type: "athlete-at-work-invitation",
    to: String(invitation.email || "").trim(),
    subject: en ? `Invitation: Athlete@Work conference, ${facts.date}` : `Invitation : conférence Athlete@Work, ${facts.date}`,
    body: [greeting, intro, about, factsText(lines, en), ...details.text, lunch, `${action}${en ? "" : " "}: ${url}`, `${question} events@fla.lu`, `${closing}\n${team}`].filter(Boolean).join("\n\n"),
    html: buildBrandedEmailShell({
      hidePlatformFooter: true,
      title: en ? "Athlete@Work conference" : "Conférence Athlete@Work",
      preheader: escapeMailHtml(`${facts.date} · ${facts.place}`),
      content: `
        ${bannerHtml(page, facts, en)}
        <p ${P}>${escapeMailHtml(greeting)}</p>
        <p ${P}>${intro}</p>
        <p ${P}>${escapeMailHtml(about)}</p>
        ${factsHtml(lines)}
        ${details.html}
        ${lunch ? `<p ${P}>${lunch}</p>` : ""}
        <p style="margin:0 0 28px 0;">
          <a href="${url}" style="display:inline-block;background:#e30d25;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:700;">${action}</a>
        </p>
        <p ${P}>${question} <a href="mailto:events@fla.lu" style="color:#0f5f9c;">events@fla.lu</a></p>
        <p style="margin:0;font-size:15px;line-height:1.7;">${closing}<br /><strong>${team}</strong></p>`,
    }),
  };
}

export function buildConferenceConfirmationMail({ page, guest, language }) {
  const en = isEnglish(language);
  const facts = conferenceFacts(page, en);
  const lines = factLines(facts, en);
  if (page.lunchOffered) lines.push(["Lunch", guest.lunch ? (en ? "Yes" : "Oui") : (en ? "No" : "Non")]);
  const greeting = `${en ? "Dear" : "Bonjour"} ${guest.firstName} ${guest.lastName},`;
  const intro = en ? "Your registration for the Athlete@Work conference is confirmed." : "Votre inscription à la conférence Athlete@Work est confirmée.";
  const change = en ? "Can't make it after all, or something to change? Write to" : "Un empêchement ou un changement ? Écrivez à";
  const closing = en ? "See you soon," : "À bientôt,";
  const team = en ? "The CMCM Luxembourg Indoor Meeting team" : "L'équipe CMCM Luxembourg Indoor Meeting";

  return {
    type: "athlete-at-work-confirmation",
    to: guest.email,
    subject: en ? "Registration confirmed: Athlete@Work conference" : "Inscription confirmée : conférence Athlete@Work",
    body: [greeting, intro, factsText(lines, en), `${change} events@fla.lu`, `${closing}\n${team}`].join("\n\n"),
    html: buildBrandedEmailShell({
      hidePlatformFooter: true,
      title: en ? "Registration confirmed" : "Inscription confirmée",
      preheader: intro,
      content: `
        ${bannerHtml(page, facts, en)}
        <p ${P}>${escapeMailHtml(greeting)}</p>
        <p ${P}>${intro}</p>
        ${factsHtml(lines)}
        <p ${P}>${change} <a href="mailto:events@fla.lu" style="color:#0f5f9c;">events@fla.lu</a>.</p>
        <p style="margin:0;font-size:15px;line-height:1.7;">${closing}<br /><strong>${team}</strong></p>`,
    }),
  };
}
