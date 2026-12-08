// Équipes bénévoles liées à un rôle plateforme : être affecté à l'équipe
// donne le rôle (synchro dans App.jsx), et la carte de l'équipe dans
// Affectations propose d'abord les comptes qui ont déjà ce rôle.
// - Transport ↔ navettes athlètes (chef d'équipe : chef transport).
// - Équipe médicale ↔ Kiné (Margot, 08/12/2026 : la « Médical team » des
//   bénévoles, ce sont les kinés). Reconnue aussi si elle est renommée
//   « Kinés », « Physio », « Équipe médicale »…

function normalizeTeamName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function isTransportTeam(teamName) {
  return normalizeTeamName(teamName) === "transport";
}

function isMedicalTeam(teamName) {
  return /\b(medical|medicale?|medecins?|kines?|kinesitherapeutes?|physios?|physiotherap\w*)\b/.test(normalizeTeamName(teamName));
}

// Rôles qu'une équipe donne à ses membres (sans distinction chef / membre).
function rolesLinkedToTeam(teamName) {
  if (isTransportTeam(teamName)) return ["chef_transport_athletes", "benevole_transport_athletes"];
  if (isMedicalTeam(teamName)) return ["kine"];
  return [];
}

export { isMedicalTeam, isTransportTeam, normalizeTeamName, rolesLinkedToTeam };
