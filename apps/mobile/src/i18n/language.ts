import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { currentLanguage, LANGUAGES, type Language, setCurrentLanguage } from "./words";

/**
 * The language picked on the profile page (phone plan Phase 4 item 1), kept on this phone across
 * launches and sign-outs like the light or dark choice. English until it is read back at launch.
 */
const KEY = "pharmaceylon.language";

/** Each language named in itself, as the profile page offers them. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  si: "සිංහල",
  ta: "தமிழ்",
};

const listeners = new Set<() => void>();
// Picking a language on the profile page draws the screens again from the start; this brings
// the person back to the profile page they picked it on.
let reopenProfile = false;

function set(next: Language) {
  if (next === currentLanguage()) return;
  setCurrentLanguage(next);
  for (const listener of listeners) listener();
}

export const languageChoice = {
  get: currentLanguage,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Reads the saved choice at launch. A choice that can't be read leaves English. */
  async load(): Promise<void> {
    try {
      const saved = await SecureStore.getItemAsync(KEY);
      if (saved && (LANGUAGES as readonly string[]).includes(saved)) set(saved as Language);
    } catch {
      // Stay in English.
    }
  },
  async pick(next: Language): Promise<void> {
    if (next !== currentLanguage()) reopenProfile = true;
    set(next);
    try {
      await SecureStore.setItemAsync(KEY, next);
    } catch {
      // The choice still holds until the app is closed.
    }
  },
};

/** True once after a language was picked on the profile page. */
export function takeReopenProfile(): boolean {
  const reopen = reopenProfile;
  reopenProfile = false;
  return reopen;
}

export function useLanguage(): Language {
  return useSyncExternalStore(languageChoice.subscribe, languageChoice.get, languageChoice.get);
}
