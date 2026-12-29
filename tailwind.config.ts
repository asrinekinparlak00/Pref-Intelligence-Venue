import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { 950: "#07090d", 900: "#0b0f15", 850: "#10151d", 800: "#151b25", 700: "#1e2632", 600: "#2a3442", 500: "#3a4657" },
        fg: { DEFAULT: "#d7dee8", muted: "#8b97a8", dim: "#5d6878" },
        accent: { DEFAULT: "#4ea1ff", soft: "#1d3b5e" },
        up: "#2fbf71",
        down: "#ef5a5a",
        warn: "#f0b43c",
      },
      fontFamily: {
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: { "2xs": ["0.65rem", "0.9rem"] },
    },
  },
  plugins: [],
} satisfies Config;
