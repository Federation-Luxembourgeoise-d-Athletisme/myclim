// Lettres d'invitation (visa) pour les athlètes étrangers : le meeting director
// remplit nom + infos passeport, la lettre suit le modèle FLA des années
// précédentes (A4, logos, signature du directeur général) et s'exporte en PDF
// par la fenêtre d'impression du navigateur, comme les décomptes.

const VISA_LETTERS_COLLECTION = "visaInvitations";
const VISA_LETTER_SETTINGS_DOC_PATH = ["visaInvitationSettings", "current"];

const DEFAULT_VISA_LETTER_SETTINGS = {
  meetingName: "CMCM Luxembourg Indoor Meeting",
  meetingDate: "",
  venue: "Coque, Luxembourg",
  hotel: "Meliá Luxembourg Hotel, 1 Park Drai Eechelen, L-1499 Luxembourg",
  signatoryName: "Jean-Sébastien Dauch",
  signatoryTitle: "General Director of the FLA",
};

const text = (value) => String(value ?? "").trim();

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(text(value));
}

function todayIso(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function normalizeVisaLetterSettings(data = {}, fallback = {}) {
  const merged = { ...DEFAULT_VISA_LETTER_SETTINGS, ...fallback };
  const pick = (key) => text(data?.[key]) || merged[key];
  return {
    meetingName: pick("meetingName"),
    meetingDate: isIsoDate(data?.meetingDate) ? text(data.meetingDate) : (isIsoDate(merged.meetingDate) ? merged.meetingDate : ""),
    venue: pick("venue"),
    hotel: pick("hotel"),
    signatoryName: pick("signatoryName"),
    signatoryTitle: pick("signatoryTitle"),
  };
}

function normalizeVisaLetter(data = {}) {
  return {
    gender: data?.gender === "M" ? "M" : "F",
    firstName: text(data?.firstName),
    lastName: text(data?.lastName),
    nationality: text(data?.nationality),
    birthDate: isIsoDate(data?.birthDate) ? text(data.birthDate) : "",
    passportNumber: text(data?.passportNumber).toUpperCase(),
    issuedOn: isIsoDate(data?.issuedOn) ? text(data.issuedOn) : todayIso(),
    withHotel: data?.withHotel !== false,
  };
}

function visaLetterFullName(letter) {
  return [letter.firstName, letter.lastName].filter(Boolean).join(" ");
}

function visaLetterErrors(letter) {
  const errors = [];
  if (!letter.firstName) errors.push("firstName");
  if (!letter.lastName) errors.push("lastName");
  return errors;
}

// 2027-01-17 → « 17/01/2027 » (format du modèle).
function formatShortDate(iso) {
  if (!isIsoDate(iso)) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// 2027-01-17 → « January 17, 2027 ».
function formatLongDate(iso) {
  if (!isIsoDate(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1];
  return `${month} ${d}, ${y}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function letterPageHtml(rawLetter, settings, assets) {
  const letter = normalizeVisaLetter(rawLetter);
  const year = settings.meetingDate ? settings.meetingDate.slice(0, 4) : "";
  const pronoun = letter.gender === "M" ? "He" : "She";
  const title = letter.gender === "M" ? "Mr" : "Mrs";
  const identity = [
    letter.nationality && `Nationality: <strong>${escapeHtml(letter.nationality)}</strong>`,
    letter.birthDate && `Date of birth: <strong>${escapeHtml(formatShortDate(letter.birthDate))}</strong>`,
    letter.passportNumber && `Passport no.: <strong>${escapeHtml(letter.passportNumber)}</strong>`,
  ].filter(Boolean);
  const heldOn = settings.meetingDate ? `held on ${escapeHtml(formatLongDate(settings.meetingDate))} in Luxembourg.` : "held in Luxembourg.";

  return `<section class="letter">
  <div class="band"></div>
  <img class="logo-meeting" src="${escapeHtml(assets.meetingLogo)}" alt="">
  <h1>Invitation</h1>
  <div class="body">
    <p class="addressed">This invitation is addressed to <strong class="name">${escapeHtml(title)} ${escapeHtml(visaLetterFullName(letter).toUpperCase())}</strong></p>
    ${identity.length ? `<p class="identity">${identity.join("<span class=\"sep\">·</span>")}</p>` : ""}
    <p>${pronoun} is invited to take part in the<br><strong>${escapeHtml(settings.meetingName)}${year ? ` ${escapeHtml(year)}` : ""},</strong><br>${heldOn}</p>
    ${letter.withHotel && settings.hotel ? `<p>${pronoun} will be accommodated at the ${escapeHtml(settings.hotel)}.</p>` : ""}
    <p>On behalf of the organizing committee and the Luxembourg Athletics Federation, we look forward to seeing you there and wish you a great competition.</p>
    <p class="meta">Issued on: ${escapeHtml(formatShortDate(letter.issuedOn))}<br>Venue: ${escapeHtml(settings.venue)}</p>
  </div>
  <div class="sign">
    <img class="logo-fla" src="${escapeHtml(assets.flaLogo)}" alt="">
    <div class="sign__who">
      <p>${escapeHtml(settings.signatoryName)},<br>${escapeHtml(settings.signatoryTitle)}</p>
      ${assets.signature ? `<img class="signature" src="${escapeHtml(assets.signature)}" alt="">` : ""}
    </div>
  </div>
</section>`;
}

function visaLettersFileName(letters) {
  if (letters.length === 1) {
    const letter = normalizeVisaLetter(letters[0]);
    return `Invitation ${visaLetterFullName(letter)}`.trim();
  }
  return `Invitations (${letters.length})`;
}

function buildVisaLettersHtml(letters, settings, assets) {
  const pages = letters.map((letter) => letterPageHtml(letter, settings, assets)).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(visaLettersFileName(letters))}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;700&family=Archivo+Black&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Open Sans", Arial, sans-serif; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .letter { position: relative; width: 210mm; height: 297mm; overflow: hidden; page-break-after: always; break-after: page; }
  .letter:last-child { page-break-after: auto; break-after: auto; }
  .band { position: absolute; top: 0; left: 0; right: 0; height: 3mm; background: linear-gradient(90deg, #e20e1a 0 50%, #039fdb 50% 100%); }
  .logo-meeting { position: absolute; top: 10mm; right: 6mm; width: 50mm; }
  h1 { position: absolute; top: 43mm; left: 0; right: 0; margin: 0; text-align: center; font-family: "Archivo Black", "Arial Black", Arial, sans-serif; font-size: 42pt; letter-spacing: .5pt; }
  .body { position: absolute; top: 95mm; left: 21mm; width: 168mm; font-size: 13.5pt; line-height: 1.45; text-align: justify; }
  .body p { margin: 0 0 7mm; }
  .identity { font-size: 11.5pt; text-align: left; }
  .identity .sep { margin: 0 2.5mm; color: #888; }
  .meta { margin-top: 12mm !important; text-align: left; }
  .sign { position: absolute; top: 226mm; left: 76mm; right: 18mm; display: flex; gap: 10mm; align-items: flex-start; }
  .logo-fla { width: 43mm; }
  .sign__who p { margin: 0; font-family: "Archivo Black", "Arial Black", Arial, sans-serif; font-size: 11pt; line-height: 1.3; }
  .signature { display: block; width: 47mm; margin-top: 1mm; }
  @media screen { body { background: #888; } .letter { background: #fff; margin: 10mm auto; box-shadow: 0 2px 12px rgba(0,0,0,.3); } }
</style></head><body>
${pages}
<script>
  const images = Array.from(document.images).map((img) => img.complete ? null : new Promise((done) => { img.onload = img.onerror = done; }));
  Promise.all([document.fonts ? document.fonts.ready : null, ...images]).then(() => setTimeout(() => window.print(), 150));
</script>
</body></html>`;
}

export {
  DEFAULT_VISA_LETTER_SETTINGS,
  VISA_LETTERS_COLLECTION,
  VISA_LETTER_SETTINGS_DOC_PATH,
  buildVisaLettersHtml,
  formatLongDate,
  formatShortDate,
  normalizeVisaLetter,
  normalizeVisaLetterSettings,
  todayIso,
  visaLetterErrors,
  visaLetterFullName,
  visaLettersFileName,
};
