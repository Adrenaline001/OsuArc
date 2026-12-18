const accentShades = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
const themedAccent = { DEFAULT: "rgb(var(--accent-500) / <alpha-value>)" };
accentShades.forEach((shade) => {
  themedAccent[shade] = "rgb(var(--accent-500) / <alpha-value>)";
});

const themedAccentColors = {};
["cyan", "sky", "blue", "indigo", "purple", "violet", "fuchsia", "pink", "amber", "yellow", "orange"].forEach((color) => {
  themedAccentColors[color] = themedAccent;
});

module.exports = {
  content: ["./src/**/*.{ts,tsx,html}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ...themedAccentColors,
        monokai: {
          dark: "#0a1022",
          light: "#121a30",
          border: "#23304d",
          light2: "#2b3a5c",
        },
        neon: {
          cyan: "#22d3ee",
          blue: "#3b82f6",
          purple: "#a855f7",
          pink: "#ec4899",
        },
        osu: {
          red: "#eb5353",
          dark: "#1a1a1a",
          light: "#f8fafc",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["Inter", "system-ui", "sans-serif"],
      },
      borderRadius: {
        DEFAULT: "0.75rem",
        lg: "1rem",
        xl: "1.25rem",
        "2xl": "1.5rem",
        full: "9999px",
      },
      boxShadow: {
        card: "0 8px 32px rgba(2,6,23,.35)",
        glow: "0 0 0 1px rgba(34,211,238,.18), 0 8px 30px rgba(34,211,238,.08)",
        glowHover: "0 0 0 1px rgba(34,211,238,.35), 0 12px 40px rgba(59,130,246,.18)",
      },
      backgroundImage: {
        "app-bg": "radial-gradient(1200px 600px at 15% -10%, rgba(59,130,246,.22), transparent 55%), radial-gradient(900px 500px at 85% 0%, rgba(168,85,247,.18), transparent 50%), linear-gradient(180deg, #0b1224 0%, #070d1a 100%)",
      },
      animation: {
        "fade-in": "fadeIn 0.35s ease-out",
        "slide-up": "slideUp 0.45s ease-out",
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
      keyframes: {
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        slideUp: { "0%": { transform: "translateY(12px)", opacity: "0" }, "100%": { transform: "translateY(0)", opacity: "1" } },
      },
    },
  },
  plugins: [require('tailwind-scrollbar')],
};
