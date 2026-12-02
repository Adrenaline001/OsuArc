import { useCallback, useEffect, useState } from "react";
import type { SkinLibrary } from "../../app/ipc/skins";

const emptyLibrary: SkinLibrary = {
  records: [],
  ownedIds: [],
  ownedNames: [],
  ownedVariantKeys: [],
  installedCount: 0,
  activeSkinName: "",
};

export const useSkinLibrary = () => {
  const [library, setLibrary] = useState<SkinLibrary>(emptyLibrary);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const loaded = await window.electron.getSkinLibrary();
      setLibrary(loaded || emptyLibrary);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load the skin library.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { library, loading, error, refresh };
};

export const normalizeSkinName = (value: string) => value
  .toLowerCase()
  .replace(/\.(osk|zip)$/i, "")
  .replace(/\s*\(\d+\)$/, "")
  .replace(/\s*\((?:osk|lite|ultra lite|extras)\)$/i, "")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();
