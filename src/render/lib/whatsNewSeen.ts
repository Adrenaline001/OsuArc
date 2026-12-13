const storageKey = (version: string) => `osuarc-whatsnew-home-seen-${version}`;

/** True when the user chose "Don't show again" for this version. */
export const isWhatsNewDismissed = (version: string): boolean => {
  try {
    return window.localStorage.getItem(storageKey(version)) === "1";
  } catch {
    return false;
  }
};

/** Persist (or clear) the "Don't show again" choice for this version. */
export const setWhatsNewDismissed = (version: string, dismissed: boolean): void => {
  try {
    if (dismissed) {
      window.localStorage.setItem(storageKey(version), "1");
    } else {
      window.localStorage.removeItem(storageKey(version));
    }
  } catch {
    // localStorage can be unavailable in restricted contexts; ignore.
  }
};
