export interface ChangeLogItem {
  version: string;
  date: number;
  changes: {
    title: string;
    changes: string[];
  }[]
}

export const changeLog: ChangeLogItem[] = [
  {
    version: "1.3",
    date: Date.parse("2026-12-18T00:00:00Z"),
    changes: [
      {
        title: "New color themes",
        changes: [
          "Added clean app themes (including Navy Pink and Gorest Green) that apply across the whole app.",
          "Updated the look for a more consistent, readable UI.",
        ],
      },
      {
        title: "Farm Finder improvements",
        changes: [
          "Added a Length (seconds) filter in Fine tune.",
          "Added hidden-map controls: hide maps, show hidden maps, unhide one-by-one, or unhide all.",
        ],
      },
      {
        title: "Quality and reliability",
        changes: [
          "General UI polish and fixes across the app.",
        ],
      },
    ],
  },
  {
    version: "1.2",
    date: Date.parse("2026-12-13T00:00:00Z"),
    changes: [
      {
        title: "Farm Finder: accurate PP & stars",
        changes: [
          "Farm Finder card PP now uses real pp-calc values instead of stale farm-index PP (fixes wrong PP numbers).",
          "PP min/max filtering uses exact PP values when available, so out-of-range maps are removed correctly.",
          "Star rating now matches in-game more closely: official difficulty rating for NM/HD/FL, and pp-calc mod-adjusted stars for star-changing mods (DT/HR/EZ/HT).",
          "Farm Finder card stats show Plays for more useful farming context.",
        ],
      },
      {
        title: "Song previews + mini player",
        changes: [
          "Map Search and Farm Finder cards can play the exact song used by the selected/recommended difficulty.",
          "Shared mini player with play/pause, draggable seek, volume, and close (keeps playing across pages).",
          "Previews warm in the background / on hover for faster playback start.",
        ],
      },
      {
        title: "Farm Finder improvements",
        changes: [
          "Find similar gameplay maps from a farm card (stars/AR/BPM/length/PP feel).",
          "AR / BPM / Stars fine tune is always visible (no hidden advanced toggle).",
          "Bottom pagination added and Prev/Next/page scrolls back up to the map results.",
          "Hidden maps list includes per-map unhide controls and unhide all.",
        ],
      },
      {
        title: "More reliable Open in osu!",
        changes: [
          "Hardened the exact-difficulty replay selection flow to reduce getting stuck on replay/results (D score) screens.",
        ],
      },
    ],
  },
  {
    version: "1.1",
    date: Date.parse("2026-12-04T00:00:00Z"),
    changes: [
      {
        title: "Version bump & update checker fixes",
        changes: [
          "Bumped version to 1.1 (shown correctly in-app and on the Status page).",
          "Fixed update checker hitting GitHub rate limit: automatic checks now run once per session with a 6-hour cooldown instead of on every window focus/visibility change.",
          "Manual 'Check again' button still works on demand.",
        ],
      },
    ],
  },{
    version: "1.0",
    date: Date.parse("2026-12-04T00:00:00Z"),
    changes: [
      {
        title: "osu!stable + osu!lazer support",
        changes: [
          "Added full osu!lazer support alongside osu!stable, with auto-detection and a clear Stable/Lazer toggle in the app.",
          "Home screen now shows both client download locations with browse/set controls, and the active client location is visible in Temporary Download Folder.",
          "Downloads and Open in osu! are client-aware: stable uses Songs/import flow, lazer imports .osz files or opens osu:// links as fallback.",
          "Owned beatmap detection supports lazer by reading local client.realm data read-only.",
        ],
      },
      {
        title: "Packaging fixes",
        changes: [
          "Fixed packaged app launching to a white screen caused by stale dev hot-update artifacts being bundled.",
          "Fixed packaged window/desktop icon path.",
          "Fixed desktop shortcut icon to match the OsuArc app icon (blue/purple arc logo).",
        ],
      },
      {
        title: "Known lazer limitations",
        changes: [
          "Exact-difficulty auto-select and collections create/write/restart-from-app parity are not yet available in lazer mode.",
          "Farm Finder PP remains based on the stable precomputed index and is shown as a reference in lazer mode.",
        ],
      },
    ],
  },
  {
    version: "0.2.3",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "Farm Finder",
        changes: [
          "Fixed garbled Farm Finder labels and icons.",
        ],
      },
      {
        title: "osu! integration",
        changes: [
          "In multiplayer, Open in osu! no longer imports a fake replay or triggers filetype errors; OsuArc shows a clear message to select the installed map in the lobby.",
        ],
      },
    ],
  },
  {
    version: "0.2.2",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "Farm Finder",
        changes: [
          "Added BPM back to Farm Finder Fine Tune (AR / BPM / Stars), with mod-adjusted BPM filtering for accurate results.",
        ],
      },
    ],
  },
  {
    version: "0.2.1",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "osu! folder detection",
        changes: [
          "OsuArc now finds osu! when the selected folder contains osu!.exe, Songs, or collection.db, including parent folders and Steam installs.",
          "Choosing your osu! folder in Temporary Download Folder now also sets the osu! Installation Path and keeps temp downloads in a dedicated osuarc-temp subfolder.",
          "Fixed an empty osu! path being treated as a relative folder on fresh installs.",
        ],
      },
    ],
  },
  {
    version: "0.2.0",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "Improvements",
        changes: [
          "General UI refinements and internal improvements.",
        ],
      },
    ],
  },
  {
    version: "0.1.10",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "osu! Profile setup",
        changes: [
          "Quick guide and Add API key actions from Home now take you directly to the osu! Profile section in Settings.",
          "Improved the osu! Profile quick guide with clearer Legacy API key steps and warnings.",
        ],
      },
    ],
  },
  {
    version: "0.1.9",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "Farm Finder",
        changes: [
          "Removed BPM from the Fine Tune filter section (AR / Stars remain) since BPM is already shown on map cards.",
        ],
      },
    ],
  },
  {
    version: "0.1.8",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "Downloads",
        changes: [
          "Improved download throughput by using one download worker per parallel slot instead of routing parallel downloads through one worker queue.",
          "Reduced stalled-download timeout from 3 minutes to 90 seconds so stuck maps fail/retry sooner.",
          "Raised Parallel Downloads limit to 10 in Settings (use carefully based on your network/PC).",
        ],
      },
    ],
  },
  {
    version: "0.1.7",
    date: Date.parse("2026-12-03T00:00:00Z"),
    changes: [
      {
        title: "Farm Finder",
        changes: [
          "Category filters now show strict category matches first and fill remaining pages with other maps that match your active filters, so you get more pages to browse.",
        ],
      },
    ],
  },
  {
    version: "0.1.3",
    date: Date.parse("2026-12-02T00:00:00Z"),
    changes: [
      {
        title: "Updates",
        changes: [
          "Fixed in-app update install: the downloaded installer is now launched through Windows so the setup window/UAC appears correctly.",
          "Update badge in the sidebar appears only when a new version is available, with a clear green indicator.",
          "Added an always-visible Updates page entry so you can manually check for updates anytime.",
        ],
      },
      {
        title: "Cleanup",
        changes: [
          "Removed personal/local UI placeholders and cleaned package metadata for public release.",
          "Added local-only paths (Songs, Skins, bbd-temp, AI notes) to .gitignore to prevent accidental publishing.",
        ],
      },
    ],
  },
  {
    version: "0.1.2",
    date: Date.parse("2026-12-02T00:00:00Z"),
    changes: [
      {
        title: "Release",
        changes: [
          "Clean rebuild so the packaged app version matches the published release.",
          "NSIS Windows installer with selectable install location (C/D/F/etc.).",
        ],
      },
      {
        title: "UI",
        changes: [
          "Improved update visibility and clarified update status in the app.",
        ],
      },
    ],
  },
  {
    version: "0.1.0",
    date: Date.parse("2026-12-02T00:00:00Z"),
    changes: [
      {
        title: "OsuArc",
        changes: [
          "Initial public OsuArc release based on the Batch Beatmap Downloader desktop app.",
          "Rebranded app identity, icons, and packaging for OsuArc.",
          "Farm Finder accuracy and filtering improvements, plus UI cleanup (hidden Collector/Skins toggle, removed Discord/Donate).",
        ],
      },
    ],
  },
]
