// Équipes bénévoles liées à un rôle plateforme : être affecté à l'équipe
// donne le rôle (synchro dans App.jsx), et la carte de l'équipe dans
// Affectations propose d'abord les comptes qui ont déjà ce rôle.
// - Navettes athlètes ↔ rôles transport athlètes (chef d'équipe : chef
//   transport). Margot, 08/12/2026 : il y a deux équipes, « Transport »
//   (transport pendant le meeting, sans rôle lié) et une équipe séparée pour
//   les navettes athlètes, p. ex. « Athlete shuttle » ; seule celle-ci donne
//   les rôles transport athlètes.
// - Équipe médicale ↔ Kiné (Margot, 08/12/2026 : la « Médical team » des
//   bénévoles, ce sont les kinés). Reconnue aussi si elle est renommée
//   « Kinés », « Physio », « Équipe médicale »…

const ATHLETE_SHUTTLE_TEAM_NAME = "Athlete shuttle";
const SHUTTLE_LEAD_ROLE = "chef_transport_athletes";

function normalizeTeamName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

// « Athlete transport », « Athlete shuttle », « Transport athlètes », « Navettes
// athlètes »… mais pas « Transport » ni « Shuttle » seuls : Margot, 09/12/2026,
// le shuttle, c'est le minibus Coque ↔ Arena du jour J (équipe Transport) ;
// le transport athlètes est la tâche « Autour du meeting ».
function isAthleteShuttleTeam(teamName) {
  const name = normalizeTeamName(teamName);
  return /\bathlete?s?\b.*\b(transports?|shuttles?|navettes?)\b|\b(transports?|shuttles?|navettes?)\b.*\bathlete?s?\b/.test(name);
}

function isMedicalTeam(teamName) {
  return /\b(medical|medicale?|medecins?|kines?|kinesitherapeutes?|physios?|physiotherap\w*)\b/.test(normalizeTeamName(teamName));
}

// Rôles qu'une équipe donne à ses membres (sans distinction chef / membre).
function rolesLinkedToTeam(teamName) {
  if (isAthleteShuttleTeam(teamName)) return [SHUTTLE_LEAD_ROLE, "benevole_transport_athletes"];
  if (isMedicalTeam(teamName)) return ["kine"];
  return [];
}

// Rôle plateforme qui fait de son titulaire le chef de l'équipe : choisi dans
// la carte, il y entre directement comme chef d'équipe.
function leadRoleLinkedToTeam(teamName) {
  return isAthleteShuttleTeam(teamName) ? SHUTTLE_LEAD_ROLE : "";
}

export { ATHLETE_SHUTTLE_TEAM_NAME, isAthleteShuttleTeam, isMedicalTeam, leadRoleLinkedToTeam, normalizeTeamName, rolesLinkedToTeam };
