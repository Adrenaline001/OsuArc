import { debounce } from 'lodash';
import React, {
  useState, createContext, useEffect, PropsWithChildren, useContext, useRef,
} from 'react';

export type AccentColor = "blue" | "pink" | "green" | "purple" | "orange" | "cyan" | "rose";
export type UiStyle =
  | "neon"
  | "aurora"
  | "glass"
  | "midnight"
  | "ocean"
  | "violet"
  | "ember"
  | "forest"
  | "mono"
  | "contrast"
  | "minimal"
  | "default"
  | "navy-pink"
  | "gorest-green"
  | "oat-milk"
  | "ocean-mist"
  | "sunset-clay"
  | "lavender-night";
export type FontScale = "sm" | "md" | "lg";

interface UiPreferences {
  accent: AccentColor;
  uiStyle: UiStyle;
  compactMode: boolean;
  animations: boolean;
  mouseSpotlight: boolean;
  fontScale: FontScale;
  sharpCorners: boolean;
  showCollectorSkins: boolean;
}

export type OsuClientMode = "stable" | "lazer";

interface SettingsObject {
  path: string;
  stablePath: string;
  lazerPath: string;
  osuClientMode: OsuClientMode;
  altPath: string;
  altPathEnabled: boolean;
  beatmapSetCount: number;
  maxConcurrentDownloads: number;
  validPath: boolean;
  autoTransfer: boolean;
  windowWidth: number;
  windowHeight: number;
  osuApiKey: string;
  osuUsername: string;
  ui: UiPreferences;
}

export interface Settings {
  settings: SettingsObject

  setPath: (path: string) => void;
  setStablePath: (path: string) => Promise<void>;
  setLazerPath: (path: string) => Promise<void>;
  setOsuClientMode: (mode: OsuClientMode) => Promise<void>;
  refreshSettings: () => Promise<void>;
  setAltPathEnabled: (enabled: boolean) => void;
  setAltPath: (path: string) => void;
  setMaxConcurrentDownloads: (number: number) => void;
  setAccent: (accent: AccentColor) => void;
  setUiStyle: (style: UiStyle) => void;
  setCompactMode: (enabled: boolean) => void;
  setAnimations: (enabled: boolean) => void;
  setMouseSpotlight: (enabled: boolean) => void;
  setFontScale: (scale: FontScale) => void;
  setSharpCorners: (enabled: boolean) => void;
  setShowCollectorSkins: (enabled: boolean) => void;
  setWindowResolution: (width: number, height: number) => Promise<void>;
  setOsuApiKey: (key: string) => Promise<void>;
  setOsuUsername: (username: string) => Promise<void>;
  logoutOsuAccount: () => Promise<void>;
}

const defaultUi: UiPreferences = {
  accent: "pink",
  uiStyle: "navy-pink",
  compactMode: false,
  animations: true,
  mouseSpotlight: true,
  fontScale: "md",
  sharpCorners: false,
  showCollectorSkins: false,
};

const UI_PREFS_KEY = "bbd-ui-preferences";

const loadUiPreferences = (): UiPreferences => {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return defaultUi;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return { ...defaultUi, ...parsed };
  } catch {
    return defaultUi;
  }
};

const themeDefaults: Record<string, { accent: AccentColor; uiStyle: UiStyle }> = {
  "navy-pink": { accent: "pink", uiStyle: "navy-pink" },
  "gorest-green": { accent: "purple", uiStyle: "gorest-green" },
  "oat-milk": { accent: "green", uiStyle: "oat-milk" },
  "ocean-mist": { accent: "cyan", uiStyle: "ocean-mist" },
  "sunset-clay": { accent: "orange", uiStyle: "sunset-clay" },
  "lavender-night": { accent: "purple", uiStyle: "lavender-night" },
};

const resolveTheme = (ui: UiPreferences) => {
  const t = themeDefaults[ui.uiStyle];
  return t || themeDefaults["navy-pink"];
};

const applyUiPreferences = (ui: UiPreferences) => {
  const root = document.documentElement;
  const theme = resolveTheme(ui);
  // Brand themes only; migrate unknown/old themes to Navy Pink.
  root.dataset.accent = theme.accent;
  root.dataset.uiStyle = theme.uiStyle;
  root.dataset.font = ui.fontScale;
  root.classList.toggle("compact-ui", ui.compactMode);
  root.classList.toggle("reduce-motion", !ui.animations);
  root.classList.toggle("sharp-corners", ui.sharpCorners);
};

const defaultContext: Settings = {
  settings: {
    path: "",
    stablePath: "",
    lazerPath: "",
    osuClientMode: "stable",
    altPath: "",
    altPathEnabled: false,
    beatmapSetCount: 0,
    maxConcurrentDownloads: 5,
    validPath: false,
    autoTransfer: false,
    windowWidth: 1600,
    windowHeight: 1200,
    osuApiKey: "",
    osuUsername: "",
    ui: defaultUi,
  },

  setPath: () => null,
  setStablePath: async () => {},
  setLazerPath: async () => {},
  setOsuClientMode: async () => {},
  refreshSettings: async () => {},
  setAltPathEnabled: () => null,
  setAltPath: () => null,
  setMaxConcurrentDownloads: () => null,
  setAccent: () => null,
  setUiStyle: () => null,
  setCompactMode: () => null,
  setAnimations: () => null,
  setMouseSpotlight: () => null,
  setFontScale: () => null,
  setSharpCorners: () => null,
  setShowCollectorSkins: () => null,
  setWindowResolution: async () => {},
  setOsuApiKey: async () => {},
  setOsuUsername: async () => {},
  logoutOsuAccount: async () => {},
};

const MouseSpotlight: React.FC = () => {
  const spotlightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const spotlight = spotlightRef.current;
    if (!spotlight) return;

    let frame = 0;
    let x = 0;
    let y = 0;
    const updatePosition = () => {
      frame = 0;
      spotlight.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      spotlight.classList.add("mouse-spotlight-active");
    };
    const handleMouseMove = (event: MouseEvent) => {
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = window.requestAnimationFrame(updatePosition);
    };
    const deactivate = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      spotlight.classList.remove("mouse-spotlight-active");
    };
    const handlePointerOut = (event: PointerEvent) => {
      if (event.relatedTarget === null) deactivate();
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    window.addEventListener("blur", deactivate);
    document.addEventListener("pointerout", handlePointerOut);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("blur", deactivate);
      document.removeEventListener("pointerout", handlePointerOut);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return <div ref={spotlightRef} className="mouse-spotlight" aria-hidden="true" />;
};

export const SettingsContext = createContext<Settings>(defaultContext);

const SettingsProvider: React.FC<PropsWithChildren<any>> = ({ children }) => {
  const [settings, setSettings] = useState(() => {
    const ui = { ...loadUiPreferences() };
    const theme = resolveTheme(ui);
    return { ...defaultContext.settings, ui: { ...ui, accent: theme.accent, uiStyle: theme.uiStyle } };
  })

  useEffect(() => {
    document.documentElement.classList.add("dark");
    applyUiPreferences(settings.ui);
  }, [settings.ui]);

  const loadSettings = async () => {
    const res = await window.electron.getSettings();
    setSettings(prev => {
      const next = {
        ...prev,
        path: res.path as string ?? "",
        stablePath: res.stablePath as string ?? "",
        lazerPath: res.lazerPath as string ?? "",
        osuClientMode: (res.osuClientMode as OsuClientMode) ?? "stable",
        altPath: res.altPath as string ?? "",
        altPathEnabled: res.altPathEnabled as boolean ?? false,
        beatmapSetCount: res.sets as number ?? 0,
        maxConcurrentDownloads: Math.max(1, Math.min(6, Number(res.maxConcurrentDownloads) || 3)),
        validPath: res.validPath as boolean ?? false,
        autoTransfer: res.autoTransfer as boolean ?? false,
        windowWidth: res.windowWidth as number ?? 1600,
        windowHeight: res.windowHeight as number ?? 1200,
        osuApiKey: res.osuApiKey as string ?? "",
        osuUsername: res.osuUsername as string ?? "",
      };
      return next;
    })
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const applyPathResult = (prev: any, result: any, fallbackPath?: string) => {
    const [validPath, beatmapSetCount, resolvedPath] = result || [false, 0, ""];
    return {
      ...prev,
      path: typeof resolvedPath === "string" && resolvedPath ? resolvedPath : (fallbackPath ?? prev.path),
      validPath: Boolean(validPath),
      beatmapSetCount: Number(beatmapSetCount) || 0,
    };
  };

  const handleSetPath = async (path: string) => {
    const result = await window.electron.setSetting("path", path)
    setSettings(prev => applyPathResult(prev, result, path))
    await loadSettings();
  }

  const handleSetStablePath = async (path: string) => {
    const result = await window.electron.setSetting("stablePath", path)
    setSettings(prev => ({ ...applyPathResult(prev, result), stablePath: (result?.[2] as string) || path }))
    await loadSettings();
  }

  const handleSetLazerPath = async (path: string) => {
    const result = await window.electron.setSetting("lazerPath", path)
    setSettings(prev => ({ ...applyPathResult(prev, result), lazerPath: (result?.[2] as string) || path }))
    await loadSettings();
  }

  const handleSetOsuClientMode = async (mode: OsuClientMode) => {
    const result = await window.electron.setSetting("osuClientMode", mode)
    setSettings(prev => ({ ...applyPathResult(prev, result), osuClientMode: mode }))
    await loadSettings();
  }

  const handleSetAltPath = async (path: string) => {
    const beatmapSetCount = await window.electron.setSetting("altPath", path)
    setSettings(prev => ({
      ...prev,
      altPath: path,
      beatmapSetCount
    }))
  }

  const handleSetAltPathEnabled = async (enabled: boolean) => {
    const beatmapSetCount = await window.electron.setSetting("altPathEnabled", enabled)
    setSettings(prev => ({
      ...prev,
      altPathEnabled: enabled,
      beatmapSetCount
    }))
  }

  const debouncedSetMaxConcurrentDownloads = debounce((value: number) => window.electron.setSetting("maxConcurrentDownloads", value), 500)

  const handleSetMaxConcurrentDownloads = (number: number) => {
    debouncedSetMaxConcurrentDownloads(number)
    setSettings(prev => ({
      ...prev,
      maxConcurrentDownloads: number
    }))
  }

  const handleSetWindowResolution = async (width: number, height: number) => {
    const res = await window.electron.setWindowSize(width, height);
    if (!res?.ok) throw new Error(res?.message || "Could not change the program resolution.");
    setSettings(prev => ({ ...prev, windowWidth: width, windowHeight: height }));
  };

  const handleSetOsuApiKey = async (key: string) => {
    await window.electron.setSetting("osuApiKey", key.trim());
    setSettings((prev) => ({ ...prev, osuApiKey: key.trim() }));
  };

  const handleSetOsuUsername = async (username: string) => {
    await window.electron.setSetting("osuUsername", username.trim());
    setSettings((prev) => ({ ...prev, osuUsername: username.trim() }));
  };

  const handleLogoutOsuAccount = async () => {
    await window.electron.clearOsuAccount();
    localStorage.removeItem("osu-profile-pp-history");
    setSettings((prev) => ({ ...prev, osuApiKey: "", osuUsername: "" }));
  };

  const updateUi = (patch: Partial<UiPreferences>) => {
    setSettings(prev => {
      const ui = { ...prev.ui, ...patch };
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify(ui));
      return { ...prev, ui };
    });
  };

  return (
    <SettingsContext.Provider
      value={{
        settings,
        setPath: handleSetPath,
        setStablePath: handleSetStablePath,
        setLazerPath: handleSetLazerPath,
        setOsuClientMode: handleSetOsuClientMode,
        refreshSettings: loadSettings,
        setAltPathEnabled: handleSetAltPathEnabled,
        setAltPath: handleSetAltPath,
        setMaxConcurrentDownloads: handleSetMaxConcurrentDownloads,
        setAccent: (accent) => updateUi({ accent }),
        setUiStyle: (uiStyle) => updateUi({ uiStyle }),
        setCompactMode: (compactMode) => updateUi({ compactMode }),
        setAnimations: (animations) => updateUi({ animations }),
        setMouseSpotlight: (mouseSpotlight) => updateUi({ mouseSpotlight }),
        setFontScale: (fontScale) => updateUi({ fontScale }),
        setSharpCorners: (sharpCorners) => updateUi({ sharpCorners }),
        setShowCollectorSkins: (showCollectorSkins) => updateUi({ showCollectorSkins }),
        setWindowResolution: handleSetWindowResolution,
        setOsuApiKey: handleSetOsuApiKey,
        setOsuUsername: handleSetOsuUsername,
        logoutOsuAccount: handleLogoutOsuAccount,
      }}
    >
      {settings.ui.mouseSpotlight && <MouseSpotlight />}
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => useContext(SettingsContext)

export default SettingsProvider;
