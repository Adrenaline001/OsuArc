const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const package = require("../package.json");
require("dotenv").config();

const collectNodeModuleDeps = (root, name, seen = new Set()) => {
  if (seen.has(name)) return seen;
  const pkgPath = path.join(root, "node_modules", name, "package.json");
  if (!fs.existsSync(pkgPath)) return seen;
  seen.add(name);
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  for (const dep of Object.keys(pkg.dependencies || {})) {
    if (fs.existsSync(path.join(root, "node_modules", dep, "package.json"))) {
      collectNodeModuleDeps(root, dep, seen);
    }
  }
  return seen;
};

const packageAssetsPath = path.join(__dirname, "..", "src", "render", "assets");

function getFreePort(start) {
  const script = `
    const net=require('net');
    const tryPort=(p)=>{const s=net.createServer();s.listen(p,()=>{const port=s.address().port; s.close(()=>process.stdout.write(String(port)));});s.on('error',()=>{if(p===0)process.exit(1);tryPort(0);});};
    tryPort(${Number(start) || 0});
  `;
  const res = spawnSync(process.execPath, ["-e", script], { encoding: "utf8" });
  const port = Number((res.stdout || "").trim());
  return Number.isFinite(port) && port > 0 ? port : (Number(start) || 0);
}

const resolvedPort = process.env.OSUARC_PORT ? Number(process.env.OSUARC_PORT) : getFreePort(3000);
let resolvedLoggerPort = process.env.OSUARC_LOGGER_PORT ? Number(process.env.OSUARC_LOGGER_PORT) : getFreePort(9000);
if (resolvedLoggerPort === resolvedPort) resolvedLoggerPort = getFreePort(0);

module.exports = {
  packagerConfig: {
    asar: {
      unpack: "**/{node_modules/realm,node_modules/@realm,node_modules/bson,node_modules/node-machine-id}/**/*",
    },
    icon: path.join(packageAssetsPath, "osuarc.ico"),
    // The generated full-pool farm index is read on demand by the main process.
    extraResource: [
      path.join(__dirname, "..", "src", "assets", "farm-index.json"),
      path.join(__dirname, "..", "src", "render", "assets", "osuarc.ico"),
    ],
  },
  hooks: {
    packageAfterPrune: async (_config, buildPath) => {
      const projectRoot = path.join(__dirname, "..");
      const deps = collectNodeModuleDeps(projectRoot, "realm");
      for (const dep of deps) {
        const src = path.join(projectRoot, "node_modules", dep);
        const dest = path.join(buildPath, "node_modules", dep);
        if (!fs.existsSync(src)) continue;
        await fs.promises.mkdir(path.dirname(dest), { recursive: true });
        await fs.promises.cp(src, dest, { recursive: true, dereference: true });
      }
    },
  },
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: {
          owner: "Adrenaline001",
          name: "osuarc",
          authToken: process.env.GITHUB_TOKEN,
        },
        draft: true,
      },
    },
  ],
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        setupExe: "OsuArcWindowsSetup.exe",
        setupIcon: path.join(packageAssetsPath, "osuarc.ico"),
        icon: path.join(packageAssetsPath, "osuarc.ico"),
        iconUrl:
          "https://raw.githubusercontent.com/Adrenaline001/OsuArc/main/src/render/assets/osuarc.ico",
        authors: "nzbasic",
      },
    },
    {
      name: "@electron-forge/maker-dmg",
      config: {
        icon: path.join(packageAssetsPath, "osuarc.png"),
        overwrite: true,
        name: "OsuArc",
      },
    },
    {
      name: "@electron-forge/maker-deb",
      config: {
        icon: path.join(packageAssetsPath, "osuarc.png"),
      },
    },
  ],
  plugins: [
    {
      name: "@electron-forge/plugin-webpack",
      config: {
        port: resolvedPort,
        loggerPort: resolvedLoggerPort,
        devContentSecurityPolicy: `default-src 'self' 'unsafe-inline' data: https: blob:; img-src 'self' data: https: http: blob: https://assets.ppy.sh https://b.ppy.sh https://*.ppy.sh; connect-src 'self' ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:* http://localhost:* https://*; script-src 'self' 'unsafe-eval' https://cdnjs.buymeacoffee.com; style-src 'self' 'unsafe-inline' https:; font-src 'self' data: https:;`,
        devServer: {
          host: "127.0.0.1",
        },
        mainConfig: "./.config/webpack.main.config.js",
        renderer: {
          config: "./.config/webpack.renderer.config.js",
          entryPoints: [
            {
              html: "./src/render/index.html",
              js: "./src/renderer.tsx",
              name: "main_window",
              preload: {
                js: "./src/preload.ts",
              },
            },
          ],
        },
      },
    },
  ],
};
