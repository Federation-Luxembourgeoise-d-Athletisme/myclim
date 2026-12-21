import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/auth-context";
import { recordMatchesEdition, useActiveEdition } from "./edition";
import { AuthFormField, PhoneInput } from "./form-components";
import { useLanguage } from "./language-context";
import vipImport2027 from "./vip-import-2027.json";
import {
  VIP_PICKUP_POINT_OPTIONS,
  VIP_TOUR_OPTIONS,
  VIP_TOUR_SHORT_LABEL_KEYS,
  buildVipFullName,
  buildVipPortalId,
  findExistingPortal,
  getVipPortalCaps,
  portalHasVipModule,
  buildVipRegistrationPayload,
  createEmptyVipAdminRegistrationData,
  createEmptyVipInvitationData,
  createEmptyVipPartnerPortalData,
  createEmptyVipPortalContact,
  computeVipPortalPlaces,
  getVipPortalContacts,
  getVipPortalMeetingContact,
  normalizeVipPlacesCap,
  normalizeVipPortalContacts,
  parseVipPlacesCap,
  getVipPortalCompanionMode,
  vipCompanionModeFields,
  findMatchingVipInvitation,
  findMatchingVipRegistration,
  getVipTourChoiceLabel,
  normalizeVipComparableValue,
  getVipEntryChildren,
  formatVipChildLabel,
  countVipEntryPlaces,
  vipEntryHasCompanion,
  getInvitationCurrentEditionValue,
  isInvitationArchived,
} from "./vip-helpers";
import { buildAppUrl } from "../services/app-url";
import { useTr } from "./use-tr";
import { VipInvitationPreviewDialog } from "./vip-invitation-preview-dialog";
import { VipToursTab } from "./vip-tours-tab";
import { VipChildrenEditor } from "./vip-children-editor";
import { buildVipGreeting } from "../services/vip-greeting";
import { conferenceFollowsVip, getConferenceInviteValue, listConferenceVisits } from "./conference-contacts";
import "./vip-tours-tab.css";
import { getBusinessRacePack, getBusinessRaceTeamCount, isBusinessRacePortal } from "./business-race-helpers";

async function downloadWorkbook(workbook, filename) {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

// « Partenaire » avait été mis par défaut à toutes les fiches importées : on
// ne l'affiche plus (catégorie retirée le 09/12/2026, Margot).
function mapVipInvitation(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    ...data,
    category: String(data?.category || "").trim() === "Partenaire" ? "" : data?.category || "",
  };
}

const VIP_CIVILITY_BUTTON = { "": "?", M: "M.", Mme: "Mme", none: "—" };

function mapVipPublicRegistration(snapshot) {
  return {
    id: snapshot.id,
    sourceCollection: "vipPublicRegistrations",
    sourceType: "public_form",
    ...snapshot.data(),
  };
}

function mapVipPartnerRegistration(snapshot) {
  const pathSegments = snapshot.ref.path.split("/");
  return {
    id: snapshot.id,
    portalId: pathSegments[1] || "",
    sourceCollection: "vipPartnerPortals",
    sourceType: "partner_portal",
    ...snapshot.data(),
  };
}

function mapVipAdminRegistration(snapshot) {
  return {
    id: snapshot.id,
    sourceCollection: "vipAdminRegistrations",
    sourceType: snapshot.data()?.source || "admin_manual",
    ...snapshot.data(),
  };
}

function mapVipPartnerPortal(snapshot) {
  return {
    id: snapshot.id,
    ...snapshot.data(),
  };
}

function getRegistrationDocumentRef(registration) {
  if (registration.sourceCollection === "vipInvitations") {
    return doc(db, "vipInvitations", registration.id);
  }

  if (registration.sourceCollection === "vipPublicRegistrations") {
    return doc(db, "vipPublicRegistrations", registration.id);
  }

  if (registration.sourceCollection === "vipPartnerPortals") {
    return doc(db, "vipPartnerPortals", registration.portalId, "entries", registration.id);
  }

  return doc(db, "vipAdminRegistrations", registration.id);
}

const EMPTY_INVITATION_FILTERS = { organization: "", category: "", invited: "", conference: "", match: "", language: "" };

// Tri de la liste d'invitation. Les invités « Sans nom » sont classés par
// organisation ; à valeur égale on garde l'ordre alphabétique des noms.
const INVITATION_SORT_VALUES = {
  sent: (invitation) => (invitation.invitationMailStatus === "sent" ? 1 : 0),
  name: (invitation) => buildVipFullName(invitation) || invitation.organization || "",
  organization: (invitation) => invitation.organization || "",
  email: (invitation) => invitation.email || "",
  invited: (invitation) => (invitation.invitedThisEdition === "oui" ? 0 : 1),
  conference: (invitation) => (invitation.conferenceThisEdition === "oui" ? 0 : 1),
  matching: (invitation) => (invitation.matchedRegistration ? 0 : 1),
  // « À choisir » d'abord, pour retrouver vite les civilités manquantes.
  civility: (invitation) => ({ M: 1, Mme: 2, none: 3 })[invitation.civility] || 0,
};

// Bouton civilité de la liste : un clic passe à la suivante.
const VIP_CIVILITY_CYCLE = { "": "M", M: "Mme", Mme: "none", none: "M" };

function compareInvitations(left, right, sort) {
  const byName = String(INVITATION_SORT_VALUES.name(left)).localeCompare(String(INVITATION_SORT_VALUES.name(right)), "fr", { sensitivity: "base" });
  const getValue = INVITATION_SORT_VALUES[sort?.key];
  if (!getValue) return 0;
  const a = getValue(left);
  const b = getValue(right);
  const emptyA = a === "";
  const emptyB = b === "";
  if (emptyA !== emptyB) return emptyA ? 1 : -1;
  const result = typeof a === "number" ? a - b : String(a).localeCompare(String(b), "fr", { sensitivity: "base" });
  return (result || byName) * sort.direction;
}

// Légende de la coche « invitation envoyée », avec la date quand on l'a.
// « par … » quand l'expéditeur est connu (enregistré depuis le 14/12/2026).
function formatSentTip(sentAt, tr, sentBy = "") {
  const date = typeof sentAt?.toDate === "function" ? sentAt.toDate() : null;
  const by = String(sentBy || "").trim();
  const byFr = by ? ` par ${by}` : "";
  const byEn = by ? ` by ${by}` : "";
  if (!date) return tr(`Invitation envoyée${byFr}`, `Invitation sent${byEn}`);
  const day = date.toLocaleDateString("fr-LU", { day: "numeric", month: "short", year: "numeric" });
  return tr(`Invitation envoyée le ${day}${byFr}`, `Invitation sent on ${day}${byEn}`);
}

// Liste des inscrits : tri et groupes par tour (09/12/2026).
const REGISTRATION_TOUR_ICON = { coque: "🏟️", coulisses: "🎬", none: "🪑" };
const REGISTRATION_TOUR_ORDER = { coque: 0, coulisses: 1, none: 2 };
const REGISTRATION_BADGE_ORDER = { non_imprime: 0, en_file: 1, imprime: 2 };

function registrationTourKey(registration) {
  const value = String(registration?.vipTourChoice || "none").trim().toLowerCase();
  return value in REGISTRATION_TOUR_ORDER ? value : "none";
}

function formatRegistrationSource(sourceType, t) {
  switch (String(sourceType || "").trim()) {
    case "public_form":
      return t("vipSourcePublicForm");
    case "partner_portal":
      return t("vipSourcePartnerPortal");
    case "forced_from_invitation":
      return t("vipSourceForced");
    case "admin_manual":
      return t("vipSourceAdminManual");
    default:
      return "VIP";
  }
}

function matchesVipSearch(record, search) {
  const normalizedSearch = normalizeVipComparableValue(search);
  if (!normalizedSearch) return true;

  const haystack = [
    record.firstName,
    record.lastName,
    record.organization,
    record.email,
    record.category,
    record.notes,
  ]
    .map((value) => normalizeVipComparableValue(value))
    .join(" ");

  return haystack.includes(normalizedSearch);
}

function getImportedInvitationEditionValue(invitation, activeEditionId) {
  const importedEditionId = String(vipImport2027?.metadata?.editionId || "").trim();
  const fallbackValue = String(invitation?.invitedFor2027 || "").trim().toLowerCase() === "non" ? "non" : "oui";

  if (importedEditionId && String(activeEditionId || "").trim() !== importedEditionId) {
    return "non";
  }

  return fallbackValue;
}

function buildVipPartnerPortalUrl(portalId) {
  return buildAppUrl(buildVipPartnerPortalPath(portalId));
}

function buildVipPartnerPortalPath(portalId) {
  return `/vip/orga/${encodeURIComponent(String(portalId || "").trim())}`;
}

function canOpenVipPartnerPortalLocally() {
  if (typeof window === "undefined") return false;
  const hostname = String(window.location?.hostname || "").trim().toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0";
}

function VipAdminPage({ Panel, loadMailQueueModule }) {
  const { language, t } = useLanguage();
  const tr = useTr();
  const { userProfile } = useAuth();
  const { activeEditionId, activeEditionLabel, loading: editionLoading } = useActiveEdition(true);
  const [activeVipTab, setActiveVipTab] = useState("invitations");
  // Formulaires d'ajout repliés derrière un bouton (page plus compacte).
  const [showInvitationForm, setShowInvitationForm] = useState(false);
  const [showRegistrationForm, setShowRegistrationForm] = useState(false);
  const tourShortLabel = (value) => t(VIP_TOUR_SHORT_LABEL_KEYS[value || "none"] || "vipTourShortNone");
  const [partnerPortals, setPartnerPortals] = useState([]);
  const [partnerPortalSecrets, setPartnerPortalSecrets] = useState({});
  const [placeRequests, setPlaceRequests] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [publicRegistrations, setPublicRegistrations] = useState([]);
  const [partnerRegistrations, setPartnerRegistrations] = useState([]);
  const [adminRegistrations, setAdminRegistrations] = useState([]);
  const [invitationForm, setInvitationForm] = useState(() => createEmptyVipInvitationData());
  const [editingInvitationForm, setEditingInvitationForm] = useState(() => createEmptyVipInvitationData());
  const [registrationForm, setRegistrationForm] = useState(() => createEmptyVipAdminRegistrationData());
  const [partnerPortalForm, setPartnerPortalForm] = useState(() => createEmptyVipPartnerPortalData());
  // Entreprise déjà inscrite à la Business Race : true = créer quand même un portail séparé.
  const [partnerPortalSeparate, setPartnerPortalSeparate] = useState(false);
  const [editingInvitationId, setEditingInvitationId] = useState("");
  const [editingPartnerPortalId, setEditingPartnerPortalId] = useState("");
  const [invitationSearch, setInvitationSearch] = useState("");
  const [invitationFilters, setInvitationFilters] = useState(EMPTY_INVITATION_FILTERS);
  const [invitationArchiveFilter, setInvitationArchiveFilter] = useState("actifs");
  const [invitationMailFilter, setInvitationMailFilter] = useState("tous");
  const [registrationSearch, setRegistrationSearch] = useState("");
  const [registrationSourceFilter, setRegistrationSourceFilter] = useState("tous");
  const [registrationBadgeFilter, setRegistrationBadgeFilter] = useState("tous");
  const [registrationTourFilter, setRegistrationTourFilter] = useState("tous");
  const [registrationSort, setRegistrationSort] = useState({ key: "tour", dir: "asc" });
  function toggleRegistrationSort(key) {
    setRegistrationSort((current) => (current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }
  const [selectedInvitationIds, setSelectedInvitationIds] = useState(() => new Set());
  const [mailPreview, setMailPreview] = useState(null);
  const [mailSending, setMailSending] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState("");
  // Tri de la liste d'invitation : clic sur un titre de colonne (2e clic = ordre inverse).
  const [invitationSort, setInvitationSort] = useState({ key: "", direction: 1 });

  function toggleInvitationSort(key) {
    setInvitationSort((current) =>
      current.key === key ? { key, direction: -current.direction } : { key, direction: 1 },
    );
  }

  // Menu « ⋯ » d'une ligne : se ferme au clic suivant, où qu'il soit.
  useEffect(() => {
    if (!openRowMenuId) return undefined;
    const close = () => setOpenRowMenuId("");
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openRowMenuId]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [isExportingVip, setIsExportingVip] = useState(false);
  const allRegistrations = useMemo(
    () =>
      // Places normales des portails : pas des inscriptions VIP (ni badge, ni
      // accréditation) ; elles sont comptées dans les portails et à la caisse.
      [...publicRegistrations, ...partnerRegistrations.filter((entry) => entry.placeType !== "standard"), ...adminRegistrations].sort((left, right) => {
        const leftMs = left?.submittedAt?.toMillis?.() || left?.createdAt?.toMillis?.() || 0;
        const rightMs = right?.submittedAt?.toMillis?.() || right?.createdAt?.toMillis?.() || 0;
        return rightMs - leftMs;
      }),
    [adminRegistrations, partnerRegistrations, publicRegistrations],
  );

  useEffect(() => {
    setRegistrationForm(createEmptyVipAdminRegistrationData());
    setInvitationForm(createEmptyVipInvitationData());
    setEditingInvitationForm(createEmptyVipInvitationData());
    setPartnerPortalForm(createEmptyVipPartnerPortalData());
    setEditingInvitationId("");
    setEditingPartnerPortalId("");
    setSelectedInvitationIds(new Set());
  }, [activeEditionId]);

  useEffect(() => {
    if (editionLoading) return undefined;

    let loadedCount = 0;
    function markLoaded() {
      loadedCount += 1;
      if (loadedCount >= 6) {
        setLoading(false);
      }
    }

    const unsubPartnerPortals = onSnapshot(
      collection(db, "vipPartnerPortals"),
      (snapshot) => {
        setPartnerPortals(snapshot.docs.map(mapVipPartnerPortal));
        markLoaded();
      },
      (snapshotError) => {
        console.error("Unable to load VIP partner portals", snapshotError);
        setPartnerPortals([]);
        setError(t("vipErrorLoadPortals"));
        markLoaded();
      },
    );

    // Demandes de places supplémentaires envoyées depuis les portails (ne
    // compte pas dans le chargement initial : un échec n'empêche pas la page).
    const unsubPlaceRequests = onSnapshot(
      collectionGroup(db, "placeRequests"),
      (snapshot) => {
        setPlaceRequests(
          snapshot.docs
            .filter((entry) => entry.ref.path.startsWith("vipPartnerPortals/"))
            .map((entry) => ({ id: entry.id, portalId: entry.ref.path.split("/")[1] || "", ...entry.data() }))
            .filter((entry) => recordMatchesEdition(entry, activeEditionId)),
        );
      },
      (snapshotError) => {
        console.error("Unable to load VIP place requests", snapshotError);
        setPlaceRequests([]);
      },
    );

    const unsubPartnerPortalSecrets = onSnapshot(
      collection(db, "vipPartnerPortalSecrets"),
      (snapshot) => {
        const nextSecrets = {};
        snapshot.docs.forEach((secretDoc) => {
          nextSecrets[secretDoc.id] = secretDoc.data()?.accessPassword || "";
        });
        setPartnerPortalSecrets(nextSecrets);
        markLoaded();
      },
      (snapshotError) => {
        console.error("Unable to load VIP partner portal secrets", snapshotError);
        setPartnerPortalSecrets({});
        markLoaded();
      },
    );

    const unsubInvitations = onSnapshot(
      collection(db, "vipInvitations"),
      (snapshot) => {
        setInvitations(snapshot.docs.map(mapVipInvitation));
        markLoaded();
      },
      (snapshotError) => {
        console.error("Unable to load VIP invitations", snapshotError);
        setInvitations([]);
        setError(t("vipErrorLoadInvitations"));
        markLoaded();
      },
    );

    const unsubPublic = onSnapshot(
      collection(db, "vipPublicRegistrations"),
      (snapshot) => {
        setPublicRegistrations(
          snapshot.docs
            .map(mapVipPublicRegistration)
            .filter((entry) => recordMatchesEdition(entry, activeEditionId)),
        );
        markLoaded();
      },
      (snapshotError) => {
        console.error("Unable to load VIP public registrations", snapshotError);
        setPublicRegistrations([]);
        setError(t("vipErrorLoadPublicRegistrations"));
        markLoaded();
      },
    );

    const unsubPartner = onSnapshot(
      collectionGroup(db, "entries"),
      (snapshot) => {
        setPartnerRegistrations(
          snapshot.docs
            .filter((entry) => entry.ref.path.startsWith("vipPartnerPortals/"))
            .map(mapVipPartnerRegistration)
            .filter((entry) => recordMatchesEdition(entry, activeEditionId)),
        );
        markLoaded();
      },
      (snapshotError) => {
        console.error("Unable to load VIP partner registrations", snapshotError);
        setPartnerRegistrations([]);
        setError(t("vipErrorLoadPartnerRegistrations"));
        markLoaded();
      },
    );

    const unsubAdmin = onSnapshot(
      collection(db, "vipAdminRegistrations"),
      (snapshot) => {
        setAdminRegistrations(
          snapshot.docs
            .map(mapVipAdminRegistration)
            .filter((entry) => recordMatchesEdition(entry, activeEditionId)),
        );
        markLoaded();
      },
      (snapshotError) => {
        console.error("Unable to load VIP admin registrations", snapshotError);
        setAdminRegistrations([]);
        setError(t("vipErrorLoadAdminRegistrations"));
        markLoaded();
      },
    );

    return () => {
      unsubPartnerPortals();
      unsubPlaceRequests();
      unsubPartnerPortalSecrets();
      unsubInvitations();
      unsubPublic();
      unsubPartner();
      unsubAdmin();
    };
  }, [activeEditionId, editionLoading]);

  function handleInvitationChange(event) {
    const { name, value } = event.target;
    setInvitationForm((current) => ({ ...current, [name]: value }));
  }

  function handleRegistrationChange(event) {
    const { name, value } = event.target;
    setRegistrationForm((current) => ({ ...current, [name]: value }));
  }

  function handlePartnerPortalChange(event) {
    const { name, value } = event.target;
    setPartnerPortalForm((current) => ({ ...current, [name]: value }));
  }

  function handlePortalContactChange(index, event) {
    const { name, value } = event.target;
    setPartnerPortalForm((current) => ({
      ...current,
      contacts: current.contacts.map((contact, contactIndex) => (contactIndex === index ? { ...contact, [name]: value } : contact)),
    }));
  }

  function handleMeetingContactChange(event) {
    const { name, value } = event.target;
    setPartnerPortalForm((current) => ({ ...current, meetingContact: { ...current.meetingContact, [name]: value } }));
  }

  function addPortalContact() {
    setPartnerPortalForm((current) => ({ ...current, contacts: [...current.contacts, createEmptyVipPortalContact()] }));
  }

  function removePortalContact(index) {
    setPartnerPortalForm((current) => {
      const contacts = current.contacts.filter((_, contactIndex) => contactIndex !== index);
      return { ...current, contacts: contacts.length ? contacts : [createEmptyVipPortalContact()] };
    });
  }

  // Accepter : le plafond du type demandé augmente du nombre de places demandé.
  async function handlePlaceRequestDecision(request, accept) {
    setError("");
    setStatusMessage("");
    const portal = partnerPortals.find((item) => item.id === request.portalId);
    const placeType = request.placeType === "standard" ? "standard" : "vip";
    const capField = placeType === "standard" ? "standardPlacesCap" : "vipPlacesCap";
    const requested = Math.max(0, Math.floor(Number(request.requestedPlaces) || 0));
    try {
      if (accept && portal) {
        // VIP sans plafond = déjà illimité : rien à augmenter. Places normales
        // sans plafond = aucune : on part de 0.
        const currentCap = normalizeVipPlacesCap(portal[capField]) ?? (placeType === "standard" ? 0 : null);
        if (currentCap !== null) {
          const portalEntries = partnerRegistrations.filter((entry) => entry.portalId === portal.id);
          const used = computeVipPortalPlaces(portal, portalEntries).used[placeType];
          // Si le portail dépasse déjà son plafond, on part des places utilisées.
          await updateDoc(doc(db, "vipPartnerPortals", portal.id), {
            [capField]: Math.max(currentCap, used) + requested,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await updateDoc(doc(db, "vipPartnerPortals", request.portalId, "placeRequests", request.id), {
        status: accept ? "accepted" : "refused",
        decidedAt: serverTimestamp(),
      });
      setStatusMessage(accept ? t("vipPlaceRequestAccepted") : t("vipPlaceRequestRefused"));
    } catch (decisionError) {
      console.error("VIP place request decision failed", decisionError);
      setError(t("vipErrorSavePortal"));
    }
  }

  function handleEditingInvitationChange(event) {
    const { name, value } = event.target;
    setEditingInvitationForm((current) => ({ ...current, [name]: value }));
  }

  async function handleImportBaseInvitations() {
    setError("");
    setStatusMessage("");

    try {
      let createdCount = 0;

      for (const importedInvitation of vipImport2027.invitations) {
        const existingInvitation = findMatchingVipInvitation(invitations, importedInvitation);
        if (existingInvitation) {
          continue;
        }

        await addDoc(collection(db, "vipInvitations"), {
          ...importedInvitation,
          invitationMailLanguage: importedInvitation.invitationMailLanguage || "fr",
          invitedByEdition: {
            [activeEditionId]: getImportedInvitationEditionValue(importedInvitation, activeEditionId),
          },
          invitedFor2027: null,
          archivedAt: null,
          archivedReason: "",
          invitationMailStatus: "not_sent",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdCount += 1;
      }

      setStatusMessage(
        createdCount > 0
          ? t("vipImportedCount").replace("{count}", createdCount)
          : t("vipImportAlreadyPresent"),
      );
    } catch (importError) {
      console.error("VIP import failed", importError);
      setError(t("vipErrorImport"));
    }
  }

  async function handleInvitationSubmit(event) {
    event.preventDefault();
    setError("");
    setStatusMessage("");

  const payload = {
      firstName: invitationForm.firstName,
      lastName: invitationForm.lastName,
      organization: invitationForm.organization,
      email: String(invitationForm.email || "").trim().toLowerCase(),
      category: invitationForm.category,
      civility: invitationForm.civility || "",
      invitationMailLanguage: invitationForm.invitationMailLanguage || "fr",
      mailGreetingLabel: invitationForm.mailGreetingLabel,
      notes: invitationForm.notes,
      // addDoc ne comprend pas « a.b » comme un chemin (seul updateDoc le fait) : objet imbriqué
      invitedByEdition: { [activeEditionId]: invitationForm.invitedThisEdition },
      updatedAt: serverTimestamp(),
    };

    try {
      await addDoc(collection(db, "vipInvitations"), {
        ...payload,
        archivedAt: null,
        archivedReason: "",
        invitationMailStatus: "not_sent",
        createdAt: serverTimestamp(),
      });
      setStatusMessage(t("vipInvitationAdded"));

      setInvitationForm(createEmptyVipInvitationData());
    } catch (submissionError) {
      console.error("VIP invitation save failed", submissionError);
      setError(t("vipErrorSaveInvitation"));
    }
  }

  async function handleEditingInvitationSubmit(event) {
    event.preventDefault();
    if (!editingInvitationId) return;

    setError("");
    setStatusMessage("");

    const payload = {
      firstName: editingInvitationForm.firstName,
      lastName: editingInvitationForm.lastName,
      organization: editingInvitationForm.organization,
      email: String(editingInvitationForm.email || "").trim().toLowerCase(),
      category: editingInvitationForm.category,
      civility: editingInvitationForm.civility || "",
      invitationMailLanguage: editingInvitationForm.invitationMailLanguage || "fr",
      mailGreetingLabel: editingInvitationForm.mailGreetingLabel,
      notes: editingInvitationForm.notes,
      [`invitedByEdition.${activeEditionId}`]: editingInvitationForm.invitedThisEdition,
      updatedAt: serverTimestamp(),
    };

    try {
      await updateDoc(doc(db, "vipInvitations", editingInvitationId), payload);
      setStatusMessage(t("vipInvitationUpdated"));
      setEditingInvitationId("");
      setEditingInvitationForm(createEmptyVipInvitationData());
    } catch (submissionError) {
      console.error("VIP invitation update failed", submissionError);
      setError(t("vipErrorSaveInvitation"));
    }
  }

  function startEditingInvitation(invitation) {
    setEditingInvitationId(invitation.id);
    setEditingInvitationForm({
      firstName: invitation.firstName || "",
      lastName: invitation.lastName || "",
      email: invitation.email || "",
      organization: invitation.organization || "",
      category: invitation.category || "",
      civility: invitation.civility || "",
      invitationMailLanguage: invitation.invitationMailLanguage || "fr",
      mailGreetingLabel: invitation.mailGreetingLabel || "",
      invitedThisEdition: getInvitationCurrentEditionValue(invitation, activeEditionId),
      notes: invitation.notes || "",
    });
  }

  function cancelEditingInvitation() {
    setEditingInvitationId("");
    setEditingInvitationForm(createEmptyVipInvitationData());
  }

  function startEditingPartnerPortal(portal) {
    setEditingPartnerPortalId(portal.id);
    setPartnerPortalForm({
      portalId: portal.id,
      organizationName: portal.organizationName || "",
      contacts: getVipPortalContacts(portal).length ? getVipPortalContacts(portal) : [createEmptyVipPortalContact()],
      meetingContact: getVipPortalMeetingContact(portal),
      vipPlacesCap: normalizeVipPlacesCap(portal.vipPlacesCap) ?? "",
      standardPlacesCap: normalizeVipPlacesCap(portal.standardPlacesCap) ?? "",
      ...vipCompanionModeFields(getVipPortalCompanionMode(portal)),
      accessPassword: partnerPortalSecrets[portal.id] || "",
      notes: portal.notes || "",
    });
  }

  function cancelEditingPartnerPortal() {
    setPartnerPortalSeparate(false);
    setEditingPartnerPortalId("");
    setPartnerPortalForm(createEmptyVipPartnerPortalData());
  }

  async function handlePartnerPortalSubmit(event) {
    event.preventDefault();
    setError("");
    setStatusMessage("");

    const resolvedPortalId = buildVipPortalId(partnerPortalForm.portalId || partnerPortalForm.organizationName);
    if (!resolvedPortalId) {
      setError(t("vipErrorMissingPortalId"));
      return;
    }

    // Une entreprise = un seul portail : si elle court déjà la Business Race, le
    // partenariat VIP s'ajoute à son portail (sauf « pas la même entreprise »).
    const mergeTarget = !editingPartnerPortalId && detectedRacePortal && !partnerPortalSeparate ? detectedRacePortal : null;
    const takenIds = new Set(partnerPortals.map((portal) => portal.id));
    let resolvedDocId = editingPartnerPortalId || (mergeTarget ? mergeTarget.id : resolvedPortalId);
    if (!editingPartnerPortalId && !mergeTarget && takenIds.has(resolvedDocId) && isBusinessRacePortal(partnerPortals.find((portal) => portal.id === resolvedDocId) || {})) {
      let index = 2;
      while (takenIds.has(`${resolvedPortalId}-${index}`)) index += 1;
      resolvedDocId = `${resolvedPortalId}-${index}`;
    }
    const trimmedPassword = String(partnerPortalForm.accessPassword || "").trim();
    let contacts = normalizeVipPortalContacts(partnerPortalForm.contacts);
    if (mergeTarget && !contacts.some((contact) => contact.firstName || contact.lastName)) {
      contacts = getVipPortalContacts(mergeTarget);
    }
    if (!contacts.some((contact) => contact.firstName || contact.lastName)) {
      setError(t("vipErrorMissingContact"));
      return;
    }
    const mainContact = contacts[0];

    const payload = {
      vipPartner: true,
      organizationName: mergeTarget ? mergeTarget.organizationName || partnerPortalForm.organizationName : partnerPortalForm.organizationName,
      contacts,
      // Vide = contact par défaut (Margot) sur le portail.
      meetingContact: normalizeVipPortalContacts([partnerPortalForm.meetingContact || {}])[0] || null,
      // Champs historiques = premier contact (lus par les écrans plus anciens).
      contactName: buildVipFullName(mainContact),
      contactPhone: mainContact.phone,
      contactEmail: mainContact.email,
      vipPlacesCap: parseVipPlacesCap(partnerPortalForm.vipPlacesCap),
      standardPlacesCap: parseVipPlacesCap(partnerPortalForm.standardPlacesCap),
      ...vipCompanionModeFields(getVipPortalCompanionMode(partnerPortalForm)),
      hasPassword: Boolean(trimmedPassword),
      notes: partnerPortalForm.notes,
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(
        doc(db, "vipPartnerPortals", resolvedDocId),
        {
          ...payload,
          createdAt: editingPartnerPortalId || mergeTarget
            ? partnerPortals.find((portal) => portal.id === resolvedDocId)?.createdAt || serverTimestamp()
            : serverTimestamp(),
        },
        { merge: true },
      );

      await setDoc(
        doc(db, "vipPartnerPortalSecrets", resolvedDocId),
        { accessPassword: trimmedPassword, updatedAt: serverTimestamp() },
        { merge: true },
      );

      setStatusMessage(
        editingPartnerPortalId
          ? t("vipPortalUpdated")
          : mergeTarget
            ? tr(`Partenariat VIP ajouté au portail de ${payload.organizationName} : même lien, places cumulées pour l'entreprise.`, `VIP partnership added to ${payload.organizationName}'s portal: same link, places added up for the company.`)
            : t("vipPortalCreated"),
      );
      setPartnerPortalSeparate(false);
      setPartnerPortalForm(createEmptyVipPartnerPortalData());
      setEditingPartnerPortalId("");
    } catch (submissionError) {
      console.error("VIP partner portal save failed", submissionError);
      setError(t("vipErrorSavePortal"));
    }
  }

  function buildInvitationMailFor(buildVipInvitationMail, invitation) {
    return buildVipInvitationMail({
      civility: invitation.civility,
      email: String(invitation.email || "").trim(),
      firstName: invitation.firstName,
      greetingLabel: invitation.mailGreetingLabel,
      invitationUrl: buildAppUrl("/vip"),
      language: invitation.invitationMailLanguage,
      lastName: invitation.lastName,
      organization: invitation.organization,
    });
  }

  // Ouvre l'aperçu (une ou plusieurs invitations) : rien ne part avant « Envoyer ».
  async function openInvitationPreview(list) {
    setError("");
    setStatusMessage("");

    if (!list.length) {
      setError(t("vipErrorNoSelectionEmail"));
      return;
    }

    try {
      const mailModule = await loadMailQueueModule();
      setMailPreview({
        invitations: list,
        mailModule,
        buildMail: (invitation) => buildInvitationMailFor(mailModule.buildVipInvitationMail, invitation),
      });
    } catch (loadError) {
      console.error("VIP invitation preview failed", loadError);
      setError(loadError?.message || t("vipErrorSendInvitation"));
    }
  }

  // Un e-mail par invité, sa seule adresse en « À » (pas de copie) : les
  // invités ne voient jamais les adresses des autres.
  async function handleConfirmSendInvitations() {
    if (!mailPreview) return;
    const { invitations: list, mailModule } = mailPreview;
    const invitationsWithEmail = list.filter((invitation) => String(invitation.email || "").trim());
    setError("");
    setStatusMessage("");
    setMailSending(true);
    let sentCount = 0;

    try {
      for (const invitation of invitationsWithEmail) {
        // eslint-disable-next-line no-unused-vars
        const { greeting, ...payload } = buildInvitationMailFor(mailModule.buildVipInvitationMail, invitation);
        await mailModule.enqueueTransactionalMail(payload);
        await updateDoc(doc(db, "vipInvitations", invitation.id), {
          invitationMailStatus: "sent",
          invitationSentAt: serverTimestamp(),
          invitationSentBy: [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(" ").trim()
            || String(userProfile?.displayName || userProfile?.email || "").trim(),
          updatedAt: serverTimestamp(),
        });
        sentCount += 1;
      }

      setStatusMessage(
        invitationsWithEmail.length === 1
          ? t("vipInvitationSentTo").replace("{email}", invitationsWithEmail[0].email)
          : t("vipInvitationsSentCount").replace("{count}", sentCount),
      );
      setSelectedInvitationIds(new Set());
    } catch (mailError) {
      console.error("VIP invitation mail failed", mailError);
      const base = mailError?.message || t("vipErrorSendSelected");
      setError(sentCount ? `${base} ${tr(`(${sentCount} envoyé(s) avant l'erreur)`, `(${sentCount} sent before the error)`)}` : base);
    } finally {
      setMailSending(false);
      setMailPreview(null);
    }
  }

  function toggleInvitationSelection(invitationId) {
    setSelectedInvitationIds((current) => {
      const next = new Set(current);
      if (next.has(invitationId)) {
        next.delete(invitationId);
      } else {
        next.add(invitationId);
      }
      return next;
    });
  }

  function handleSelectAllFilteredInvitations() {
    setSelectedInvitationIds(new Set(filteredInvitationRows.map((invitation) => invitation.id)));
  }

  function handleClearInvitationSelection() {
    setSelectedInvitationIds(new Set());
  }

  async function handleInvitationCivility(invitation, civility) {
    try {
      await updateDoc(doc(db, "vipInvitations", invitation.id), { civility, updatedAt: serverTimestamp() });
    } catch (civilityError) {
      console.error("VIP civility update failed", civilityError);
      setError(tr("La civilité n'a pas pu être enregistrée.", "The title could not be saved."));
    }
  }

  // Civilité pour toutes les invitations cochées (« Bonjour Monsieur Goergen »).
  async function handleBulkCivility(civility) {
    if (!civility || !selectedInvitationIds.size) return;
    setError("");
    setStatusMessage("");
    try {
      await Promise.all(
        [...selectedInvitationIds].map((id) => updateDoc(doc(db, "vipInvitations", id), { civility, updatedAt: serverTimestamp() })),
      );
      setStatusMessage(tr(`Civilité mise à jour pour ${selectedInvitationIds.size} invité(s).`, `Title updated for ${selectedInvitationIds.size} guest(s).`));
    } catch (bulkError) {
      console.error("VIP bulk civility failed", bulkError);
      setError(tr("La civilité n'a pas pu être enregistrée.", "The title could not be saved."));
    }
  }

  function handleSendSelectedInvitations() {
    const chosen = filteredInvitationRows.filter((invitation) => selectedInvitationIds.has(invitation.id));
    // L'invitation VIP ne part qu'aux invités VIP de l'édition : les contacts
    // « conférence seulement » sont invités depuis Conférence › Invitations.
    const list = chosen.filter((invitation) => invitation.invitedThisEdition === "oui");
    const left = chosen.length - list.length;
    // openInvitationPreview efface les messages en commençant : le nôtre vient après.
    if (list.length || !left) openInvitationPreview(list);
    if (left) {
      setStatusMessage(tr(
        `${left} contact(s) coché(s) avec « VIP ${activeEditionId} = Non » laissé(s) de côté.`,
        `${left} selected contact(s) with "VIP ${activeEditionId} = No" left out.`,
      ));
    }
  }

  async function handleForceRegistration(invitation) {
    setError("");
    setStatusMessage("");

    try {
      const matchedRegistration = findMatchingVipRegistration(allRegistrations, invitation);

      if (!matchedRegistration) {
        const registrationRef = await addDoc(collection(db, "vipAdminRegistrations"), {
          editionId: activeEditionId,
          source: "forced_from_invitation",
          forcedFromInvitationId: invitation.id,
          firstName: invitation.firstName || "",
          lastName: invitation.lastName || "",
          email: String(invitation.email || "").trim().toLowerCase(),
          organization: invitation.organization || "",
          vipTourChoice: "none",
          pickupPoint: "Accueil VIP",
          badgePrintStatus: "non_imprime",
          registrationStatus: "forced",
          notes: invitation.notes || "",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await updateDoc(doc(db, "vipInvitations", invitation.id), {
          forcedRegistrationId: registrationRef.id,
          updatedAt: serverTimestamp(),
        });
      }

      setStatusMessage(t("vipForcedRegistrationSaved"));
    } catch (registrationError) {
      console.error("Force VIP registration failed", registrationError);
      setError(t("vipErrorForceRegistration"));
    }
  }

  async function handleToggleArchiveInvitation(invitation) {
    setError("");
    setStatusMessage("");

    try {
      const nextArchived = !isInvitationArchived(invitation);
      await updateDoc(doc(db, "vipInvitations", invitation.id), {
        archivedAt: nextArchived ? serverTimestamp() : null,
        archivedReason: nextArchived ? "Archivage manuel" : "",
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(nextArchived ? t("vipInvitationArchived") : t("vipInvitationReactivated"));
    } catch (archiveError) {
      console.error("VIP invitation archive failed", archiveError);
      setError(t("vipErrorToggleArchive"));
    }
  }

  async function handleRegistrationSubmit(event) {
    event.preventDefault();
    setError("");
    setStatusMessage("");

    try {
      await addDoc(
        collection(db, "vipAdminRegistrations"),
        buildVipRegistrationPayload(registrationForm, {
          editionId: activeEditionId,
          source: "admin_manual",
          pickupPoint: registrationForm.pickupPoint || "Accueil VIP",
          badgePrintStatus: registrationForm.badgePrintStatus || "non_imprime",
          registrationStatus: registrationForm.registrationStatus || "confirmed",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      setRegistrationForm(createEmptyVipAdminRegistrationData());
      setStatusMessage(t("vipRegistrantAdded"));
    } catch (submissionError) {
      console.error("VIP admin manual registration failed", submissionError);
      setError(t("vipErrorAddRegistrant"));
    }
  }

  async function handleRegistrationFieldUpdate(registration, patch) {
    setError("");
    setStatusMessage("");

    try {
      await updateDoc(getRegistrationDocumentRef(registration), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch (updateError) {
      console.error("VIP registration update failed", updateError);
      setError(t("vipErrorUpdateRegistrant"));
      return false;
    }
  }

  async function handleRegistrationChildrenUpdate(registration, children) {
    const added = children.length > getVipEntryChildren(registration).length;
    const saved = await handleRegistrationFieldUpdate(registration, { children });
    if (saved && added && registration.badgePrintStatus === "imprime") {
      setStatusMessage(
        tr(
          "Enfant ajouté. Le badge de cet invité est déjà imprimé : remettez-le « en file » pour imprimer celui de l'enfant.",
          "Child added. This guest's badge is already printed: put it back in the queue to print the child's badge.",
        ),
      );
    }
    return saved;
  }

  // Exports exactly the rows currently shown (respects search + filters), not
  // the whole database — an admin filtering to one tour or one badge status
  // expects the export to match what they're looking at on screen.
  async function handleExportRegistrationsExcel() {
    setIsExportingVip(true);
    setError("");
    setStatusMessage("");
    try {
      const ExcelJSModule = await import("exceljs");
      const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "MyCLIM";
      workbook.created = new Date();
      workbook.title = `VIP ${activeEditionId}`;

      const sheet = workbook.addWorksheet("VIP");
      sheet.columns = [
        { header: "Prénom", key: "firstName", width: 16 },
        { header: "Nom", key: "lastName", width: 16 },
        { header: "Organisation", key: "organization", width: 24 },
        { header: "Email", key: "email", width: 26 },
        { header: "Téléphone", key: "phone", width: 16 },
        { header: "Tour VIP", key: "vipTour", width: 30 },
        { header: "Point de RDV", key: "pickupPoint", width: 18 },
        { header: "Badge", key: "badgePrintStatus", width: 16 },
        { header: "Source", key: "sourceType", width: 18 },
        { header: "Invité(e) +1", key: "guestName", width: 20 },
        { header: "Enfants", key: "children", width: 30 },
        { header: "Notes", key: "notes", width: 30 },
      ];
      sheet.getRow(1).font = { bold: true };

      sortedRegistrationRows.forEach((registration) => {
        sheet.addRow({
          firstName: registration.firstName || "",
          lastName: registration.lastName || "",
          organization: registration.organization || "",
          email: registration.email || "",
          phone: registration.phone || "",
          category: registration.matchedInvitation?.category || "",
          vipTour: getVipTourChoiceLabel(registration.vipTourChoice || "none"),
          pickupPoint: registration.pickupPoint || "",
          badgePrintStatus: registration.badgePrintStatus || "non_imprime",
          sourceType: registration.sourceType || "",
          guestName:
            buildVipFullName({ firstName: registration.guestFirstName, lastName: registration.guestLastName }) ||
            (registration.hasCompanion ? "+1" : ""),
          children: getVipEntryChildren(registration).map((child) => formatVipChildLabel(child)).join(", "),
          notes: registration.matchedInvitation?.notes || registration.notes || "",
        });
      });

      const filename = `vip-inscrits-${activeEditionId}.xlsx`;
      await downloadWorkbook(workbook, filename);
      setStatusMessage(`Export Excel prêt : ${filename}`);
    } catch (exportError) {
      console.error("VIP Excel export failed", exportError);
      setError("L'export Excel a échoué.");
    } finally {
      setIsExportingVip(false);
    }
  }

  // Export des tours VIP : une feuille par tour, une ligne par personne
  // (invité, puis son accompagnant et ses enfants), pour les guides.
  async function handleExportToursExcel(groups, sourceLabel) {
    setIsExportingVip(true);
    setError("");
    setStatusMessage("");
    try {
      const ExcelJSModule = await import("exceljs");
      const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "MyCLIM";
      workbook.created = new Date();
      workbook.title = `Tours VIP ${activeEditionId}`;
      [
        ["coque", "Tour Coque"],
        ["coulisses", "Tour Coulisses"],
      ].forEach(([tour, sheetName]) => {
        const sheet = workbook.addWorksheet(sheetName);
        sheet.columns = [
          { header: "#", key: "num", width: 5 },
          { header: "Nom", key: "lastName", width: 18 },
          { header: "Prénom", key: "firstName", width: 16 },
          { header: "Rôle", key: "role", width: 16 },
          { header: "Organisation", key: "organization", width: 24 },
          { header: "Provenance", key: "source", width: 26 },
          { header: "Téléphone", key: "phone", width: 16 },
          { header: "Présent", key: "present", width: 9 },
        ];
        sheet.getRow(1).font = { bold: true };
        let num = 0;
        (groups[tour] || []).forEach((registration) => {
          const base = { organization: registration.organization || "", source: sourceLabel(registration) };
          num += 1;
          sheet.addRow({ ...base, num, lastName: registration.lastName || "", firstName: registration.firstName || "", role: "Invité", phone: registration.phone || "" });
          if (vipEntryHasCompanion(registration)) {
            num += 1;
            sheet.addRow({ ...base, num, lastName: registration.guestLastName || "(à préciser)", firstName: registration.guestFirstName || "", role: "Accompagnant" });
          }
          getVipEntryChildren(registration).forEach((child) => {
            num += 1;
            sheet.addRow({ ...base, num, lastName: child.lastName || "", firstName: child.firstName || "", role: child.birthYear ? `Enfant (${child.birthYear})` : "Enfant" });
          });
        });
      });
      const filename = `vip-tours-${activeEditionId}.xlsx`;
      await downloadWorkbook(workbook, filename);
      setStatusMessage(`Export Excel prêt : ${filename}`);
    } catch (exportError) {
      console.error("VIP tours Excel export failed", exportError);
      setError("L'export Excel a échoué.");
    } finally {
      setIsExportingVip(false);
    }
  }

  // The invitation list is primarily a mailing list — recipient, contact
  // language and whether the invite mail already went out — rather than the
  // richer per-guest details tracked once someone actually registers.
  async function handleExportInvitationsExcel() {
    setIsExportingVip(true);
    setError("");
    setStatusMessage("");
    try {
      const ExcelJSModule = await import("exceljs");
      const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "MyCLIM";
      workbook.created = new Date();
      workbook.title = `VIP — invitations ${activeEditionId}`;

      const sheet = workbook.addWorksheet("Invitations");
      sheet.columns = [
        { header: "Prénom", key: "firstName", width: 16 },
        { header: "Nom", key: "lastName", width: 16 },
        { header: "Email", key: "email", width: 28 },
        { header: "Organisation", key: "organization", width: 24 },
        { header: "Langue mail", key: "invitationMailLanguage", width: 12 },
        { header: "Mail envoyé", key: "mailSent", width: 14 },
        { header: "Invité VIP cette édition", key: "invitedThisEdition", width: 16 },
        { header: "Invité conférence", key: "conferenceThisEdition", width: 16 },
        { header: "Venu à la conférence", key: "conferenceVisits", width: 16 },
        { header: "Archivé", key: "archived", width: 12 },
        { header: "Déjà inscrit", key: "registered", width: 14 },
        { header: "Notes", key: "notes", width: 30 },
      ];
      sheet.getRow(1).font = { bold: true };

      filteredInvitationRows.forEach((invitation) => {
        sheet.addRow({
          firstName: invitation.firstName || "",
          lastName: invitation.lastName || "",
          email: invitation.email || "",
          organization: invitation.organization || "",
          category: invitation.category || "",
          invitationMailLanguage: invitation.invitationMailLanguage || "",
          mailSent: invitation.invitationMailStatus === "sent" ? "Oui" : "Non",
          invitedThisEdition: invitation.invitedThisEdition === "oui" ? "Oui" : "Non",
          conferenceThisEdition: invitation.conferenceThisEdition === "oui" ? "Oui" : "Non",
          conferenceVisits: invitation.conferenceVisits.join(", "),
          archived: invitation.archived ? "Oui" : "Non",
          registered: invitation.matchedRegistration ? "Oui" : "Non",
          notes: invitation.notes || "",
        });
      });

      const filename = `vip-invitations-${activeEditionId}.xlsx`;
      await downloadWorkbook(workbook, filename);
      setStatusMessage(`Export Excel prêt : ${filename}`);
    } catch (exportError) {
      console.error("VIP invitations Excel export failed", exportError);
      setError("L'export Excel a échoué.");
    } finally {
      setIsExportingVip(false);
    }
  }

  const invitationRows = useMemo(
    () =>
      invitations
        .slice()
        .sort((left, right) => buildVipFullName(left).localeCompare(buildVipFullName(right), "fr"))
        .map((invitation) => ({
          ...invitation,
          invitedThisEdition: getInvitationCurrentEditionValue(invitation, activeEditionId),
          // Conférence Athlete@Work : même carnet, sa propre colonne (vide = comme VIP).
          conferenceThisEdition: getConferenceInviteValue(invitation, activeEditionId),
          conferenceFollowsVip: conferenceFollowsVip(invitation, activeEditionId),
          conferenceVisits: listConferenceVisits(invitation),
          archived: isInvitationArchived(invitation),
          matchedRegistration: findMatchingVipRegistration(allRegistrations, invitation),
        })),
    [activeEditionId, allRegistrations, invitations],
  );

  // Filtres de la liste d'invitation. `skip` permet de compter les lignes
  // d'une pastille en ignorant le filtre de cette même pastille.
  const invitationMatchesFilters = useCallback(
    (invitation, skip = "") => {
      if (!matchesVipSearch(invitation, invitationSearch)) return false;
      if (skip !== "archive") {
        if (invitationArchiveFilter === "actifs" && invitation.archived) return false;
        if (invitationArchiveFilter === "archives" && !invitation.archived) return false;
      }
      if (skip !== "mail") {
        if (invitationMailFilter === "envoyes" && invitation.invitationMailStatus !== "sent") return false;
        if (invitationMailFilter === "non_envoyes" && invitation.invitationMailStatus === "sent") return false;
      }
      const { organization, category, invited, conference, match, language: mailLanguage } = invitationFilters;
      if (organization && normalizeVipComparableValue(invitation.organization) !== organization) return false;
      if (category && normalizeVipComparableValue(invitation.category) !== category) return false;
      if (invited && (invitation.invitedThisEdition === "oui" ? "oui" : "non") !== invited) return false;
      if (conference && invitation.conferenceThisEdition !== conference) return false;
      if (match === "inscrit" && !invitation.matchedRegistration) return false;
      if (match === "a_rapprocher" && invitation.matchedRegistration) return false;
      if (mailLanguage && (invitation.invitationMailLanguage === "en" ? "en" : "fr") !== mailLanguage) return false;
      return true;
    },
    [invitationArchiveFilter, invitationFilters, invitationMailFilter, invitationSearch],
  );

  const filteredInvitationRows = useMemo(
    () =>
      invitationRows
        .filter((invitation) => invitationMatchesFilters(invitation))
        .sort((left, right) => compareInvitations(left, right, invitationSort)),
    [invitationMatchesFilters, invitationRows, invitationSort],
  );

  // Valeurs proposées dans les menus Organisation / Catégorie, avec leur nombre.
  const invitationFilterOptions = useMemo(() => {
    const collect = (field) => {
      const byKey = new Map();
      invitationRows.forEach((invitation) => {
        const label = String(invitation[field] || "").trim();
        if (!label) return;
        const key = normalizeVipComparableValue(label);
        const current = byKey.get(key) || { key, label, count: 0 };
        current.count += 1;
        byKey.set(key, current);
      });
      return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label, "fr", { sensitivity: "base" }));
    };
    return { organizations: collect("organization"), categories: collect("category") };
  }, [invitationRows]);

  const invitationMailCounts = useMemo(() => {
    const rows = invitationRows.filter((invitation) => invitationMatchesFilters(invitation, "mail"));
    const sent = rows.filter((invitation) => invitation.invitationMailStatus === "sent").length;
    return { tous: rows.length, envoyes: sent, non_envoyes: rows.length - sent };
  }, [invitationMatchesFilters, invitationRows]);

  const activeInvitationFilterCount =
    Object.values(invitationFilters).filter(Boolean).length + (invitationMailFilter !== "tous" ? 1 : 0) + (invitationSearch ? 1 : 0);

  function resetInvitationFilters() {
    setInvitationFilters(EMPTY_INVITATION_FILTERS);
    setInvitationMailFilter("tous");
    setInvitationArchiveFilter("actifs");
    setInvitationSearch("");
  }

  const registrationRows = useMemo(
    () =>
      allRegistrations.map((registration) => ({
        ...registration,
        matchedInvitation: findMatchingVipInvitation(invitations, registration),
      })),
    [allRegistrations, invitations],
  );

  // Personnes inscrites à un tour (invité + accompagnant + enfants), toutes sources.
  const registrationTourName = (value) =>
    ({ coque: tr("La Coque", "The Coque"), coulisses: tr("Coulisses", "Behind the scenes"), none: tr("Pas de tour", "No tour") })[value] || value;

  const tourPeopleCount = useMemo(
    () =>
      registrationRows
        .filter((row) => ["coque", "coulisses"].includes(String(row.vipTourChoice || "none")))
        .reduce((sum, row) => sum + countVipEntryPlaces(row), 0),
    [registrationRows],
  );

  const filteredRegistrationRows = useMemo(
    () =>
      registrationRows.filter((registration) => {
        if (
          !matchesVipSearch(
            {
              ...registration,
              category: registration.matchedInvitation?.category || "",
              notes: registration.matchedInvitation?.notes || registration.notes || "",
            },
            registrationSearch,
          )
        ) {
          return false;
        }

        if (registrationSourceFilter !== "tous" && registration.sourceType !== registrationSourceFilter) return false;
        if (registrationBadgeFilter !== "tous" && (registration.badgePrintStatus || "non_imprime") !== registrationBadgeFilter) return false;
        if (registrationTourFilter !== "tous" && (registration.vipTourChoice || "none") !== registrationTourFilter) return false;

        return true;
      }),
    [registrationBadgeFilter, registrationRows, registrationSearch, registrationSourceFilter, registrationTourFilter],
  );

  const sortedRegistrationRows = useMemo(() => {
    const byName = (left, right) =>
      `${left.lastName || ""} ${left.firstName || ""}`.localeCompare(`${right.lastName || ""} ${right.firstName || ""}`, "fr", { sensitivity: "base" });
    const keyOf = {
      name: () => 0,
      people: (row) => countVipEntryPlaces(row),
      source: (row) => `${row.sourceType || ""} ${partnerPortals.find((portal) => portal.id === row.portalId)?.organizationName || ""}`,
      tour: (row) => REGISTRATION_TOUR_ORDER[registrationTourKey(row)],
      badge: (row) => REGISTRATION_BADGE_ORDER[row.badgePrintStatus || "non_imprime"] ?? 0,
      pickup: (row) => row.pickupPoint || "Accueil VIP",
    }[registrationSort.key] || (() => 0);
    const direction = registrationSort.dir === "desc" ? -1 : 1;
    return [...filteredRegistrationRows].sort((left, right) => {
      const a = keyOf(left);
      const b = keyOf(right);
      const primary = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "fr", { sensitivity: "base" });
      if (primary) return primary * direction;
      return registrationSort.key === "name" ? byName(left, right) * direction : byName(left, right);
    });
  }, [filteredRegistrationRows, partnerPortals, registrationSort]);

  const selectedFilteredInvitationCount = useMemo(
    () => filteredInvitationRows.filter((invitation) => selectedInvitationIds.has(invitation.id)).length,
    [filteredInvitationRows, selectedInvitationIds],
  );

  const partnerPortalRows = useMemo(
    () =>
      partnerPortals
        .filter(portalHasVipModule)
        .sort((left, right) =>
          String(left.organizationName || left.id || "").localeCompare(String(right.organizationName || right.id || ""), "fr"),
        )
        .map((portal) => ({
          ...portal,
          contactList: getVipPortalContacts(portal),
          caps: getVipPortalCaps(portal),
          places: computeVipPortalPlaces(
            portal,
            partnerRegistrations.filter((entry) => entry.portalId === portal.id),
          ),
          portalUrl: buildVipPartnerPortalUrl(portal.id),
          portalPreviewUrl: canOpenVipPartnerPortalLocally() ? buildVipPartnerPortalPath(portal.id) : "",
        })),
    [partnerPortals, partnerRegistrations],
  );

  const pendingPlaceRequests = useMemo(
    () =>
      placeRequests
        .filter((request) => (request.status || "pending") === "pending")
        // Entreprises Business Race sans partenariat : leurs demandes se traitent dans Business Race.
        .filter((request) => portalHasVipModule(partnerPortals.find((portal) => portal.id === request.portalId) || {}))
        .map((request) => ({
          ...request,
          portalName: partnerPortals.find((portal) => portal.id === request.portalId)?.organizationName || request.portalId,
        }))
        .sort((left, right) => (left.createdAt?.toMillis?.() || 0) - (right.createdAt?.toMillis?.() || 0)),
    [partnerPortals, placeRequests],
  );

  const formatPlaces = (used, cap) => (cap === null ? `${used}` : `${used} / ${cap}`);

  // Portail Business Race (sans partenariat VIP) de la même entreprise, à la création.
  const detectedRacePortal =
    !editingPartnerPortalId && (partnerPortalForm.organizationName || partnerPortalForm.contacts?.[0]?.email)
      ? findExistingPortal(
          partnerPortals.filter((portal) => isBusinessRacePortal(portal) && !portalHasVipModule(portal)),
          { organizationName: partnerPortalForm.portalId || partnerPortalForm.organizationName, email: partnerPortalForm.contacts?.[0]?.email },
        )
      : null;
  const editingRacePortal = editingPartnerPortalId
    ? partnerPortals.find((portal) => portal.id === editingPartnerPortalId && isBusinessRacePortal(portal)) || null
    : null;
  const racePackLabel = (portal) => {
    const pack = getBusinessRacePack(portal.businessRacePack);
    return pack ? tr(pack.labelFr, pack.labelEn) : "";
  };

  return (
    <div className="stacked-entry vip-admin">
      <header className="vip-admin-head">
        <div>
          <h1>{t("vipAdminTitle")}</h1>
          <p>{t("vipAdminSubtitle").replace("{edition}", activeEditionLabel)}</p>
        </div>
        <dl className="vip-admin-kpis">
          <div><dt>{t("vipAdminStatInvitations")}</dt><dd>{invitationRows.length}</dd></div>
          <div><dt>{t("vipAdminStatRegistrations")}</dt><dd>{registrationRows.length}</dd></div>
          <div><dt>{t("vipAdminStatQueued")}</dt><dd>{registrationRows.filter((row) => row.badgePrintStatus === "en_file").length}</dd></div>
          <div><dt>{t("vipAdminStatPrinted")}</dt><dd>{registrationRows.filter((row) => row.badgePrintStatus === "imprime").length}</dd></div>
        </dl>
      </header>
      {editionLoading || loading ? <p className="panel-note">{t("vipAdminLoading")}</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
      {statusMessage ? <p className="panel-note panel-note--success">{statusMessage}</p> : null}

      <details className="vip-explainer">
        <summary>{t("vipExplainerToggle")}</summary>
        <p className="panel-note">
          {tr(
            "Trois façons d'arriver dans la liste des inscrits, une seule liste à la fin.",
            "Three ways onto the guest list, one single list at the end.",
          )}
        </p>
        <ol className="vip-explainer-list">
          <li>
            <strong>{tr("Inviter", "Invite")}</strong> {tr("(onglet « Invités »)", "(\"Invités\" tab)")}
            <p>
              {tr(
                `Le carnet d'adresses des VIP, gardé d'une édition à l'autre. « Invité en ${activeEditionId} ? » dit qui on invite cette année. Pour envoyer : « Aperçu » sur une ligne, ou cocher plusieurs invités puis « Envoyer le mail aux sélectionnés ». Une fenêtre montre toujours l'e-mail exact avant l'envoi, et chaque invité reçoit son propre e-mail : personne ne voit les adresses des autres. En début de ligne, ✓ = invitation envoyée, ✕ = pas encore.`,
                `The VIP address book, kept from one edition to the next. "Invited in ${activeEditionId}?" says who is invited this year. To send: "Preview" on a row, or tick several guests then "Send to selected". A window always shows the exact e-mail before sending, and each guest gets their own e-mail: nobody sees the other addresses. At the start of each row, ✓ = invitation sent, ✕ = not yet.`,
              )}
            </p>
            <p>
              {tr(
                "Filtres : envoyée ou pas, organisation (ex. Lihps), invité cette année, inscription, langue. Un clic sur un titre de colonne trie la liste ; un clic sur le nom (ou « Sans nom ») ouvre la fiche à modifier. Le menu « ⋯ » d'une ligne propose Modifier, Inscrire directement et Archiver.",
                "Filters: sent or not, organisation (e.g. Lihps), invited this year, registration, language. Click a column title to sort; click a name (or \"No name\") to edit the record. The \"⋯\" menu of a row offers Edit, Register directly and Archive.",
              )}
            </p>
          </li>
          <li>
            <strong>{tr("L'invité confirme", "The guest confirms")}</strong> {tr("(formulaire /vip, lien dans l'e-mail)", "(/vip form, link in the e-mail)")}
            <p>
              {tr(
                "L'invité remplit le formulaire : l'invitation vaut pour lui, +1 accompagnant et +1 enfant (l'enfant a besoin d'une entrée et reçoit un badge) ; pour plus d'enfants, il écrit à events@fla.lu. Il passe alors dans « Inscrits », et la colonne « Inscrit ? » de l'onglet Invités passe à « ✓ Inscrit » (lien fait par e-mail, sinon par nom).",
                "The guest fills in the form: the invitation covers them, +1 companion and +1 child (the child needs an entry and gets a badge); for more children they write to events@fla.lu. They then appear in \"Inscrits\", and the \"Registered?\" column of the Invités tab shows \"✓ Registered\" (linked by e-mail, otherwise by name).",
              )}
            </p>
          </li>
          <li>
            <strong>{tr("Portails partenaires", "Partner portals")}</strong> {tr("(onglet « Portails partenaires »)", "(\"Portails partenaires\" tab)")}
            <p>
              {tr(
                "Pour une organisation qui gère elle-même ses invités (sponsor, partenaire) : un lien dédié, avec ses places VIP et/ou normales et un mot de passe vérifié côté serveur. Elle ajoute et retire ses invités sans passer par vous.",
                "For an organisation that manages its own guests (sponsor, partner): a dedicated link with its VIP and/or standard places and a password checked on the server. It adds and removes its guests without going through you.",
              )}
            </p>
          </li>
          <li>
            <strong>{tr("Inscrire soi-même", "Register yourself")}</strong> {tr("(menu « ⋯ » ou onglet « Inscrits »)", "(\"⋯\" menu or \"Inscrits\" tab)")}
            <p>
              {tr(
                "Quand quelqu'un confirme par téléphone ou par e-mail sans remplir le formulaire : « Inscrire directement » dans le menu « ⋯ » de son invitation, ou ajout manuel dans l'onglet Inscrits.",
                "When someone confirms by phone or e-mail without filling in the form: \"Register directly\" in the \"⋯\" menu of their invitation, or manual entry in the Inscrits tab.",
              )}
            </p>
          </li>
        </ol>
        <p className="panel-note">
          {tr("Quelle que soit la porte d'entrée, tout finit dans l'onglet", "Whatever the entry point, everything ends up in the")}{" "}
          <strong>{tr("« Inscrits »", "\"Inscrits\" tab")}</strong>
          {tr(
            " : c'est la liste du jour J (visites, badges, caisse). La colonne « Provenance » indique d'où vient chaque inscription et si une invitation lui correspond.",
            ": it is the list for the meeting day (tours, badges, cash desk). The \"Source\" column shows where each registration comes from and whether an invitation matches it.",
          )}
        </p>
        <p className="panel-note">
          {t("vipAdminImportNotePrefix")} <strong>{vipImport2027.metadata.recordCount}</strong>{" "}
          {t("vipAdminImportNoteSuffix")}
        </p>
      </details>

      <div className="vip-admin-tabs" role="tablist" aria-label={t("vipTabNavAriaLabel")}>
        {[
          ["invitations", t("vipTabInvitations"), invitationRows.length],
          ["registrations", t("vipTabRegistrations"), registrationRows.length],
          ["partner-portals", t("vipTabPartnerPortals"), partnerPortalRows.length],
          ["tours", tr("Tours VIP", "VIP tours"), tourPeopleCount],
        ].map(([key, label, count]) => (
          <button
            key={key}
            role="tab"
            aria-selected={activeVipTab === key}
            className={`vip-admin-tab${activeVipTab === key ? " is-active" : ""}`}
            type="button"
            onClick={() => setActiveVipTab(key)}
          >
            {label}
            <span className="vip-admin-tab__count">{count}</span>
          </button>
        ))}
      </div>

      {activeVipTab === "invitations" ? (
        <>
          {showInvitationForm ? (
          <Panel
            title={t("vipAddInvitationTitle")}
            subtitle={t("vipAddInvitationSubtitle")}
            actions={<button type="button" className="button button--neutral" onClick={() => setShowInvitationForm(false)}>{t("vipHideForm")}</button>}
          >
            <form className="auth-form auth-form--compact vip-admin-form vip-admin-form--inline" onSubmit={handleInvitationSubmit}>
              <AuthFormField label={t("vipFieldFirstName")} required>
                <input name="firstName" required value={invitationForm.firstName} onChange={handleInvitationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldLastName")} required>
                <input name="lastName" required value={invitationForm.lastName} onChange={handleInvitationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldEmail")}>
                <input name="email" type="email" value={invitationForm.email} onChange={handleInvitationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldOrganization")}>
                <input name="organization" value={invitationForm.organization} onChange={handleInvitationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldMailLanguage")} required>
                <select
                  name="invitationMailLanguage"
                  value={invitationForm.invitationMailLanguage}
                  onChange={handleInvitationChange}
                >
                  <option value="fr">{t("vipLangFrench")}</option>
                  <option value="en">{t("vipLangEnglish")}</option>
                </select>
              </AuthFormField>
              <AuthFormField label={tr("Civilité (mail)", "Title (e-mail)")}>
                <select name="civility" value={invitationForm.civility || ""} onChange={handleInvitationChange}>
                  <option value="">{tr("À choisir", "To choose")}</option>
                  <option value="M">Monsieur</option>
                  <option value="Mme">Madame</option>
                  <option value="none">{tr("Sans civilité", "No title")}</option>
                </select>
              </AuthFormField>
              <AuthFormField label={t("vipFieldMailGreeting")}>
                <input
                  name="mailGreetingLabel"
                  placeholder={t("vipMailGreetingPlaceholder")}
                  title={t("vipFieldMailGreetingHint")}
                  value={invitationForm.mailGreetingLabel}
                  onChange={handleInvitationChange}
                />
              </AuthFormField>
              <AuthFormField label={t("vipFieldInvitedThisEdition")} required>
                <select name="invitedThisEdition" value={invitationForm.invitedThisEdition} onChange={handleInvitationChange}>
                  <option value="oui">{t("vipYes")}</option>
                  <option value="non">{t("vipNo")}</option>
                </select>
              </AuthFormField>
              <AuthFormField className="vip-admin-form__wide" label={t("vipFieldNotes")}>
                <input name="notes" value={invitationForm.notes} onChange={handleInvitationChange} />
              </AuthFormField>
              <div className="panel-actions vip-admin-form__actions">
                <button className="button button--primary" type="submit">
                  {t("vipAddToInvitationList")}
                </button>
              </div>
            </form>
          </Panel>
          ) : null}

          <Panel
            title={t("vipInvitationListTitle")}
            subtitle={t("vipInvitationListSubtitle")}
            actions={
              <div className="vip-admin-head-actions">
                {showInvitationForm ? null : (
                  <button type="button" className="button button--primary" onClick={() => setShowInvitationForm(true)}>
                    + {t("vipNewInvitation")}
                  </button>
                )}
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={handleExportInvitationsExcel}
                  disabled={isExportingVip || filteredInvitationRows.length === 0}
                >
                  {isExportingVip ? "Export…" : `Excel (${filteredInvitationRows.length})`}
                </button>
              </div>
            }
          >
            <div className="vip-filterbar">
              <input
                className="vip-filterbar__search"
                type="search"
                placeholder={t("vipSearchPlaceholder")}
                value={invitationSearch}
                onChange={(event) => setInvitationSearch(event.target.value)}
              />
              <div className="vip-filterbar__chips" role="group" aria-label={tr("Invitation envoyée", "Invitation sent")}>
                {[
                  { value: "tous", label: tr("Tous", "All") },
                  { value: "envoyes", label: tr("✓ Envoyée", "✓ Sent") },
                  { value: "non_envoyes", label: tr("✕ Pas encore", "✕ Not yet") },
                ].map((option) => (
                  <button
                    key={option.value}
                    className={`vip-chip${invitationMailFilter === option.value ? " is-active" : ""}`}
                    type="button"
                    aria-pressed={invitationMailFilter === option.value}
                    onClick={() => setInvitationMailFilter(option.value)}
                  >
                    {option.label}
                    <span className="vip-chip__count">{invitationMailCounts[option.value]}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="vip-filterbar vip-filterbar--selects">
              <label className={`vip-filter${invitationFilters.organization ? " is-set" : ""}`}>
                <span>{tr("Organisation", "Organisation")}</span>
                <select
                  value={invitationFilters.organization}
                  onChange={(event) => setInvitationFilters((current) => ({ ...current, organization: event.target.value }))}
                >
                  <option value="">{tr("Toutes", "All")}</option>
                  {invitationFilterOptions.organizations.map((option) => (
                    <option key={option.key} value={option.key}>{`${option.label} (${option.count})`}</option>
                  ))}
                </select>
              </label>
              <label className={`vip-filter${invitationFilters.invited ? " is-set" : ""}`}>
                <span>{tr(`VIP ${activeEditionId}`, `VIP ${activeEditionId}`)}</span>
                <select
                  value={invitationFilters.invited}
                  onChange={(event) => setInvitationFilters((current) => ({ ...current, invited: event.target.value }))}
                >
                  <option value="">{tr("Tous", "All")}</option>
                  <option value="oui">{t("vipYes")}</option>
                  <option value="non">{t("vipNo")}</option>
                </select>
              </label>
              <label className={`vip-filter${invitationFilters.conference ? " is-set" : ""}`}>
                <span>{tr(`Conférence ${activeEditionId}`, `Conference ${activeEditionId}`)}</span>
                <select
                  value={invitationFilters.conference}
                  onChange={(event) => setInvitationFilters((current) => ({ ...current, conference: event.target.value }))}
                >
                  <option value="">{tr("Tous", "All")}</option>
                  <option value="oui">{t("vipYes")}</option>
                  <option value="non">{t("vipNo")}</option>
                </select>
              </label>
              <label className={`vip-filter${invitationFilters.match ? " is-set" : ""}`}>
                <span>{tr("Inscription", "Registration")}</span>
                <select
                  value={invitationFilters.match}
                  onChange={(event) => setInvitationFilters((current) => ({ ...current, match: event.target.value }))}
                >
                  <option value="">{tr("Toutes", "All")}</option>
                  <option value="inscrit">{tr("Inscrit", "Registered")}</option>
                  <option value="a_rapprocher">{tr("Pas encore inscrit", "Not registered yet")}</option>
                </select>
              </label>
              <label className={`vip-filter${invitationFilters.language ? " is-set" : ""}`}>
                <span>{tr("Langue", "Language")}</span>
                <select
                  value={invitationFilters.language}
                  onChange={(event) => setInvitationFilters((current) => ({ ...current, language: event.target.value }))}
                >
                  <option value="">{tr("Toutes", "All")}</option>
                  <option value="fr">FR</option>
                  <option value="en">EN</option>
                </select>
              </label>
              <label className={`vip-filter${invitationArchiveFilter !== "actifs" ? " is-set" : ""}`}>
                <span>{tr("Fiches", "Records")}</span>
                <select value={invitationArchiveFilter} onChange={(event) => setInvitationArchiveFilter(event.target.value)}>
                  <option value="actifs">{t("vipFilterActive")}</option>
                  <option value="archives">{t("vipFilterArchived")}</option>
                  <option value="tous">{t("vipFilterAll")}</option>
                </select>
              </label>
              {activeInvitationFilterCount || invitationArchiveFilter !== "actifs" ? (
                <button className="vip-filter-reset" type="button" onClick={resetInvitationFilters}>
                  {tr("Effacer les filtres", "Clear filters")}
                </button>
              ) : null}
            </div>
            <div className="vip-admin-bulkbar">
              <label className="vip-admin-checkbox">
                <input
                  type="checkbox"
                  checked={filteredInvitationRows.length > 0 && selectedFilteredInvitationCount === filteredInvitationRows.length}
                  onChange={(event) =>
                    event.target.checked ? handleSelectAllFilteredInvitations() : handleClearInvitationSelection()
                  }
                />
                <span>{t("vipSelectAll")}</span>
              </label>
              <span className="panel-note">{t("vipSelectedCount").replace("{count}", selectedFilteredInvitationCount)}</span>
              <button className="button button--secondary" type="button" onClick={handleClearInvitationSelection}>
                {t("vipClearSelection")}
              </button>
              <select
                className="vip-bulk-civility"
                aria-label={tr("Civilité pour la sélection", "Title for the selection")}
                disabled={!selectedInvitationIds.size}
                value=""
                onChange={(event) => handleBulkCivility(event.target.value)}
              >
                <option value="">{tr("Civilité de la sélection…", "Title for selection…")}</option>
                <option value="M">Monsieur</option>
                <option value="Mme">Madame</option>
                <option value="none">{tr("Sans civilité", "No title")}</option>
              </select>
              <button className="button button--primary" type="button" onClick={handleSendSelectedInvitations}>
                {t("vipSendToSelected")}
              </button>
            </div>
            <div className="table-wrap">
              <table className="data-table data-table--vip data-table--vip-invitations">
                <thead>
                  <tr>
                    {[
                      { key: "sent", label: t("vipColSel"), className: "vip-table-checkbox-col", tip: tr("Trier : invitations envoyées (✓) / pas encore (✕)", "Sort: invitations sent (✓) / not yet (✕)") },
                      { key: "name", label: t("vipColGuest") },
                      { key: "civility", label: tr("Civilité", "Title"), className: "vip-civility-col", tip: tr("M. / Mme / — (sans) : un clic sur le bouton change. Trier met les « ? » en premier.", "Mr / Ms / — (none): click the button to change. Sorting puts \"?\" first.") },
                      { key: "email", label: t("vipColContact") },
                      { key: "invited", label: tr(`VIP ${activeEditionId} ?`, `VIP ${activeEditionId}?`), tip: tr("Invité au meeting en VIP : l'invitation part de cette page", "Invited to the meeting as a VIP: the invitation is sent from this page") },
                      { key: "conference", label: tr("Conférence ?", "Conference?"), tip: tr("Invité à la conférence Athlete@Work : l'invitation part de Conférence › Invitations. « comme VIP » = pas encore choisi, suit la colonne VIP.", "Invited to the Athlete@Work conference: the invitation is sent from Conference › Invitations. \"as VIP\" = not chosen yet, follows the VIP column.") },
                      { key: "matching", label: tr("Inscrit ?", "Registered?"), tip: tr("✓ = l'invité a confirmé sa venue (formulaire, portail ou équipe)", "✓ = the guest confirmed (form, portal or team)") },
                    ].map((column) => {
                      const active = invitationSort.key === column.key;
                      return (
                        <th
                          key={column.key}
                          className={column.className}
                          aria-sort={active ? (invitationSort.direction > 0 ? "ascending" : "descending") : "none"}
                        >
                          <button
                            className={`vip-sort${active ? " is-active" : ""}`}
                            type="button"
                            title={column.tip || tr("Trier", "Sort")}
                            onClick={() => toggleInvitationSort(column.key)}
                          >
                            {column.label}
                            <span className="vip-sort__arrow" aria-hidden="true">
                              {active ? (invitationSort.direction > 0 ? "↑" : "↓") : "↕"}
                            </span>
                          </button>
                        </th>
                      );
                    })}
                    <th>{t("vipColActions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvitationRows.map((invitation) => (
                    <Fragment key={invitation.id}>
                      <tr key={invitation.id}>
                        <td className="vip-table-checkbox-col">
                          <label className="vip-admin-checkbox">
                            <input
                              type="checkbox"
                              checked={selectedInvitationIds.has(invitation.id)}
                              onChange={() => toggleInvitationSelection(invitation.id)}
                            />
                          </label>
                          {invitation.invitationMailStatus === "sent" ? (
                            <span className="vip-mail-flag vip-mail-flag--sent" data-tip={formatSentTip(invitation.invitationSentAt, tr, invitation.invitationSentBy)} aria-label={formatSentTip(invitation.invitationSentAt, tr, invitation.invitationSentBy)}>✓</span>
                          ) : (
                            <span className="vip-mail-flag" data-tip={tr("Invitation pas encore envoyée", "Invitation not sent yet")} aria-label={tr("Invitation pas encore envoyée", "Invitation not sent yet")}>✕</span>
                          )}
                        </td>
                        <td>
                          <div className="table-stack table-stack--tight">
                            <button
                              className={`vip-name-edit${buildVipFullName(invitation) ? "" : " is-missing"}`}
                              type="button"
                              title={tr("Cliquer pour modifier", "Click to edit")}
                              onClick={() => startEditingInvitation(invitation)}
                            >
                              {buildVipFullName(invitation) || tr("Sans nom", "No name")}
                            </button>
                            <span className="vip-table-muted">
                              {invitation.organization ? (
                                <span className="vip-table-org">{invitation.organization} · </span>
                              ) : null}
                              {invitation.invitationMailLanguage === "en" ? "EN" : "FR"}
                            </span>
                          </div>
                        </td>
                        <td className="vip-civility-col">
                          {(() => {
                            const current = VIP_CIVILITY_BUTTON[invitation.civility] ? invitation.civility || "" : "";
                            const greeting = buildVipGreeting({ ...invitation, greetingLabel: invitation.mailGreetingLabel, language: invitation.invitationMailLanguage });
                            return (
                              <button
                                type="button"
                                className={`vip-civility-btn vip-civility-btn--${current || "unset"}`}
                                title={`${tr("Dans le mail", "In the e-mail")} : « ${greeting} »
${tr("Cliquer pour changer (M. → Mme → sans)", "Click to change (Mr → Ms → none)")}`}
                                onClick={() => handleInvitationCivility(invitation, VIP_CIVILITY_CYCLE[current])}
                              >
                                {VIP_CIVILITY_BUTTON[current]}
                              </button>
                            );
                          })()}
                        </td>
                        <td>
                          <div className="table-stack table-stack--tight">
                            <span title={invitation.email || ""}>{invitation.email || "—"}</span>
                          </div>
                        </td>
                        <td>
                          <div className="table-stack table-stack--tight">
                            <label className="vip-table-inline-select" title={t("vipThisYear")}>
                              <select
                                value={invitation.invitedThisEdition || "non"}
                                onChange={(event) =>
                                  handleRegistrationFieldUpdate(
                                    { sourceCollection: "vipInvitations", id: invitation.id },
                                    { [`invitedByEdition.${activeEditionId}`]: event.target.value },
                                  )
                                }
                              >
                                <option value="oui">{t("vipYes")}</option>
                                <option value="non">{t("vipNo")}</option>
                              </select>
                            </label>
                            {invitation.archived ? <span className="vip-table-muted">{t("vipArchived")}</span> : null}
                          </div>
                        </td>
                        <td>
                          <div className="table-stack table-stack--tight">
                            <label className="vip-table-inline-select" title={tr("Invité à la conférence Athlete@Work", "Invited to the Athlete@Work conference")}>
                              <select
                                value={invitation.conferenceThisEdition}
                                onChange={(event) =>
                                  handleRegistrationFieldUpdate(
                                    { sourceCollection: "vipInvitations", id: invitation.id },
                                    { [`conferenceByEdition.${activeEditionId}`]: event.target.value },
                                  )
                                }
                              >
                                <option value="oui">{t("vipYes")}</option>
                                <option value="non">{t("vipNo")}</option>
                              </select>
                            </label>
                            {invitation.conferenceFollowsVip ? <span className="vip-table-muted">{tr("comme VIP", "as VIP")}</span> : null}
                            {invitation.conferenceVisits.length ? <span className="vip-table-muted">{tr("Venu", "Came")} {invitation.conferenceVisits.join(" · ")}</span> : null}
                          </div>
                        </td>
                        <td>
                          {invitation.matchedRegistration ? (
                            <span
                              className="vip-registered is-yes"
                              title={tr(
                                `Inscrit via : ${formatRegistrationSource(invitation.matchedRegistration.sourceType, t)}`,
                                `Registered via: ${formatRegistrationSource(invitation.matchedRegistration.sourceType, t)}`,
                              )}
                            >
                              ✓ {tr("Inscrit", "Registered")}
                            </span>
                          ) : (
                            <span className="vip-registered" title={tr("Pas encore inscrit", "Not registered yet")}>—</span>
                          )}
                        </td>
                        <td>
                          <div className="vip-row-actions">
                            <button
                              className="vip-row-btn"
                              type="button"
                              disabled={!String(invitation.email || "").trim()}
                              title={tr("Voir l'invitation avant de l'envoyer", "See the invitation before sending it")}
                              onClick={() => openInvitationPreview([invitation])}
                            >
                              {tr("Aperçu", "Preview")}
                            </button>
                            <button
                              className={`vip-row-btn vip-row-btn--more${openRowMenuId === invitation.id ? " is-open" : ""}`}
                              type="button"
                              aria-label={tr("Plus d'actions", "More actions")}
                              aria-expanded={openRowMenuId === invitation.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenRowMenuId((current) => (current === invitation.id ? "" : invitation.id));
                              }}
                            >
                              ⋯
                            </button>
                            {openRowMenuId === invitation.id ? (
                              <div className="vip-row-menu" role="menu">
                            <button role="menuitem" type="button" onClick={() => startEditingInvitation(invitation)}>
                              {t("vipEdit")}
                            </button>
                            <button
                              role="menuitem"
                              type="button"
                              disabled={Boolean(invitation.matchedRegistration)}
                              title={
                                invitation.matchedRegistration
                                  ? tr("Déjà dans Inscrits", "Already in Registered")
                                  : tr(
                                      "Ajoute l'invité dans Inscrits sans qu'il remplisse le formulaire VIP (ex. confirmation reçue par téléphone ou e-mail)",
                                      "Adds the guest to Registered without them filling in the VIP form (e.g. confirmed by phone or e-mail)",
                                    )
                              }
                              onClick={() => handleForceRegistration(invitation)}
                            >
                              {t("vipForce")}
                            </button>
                            <button role="menuitem" type="button" onClick={() => handleToggleArchiveInvitation(invitation)}>
                              {invitation.archived ? t("vipReactivate") : t("vipArchive")}
                            </button>
                              </div>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      {editingInvitationId === invitation.id ? (
                        <tr className="vip-inline-editor-row">
                          <td colSpan="8">
                            <form className="vip-inline-editor" onSubmit={handleEditingInvitationSubmit}>
                              <input autoFocus name="firstName" required placeholder={t("vipFieldFirstName")} value={editingInvitationForm.firstName} onChange={handleEditingInvitationChange} />
                              <input name="lastName" required placeholder={t("vipFieldLastName")} value={editingInvitationForm.lastName} onChange={handleEditingInvitationChange} />
                              <input name="email" type="email" placeholder={t("vipFieldEmail")} value={editingInvitationForm.email} onChange={handleEditingInvitationChange} />
                              <input
                                name="organization"
                                placeholder={t("vipFieldOrganization")}
                                value={editingInvitationForm.organization}
                                onChange={handleEditingInvitationChange}
                              />
                              <select
                                name="invitationMailLanguage"
                                value={editingInvitationForm.invitationMailLanguage}
                                onChange={handleEditingInvitationChange}
                              >
                                <option value="fr">{t("vipLangFrench")}</option>
                                <option value="en">{t("vipLangEnglish")}</option>
                              </select>
                              <select
                                name="civility"
                                aria-label={tr("Civilité", "Title")}
                                title={tr("Civilité dans le mail : « Bonjour Monsieur Goergen »", "Title in the e-mail: \"Dear Mr Goergen\"")}
                                value={editingInvitationForm.civility || ""}
                                onChange={handleEditingInvitationChange}
                              >
                                <option value="">{tr("Civilité…", "Title…")}</option>
                                <option value="M">Monsieur</option>
                                <option value="Mme">Madame</option>
                                <option value="none">{tr("Sans civilité", "No title")}</option>
                              </select>
                              <input
                                name="mailGreetingLabel"
                                placeholder={t("vipFieldMailGreeting")}
                                value={editingInvitationForm.mailGreetingLabel}
                                onChange={handleEditingInvitationChange}
                              />
                              <select
                                name="invitedThisEdition"
                                value={editingInvitationForm.invitedThisEdition}
                                onChange={handleEditingInvitationChange}
                              >
                                <option value="oui">{t("vipInvitedThisEditionYes")}</option>
                                <option value="non">{t("vipInvitedThisEditionNo")}</option>
                              </select>
                              <input name="notes" placeholder={t("vipFieldNotes")} value={editingInvitationForm.notes} onChange={handleEditingInvitationChange} />
                              <div className="vip-inline-editor__actions">
                                <button className="button button--primary" type="submit">
                                  {t("vipSave")}
                                </button>
                                <button className="button button--secondary" type="button" onClick={cancelEditingInvitation}>
                                  {t("vipCancel")}
                                </button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                  {filteredInvitationRows.length === 0 ? (
                    <tr>
                      <td colSpan="8">{t("vipNoInvitations")}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      ) : activeVipTab === "registrations" ? (
        <>
          {showRegistrationForm ? (
          <Panel
            title={t("vipAddRegistrantTitle")}
            subtitle={t("vipAddRegistrantSubtitle")}
            actions={<button type="button" className="button button--neutral" onClick={() => setShowRegistrationForm(false)}>{t("vipHideForm")}</button>}
          >
            <form className="auth-form auth-form--compact vip-admin-form vip-admin-form--inline" onSubmit={handleRegistrationSubmit}>
              <AuthFormField label={t("vipFieldFirstName")} required>
                <input name="firstName" required value={registrationForm.firstName} onChange={handleRegistrationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldLastName")} required>
                <input name="lastName" required value={registrationForm.lastName} onChange={handleRegistrationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldOrganization")} required>
                <input name="organization" required value={registrationForm.organization} onChange={handleRegistrationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldEmail")}>
                <input name="email" type="email" value={registrationForm.email} onChange={handleRegistrationChange} />
              </AuthFormField>
              <AuthFormField className="vip-admin-form__phone" label={t("vipFieldPhone")}>
                <PhoneInput name="phone" value={registrationForm.phone} onChange={handleRegistrationChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldPickupPoint")} required>
                <select name="pickupPoint" value={registrationForm.pickupPoint} onChange={handleRegistrationChange}>
                  {VIP_PICKUP_POINT_OPTIONS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </AuthFormField>
              <AuthFormField label={t("vipFieldTour")} required>
                <select name="vipTourChoice" value={registrationForm.vipTourChoice} onChange={handleRegistrationChange}>
                  {VIP_TOUR_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{tourShortLabel(option.value)}</option>
                  ))}
                </select>
              </AuthFormField>
              <AuthFormField className="vip-admin-form__wide" label={t("vipFieldNotes")}>
                <input name="notes" value={registrationForm.notes} onChange={handleRegistrationChange} />
              </AuthFormField>
              <div className="panel-actions vip-admin-form__actions">
                <button className="button button--primary" type="submit">
                  {t("vipAddToRegistrantList")}
                </button>
              </div>
            </form>
          </Panel>
          ) : null}

          <Panel
            title={t("vipRegistrantListTitle")}
            subtitle={t("vipRegistrantListSubtitle")}
            actions={
              <div className="vip-admin-head-actions">
                {showRegistrationForm ? null : (
                  <button type="button" className="button button--primary" onClick={() => setShowRegistrationForm(true)}>
                    + {t("vipNewRegistrant")}
                  </button>
                )}
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={handleExportRegistrationsExcel}
                  disabled={isExportingVip || filteredRegistrationRows.length === 0}
                >
                  {isExportingVip ? "Export…" : `Excel (${filteredRegistrationRows.length})`}
                </button>
              </div>
            }
          >
            <div className="vip-filterbar">
              <input
                className="vip-filterbar__search"
                type="search"
                placeholder={t("vipSearchPlaceholder")}
                value={registrationSearch}
                onChange={(event) => setRegistrationSearch(event.target.value)}
              />
              <div className="vip-filterbar__chips" role="group" aria-label={t("vipColVipTour")}>
                {["tous", ...VIP_TOUR_OPTIONS.map((option) => option.value)].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`vip-chip${registrationTourFilter === value ? " is-active" : ""}`}
                    onClick={() => setRegistrationTourFilter(value)}
                  >
                    {value === "tous" ? tr("Tous", "All") : `${REGISTRATION_TOUR_ICON[value]} ${registrationTourName(value)}`}
                    <span className="vip-chip__count">
                      {value === "tous" ? registrationRows.length : registrationRows.filter((row) => registrationTourKey(row) === value).length}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="vip-filterbar vip-filterbar--selects">
              <label className={`vip-filter${registrationSourceFilter !== "tous" ? " is-set" : ""}`}>
                <span>{tr("Provenance", "Source")}</span>
                <select value={registrationSourceFilter} onChange={(event) => setRegistrationSourceFilter(event.target.value)}>
                  <option value="tous">{t("vipFilterAllSources")}</option>
                  <option value="public_form">{t("vipSourcePublicForm")}</option>
                  <option value="partner_portal">{t("vipSourcePartnerPortal")}</option>
                  <option value="forced_from_invitation">{t("vipSourceForced")}</option>
                  <option value="admin_manual">{t("vipSourceAdminManual")}</option>
                </select>
              </label>
              <label className={`vip-filter${registrationBadgeFilter !== "tous" ? " is-set" : ""}`}>
                <span>{t("vipColAccreditation")}</span>
                <select value={registrationBadgeFilter} onChange={(event) => setRegistrationBadgeFilter(event.target.value)}>
                  <option value="tous">{t("vipFilterAllAccreditations")}</option>
                  <option value="non_imprime">{t("vipBadgeNotPrinted")}</option>
                  <option value="en_file">{t("vipBadgeQueued")}</option>
                  <option value="imprime">{t("vipBadgePrinted")}</option>
                </select>
              </label>
              <div className="vip-filter">
                <span>{tr("Trier", "Sort")}</span>
                <div className="vip-filterbar__chips" role="group" aria-label={tr("Trier", "Sort")}>
                  {[
                    ["tour", tr("Par tour", "By tour")],
                    ["name", tr("A → Z", "A → Z")],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`vip-chip${registrationSort.key === key && registrationSort.dir === "asc" ? " is-active" : ""}`}
                      onClick={() => setRegistrationSort({ key, dir: "asc" })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <span className="vip-reg-total">
                {tr(
                  `${filteredRegistrationRows.length} inscription(s) · ${filteredRegistrationRows.reduce((sum, row) => sum + countVipEntryPlaces(row), 0)} personne(s)`,
                  `${filteredRegistrationRows.length} registration(s) · ${filteredRegistrationRows.reduce((sum, row) => sum + countVipEntryPlaces(row), 0)} people`,
                )}
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table vip-reg-table">
                <thead>
                  <tr>
                    {[
                      ["name", tr("Inscrit", "Registrant")],
                      ["people", tr("Pers.", "Ppl")],
                      ["source", tr("Provenance", "Source")],
                      ["tour", t("vipColVipTour")],
                      ["badge", tr("Badge · retrait", "Badge · pickup")],
                    ].map(([key, label]) => (
                      <th key={key} className={`vip-reg-col-${key}`}>
                        <button type="button" className="vip-sort" onClick={() => toggleRegistrationSort(key)}>
                          {label}
                          <span aria-hidden="true">
                            {registrationSort.key === key ? (registrationSort.dir === "asc" ? "↑" : "↓") : "↕"}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedRegistrationRows.map((registration, index) => {
                    const tourKey = registrationTourKey(registration);
                    const previous = sortedRegistrationRows[index - 1];
                    const showTourHeader = registrationSort.key === "tour" && (!previous || registrationTourKey(previous) !== tourKey);
                    const groupRows = showTourHeader ? sortedRegistrationRows.filter((row) => registrationTourKey(row) === tourKey) : [];
                    const badge = registration.badgePrintStatus || "non_imprime";
                    const companionName = buildVipFullName({ firstName: registration.guestFirstName, lastName: registration.guestLastName });
                    const sourceKind =
                      registration.sourceType === "public_form" ? "public" : registration.sourceType === "partner_portal" ? "portal" : "team";
                    return (
                      <Fragment key={`${registration.sourceCollection}-${registration.portalId || ""}-${registration.id}`}>
                        {showTourHeader ? (
                          <tr className={`vip-reg-group vip-reg-group--${tourKey}`}>
                            <td colSpan="5">
                              <span aria-hidden="true">{REGISTRATION_TOUR_ICON[tourKey]}</span> {registrationTourName(tourKey)}
                              {tourKey !== "none" ? <em> · 14h15</em> : null}
                              <span className="vip-reg-group__count">
                                {tr(
                                  `${groupRows.reduce((sum, row) => sum + countVipEntryPlaces(row), 0)} pers.`,
                                  `${groupRows.reduce((sum, row) => sum + countVipEntryPlaces(row), 0)} ppl`,
                                )}
                              </span>
                            </td>
                          </tr>
                        ) : null}
                        <tr>
                          <td className="vip-reg-col-name">
                            <strong className="vip-reg-name">{buildVipFullName(registration) || tr("Sans nom", "No name")}</strong>
                            <span className="vip-reg-org">{registration.organization || "—"}</span>
                            {registration.email ? <span className="vip-reg-mail" title={registration.email}>{registration.email}</span> : null}
                            {companionName || registration.hasCompanion ? (
                              <span className="vip-reg-extra">👥 {companionName || tr("accompagnant (nom à venir)", "companion (name to come)")}</span>
                            ) : null}
                            <VipChildrenEditor registration={registration} language={language} onSave={handleRegistrationChildrenUpdate} />
                          </td>
                          <td className="vip-reg-col-people">{countVipEntryPlaces(registration)}</td>
                          <td className="vip-reg-col-source">
                            <span className={`vip-reg-source vip-reg-source--${sourceKind}`}>
                              {sourceKind === "portal"
                                ? partnerPortals.find((portal) => portal.id === registration.portalId)?.organizationName ||
                                  formatRegistrationSource(registration.sourceType, t)
                                : formatRegistrationSource(registration.sourceType, t)}
                            </span>
                            {sourceKind === "portal" ? <small className="vip-reg-sub">{tr("Portail partenaire", "Partner portal")}</small> : null}
                            {registration.matchedInvitation ? (
                              <small className="vip-reg-match is-ok">
                                ✓ {tr("Invitation trouvée", "Invitation found")}
                              </small>
                            ) : sourceKind === "portal" ? null : (
                              <small className="vip-reg-match is-missing">{tr("Pas d'invitation liée", "No linked invitation")}</small>
                            )}
                          </td>
                          <td className="vip-reg-col-tour">
                            {/* Tour modifiable ici, quelle que soit la source de l'inscription. */}
                            <select
                              aria-label={t("vipColVipTour")}
                              className={`vip-reg-pill vip-reg-pill--tour-${tourKey}`}
                              title={getVipTourChoiceLabel(tourKey)}
                              value={tourKey}
                              onChange={(event) => handleRegistrationFieldUpdate(registration, { vipTourChoice: event.target.value })}
                            >
                              {VIP_TOUR_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {REGISTRATION_TOUR_ICON[option.value]} {registrationTourName(option.value)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="vip-reg-col-badge">
                            <select
                              aria-label={t("vipColAccreditation")}
                              className={`vip-reg-pill vip-reg-pill--badge-${badge}`}
                              value={badge}
                              onChange={(event) => handleRegistrationFieldUpdate(registration, { badgePrintStatus: event.target.value })}
                            >
                              <option value="non_imprime">{t("vipBadgeNotPrinted")}</option>
                              <option value="en_file">{t("vipBadgeQueued")}</option>
                              <option value="imprime">{t("vipBadgePrinted")}</option>
                            </select>
                            <select
                              aria-label={t("vipColPickup")}
                              className="vip-reg-pill"
                              value={registration.pickupPoint || "Accueil VIP"}
                              onChange={(event) => handleRegistrationFieldUpdate(registration, { pickupPoint: event.target.value })}
                            >
                              {VIP_PICKUP_POINT_OPTIONS.map((option) => (
                                <option key={option} value={option}>{option}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                  {sortedRegistrationRows.length === 0 ? (
                    <tr>
                      <td colSpan="5">{t("vipNoRegistrations")}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      ) : activeVipTab === "tours" ? (
        <VipToursTab
          activeEditionId={activeEditionId}
          language={language}
          partnerPortals={partnerPortals}
          registrations={registrationRows}
          onExport={handleExportToursExcel}
          onTourChange={handleRegistrationFieldUpdate}
        />
      ) : (
        <>
          {pendingPlaceRequests.length ? (
            <Panel title={t("vipPlaceRequestsTitle")} subtitle={t("vipPlaceRequestsSubtitle")}>
              <div className="table-wrap">
                <table className="data-table data-table--vip">
                  <thead>
                    <tr>
                      <th>{t("vipColOrganization")}</th>
                      <th>{t("vipColRequest")}</th>
                      <th>{t("vipColRequestedBy")}</th>
                      <th>{t("vipColMessage")}</th>
                      <th>{t("vipColActions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingPlaceRequests.map((request) => (
                      <tr key={`${request.portalId}-${request.id}`}>
                        <td><strong>{request.portalName}</strong></td>
                        <td>
                          +{request.requestedPlaces}{" "}
                          {request.placeType === "standard" ? t("vipPlacesStandard") : t("vipPlacesVip")}
                        </td>
                        <td>
                          <div className="table-stack table-stack--tight">
                            <span>{buildVipFullName(request) || "—"}</span>
                            <span className="vip-table-muted">{request.email || "—"}</span>
                          </div>
                        </td>
                        <td>{request.message || <span className="vip-table-muted">—</span>}</td>
                        <td>
                          <div className="vip-admin-actions vip-admin-actions--compact">
                            <button className="button button--primary" type="button" onClick={() => handlePlaceRequestDecision(request, true)}>
                              {t("vipAccept")}
                            </button>
                            <button className="button button--secondary" type="button" onClick={() => handlePlaceRequestDecision(request, false)}>
                              {t("vipRefuse")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          <Panel
            title={editingPartnerPortalId ? t("vipEditPortalTitle") : t("vipCreatePortalTitle")}
            subtitle={t("vipCreatePortalSubtitle")}
          >
            <form className="auth-form auth-form--compact vip-admin-form vip-admin-form--inline" onSubmit={handlePartnerPortalSubmit}>
              <AuthFormField label={t("vipFieldOrganization")} required>
                <input name="organizationName" required value={partnerPortalForm.organizationName} onChange={handlePartnerPortalChange} />
              </AuthFormField>
              {detectedRacePortal ? (
                <div className="vip-admin-form__wide vip-module-detect">
                  <strong>
                    {tr(`${detectedRacePortal.organizationName || detectedRacePortal.id} a déjà un portail`, `${detectedRacePortal.organizationName || detectedRacePortal.id} already has a portal`)}
                    <span className="vip-module vip-module--race">🏃 Business Race</span>
                  </strong>
                  <span className="vip-table-muted">
                    {[racePackLabel(detectedRacePortal), tr(`${getBusinessRaceTeamCount(detectedRacePortal)} équipe(s)`, `${getBusinessRaceTeamCount(detectedRacePortal)} team(s)`), buildVipFullName(getVipPortalContacts(detectedRacePortal)[0] || {})].filter(Boolean).join(" · ")}
                  </span>
                  <label className={!partnerPortalSeparate ? "is-on" : ""}>
                    <input type="radio" checked={!partnerPortalSeparate} onChange={() => setPartnerPortalSeparate(false)} />
                    <span>
                      <b>{tr("Ajouter le partenariat VIP à ce portail", "Add the VIP partnership to this portal")}</b>
                      <small>{tr("Même lien et mêmes contacts. La Business Race reste réglée dans Business Race ; ici vous ne réglez que le partenariat VIP.", "Same link and contacts. The Business Race stays set up in Business Race; here you only set up the VIP partnership.")}</small>
                    </span>
                  </label>
                  <label className={partnerPortalSeparate ? "is-on" : ""}>
                    <input type="radio" checked={partnerPortalSeparate} onChange={() => setPartnerPortalSeparate(true)} />
                    <span>
                      <b>{tr("Ce n'est pas la même entreprise", "It's not the same company")}</b>
                      <small>{tr("Créer un portail séparé (autre lien).", "Create a separate portal (another link).")}</small>
                    </span>
                  </label>
                </div>
              ) : null}
              {editingRacePortal ? (
                <div className="vip-admin-form__wide vip-module-readonly">
                  <span className="vip-module vip-module--race">🏃 Business Race</span>
                  <span>
                    {(() => {
                      const caps = getVipPortalCaps(editingRacePortal);
                      return [
                        racePackLabel(editingRacePortal),
                        tr(`${getBusinessRaceTeamCount(editingRacePortal)} équipe(s)`, `${getBusinessRaceTeamCount(editingRacePortal)} team(s)`),
                        tr(`+ ${caps.businessRace.vip} VIP et ${caps.businessRace.standard} normales du pack (cumulées pour l'entreprise)`, `+ ${caps.businessRace.vip} VIP and ${caps.businessRace.standard} standard from the pack (added up for the company)`),
                      ].filter(Boolean).join(" · ");
                    })()}
                  </span>
                  <a className="vip-module-readonly__link" href="/app/business-race">{tr("Régler dans Business Race ›", "Set up in Business Race ›")}</a>
                </div>
              ) : null}
              <AuthFormField label={t("vipFieldSlugUrl")} hint={t("vipFieldSlugUrlHint")}>
                <input
                  name="portalId"
                  disabled={Boolean(editingPartnerPortalId)}
                  placeholder={t("vipSlugPlaceholder")}
                  value={partnerPortalForm.portalId}
                  onChange={handlePartnerPortalChange}
                />
              </AuthFormField>
              <AuthFormField label={t("vipFieldVipPlacesCap")} hint={t("vipFieldVipPlacesCapHint")}>
                <input name="vipPlacesCap" type="number" min="0" step="1" value={partnerPortalForm.vipPlacesCap} onChange={handlePartnerPortalChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldStandardPlacesCap")} hint={t("vipFieldStandardPlacesCapHint")}>
                <input name="standardPlacesCap" type="number" min="0" step="1" value={partnerPortalForm.standardPlacesCap} onChange={handlePartnerPortalChange} />
              </AuthFormField>
              <AuthFormField label={t("vipFieldCompanions")} hint={t("vipFieldCompanionsHint")}>
                <select
                  name="companionMode"
                  value={getVipPortalCompanionMode(partnerPortalForm)}
                  onChange={(event) => setPartnerPortalForm((current) => ({ ...current, ...vipCompanionModeFields(event.target.value) }))}
                >
                  <option value="extra">{t("vipCompanionsYes")}</option>
                  <option value="included">{t("vipCompanionsIncluded")}</option>
                  <option value="none">{t("vipCompanionsNo")}</option>
                </select>
              </AuthFormField>
              <AuthFormField label={t("vipFieldPassword")} hint={t("vipFieldPasswordHint")}>
                <input name="accessPassword" type="text" value={partnerPortalForm.accessPassword} onChange={handlePartnerPortalChange} />
              </AuthFormField>
              <AuthFormField className="vip-admin-form__wide" label={t("vipFieldNotes")}>
                <input name="notes" value={partnerPortalForm.notes} onChange={handlePartnerPortalChange} />
              </AuthFormField>
              <fieldset className="vip-portal-contacts-editor">
                <legend>{t("vipFieldContacts")}</legend>
                {partnerPortalForm.contacts.map((contact, index) => (
                  <div className="vip-portal-contacts-editor__row" key={index}>
                    <input
                      aria-label={t("vipFieldFirstName")}
                      placeholder={`${t("vipFieldFirstName")}${index === 0 ? " *" : ""}`}
                      name="firstName"
                      value={contact.firstName}
                      onChange={(event) => handlePortalContactChange(index, event)}
                    />
                    <input
                      aria-label={t("vipFieldLastName")}
                      placeholder={t("vipFieldLastName")}
                      name="lastName"
                      value={contact.lastName}
                      onChange={(event) => handlePortalContactChange(index, event)}
                    />
                    <input
                      aria-label={t("vipFieldContactEmail")}
                      placeholder={t("vipFieldContactEmail")}
                      name="email"
                      type="email"
                      value={contact.email}
                      onChange={(event) => handlePortalContactChange(index, event)}
                    />
                    <PhoneInput name="phone" value={contact.phone} onChange={(event) => handlePortalContactChange(index, event)} />
                    <button
                      className="button button--neutral vip-portal-contacts-editor__remove"
                      type="button"
                      aria-label={t("vipRemoveContact")}
                      title={t("vipRemoveContact")}
                      onClick={() => removePortalContact(index)}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button className="button button--neutral vip-portal-contacts-editor__add" type="button" onClick={addPortalContact}>
                  {t("vipAddContact")}
                </button>
              </fieldset>
              <fieldset className="vip-portal-contacts-editor">
                <legend>{t("vipFieldMeetingContact")}</legend>
                <div className="vip-portal-contacts-editor__row">
                  <input
                    aria-label={t("vipFieldFirstName")}
                    placeholder={t("vipFieldFirstName")}
                    name="firstName"
                    value={partnerPortalForm.meetingContact?.firstName || ""}
                    onChange={handleMeetingContactChange}
                  />
                  <input
                    aria-label={t("vipFieldLastName")}
                    placeholder={t("vipFieldLastName")}
                    name="lastName"
                    value={partnerPortalForm.meetingContact?.lastName || ""}
                    onChange={handleMeetingContactChange}
                  />
                  <input
                    aria-label={t("vipFieldContactEmail")}
                    placeholder={t("vipFieldContactEmail")}
                    name="email"
                    type="email"
                    value={partnerPortalForm.meetingContact?.email || ""}
                    onChange={handleMeetingContactChange}
                  />
                  <PhoneInput name="phone" value={partnerPortalForm.meetingContact?.phone || ""} onChange={handleMeetingContactChange} />
                </div>
                <small className="vip-portal-contacts-editor__hint">{t("vipFieldMeetingContactHint")}</small>
              </fieldset>
              <div className="panel-actions vip-admin-form__actions">
                <button className="button button--primary" type="submit">
                  {editingPartnerPortalId ? t("vipSavePortal") : t("vipCreatePortal")}
                </button>
                {editingPartnerPortalId ? (
                  <button className="button button--secondary" type="button" onClick={cancelEditingPartnerPortal}>
                    {t("vipCancel")}
                  </button>
                ) : null}
              </div>
            </form>
          </Panel>

          <Panel title={t("vipPortalListTitle")} subtitle={t("vipPortalListSubtitle")}>
            <div className="table-wrap">
              <table className="data-table data-table--vip data-table--vip-portals">
                <thead>
                  <tr>
                    <th>{t("vipColOrganization")}</th>
                    <th>{t("vipColContact")}</th>
                    <th>{t("vipColPlaces")}</th>
                    <th>{t("vipColAccess")}</th>
                    <th>{t("vipColUrl")}</th>
                  </tr>
                </thead>
                <tbody>
                  {partnerPortalRows.map((portal) => (
                    <tr key={portal.id}>
                      <td>
                        <div className="table-stack table-stack--tight">
                          <strong>
                            {portal.organizationName || portal.id}
                            {portal.caps.hasBusinessRace ? <span className="vip-module vip-module--race" title={tr("Aussi dans la Business Race : un seul portail, places cumulées", "Also in the Business Race: one portal, places added up")}>🏃 Business Race</span> : null}
                          </strong>
                          <span className="vip-table-muted">{portal.id}</span>
                          <button className="button button--secondary vip-portal-edit-btn" type="button" onClick={() => startEditingPartnerPortal(portal)}>
                            {t("vipEdit")}
                          </button>
                        </div>
                      </td>
                      <td>
                        {portal.contactList.length ? (
                          <div className="vip-portal-contact-list">
                            {portal.contactList.map((contact, index) => (
                              <div className="table-stack table-stack--tight" key={index}>
                                <span>{buildVipFullName(contact) || "—"}</span>
                                <span className="vip-table-muted">
                                  {[contact.email, contact.phone].filter(Boolean).join(" · ") || "—"}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <div className="table-stack table-stack--tight">
                          <span>
                            {t("vipPlacesVip")} : {formatPlaces(portal.places.used.vip, portal.places.caps.vip)}{" "}
                            <span className="vip-table-muted">
                              {portal.places.unit === "people" ? t("vipPeopleInQuotaShort") : `${t("vipInvitationsShort")} · ${portal.places.seats.vip} ${t("vipPeopleShort")}`}
                            </span>
                          </span>
                          {portal.places.caps.standard > 0 || portal.places.used.standard ? (
                            <span>
                              {t("vipPlacesStandard")} : {formatPlaces(portal.places.used.standard, portal.places.caps.standard)}{" "}
                              <span className="vip-table-muted">
                                {portal.places.unit === "people" ? t("vipPeopleInQuotaShort") : `${t("vipInvitationsShort")} · ${portal.places.seats.standard} ${t("vipPeopleShort")}`}
                              </span>
                            </span>
                          ) : null}
                          <span className="vip-table-muted">
                            {t({ none: "vipCompanionsNoShort", extra: "vipCompanionsYesShort", included: "vipCompanionsIncludedShort" }[getVipPortalCompanionMode(portal)])}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="table-stack table-stack--tight">
                          <span>{portal.hasPassword ? t("vipPasswordProtected") : t("vipLinkOnlyNoPassword")}</span>
                          <span className="vip-table-muted">{portal.notes || "—"}</span>
                        </div>
                      </td>
                      <td>
                        <div className="vip-portal-link-cell">
                          <span className="vip-table-muted" title={portal.portalUrl}>/vip/orga/{portal.id}</span>
                          <span className="vip-portal-link-cell__actions">
                            <button
                              className="button button--neutral"
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(portal.portalUrl);
                                setStatusMessage(t("vipLinkCopied").replace("{name}", portal.organizationName || portal.id));
                              }}
                            >
                              {t("vipCopyLink")}
                            </button>
                            <a href={portal.portalPreviewUrl || portal.portalUrl} target="_blank" rel="noreferrer">
                              {t("vipOpenLink")}
                            </a>
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {partnerPortalRows.length === 0 ? (
                    <tr>
                      <td colSpan="5">{t("vipNoPortals")}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
      {mailPreview ? (
        <VipInvitationPreviewDialog
          invitations={mailPreview.invitations}
          buildMail={mailPreview.buildMail}
          sending={mailSending}
          onCancel={() => setMailPreview(null)}
          onSend={handleConfirmSendInvitations}
        />
      ) : null}
    </div>
  );
}

export { VipAdminPage };
