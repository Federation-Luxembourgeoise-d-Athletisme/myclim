import { useEffect, useState } from "react";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { normalizeVolunteerGuide, VOLUNTEER_GUIDE_DOC_ID } from "./volunteer-guide-config";

const guideRef = () => doc(db, "siteContent", VOLUNTEER_GUIDE_DOC_ID);

export function useVolunteerGuide() {
  const [state, setState] = useState(() => ({ guide: normalizeVolunteerGuide(), loading: true, error: null }));
  useEffect(
    () =>
      onSnapshot(
        guideRef(),
        (snap) => setState({ guide: normalizeVolunteerGuide(snap.exists() ? snap.data() : {}), loading: false, error: null }),
        (error) => setState((current) => ({ ...current, loading: false, error })),
      ),
    [],
  );
  return state;
}

export function saveVolunteerGuide(guide) {
  return setDoc(guideRef(), { ...normalizeVolunteerGuide(guide), updatedAt: serverTimestamp() });
}
