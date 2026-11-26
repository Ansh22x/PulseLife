import type { Config } from "tailwindcss";
import { colors } from "@pulselife/ui-tokens";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors,
      borderRadius: {
        card: "24px",
        cardLg: "28px",
        pill: "9999px",
        button: "20px",
      },
      boxShadow: {
        card: "0 5px 18px rgba(30, 41, 59, 0.05), 0 1px 4px rgba(15, 23, 42, 0.02)",
        floatingDock: "0 8px 24px rgba(59, 91, 253, 0.35)",
        pill: "0 3px 8px rgba(59, 91, 253, 0.25)",
      },
      fontFamily: {
        heading: ["Outfit", "sans-serif"],
        body: ["Plus Jakarta Sans", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
