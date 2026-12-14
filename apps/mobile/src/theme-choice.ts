import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import type { ThemeChoice } from "./theme";

/**
 * The light or dark choice on the profile page, kept on this phone across launches and sign-outs.
 * Until it has been read back at launch, the app follows the phone's own setting.
 */
const KEY = "pharmaceylon.theme";
const CHOICES: readonly ThemeChoice[] = ["system", "light", "dark"];

let choice: ThemeChoice = "system";
const listeners = new Set<() => void>();

function set(next: ThemeChoice) {
  if (next === choice) return;
  choice = next;
  for (const listener of listeners) listener();
}

export const themeChoice = {
  get: () => choice,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Reads the saved choice at launch. A choice that can't be read leaves "system". */
  async load(): Promise<void> {
    try {
      const saved = await SecureStore.getItemAsync(KEY);
      if (saved && (CHOICES as readonly string[]).includes(saved)) set(saved as ThemeChoice);
    } catch {
      // Keep following the phone.
    }
  },
  async pick(next: ThemeChoice): Promise<void> {
    set(next);
    try {
      await SecureStore.setItemAsync(KEY, next);
    } catch {
      // The choice still holds until the app is closed.
    }
  },
};

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(themeChoice.subscribe, themeChoice.get, themeChoice.get);
}
