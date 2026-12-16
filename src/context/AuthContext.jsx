import { withCapitalizedFirstNames } from "../app/first-name";
import { useEffect, useState } from "react";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { ACTIVE_EDITION_DOC_PATH, DEFAULT_ACTIVE_EDITION, normalizeEditionId } from "../app/edition";
import {
  NATIONAL_RACE_ATHLETE_ROLE,
  NATIONAL_RACE_EVENTS,
  NATIONAL_RACE_REQUESTS_COLLECTION,
  getNationalRaceCode,
} from "../app/national-races-helpers";
import { AuthContext } from "./auth-context";
import { isTechnicalSessionUid } from "./technical-sessions";
import { auth, db, functions } from "../services/firebase";
let mailQueueModulePromise;

async function loadMailQueueModule() {
  if (!mailQueueModulePromise) {
    mailQueueModulePromise = import("../services/mailQueue");
  }

  return mailQueueModulePromise;
}

function normalizeRole(role) {
  return String(role || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function extractUserTypes(profileData = {}) {
  const collectedRoles = [
    ...(Array.isArray(profileData.userTypes) ? profileData.userTypes : []),
    ...(Array.isArray(profileData.roles) ? profileData.roles : []),
    profileData.userType,
    profileData.role,
    profileData.isAdmin ? "admin" : "",
    profileData.isManager ? "gestionnaire" : "",
    profileData.isTeamLead ? "chef_equipe" : "",
    profileData.isParentU14 ? "parent_u14" : "",
    profileData.isVolunteer ? "benevole" : "",
  ]
    .map(normalizeRole)
    .filter(Boolean);

  return [...new Set(collectedRoles)];
}

function calculateAgeFromBirthDate(dateString) {
  if (!dateString) return null;

  const today = new Date();
  const birthDate = new Date(dateString);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDifference = today.getMonth() - birthDate.getMonth();

  if (
    monthDifference < 0 ||
    (monthDifference === 0 && today.getDate() < birthDate.getDate())
  ) {
    age -= 1;
  }

  return Number.isNaN(age) ? null : age;
}

function getAgeBracket(age) {
  if (age === null) return "";
  if (age < 14) return "u14";
  if (age < 16) return "u16";
  if (age < 18) return "u18";
  return "18+";
}

function normalizeSearchValue(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function buildSearchPrefixes(value) {
  const normalizedValue = normalizeSearchValue(value);
  if (!normalizedValue) return [];

  const collapsedValue = normalizedValue.replace(/\s+/g, " ");
  const tokens = collapsedValue
    .split(/[^a-z0-9]+/i)
    .map((token) => token.trim())
    .filter(Boolean);
  const prefixes = new Set();

  for (const token of tokens) {
    for (let index = 2; index <= Math.min(token.length, 10); index += 1) {
      prefixes.add(token.slice(0, index));
    }
  }

  if (collapsedValue.length >= 2) {
    prefixes.add(collapsedValue);
  }

  return [...prefixes];
}

function buildUserSearchTokens(profileData = {}, emailFallback = "") {
  const fullName = [profileData.firstName, profileData.lastName].filter(Boolean).join(" ");

  return [
    ...new Set(
      [profileData.firstName, profileData.lastName, profileData.email, emailFallback, fullName]
        .flatMap((value) => buildSearchPrefixes(value))
        .filter(Boolean),
    ),
  ];
}

function buildBaseProfile(user, profileData = {}) {
  const userTypes = extractUserTypes({ ...profileData, email: profileData.email || user.email });

  return {
    uid: user.uid,
    firstName: profileData.firstName || "",
    lastName: profileData.lastName || "",
    email: user.email,
    phone: profileData.phone || "",
    userTypes: userTypes.length ? userTypes : ["benevole"],
    accountStatus: profileData.accountStatus || "active",
    searchTokens: buildUserSearchTokens(profileData, user.email),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function createRegistrationStepError(code, message, cause) {
  const error = new Error(message);
  error.code = code;
  error.cause = cause;
  if (cause?.code) {
    error.firebaseCode = cause.code;
  }
  return error;
}

function buildFirestoreWriteFailureMessage(stepLabel, cause, cleanupSucceeded) {
  const causeCode = String(cause?.code || "").trim();
  const retryMessage = cleanupSucceeded
    ? " Le compte incomplet a ete supprime automatiquement, vous pouvez reessayer avec la meme adresse email."
    : " Le compte partiellement cree existe peut-etre encore, et une suppression manuelle peut etre necessaire avant une nouvelle tentative.";

  switch (causeCode) {
    case "permission-denied":
    case "firestore/permission-denied":
      return `L'enregistrement du ${stepLabel} a ete refuse par les regles d'acces Firestore.${retryMessage}`;
    case "unavailable":
    case "firestore/unavailable":
      return `L'enregistrement du ${stepLabel} a echoue car Firestore est momentanement indisponible.${retryMessage}`;
    default:
      return `L'enregistrement du ${stepLabel} dans Firestore a echoue.${retryMessage}`;
  }
}

async function rollbackIncompleteRegistration(user, contextLabel) {
  if (!user) return false;

  try {
    await deleteUser(user);
    return true;
  } catch (cleanupError) {
    console.error(`${contextLabel} cleanup failed`, cleanupError);
    return false;
  }
}

async function resolveActiveEditionId() {
  try {
    const snapshot = await getDoc(doc(db, ...ACTIVE_EDITION_DOC_PATH));
    return normalizeEditionId(snapshot.exists() ? snapshot.data()?.activeEdition : DEFAULT_ACTIVE_EDITION);
  } catch (error) {
    console.warn("Unable to resolve active edition, fallback applied", error);
    return DEFAULT_ACTIVE_EDITION;
  }
}

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsubscribeUserProfile = () => {};

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);

      try {
        if (!user) {
          unsubscribeUserProfile();
          setUserProfile(null);
          setLoading(false);
          return;
        }

        if (isTechnicalSessionUid(user.uid)) {
          unsubscribeUserProfile();
          setUserProfile(null);
          setLoading(false);
          return;
        }

        setLoading(true);

        const userRef = doc(db, "users", user.uid);
        unsubscribeUserProfile();
        unsubscribeUserProfile = onSnapshot(
          userRef,
          // Rappel aussi quand seule la confirmation du serveur arrive (voir
          // plus bas : on attend cette confirmation avant de créer un profil).
          { includeMetadataChanges: true },
          async (userSnapshot) => {
            if (userSnapshot.exists()) {
              const profileData = userSnapshot.data();
              const normalizedUserTypes = extractUserTypes(profileData);
              const normalizedProfile = {
                id: userSnapshot.id,
                ...profileData,
                userTypes: normalizedUserTypes.length ? normalizedUserTypes : ["benevole"],
              };

              if (
                (normalizedUserTypes.length &&
                  JSON.stringify(profileData.userTypes || []) !== JSON.stringify(normalizedUserTypes)) ||
                JSON.stringify(profileData.searchTokens || []) !==
                  JSON.stringify(buildUserSearchTokens(profileData, user.email))
              ) {
                try {
                  const normalizedSearchTokens = buildUserSearchTokens(profileData, user.email);
                  await setDoc(
                    userRef,
                    {
                      userTypes: normalizedUserTypes,
                      searchTokens: normalizedSearchTokens,
                      updatedAt: serverTimestamp(),
                    },
                    { merge: true },
                  );
                } catch (migrationError) {
                  console.warn("Unable to persist normalized user roles", migrationError);
                }
              }

              setUserProfile(normalizedProfile);
              setLoading(false);
            } else {
              // Profil introuvable. Avant, on écrivait tout de suite un profil
              // « bénévole » par-dessus (merge) : si la réponse était juste
              // momentanément vide (cache local d'un nouveau navigateur…), les
              // rôles et le nom d'un compte existant étaient écrasés — c'est
              // arrivé au compte admin le 10/11/2026. On ne crée donc le profil
              // que si le serveur confirme qu'il n'existe pas, et jamais par-dessus.
              if (userSnapshot.metadata.fromCache) return; // la réponse du serveur suit
              const fallbackProfile = buildBaseProfile(user, {});
              try {
                const created = await runTransaction(db, async (transaction) => {
                  const fresh = await transaction.get(userRef);
                  if (fresh.exists()) return false;
                  transaction.set(userRef, fallbackProfile);
                  return true;
                });
                if (!created) return; // le profil existe : le prochain instantané l'apporte
              } catch (creationError) {
                console.warn("Unable to create missing user profile", creationError);
              }
              setUserProfile({ id: user.uid, ...fallbackProfile, createdAt: null, updatedAt: null });
              setLoading(false);
            }
          },
          (error) => {
            console.error("Failed to restore auth session", error);
            setUserProfile({
              id: user.uid,
              uid: user.uid,
              email: user.email,
              firstName: "",
              lastName: "",
              phone: "",
              userTypes: ["benevole"],
              accountStatus: "active",
              createdAt: null,
              updatedAt: null,
            });
            setLoading(false);
          },
        );
      } catch (error) {
        console.error("Failed to restore auth session", error);
        if (user) {
          setUserProfile({
            id: user.uid,
            uid: user.uid,
            email: user.email,
            firstName: "",
            lastName: "",
            phone: "",
            userTypes: ["benevole"],
            accountStatus: "active",
              createdAt: null,
              updatedAt: null,
            });
        } else {
          setUserProfile(null);
        }
        setLoading(false);
      }
    });

    return () => {
      unsubscribeUserProfile();
      unsubscribeAuth();
    };
  }, []);

  async function login(email, password, rememberMe = true) {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    return signInWithEmailAndPassword(auth, email, password);
  }

  function logout() {
    return signOut(auth);
  }

  async function requestPasswordReset(email) {
    const normalizedEmail = String(email || "").trim();
    if (!normalizedEmail) {
      throw new Error("missing-email");
    }

    try {
      const requestReset = httpsCallable(functions, "requestPasswordReset");
      await requestReset({ email: normalizedEmail });
    } catch (error) {
      console.warn("Falling back to Firebase Auth password reset email", error);

      try {
        await sendPasswordResetEmail(auth, normalizedEmail);
        return;
      } catch (fallbackError) {
        console.error("Password reset email fallback failed", fallbackError);
      }

      throw error;
    }
  }

  async function deletePlatformUser(userId, email = "") {
    const callable = httpsCallable(functions, "deletePlatformUser");
    const response = await callable({
      userId: String(userId || "").trim(),
      email: String(email || "").trim(),
    });

    return response?.data || null;
  }

  async function createVolunteerApplication(rawFormData) {
    const formData = withCapitalizedFirstNames(rawFormData);
    const activeEditionId = await resolveActiveEditionId();
    const age = calculateAgeFromBirthDate(formData.birthDate);

    if (age !== null && age < 14) {
      throw new Error("underage-volunteer");
    }

    const legalGuardianRequired = age !== null && age < 18;
    const applicationStatus = legalGuardianRequired
      ? "pending_guardian_approval"
      : "candidature_recue";

    const credential = await createUserWithEmailAndPassword(auth, formData.email, formData.password);

    const userProfileData = buildBaseProfile(credential.user, {
      firstName: formData.firstName,
      lastName: formData.lastName,
      phone: formData.phone,
      accountStatus: applicationStatus,
      userTypes: ["benevole"],
      birthDate: formData.birthDate,
      age,
      isMinorVolunteer: legalGuardianRequired,
      legalGuardianRequired,
    });

    try {
      await setDoc(doc(db, "users", credential.user.uid), userProfileData, { merge: true });
    } catch (error) {
      const cleanupSucceeded = await rollbackIncompleteRegistration(
        credential.user,
        "Volunteer profile registration",
      );
      throw createRegistrationStepError(
        "volunteer/users-write-failed",
        buildFirestoreWriteFailureMessage("profil benevole", error, cleanupSucceeded),
        error,
      );
    }

    try {
      await addDoc(collection(db, "volunteerApplications"), {
        editionId: activeEditionId,
        uid: credential.user.uid,
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        gender: formData.gender,
        birthDate: formData.birthDate,
        age,
        languages: Array.isArray(formData.languages)
          ? [
              ...formData.languages,
              ...(formData.otherLanguage ? [formData.otherLanguage.trim()] : []),
            ].filter(Boolean)
          : String(formData.languages || "")
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean),
        tshirtSize: formData.tshirtSize,
        ageBracket: getAgeBracket(age),
        lunexStudent: formData.lunexStudent,
        lunexProgram: formData.lunexProgram,
        occupation: formData.occupation,
        cmcmExperience: formData.cmcmExperience,
        volunteerExperience: formData.volunteerExperience,
        healthSafetyInfo: formData.healthSafetyInfo,
        certificateNeeded: Boolean(formData.certificateNeeded),
        retainForNextYear: formData.retainForNextYear,
        imageConsent: formData.imageConsent,
        availability: [
          ...(formData.meetingDayConfirmed
            ? ["Meeting - dimanche 17/01/2027 9h30-19h00 (obligatoire)"]
            : []),
          ...(Array.isArray(formData.availability)
            ? formData.availability
            : String(formData.availability || "")
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean)),
        ],
        missionPreferences: Array.isArray(formData.missionPreferences)
          ? formData.missionPreferences
          : String(formData.missionPreferences || "")
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean),
        legalGuardianRequired,
        legalGuardian: legalGuardianRequired
          ? {
              firstName: formData.guardianFirstName,
              lastName: formData.guardianLastName,
              email: formData.guardianEmail,
              phone: formData.guardianPhone,
              status: "pending",
            }
          : null,
        status: applicationStatus,
        submittedAt: serverTimestamp(),
      });
    } catch (error) {
      const cleanupSucceeded = await rollbackIncompleteRegistration(
        credential.user,
        "Volunteer application registration",
      );
      throw createRegistrationStepError(
        "volunteer/application-write-failed",
        buildFirestoreWriteFailureMessage("candidature benevole", error, cleanupSucceeded),
        error,
      );
    }

    try {
      const { buildVolunteerAccountCreatedMail, enqueueTransactionalMail } = await loadMailQueueModule();
      await enqueueTransactionalMail(
        buildVolunteerAccountCreatedMail({
          firstName: formData.firstName,
          email: formData.email,
        }),
      );
    } catch (mailError) {
      console.error("Volunteer account email could not be sent", mailError);
    }

    return credential;
  }

  async function createU14PreProgramRegistration(rawFormData) {
    let formData = withCapitalizedFirstNames(rawFormData);
    const activeEditionId = await resolveActiveEditionId();
    // Déjà connecté (athlète, bénévole…) : on ajoute le rôle parent au compte
    // existant au lieu d'en créer un second avec la même adresse.
    const existingUser = auth.currentUser && !isTechnicalSessionUid(auth.currentUser.uid) ? auth.currentUser : null;
    const credential = existingUser
      ? { user: existingUser }
      : await createUserWithEmailAndPassword(auth, formData.parentEmail, formData.password);
    const parentEmail = credential.user.email || formData.parentEmail;
    formData = { ...formData, parentEmail };

    const parentProfile = existingUser
      ? { userTypes: arrayUnion("parent_u14"), updatedAt: serverTimestamp() }
      : buildBaseProfile(credential.user, {
          firstName: formData.parentFirstName,
          lastName: formData.parentLastName,
          phone: formData.parentPhone,
          accountStatus: "pre_programme_recu",
          userTypes: ["parent_u14"],
        });

    try {
      await setDoc(doc(db, "users", credential.user.uid), parentProfile, { merge: true });
    } catch (error) {
      const cleanupSucceeded = existingUser
        ? false
        : await rollbackIncompleteRegistration(credential.user, "Pre-program parent registration");
      throw createRegistrationStepError(
        "preprogram/users-write-failed",
        buildFirestoreWriteFailureMessage("profil parent", error, cleanupSucceeded),
        error,
      );
    }

    const requestIds = [];
    const children = formData.children.filter(
      (child) =>
        child.firstName &&
        child.lastName &&
        child.birthDate &&
        child.category &&
        (child.requestType === "porte_panier" || child.requestedEvent),
    );

    for (const child of children) {
      let childRef;

      try {
        childRef = await addDoc(collection(db, "u14Children"), {
          editionId: activeEditionId,
          parentUserId: credential.user.uid,
          firstName: child.firstName,
          lastName: child.lastName,
          birthDate: child.birthDate,
          birthYear: new Date(child.birthDate).getFullYear(),
          category: child.category,
          club: child.club,
          bibNumber: child.bibNumber,
          gender: child.gender,
          imageConsent: child.imageConsent,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        const cleanupSucceeded = existingUser
          ? false
          : await rollbackIncompleteRegistration(credential.user, "Pre-program child registration");
        throw createRegistrationStepError(
          "preprogram/child-write-failed",
          buildFirestoreWriteFailureMessage(
            `fiche enfant "${child.firstName} ${child.lastName}"`,
            error,
            cleanupSucceeded,
          ),
          error,
        );
      }

      try {
        const requestRef = await addDoc(collection(db, "u14Requests"), {
          editionId: activeEditionId,
          childId: childRef.id,
          parentUserId: credential.user.uid,
          parentFirstName: formData.parentFirstName,
          parentLastName: formData.parentLastName,
          parentEmail: formData.parentEmail,
          requestType: child.requestType,
          requestedEvent: child.requestType === "porte_panier" ? null : child.requestedEvent,
          raceCode:
            child.requestType === "porte_panier"
              ? ""
              : `${String(child.category || "").trim().toUpperCase()}${
                  String(child.gender || "").trim().toLowerCase().startsWith("f") ? "F" : "M"
                }${String(child.requestedEvent || "").includes("1000") ? "1000" : "60"}`,
          childFirstName: child.firstName,
          childLastName: child.lastName,
          category: child.category,
          club: child.club,
          bibNumber: child.bibNumber,
          gender: child.gender,
          status: "submitted",
          notes: child.notes,
          submittedAt: serverTimestamp(),
        });
        requestIds.push(requestRef.id);
      } catch (error) {
        const cleanupSucceeded = existingUser
          ? false
          : await rollbackIncompleteRegistration(credential.user, "Pre-program request registration");
        throw createRegistrationStepError(
          "preprogram/request-write-failed",
          buildFirestoreWriteFailureMessage(
            `demande pour "${child.firstName} ${child.lastName}"`,
            error,
            cleanupSucceeded,
          ),
          error,
        );
      }
    }

    // Place protégée : la famille reçoit à la place le mail « participation
    // confirmée » une fois l'invitation validée (preprogramme-access-page).
    if (!formData.skipConfirmationMail) {
      try {
        const { buildPreProgramAccountCreatedMail, enqueueTransactionalMail } = await loadMailQueueModule();
        await enqueueTransactionalMail(
          buildPreProgramAccountCreatedMail({
            parentFirstName: formData.parentFirstName,
            parentEmail: formData.parentEmail,
            children,
          }),
        );
      } catch (mailError) {
        console.error("Pre-program account email could not be sent", mailError);
      }
    }

    return { credential, requestIds };
  }

  // Inscription aux courses nationales du pré-programme. Sans session, le
  // compte athlète est créé ; avec une session existante (bénévole, parent…),
  // on ajoute simplement le rôle athlète au profil. Une demande par épreuve.
  async function createNationalRaceRegistration(rawFormData) {
    const formData = withCapitalizedFirstNames(rawFormData);
    const activeEditionId = await resolveActiveEditionId();
    const existingUser = auth.currentUser && !isTechnicalSessionUid(auth.currentUser.uid) ? auth.currentUser : null;
    const credential = existingUser
      ? { user: existingUser }
      : await createUserWithEmailAndPassword(auth, formData.email, formData.password);
    const athleteUser = credential.user;
    const athleteEmail = athleteUser.email || formData.email;

    try {
      if (existingUser) {
        await setDoc(
          doc(db, "users", athleteUser.uid),
          { userTypes: arrayUnion(NATIONAL_RACE_ATHLETE_ROLE), updatedAt: serverTimestamp() },
          { merge: true },
        );
      } else {
        await setDoc(
          doc(db, "users", athleteUser.uid),
          buildBaseProfile(athleteUser, {
            firstName: formData.firstName,
            lastName: formData.lastName,
            phone: formData.phone,
            accountStatus: "pre_programme_recu",
            userTypes: [NATIONAL_RACE_ATHLETE_ROLE],
          }),
          { merge: true },
        );
      }
    } catch (error) {
      const cleanupSucceeded = existingUser
        ? false
        : await rollbackIncompleteRegistration(athleteUser, "National race athlete registration");
      throw createRegistrationStepError(
        "preprogram/users-write-failed",
        buildFirestoreWriteFailureMessage("profil athlète", error, cleanupSucceeded),
        error,
      );
    }

    const isMinor = Boolean(formData.isMinor);
    const isLuxLicensed = formData.isLuxLicensed === "oui";
    const selectedEvents = NATIONAL_RACE_EVENTS.filter((event) => formData.events?.[event]?.selected);

    for (const event of selectedEvents) {
      const eventEntry = formData.events[event];

      try {
        await addDoc(collection(db, NATIONAL_RACE_REQUESTS_COLLECTION), {
          editionId: activeEditionId,
          athleteUserId: athleteUser.uid,
          firstName: formData.firstName,
          lastName: formData.lastName,
          email: athleteEmail,
          phone: formData.phone,
          birthDate: formData.birthDate,
          birthYear: new Date(formData.birthDate).getFullYear(),
          gender: formData.gender,
          nationality: String(formData.nationality || "").trim(),
          worldAthleticsUrl: String(formData.worldAthleticsUrl || "").trim(),
          // Question du lièvre : 800 m seulement.
          pacerPayment: event === "800 m" ? formData.pacerPayment || "" : "",
          event,
          raceCode: getNationalRaceCode(event, formData.gender),
          isLuxLicensed,
          club: isLuxLicensed ? formData.club : "",
          bibNumber: isLuxLicensed ? formData.bibNumber : "",
          foreignCountry: isLuxLicensed ? "" : formData.foreignCountry,
          foreignClub: isLuxLicensed ? "" : formData.foreignClub,
          foreignLicenceNumber: isLuxLicensed ? "" : formData.foreignLicenceNumber,
          personalBest: eventEntry.personalBest,
          personalBestPlace: eventEntry.personalBestPlace,
          personalBestDate: eventEntry.personalBestDate,
          seasonBest: eventEntry.seasonBest,
          seasonBestPlace: eventEntry.seasonBestPlace,
          seasonBestDate: eventEntry.seasonBestDate,
          previousSeasonBest: eventEntry.previousSeasonBest || "",
          previousSeasonBestPlace: eventEntry.previousSeasonBestPlace || "",
          previousSeasonBestDate: eventEntry.previousSeasonBestDate || "",
          otherTime: eventEntry.otherTime,
          otherTimePlace: eventEntry.otherTimePlace,
          otherTimeDate: eventEntry.otherTimeDate,
          notes: formData.notes,
          isMinor,
          guardianFirstName: isMinor ? formData.guardianFirstName : "",
          guardianLastName: isMinor ? formData.guardianLastName : "",
          guardianEmail: isMinor ? formData.guardianEmail : "",
          guardianPhone: isMinor ? formData.guardianPhone : "",
          guardianConsent: isMinor ? Boolean(formData.guardianConsent) : false,
          imageConsent: Boolean(formData.imageConsent),
          status: "submitted",
          seltecEntered: false,
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        const cleanupSucceeded = existingUser
          ? false
          : await rollbackIncompleteRegistration(athleteUser, "National race request registration");
        throw createRegistrationStepError(
          "preprogram/request-write-failed",
          buildFirestoreWriteFailureMessage(`demande ${event}`, error, cleanupSucceeded),
          error,
        );
      }
    }

    try {
      const { buildNationalRaceGuardianMail, buildNationalRaceRegistrationMail, enqueueTransactionalMail } =
        await loadMailQueueModule();
      await enqueueTransactionalMail(
        buildNationalRaceRegistrationMail({ firstName: formData.firstName, email: athleteEmail, events: selectedEvents }),
      );
      if (isMinor && formData.guardianEmail) {
        await enqueueTransactionalMail(
          buildNationalRaceGuardianMail({
            guardianFirstName: formData.guardianFirstName,
            guardianEmail: formData.guardianEmail,
            athleteName: [formData.firstName, formData.lastName].filter(Boolean).join(" "),
            events: selectedEvents,
          }),
        );
      }
    } catch (mailError) {
      console.error("National race registration email could not be sent", mailError);
    }

    return credential;
  }

  async function addU14ChildRegistration(rawFormData) {
    const formData = withCapitalizedFirstNames(rawFormData);
    const parentUserId = auth.currentUser?.uid;

    if (!parentUserId) {
      throw createRegistrationStepError(
        "preprogram/not-authenticated",
        "Vous devez être connecté pour ajouter un enfant.",
      );
    }

    const activeEditionId = await resolveActiveEditionId();
    let childRef;

    try {
      childRef = await addDoc(collection(db, "u14Children"), {
        editionId: activeEditionId,
        parentUserId,
        firstName: formData.firstName,
        lastName: formData.lastName,
        birthDate: formData.birthDate,
        birthYear: new Date(formData.birthDate).getFullYear(),
        category: formData.category,
        club: formData.club,
        bibNumber: formData.bibNumber,
        gender: formData.gender,
        imageConsent: formData.imageConsent,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      throw createRegistrationStepError(
        "preprogram/child-write-failed",
        `L'enregistrement de la fiche enfant "${formData.firstName} ${formData.lastName}" a échoué.`,
        error,
      );
    }

    try {
      await addDoc(collection(db, "u14Requests"), {
        editionId: activeEditionId,
        childId: childRef.id,
        parentUserId,
        parentFirstName: formData.parentFirstName,
        parentLastName: formData.parentLastName,
        parentEmail: formData.parentEmail,
        requestType: formData.requestType,
        requestedEvent: formData.requestType === "porte_panier" ? null : formData.requestedEvent,
        raceCode:
          formData.requestType === "porte_panier"
            ? ""
            : `${String(formData.category || "").trim().toUpperCase()}${
                String(formData.gender || "").trim().toLowerCase().startsWith("f") ? "F" : "M"
              }${String(formData.requestedEvent || "").includes("1000") ? "1000" : "60"}`,
        childFirstName: formData.firstName,
        childLastName: formData.lastName,
        category: formData.category,
        club: formData.club,
        bibNumber: formData.bibNumber,
        gender: formData.gender,
        status: "submitted",
        notes: formData.notes,
        submittedAt: serverTimestamp(),
      });
    } catch (error) {
      throw createRegistrationStepError(
        "preprogram/request-write-failed",
        `L'enregistrement de la demande pour "${formData.firstName} ${formData.lastName}" a échoué.`,
        error,
      );
    }
  }

  return (
    <AuthContext.Provider
      value={{
        addU14ChildRegistration,
        createNationalRaceRegistration,
        createU14PreProgramRegistration,
        createVolunteerApplication,
        currentUser,
        deletePlatformUser,
        loading,
        login,
        logout,
        requestPasswordReset,
        userProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
