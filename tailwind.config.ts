import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#F8F9FE",
        surface: "#FFFFFF",
        surfaceSubtle: "#F1F4F9",
        border: "#E9EDF5",
        borderLight: "#F1F5F9",
        brand: {
          indigo: "#3B5BFD",
          indigoHover: "#334ED8",
          dock: "#3B5BFD",
          periwinkle: "#4F6BFF",
        },
        slate: {
          primary: "#1B2130",
          secondary: "#64748B",
          muted: "#94A3B8",
        },
        macro: {
          calories: "#3B5BFD",
          caloriesBg: "#EBF1FF",
          carbs: "#06B6D4",
          carbsBg: "#E0F7FA",
          protein: "#F97316",
          proteinBg: "#FFEDD5",
          fat: "#8B5CF6",
          fatBg: "#EDE9FE",
        },
        accent: {
          yellow: "#FEF3C7",
          peach: "#FFEADB",
          mint: "#D1FAE5",
          coral: "#F43F5E",
          water: "#0EA5E9",
        },
      },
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
