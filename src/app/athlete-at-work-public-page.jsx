import { useEffect, useState } from "react";
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from "firebase/firestore";
import { db } from "../services/firebase";
import { AuthFormField, AuthLayout } from "./form-components";
import { useLanguage } from "./language-context";
import {
  WORK_CONFERENCE_GUESTS_COLLECTION,
  WORK_CONFERENCE_PUBLIC_DOC,
  formatConferenceDate,
  formatConferenceTime,
  fold,
  getConferenceBannerPath,
  getConferencePlace, getSpokenLanguage, listConferenceTopics,
  normalizeGuest,
  pickConferenceText,
} from "./athlete-at-work";
import photoUrl from "../assets/site-gallery/athlete-at-work-2026.jpg";
import charelPhoto from "../assets/site-gallery/speaker-charel-grethen.jpg";
import linaPhoto from "../assets/site-gallery/speaker-lina-simons.jpg";
import "./vip-public.css";
import "./athlete-at-work-public.css";

// Page d'invitation publique de la conférence (/athlete-at-work) : présentation
// et inscription. Le contenu est la version mise en ligne depuis la page de
// gestion (onglet Invitations) ; les inscriptions arrivent dans Participants.

const COPY = {
  fr: {
    title: "Conférence Athlete@Work",
    subtitle: "Le sport de haut niveau rencontre le monde de l'entreprise.",
    eyebrow: "Conférence ouverte à tous, sur inscription",
    // Utilisé seulement si le texte d'introduction est vide.
    lead: "La Fédération Luxembourgeoise d'Athlétisme vous invite à la conférence qui ouvre le week-end du CMCM Luxembourg Indoor Meeting : ce que les athlètes apprennent en compétition, et ce qui peut servir à chacun au travail.",
    photoAlt: "Table ronde de la conférence Athlete@Work 2026 à la Coque",
    photoCaption: "Édition 2026 à la Coque",
    bannerAlt: "Conférence Athlete@Work : Athlete as a Brand, ou comment un athlète et une entreprise construisent leur image. Vendredi 15 janvier 2027, 11h00–12h30, Coque. Sur inscription, places limitées.",
    lastEdition: "L'édition précédente",
    date: "Date",
    time: "Horaire",
    place: "Lieu",
    spoken: "Langue de la conférence",
    topics: "Ce que vous allez entendre",    speakers: "Intervenants",
    moderator: "Animation",
    programme: "Programme",
    formTitle: "Je m'inscris",
    formNote: "Une inscription par personne. * obligatoire",
    firstName: "Prénom",
    lastName: "Nom",
    company: "Entreprise ou organisation (facultatif)",
    email: "E-mail",
    lunchTitle: "Lunch offert par la FLA après la conférence",
    lunchYes: "Je participe au lunch",
    lunchNo: "Conférence seulement",
    notes: "Allergie ou régime alimentaire",
    legal: "La Fédération Luxembourgeoise d'Athlétisme utilise ces données uniquement pour organiser la conférence : liste des participants, accueil et lunch.",
    submit: "Confirmer mon inscription",
    sending: "Envoi…",
    error: "L'inscription n'a pas pu être envoyée. Réessayez ou écrivez à events@fla.lu.",
    successTitle: "Inscription confirmée",
    successBody: "Merci, votre place est réservée. Vous allez recevoir un e-mail de confirmation.",
    another: "Inscrire une autre personne",
    soonTitle: "Les inscriptions ne sont pas encore ouvertes",
    soonBody: "Les informations sur la conférence arrivent bientôt. Une question ? events@fla.lu",
    closedTitle: "Les inscriptions sont fermées",
    closedBody: "Une question ? Écrivez à events@fla.lu.",
    loading: "Chargement…",
    loadError: "La page n'a pas pu être chargée. Rechargez-la ou écrivez à events@fla.lu.",
  },
  en: {
    title: "Athlete@Work conference",
    subtitle: "Where elite sport meets the business world.",
    eyebrow: "Open to everyone, registration required",
    lead: "The Luxembourg Athletics Federation invites you to the conference that opens the CMCM Luxembourg Indoor Meeting weekend: what athletes learn in competition, and what we can all use at work.",
    photoAlt: "Panel discussion at the 2026 Athlete@Work conference at the Coque",
    photoCaption: "2026 edition at the Coque",
    bannerAlt: "Athlete@Work conference: Athlete as a Brand, how an athlete and a company build their image. Friday 15 January 2027, 11:00–12:30, Coque. Registration required, limited seats.",
    lastEdition: "Last edition",
    date: "Date",
    time: "Time",
    place: "Venue",
    spoken: "Conference language",
    topics: "What you will hear",    speakers: "Speakers",
    moderator: "Moderator",
    programme: "Programme",
    formTitle: "Register",
    formNote: "One registration per person. * required",
    firstName: "First name",
    lastName: "Last name",
    company: "Company or organisation (optional)",
    email: "E-mail",
    lunchTitle: "Lunch offered by the FLA after the conference",
    lunchYes: "I will join the lunch",
    lunchNo: "Conference only",
    notes: "Allergy or dietary needs",
    legal: "The Luxembourg Athletics Federation uses this data only to organise the conference: participant list, welcome desk and lunch.",
    submit: "Confirm my registration",
    sending: "Sending…",
    error: "Your registration could not be sent. Try again or write to events@fla.lu.",
    successTitle: "Registration confirmed",
    successBody: "Thank you, your seat is reserved. You will receive a confirmation e-mail.",
    another: "Register another person",
    soonTitle: "Registration is not open yet",
    soonBody: "Details about the conference are coming soon. Any questions? events@fla.lu",
    closedTitle: "Registration is closed",
    closedBody: "Any questions? Write to events@fla.lu.",
    loading: "Loading…",
    loadError: "The page could not be loaded. Reload it or write to events@fla.lu.",
  },
};

// Portraits découpés dans le visuel « Avec l'intervention de » de l'agence (2027),
// retrouvés par le nom affiché : sans photo, l'intervenant s'affiche sans.
const SPEAKER_PHOTOS = {
  "charel grethen": charelPhoto,
  "lina simons": linaPhoto,
};

const EMPTY_FORM = { firstName: "", lastName: "", company: "", email: "", lunch: "", notes: "" };

function AthleteAtWorkPublicPage({ loadMailQueueModule }) {
  const { language, setLanguage } = useLanguage();
  // Allemand et autres langues : anglais, comme le reste de l'app.
  const lang = language === "fr" ? "fr" : "en";
  const copy = COPY[lang];
  const [page, setPage] = useState(undefined); // undefined : chargement, null : pas en ligne
  const [loadError, setLoadError] = useState(false);

  // Le lien de l'e-mail porte la langue de l'invité (?lang=fr / en).
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("lang");
    if (wanted === "fr" || wanted === "en") setLanguage(wanted);
  }, [setLanguage]);

  useEffect(() => onSnapshot(
    doc(db, ...WORK_CONFERENCE_PUBLIC_DOC),
    (snapshot) => setPage(snapshot.exists() ? snapshot.data() : null),
    (error) => {
      console.error("Athlete@Work page failed to load", error?.code);
      setLoadError(true);
    },
  ), []);

  let content;
  if (loadError) content = <section className="vipp-card"><p>{copy.loadError}</p></section>;
  else if (page === undefined) content = <section className="vipp-card"><p>{copy.loading}</p></section>;
  else if (!page) content = <Notice title={copy.soonTitle} body={copy.soonBody} />;
  else {
    content = (
      <>
        <ConferenceIntro page={page} lang={lang} copy={copy} />
        {page.open
          ? <RegistrationForm page={page} lang={lang} copy={copy} loadMailQueueModule={loadMailQueueModule} />
          : <Notice title={copy.closedTitle} body={copy.closedBody} />}
      </>
    );
  }

  return (
    <AuthLayout title={copy.title} subtitle={copy.subtitle} languages={["fr", "en"]}>
      <div className="vipp aawp">{content}</div>
    </AuthLayout>
  );
}

function Notice({ title, body }) {
  return (
    <section className="vipp-card vipp-success">
      <h2>{title}</h2>
      <p>{body}</p>
    </section>
  );
}

function ConferenceIntro({ page, lang, copy }) {
  const theme = pickConferenceText(page, "theme", lang);
  const people = [[copy.speakers, page.speakers], [copy.moderator, page.moderators]].filter(([, list]) => list?.length);
  const programme = page.programme || [];
  const topics = listConferenceTopics(page, lang);
  const spoken = getSpokenLanguage(page, lang);
  const banner = getConferenceBannerPath(page.editionId);
  const lastEdition = (
    <figure className="aawp-photo">
      <img src={photoUrl} alt={copy.photoAlt} width="1280" height="795" loading={banner ? "lazy" : undefined} />
      <figcaption>{copy.photoCaption}</figcaption>
    </figure>
  );
  return (
    <section className="vipp-card aawp-intro">
      {banner
        ? <img className="aawp-banner" src={banner} alt={copy.bannerAlt} width="1280" height="720" />
        : lastEdition}
      <div className="aawp-intro__body">
        <p className="vipp-eyebrow">{copy.eyebrow}</p>
        <h2 className="vipp-title">{theme || copy.title}</h2>
        <p className="vipp-lead">{pickConferenceText(page, "intro", lang) || copy.lead}</p>
        <dl className="aawp-facts">
          <div><dt>{copy.date}</dt><dd>{formatConferenceDate(page.date, lang)}</dd></div>
          <div><dt>{copy.time}</dt><dd>{formatConferenceTime(page.start, lang)} – {formatConferenceTime(page.end, lang)}</dd></div>
          <div><dt>{copy.place}</dt><dd>{getConferencePlace(page)}</dd></div>
          {spoken ? <div><dt>{copy.spoken}</dt><dd>{spoken}</dd></div> : null}
        </dl>
        {topics.length ? (
          <>
            <h3>{copy.topics}</h3>
            <ul className="aawp-topics">{topics.map((topic) => <li key={topic}>{topic}</li>)}</ul>
          </>
        ) : null}
        {people.map(([label, list]) => (
          <div key={label}>
            <h3>{label}</h3>
            <ul className="aawp-speakers">
              {list.map((speaker) => {
                const title = pickConferenceText(speaker, "title", lang);
                const bio = pickConferenceText(speaker, "bio", lang);
                const photo = SPEAKER_PHOTOS[fold(speaker.name)];
                return (
                  <li key={speaker.name} className={photo ? "has-photo" : undefined}>
                    {photo ? <img src={photo} alt="" width="240" height="240" loading="lazy" /> : null}
                    <div><strong>{speaker.name}</strong>{title ? <span>{title}</span> : null}{bio ? <p>{bio}</p> : null}</div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {programme.length ? (
          <>
            <h3>{copy.programme}</h3>
            <ol className="aawp-programme">
              {programme.map((row) => <li key={`${row.time}-${row.title}`}><b>{formatConferenceTime(row.time, lang)}</b><span>{pickConferenceText(row, "title", lang)}</span></li>)}
            </ol>
          </>
        ) : null}
        {banner ? <><h3>{copy.lastEdition}</h3>{lastEdition}</> : null}
      </div>
    </section>
  );
}

function RegistrationForm({ page, lang, copy, loadMailQueueModule }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);
  const set = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  async function submit(event) {
    event.preventDefault();
    const guest = normalizeGuest({ ...form, lunch: page.lunchOffered === true && form.lunch === "yes" });
    if (!guest.firstName || !guest.lastName || !guest.email) {
      // Champs remplis d'espaces seulement : on vide pour que le navigateur les signale.
      setForm((current) => ({ ...current, firstName: guest.firstName, lastName: guest.lastName }));
      return;
    }
    setError(false);
    setSending(true);
    try {
      await addDoc(collection(db, WORK_CONFERENCE_GUESTS_COLLECTION), {
        ...guest, editionId: page.editionId, source: "online", lang, createdAt: serverTimestamp(),
      });
    } catch (failure) {
      console.error("Athlete@Work registration failed", failure?.code);
      setError(true);
      setSending(false);
      return;
    }
    setDone(true);
    setSending(false);
    setForm(EMPTY_FORM);
    try {
      const [{ enqueueTransactionalMail }, { buildConferenceConfirmationMail }] = await Promise.all([
        loadMailQueueModule(), import("../services/athlete-at-work-mail"),
      ]);
      await enqueueTransactionalMail(buildConferenceConfirmationMail({ page, guest, language: lang }));
    } catch (mailError) {
      // L'inscription est enregistrée : un e-mail manqué ne doit pas faire croire l'inverse.
      console.error("Athlete@Work confirmation mail failed", mailError?.message);
    }
  }

  if (done) {
    return (
      <section className="vipp-card vipp-success" role="status">
        <h2>{copy.successTitle}</h2>
        <p>{copy.successBody}</p>
        <button type="button" className="vipp-btn vipp-btn--ghost" onClick={() => setDone(false)}>{copy.another}</button>
      </section>
    );
  }

  return (
    <form className="vipp-card vipp-form" onSubmit={submit}>
      <div className="vipp-form__head"><h2>{copy.formTitle}</h2><p>{copy.formNote}</p></div>
      <div className="vipp-grid">
        <AuthFormField label={copy.firstName} required><input name="firstName" required maxLength={80} autoComplete="given-name" value={form.firstName} onChange={set} /></AuthFormField>
        <AuthFormField label={copy.lastName} required><input name="lastName" required maxLength={80} autoComplete="family-name" value={form.lastName} onChange={set} /></AuthFormField>
        <AuthFormField label={copy.company}><input name="company" maxLength={120} autoComplete="organization" value={form.company} onChange={set} /></AuthFormField>
        <AuthFormField label={copy.email} required><input name="email" type="email" required maxLength={160} autoComplete="email" value={form.email} onChange={set} /></AuthFormField>
      </div>
      {page.lunchOffered ? (
        <fieldset className="aawp-lunch">
          <legend>{copy.lunchTitle} *</legend>
          {[["yes", copy.lunchYes], ["no", copy.lunchNo]].map(([value, label]) => (
            <label key={value} className={`vipp-tour${form.lunch === value ? " is-active" : ""}`}>
              <input type="radio" name="lunch" required value={value} checked={form.lunch === value} onChange={set} />
              <span className="vipp-tour__text"><strong>{label}</strong></span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {page.lunchOffered && form.lunch === "yes" ? (
        <AuthFormField label={copy.notes}><input name="notes" maxLength={300} value={form.notes} onChange={set} /></AuthFormField>
      ) : null}
      <p className="vipp-legal">{copy.legal}</p>
      {error ? <p className="form-error" role="alert">{copy.error}</p> : null}
      <button className="vipp-btn" type="submit" disabled={sending}>{sending ? copy.sending : copy.submit}</button>
    </form>
  );
}

export { AthleteAtWorkPublicPage };
