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
    version: "1.4.4",
    date: Date.parse("2026-11-27T00:00:00Z"),
    changes: [
      {
        title: "Beatmap cards",
        changes: [
          "Compact Mode now makes beatmap cards smaller on Home, Map Search, and Farm Finder while keeping the same card design.",
          "Smaller cards also fit more maps per row, so more of the library is visible at once.",
          "Turn it on in Settings → Appearance → Behavior → Compact Mode.",
        ],
      },
    ],
  },
  {
    version: "1.4.3",
    date: Date.parse("2026-11-27T00:00:00Z"),
    changes: [
      {
        title: "Profile lists",
        changes: [
          "Top plays and recent plays no longer replay their entrance animation every second.",
          "Dashboard cards and score rows now keep a stable identity while the speed graph updates.",
        ],
      },
    ],
  },
  {
    version: "1.4.2",
    date: Date.parse("2026-11-27T00:00:00Z"),
    changes: [
      {
        title: "Fresh installs",
        changes: [
          "osu! is now detected automatically on first launch, including Steam libraries and registry installs.",
          "The Temporary Download Folder follows the detected osu! drive and resets stale paths from another computer.",
        ],
      },
      {
        title: "Profile",
        changes: [
          "Profile stats now refresh quietly in the background instead of flashing a loading spinner every minute.",
          "Failed profile refreshes back off automatically instead of retrying constantly.",
        ],
      },
      {
        title: "Next Play Picker",
        changes: [
          "Added NM and HDHRDT mod choices, ordered NM, HD, HR, DT, HDDT, HDHRDT.",
          "NM is now selected by default on fresh installs.",
          "HDHRDT now reads the correct PP pool from the bundled farm index.",
        ],
      },
    ],
  },
  {
    version: "1.4.1",
    date: Date.parse("2026-11-27T00:00:00Z"),
    changes: [
      {
        title: "Account",
        changes: [
          "Added Log out / switch account buttons on Home and in Settings.",
          "Logging out removes the saved legacy API key, username, profile cache, and PP history from this device.",
          "The saved key is erased before sharing, so a fresh install always starts disconnected.",
        ],
      },
    ],
  },
  {
    version: "1.4.0",
    date: Date.parse("2026-11-27T00:00:00Z"),
    changes: [
      {
        title: "Updates",
        changes: [
          "Added a real GitHub Releases Update page with one-click Download & install.",
          "The update pill stays visible beside the app version so updates are easy to find from every page.",
          "Installer downloads show live progress and are checked against GitHub's SHA-256 digest when available.",
        ],
      },
    ],
  },
  {
    version: "1.3.0",
    date: 1669446685871,
    changes: [
      {
        title: "Server",
        changes: [
          "Added all unranked beatmaps to the database",
          "Improved performance of querying",
          "Fixed unranked map filter",
          "V2 metrics and filter API",
          "Added ranked mapper special filter",
          "Added script to fetch new beatmaps",
          "Added script to update existing beatmap data",
          "Improved security"
        ]
      },
      {
        title: "Search",
        changes: [
          "Added 'Simple Query' mode",
          "Added share filter feature",
          "Renamed farm and stream filters under 'special'",
          "Added ordering when query limit is enabled",
        ]
      },
      {
        title: "Downloads",
        changes: [
          "Added temporary download folder support",
          "Added custom download client",
          "Added support for multiple downloads",
          "Added an independent per-map with/without video choice plus a large bulk Collector queue control, shown only for maps that actually contain video",
          "Improved download time estimation",
        ]
      },
      {
        title: "Client",
        changes: [
          "Added categories to changelog",
          "Added discord and donation links",
          "Farm Finder now gives random map batches by type, including Popular maps, with an all / owned / missing source switch, Get & play for maps you don't own, and a Card mods picker that shows every chip",
          "Various UI improvements",
        ],
      }
    ]
  },
  {
    version: "1.2.0",
    date: 1654838371361,
    changes: [
      {
        title: "Server",
        changes: [
          "Added tournament maps from 2019-2021 to the database",
          "Moved beatmap storage to Cloudflare R2",
        ],
      },
      {
        title: "Search",
        changes: [
          "Added support for concurrent downloads",
          "Added tournament archetypes to the query selector",
        ],
      },
      {
        title: "Client",
        changes: [
          "Added changelog",
        ],
      }
    ]
  }
]

