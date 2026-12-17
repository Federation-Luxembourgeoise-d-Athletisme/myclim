import { extractRolesFromProfile } from "./utils";

// Adresse de chaque page du back-office. Le menu, l'accueil et les
// redirections lisent tous cette table : une page = une seule adresse.
const APP_ROUTES = {
  home: "/app",
  edition: "/app/edition",
  budget: "/app/budget",
  ticketSales: "/app/ventes-billets",
  documents: "/app/documents",
  applications: "/app/candidatures",
  teams: "/app/equipes",
  volunteerGuide: "/app/guide-benevoles",
  entries: "/app/athletes",
  transport: "/app/transport",
  roadbook: "/app/roadbook",
  visaLetters: "/app/lettres-invitation",
  physio: "/app/kine",
  results: "/app/resultats",
  animation: "/app/animation",
  u14: "/app/u14",
  nationalRaces: "/app/courses-nationales",
  businessRace: "/app/business-race",
  celebrityRace: "/app/influencer-race",
  athleteAtWork: "/app/athlete-at-work",
  accreditations: "/app/accreditations",
  vip: "/app/vip",
  cashDesk: "/app/caisse",
  sustainability: "/app/durabilite",
  attendance: "/app/presences",
  emergencyExports: "/app/exports-urgence",
  calendar: "/app/calendrier",
  tasks: "/app/taches",
  // Rétroplanning : onglet de Planning pour l'organisation ; les membres qui
  // ont leurs propres tâches gardent « Mes échéances » à l'ancienne adresse.
  retroplanning: "/app/planning/retroplanning",
  myRetroplanning: "/app/retroplanning",
  planning: "/app/planning",
  myPlanning: "/app/mon-planning",
  expenseClaims: "/app/decomptes",
  myExpenseClaims: "/app/mes-decomptes",
  partners: "/app/partenaires",
  press: "/app/presse",
  news: "/app/actualites",
  emagazine: "/app/e-magazine",
  links: "/app/page-liens",
  barMenu: "/app/menu-buvette",
  quiz: "/app/quiz",
  users: "/app/utilisateurs",
  settings: "/app/reglages",
  notifications: "/app/notifications",
  account: "/app/mon-compte",
  myAssignments: "/app/mes-affectations",
  myDocuments: "/app/mes-documents",
  myTeam: "/app/mon-equipe",
  myTeamAttendance: "/app/presences",
  myChildren: "/app/mes-enfants",
  myTransports: "/app/mes-transports",
  myNationalRace: "/app/mon-inscription",
};

// Anciennes adresses → nouvelles (liens déjà envoyés par e-mail, favoris).
// La clé est le chemin sous /app ; un « /* » garde la fin de l'adresse
// (sous-onglet) et la requête.
const LEGACY_APP_REDIRECTS = {
  "edition-meeting": "/app/edition/changer",
  "website/edition": APP_ROUTES.edition,
  "benevoles": APP_ROUTES.applications,
  "postes": APP_ROUTES.teams,
  "athlete-roadbook": APP_ROUTES.roadbook,
  "roles": APP_ROUTES.users,
  "invitations": "/app/utilisateurs/inviter",
  "certificat": APP_ROUTES.settings,
  "athlete-portal/settings": "/app/reglages/portail-athletes",
  "mon-dossier-benevole": "/app/mes-affectations/mon-dossier",
  "profil": APP_ROUTES.account,
  "equipe": APP_ROUTES.myTeam,
  "communication/taches": APP_ROUTES.tasks,
  "communication/partenaires/*": "/app/partenaires/contreparties",
  "communication/*": APP_ROUTES.calendar,
  "website": APP_ROUTES.home,
  "website/news": APP_ROUTES.news,
  "website/emagazine": APP_ROUTES.emagazine,
  "website/links": APP_ROUTES.links,
  "website/quiz": APP_ROUTES.quiz,
  "athlete-portal": APP_ROUTES.entries,
  "athlete-portal/athletes": APP_ROUTES.entries,
  "athlete-portal/import": "/app/athletes/import",
  "athlete-portal/transport": APP_ROUTES.transport,
  "athlete-portal/mes-transport": APP_ROUTES.myTransports,
  "athlete-portal/history": "/app/resultats/editions",
  "statistics": APP_ROUTES.results,
  "statistics/results": "/app/resultats/editions",
  "statistics/records": "/app/resultats/records",
  "statistics/winners": "/app/resultats/hall-of-winners",
  "statistics/registry": "/app/resultats/base-athletes",
  "athlete-portal/records": "/app/resultats/records",
  "athlete-portal/winners": "/app/resultats/hall-of-winners",
  "athlete-portal/registry": "/app/resultats/base-athletes",
  "website/press": "/app/presse/communiques",
  "website/sponsors": APP_ROUTES.partners,
};

function makeSection(titleKey, title, links) {
  return { type: "section", titleKey, title, links };
}

function makeLink(to, labelKey, label, icon) {
  return { to, labelKey, label, icon };
}

function getActiveRoles(profile) {
  const roles = extractRolesFromProfile(profile);
  return roles.length ? roles : ["benevole"];
}

function getPrimaryRole(profile) {
  const roles = getActiveRoles(profile);

  if (roles.includes("admin")) return "admin";
  if (roles.includes("budget")) return "budget";
  if (roles.includes("gestionnaire")) return "gestionnaire";
  if (roles.includes("chef_equipe")) return "chef_equipe";
  if (roles.includes("parent_u14")) return "parent_u14";
  if (roles.includes("athlete_preprogram")) return "athlete_preprogram";
  return "benevole";
}

function buildNavigation(profile, options) {
  return buildNavigationFromRoles(getActiveRoles(profile), options);
}

function getDefaultRouteByRoles(roles = []) {
  if (roles.includes("admin")) return APP_ROUTES.home;
  if (roles.includes("budget")) return APP_ROUTES.budget;
  if (roles.includes("gestionnaire")) return APP_ROUTES.applications;
  if (roles.includes("gestionnaire_site")) return APP_ROUTES.news;
  if (roles.includes("chef_equipe")) return APP_ROUTES.myTeam;
  if (roles.includes("chef_transport_athletes")) return APP_ROUTES.transport;
  if (roles.includes("benevole_transport_athletes")) return APP_ROUTES.myTransports;
  if (roles.includes("kine")) return APP_ROUTES.physio;
  if (roles.includes("commission_athletes")) return APP_ROUTES.nationalRaces;
  if (roles.includes("benevole")) return APP_ROUTES.myAssignments;
  if (roles.includes("parent_u14")) return APP_ROUTES.myChildren;
  if (roles.includes("athlete_preprogram")) return APP_ROUTES.myNationalRace;
  // Membre d'une équipe de l'organisation sans rôle de gestion.
  if (roles.includes("organisation")) return APP_ROUTES.myPlanning;
  return APP_ROUTES.home;
}

// Les liens, un par page. Le libellé du menu est aussi le titre de la page.
const LINKS = {
  home: () => makeLink(APP_ROUTES.home, "navHome", "Accueil", "dashboard"),
  edition: () => makeLink(APP_ROUTES.edition, "navEdition", "Édition", "calendar"),
  budget: () => makeLink(APP_ROUTES.budget, "navBudget", "Budget", "dashboard"),
  ticketSales: () => makeLink(APP_ROUTES.ticketSales, "navTicketSales", "Ventes billets", "ticket"),
  documents: () => makeLink(APP_ROUTES.documents, "navDocuments", "Documents", "folder"),
  applications: () => makeLink(APP_ROUTES.applications, "navApplications", "Candidatures", "users"),
  teams: () => makeLink(APP_ROUTES.teams, "navTeamsAssignments", "Équipes & affectations", "grid"),
  volunteerGuide: () => makeLink(APP_ROUTES.volunteerGuide, "navVolunteerGuide", "Guide des bénévoles", "folder"),
  entries: () => makeLink(APP_ROUTES.entries, "navEntries", "Engagés", "users"),
  transport: () => makeLink(APP_ROUTES.transport, "navAthleteTransport", "Transport", "pin"),
  roadbook: () => makeLink(APP_ROUTES.roadbook, "navRoadbook", "Roadbook", "folder"),
  visaLetters: () => makeLink(APP_ROUTES.visaLetters, "navVisaLetters", "Lettres d'invitation", "folder"),
  physio: () => makeLink(APP_ROUTES.physio, "navPhysio", "Kiné", "users"),
  results: () => makeLink(APP_ROUTES.results, "navResultsRecords", "Statistiques", "trophy"),
  animation: () => makeLink(APP_ROUTES.animation, "navAnimation", "Animation", "spark"),
  u14: () => makeLink(APP_ROUTES.u14, "navPreprogramU12U14", "U12 / U14", "child"),
  nationalRaces: () => makeLink(APP_ROUTES.nationalRaces, "navNationalRaces", "Courses nationales", "spark"),
  businessRace: () => makeLink(APP_ROUTES.businessRace, "navBusinessRace", "Business Race", "users"),
  celebrityRace: () => makeLink(APP_ROUTES.celebrityRace, "navCelebrityRace", "Influencer vs Athletes", "spark"),
  athleteAtWork: () => makeLink(APP_ROUTES.athleteAtWork, "navAthleteAtWork", "Conférence Athlete@Work", "users"),
  accreditations: () => makeLink(APP_ROUTES.accreditations, "navAccreditations", "Accréditations", "ticket"),
  vip: () => makeLink(APP_ROUTES.vip, "navVip", "VIP", "star"),
  cashDesk: () => makeLink(APP_ROUTES.cashDesk, "navCashDesk", "Caisse & entrées", "check"),
  // Questionnaire spectateurs, feedback live (écran TV) et mode enquêteur.
  sustainability: () => makeLink(APP_ROUTES.sustainability, "navSustainability", "Durabilité", "leaf"),
  attendance: () => makeLink(APP_ROUTES.attendance, "navAttendance", "Présences", "check"),
  emergencyExports: () => makeLink(APP_ROUTES.emergencyExports, "navEmergencyExports", "Exports d'urgence", "shield"),
  calendar: () => makeLink(APP_ROUTES.calendar, "navCalendar", "Calendrier", "calendar"),
  tasks: () => makeLink(APP_ROUTES.tasks, "navTasks", "Tâches", "check"),
  retroplanning: () => makeLink(APP_ROUTES.retroplanning, "navRetroplanning", "Rétroplanning", "calendar"),
  planning: () => makeLink(APP_ROUTES.planning, "navPlanning", "Planning", "calendar"),
  myRetroplanning: () => makeLink(APP_ROUTES.myRetroplanning, "navMyRetroplanning", "Mes échéances", "calendar"),
  myPlanning: () => makeLink(APP_ROUTES.myPlanning, "navMyPlanning", "Mon planning", "calendar"),
  expenseClaims: () => makeLink(APP_ROUTES.expenseClaims, "navExpenseClaims", "Décomptes", "folder"),
  myExpenseClaims: () => makeLink(APP_ROUTES.myExpenseClaims, "navMyExpenseClaims", "Mes décomptes", "folder"),
  partners: () => makeLink(APP_ROUTES.partners, "navPartners", "Partenaires", "badge"),
  press: () => makeLink(APP_ROUTES.press, "navPress", "Presse", "folder"),
  // Gestionnaire du site seul : il n'a accès qu'aux onglets « site » de ces pages.
  pressReleases: () => makeLink("/app/presse/communiques", "navPress", "Presse", "folder"),
  news: () => makeLink(APP_ROUTES.news, "navWebsiteNews", "Actualités", "spark"),
  emagazine: () => makeLink(APP_ROUTES.emagazine, "navWebsiteEmagazine", "E-magazine", "folder"),
  links: () => makeLink(APP_ROUTES.links, "navWebsiteLinks", "Page liens (QR)", "grid"),
  barMenu: () => makeLink(APP_ROUTES.barMenu, "navBarMenu", "Menu buvette", "grid"),
  quiz: () => makeLink(APP_ROUTES.quiz, "navWebsiteQuiz", "Quiz", "grid"),
  users: () => makeLink(APP_ROUTES.users, "navUsersRoles", "Utilisateurs & rôles", "shield"),
  settings: () => makeLink(APP_ROUTES.settings, "navSettings", "Réglages", "shield"),
  myAssignments: () => makeLink(APP_ROUTES.myAssignments, "navMyAssignments", "Mes affectations", "pin"),
  myDocuments: () => makeLink(APP_ROUTES.myDocuments, "navMyDocuments", "Mes documents", "folder"),
  myTeam: () => makeLink(APP_ROUTES.myTeam, "navMyTeam", "Mon équipe", "users"),
  myTeamAttendance: () => makeLink(APP_ROUTES.myTeamAttendance, "navTeamAttendance", "Présences de l'équipe", "check"),
  myChildren: () => makeLink(APP_ROUTES.myChildren, "navMyChildren", "Mes enfants", "child"),
  myTransports: () => makeLink(APP_ROUTES.myTransports, "navMyTransports", "Mes transports", "pin"),
  myNationalRace: () => makeLink(APP_ROUTES.myNationalRace, "navMyNationalRace", "Mon inscription", "spark"),
};

const SECTION_TITLES = {
  steering: ["navSectionSteering", "Pilotage"],
  volunteers: ["navSectionVolunteers", "Bénévoles"],
  athletes: ["navSectionAthletes", "Athlètes"],
  animation: ["navSectionAnimation", "Animation"],
  preprogram: ["navSectionPreprogram", "Pré-programme"],
  accessDay: ["navSectionAccessDay", "Accès & jour J"],
  communication: ["navSectionCommunication", "Communication"],
  website: ["navSectionWebsite", "Site web"],
  administration: ["navSectionAdministration", "Administration"],
  mySpace: ["navSectionMySpace", "Mon espace"],
};

function section(key, linkKeys) {
  const links = linkKeys.filter(Boolean).map((linkKey) => LINKS[linkKey]());
  if (!links.length) return null;
  const [titleKey, title] = SECTION_TITLES[key];
  return makeSection(titleKey, title, links);
}

// Pages personnelles (« Mon espace ») d'après les rôles détenus.
function personalLinkKeys(roles, options = {}) {
  const isTeamLead = roles.includes("chef_equipe");
  const isVolunteer = roles.includes("benevole") || isTeamLead;

  return [
    isTeamLead && "myTeam",
    isTeamLead && "myTeamAttendance",
    isVolunteer && "myAssignments",
    isVolunteer && "myDocuments",
    roles.includes("parent_u14") && "myChildren",
    roles.includes("benevole_transport_athletes") && "myTransports",
    roles.includes("athlete_preprogram") && "myNationalRace",
    // Membre d'une équipe de l'organisation : son planning de la CLIM Week,
    // et ses tâches du Rétroplanning (les gestionnaires ont le Rétroplanning
    // complet dans Pilotage).
    options.hasOrganisationTeams && "myPlanning",
    !roles.includes("admin") && !roles.includes("gestionnaire") && options.hasOwnMeetingTasks && "myRetroplanning",
    // Tout le monde peut demander un remboursement (décompte).
    "myExpenseClaims",
  ];
}

/**
 * Menu du back-office. Les sections sont rangées par public :
 * Pilotage, Bénévoles, Athlètes, Pré-programme, Accès & jour J,
 * Communication, Site web, Administration, plus l'Accueil et « Mon espace ».
 * Notifications et Mon compte ne sont pas dans le menu : ils sont dans
 * l'en-tête (cloche et avatar).
 *
 * options.athletePortal : { canAccess, canImport } d'après les réglages du
 * portail athlètes (qui peut voir les engagés).
 * options.hasOwnMeetingTasks : l'utilisateur a des tâches au Rétroplanning
 * (membre d'une équipe de l'organisation) → « Mes échéances ».
 * options.hasOrganisationTeams : l'utilisateur est membre d'une équipe de
 * l'organisation → « Mon planning » (aussi pour gestionnaires et admins :
 * les étudiants LUNEX sont gestionnaires).
 */
function buildNavigationFromRoles(roles, options = {}) {
  const canAccessEntries = Boolean(options.athletePortal?.canAccess);
  const has = (role) => roles.includes(role);
  const canSeeStatistics = canAccessStatistics(roles);
  const canSeeAnimation = canAccessAnimation(roles, options.organisationModules);

  if (has("admin")) {
    return [
      LINKS.home(),
      section("mySpace", [options.hasOrganisationTeams && "myPlanning", "myExpenseClaims"]),
      section("steering", ["edition", "planning", "ticketSales", "budget", "expenseClaims", "documents"]),
      section("volunteers", ["applications", "teams", "volunteerGuide"]),
      section("athletes", ["entries", "transport", "roadbook", "visaLetters", "physio", "results"]),
      section("animation", ["animation"]),
      section("preprogram", ["u14", "nationalRaces", "businessRace", "celebrityRace", "athleteAtWork"]),
      section("accessDay", ["accreditations", "vip", "cashDesk", "barMenu", "sustainability", "attendance", "emergencyExports"]),
      section("communication", ["calendar", "tasks", "partners", "press"]),
      section("website", ["news", "emagazine", "links", "quiz"]),
      section("administration", ["users", "settings"]),
    ].filter(Boolean);
  }

  if (has("gestionnaire")) {
    return [
      LINKS.home(),
      section("mySpace", personalLinkKeys(roles, options)),
      section("steering", [has("gestionnaire_site") && "edition", "planning", "ticketSales", has("budget") && "budget", has("budget") && "expenseClaims", "documents"]),
      section("volunteers", ["applications", "teams", "volunteerGuide"]),
      // Engagés en lecture seule (modifs et imports : admin / meeting director).
      section("athletes", [
        "entries",
        has("chef_transport_athletes") && "transport",
        "roadbook",
        has("meeting_director") && "visaLetters",
        "physio",
        canSeeStatistics && "results",
      ]),
      section("animation", ["animation"]),
      section("preprogram", ["u14", has("commission_athletes") && "nationalRaces", "businessRace", "celebrityRace", "athleteAtWork"]),
      section("accessDay", ["accreditations", "vip", "cashDesk", "barMenu", "sustainability", "attendance", "emergencyExports"]),
      section("communication", ["calendar", "tasks", "partners", "press"]),
      section("website", has("gestionnaire_site") ? ["news", "emagazine", "links", "quiz"] : []),
    ].filter(Boolean);
  }

  // Rôles « métier » (budget, site, kiné, transport, commission) et rôles
  // personnels (bénévole, chef d'équipe, parent, athlète pré-programme).
  return [
    LINKS.home(),
    section("mySpace", personalLinkKeys(roles, options)),
    section("steering", [has("gestionnaire_site") && "edition", has("budget") && "budget", has("budget") && "expenseClaims"]),
    section("athletes", [
      canAccessEntries && "entries",
      has("chef_transport_athletes") && "transport",
      // Lettres d'invitation (visa) : le meeting director les génère lui-même.
      has("meeting_director") && "visaLetters",
      has("kine") && "physio",
      canSeeStatistics && "results",
    ]),
    // Équipe de l'organisation avec le module Animation (speakers Athle.ch…).
    section("animation", [canSeeAnimation && "animation"]),
    section("preprogram", [has("commission_athletes") && "nationalRaces"]),
    section("communication", has("gestionnaire_site") ? ["partners", "pressReleases"] : []),
    section("website", has("gestionnaire_site") ? ["news", "emagazine", "links", "barMenu"] : []),
  ].filter(Boolean);
}

/**
 * Barre du bas (téléphone) : les deux pages en accès rapide entre « Accueil »
 * et « Menu », d'après les rôles. On prend les deux premières que la personne
 * a vraiment dans son menu (navigation = résultat de buildNavigationFromRoles).
 */
function getQuickLinks(roles = [], navigation = []) {
  const has = (role) => roles.includes(role);
  const isManager = has("admin") || has("gestionnaire");
  const wanted = [
    ...(isManager ? ["planning", "accreditations"] : []),
    ...(has("budget") ? ["budget", "expenseClaims"] : []),
    ...(has("chef_equipe") ? ["myTeam", "myTeamAttendance"] : []),
    ...(has("chef_transport_athletes") ? ["transport"] : []),
    ...(has("benevole_transport_athletes") ? ["myTransports"] : []),
    ...(has("kine") ? ["physio"] : []),
    ...(has("commission_athletes") ? ["nationalRaces"] : []),
    ...(has("meeting_director") ? ["entries", "visaLetters"] : []),
    ...(has("gestionnaire_site") ? ["news", "links"] : []),
    "myPlanning",
    "myRetroplanning",
    "myAssignments",
    "myDocuments",
    "myChildren",
    "myNationalRace",
    "myExpenseClaims",
  ].map((key) => APP_ROUTES[key]);
  const available = navigation.flatMap((item) => (item.type === "section" ? item.links : [item]));
  return [...new Set(wanted)]
    .map((to) => available.find((link) => link.to === to))
    .filter(Boolean)
    .slice(0, 2);
}

// Module Statistiques (base athlètes, résultats, records, Hall of Winners) :
// ouvert à tous les gestionnaires, en plus des admins et du meeting director.
const STATISTICS_ACCESS_ROLES = ["admin", "meeting_director", "gestionnaire"];

// Module Animation (fiches speaker, chiffres de l'édition) : ceux qui ont les
// Statistiques, plus les membres d'une équipe organisation qui a le module.
function canAccessAnimation(roles = [], organisationModules = []) {
  return canAccessStatistics(roles) || (Array.isArray(organisationModules) && organisationModules.includes("animation"));
}

function canAccessStatistics(roles = []) {
  return STATISTICS_ACCESS_ROLES.some((role) => roles.includes(role));
}

export {
  APP_ROUTES,
  LEGACY_APP_REDIRECTS,
  STATISTICS_ACCESS_ROLES,
  buildNavigation,
  buildNavigationFromRoles,
  canAccessAnimation,
  canAccessStatistics,
  getActiveRoles,
  getDefaultRouteByRoles,
  getPrimaryRole,
  getQuickLinks,
};
