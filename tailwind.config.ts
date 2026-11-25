import type { Config } from "tailwindcss";

/**
 * Colours map to the CSS custom properties from src/lib/themeTokens.ts through
 * color-mix, so opacity modifiers (`bg-surface/90`) work on a var() colour.
 */
const token = (name: string) => `color-mix(in oklab, var(--${name}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    // Three UI sizes, plus the page title and the year numeral. Rank is carried
    // by weight, case and reversal, not by more sizes.
    fontSize: {
      s: ["0.75rem", { lineHeight: "1rem" }],
      m: ["0.875rem", { lineHeight: "1.25rem" }],
      l: ["1rem", { lineHeight: "1.375rem" }],
      title: ["1.25rem", { lineHeight: "1.5rem" }],
      year: ["2.25rem", { lineHeight: "2.25rem" }],
    },
    borderRadius: {
      none: "0",
      DEFAULT: "3px",
      full: "9999px",
    },
    extend: {
      fontFamily: {
        ui: ["var(--font-ui)", "ui-sans-serif", "system-ui", "sans-serif"],
        semi: ["var(--font-semi)", "var(--font-ui)", "sans-serif"],
        cond: ["var(--font-cond)", "var(--font-ui)", "sans-serif"],
      },
      colors: {
        ground: token("ground"),
        surface: token("surface"),
        fill: token("fill"),
        ink: token("ink"),
        "ink-2": token("ink-2"),
        "ink-3": token("ink-3"),
        rule: token("rule"),
        "rule-strong": token("rule-strong"),
        rail: token("rail"),
        "rail-hover": token("rail-hover"),
        "rail-rule": token("rail-rule"),
        "rail-ink": token("rail-ink"),
        "rail-ink-2": token("rail-ink-2"),
        plate: token("plate"),
        "plate-ink": token("plate-ink"),
        "plate-edge": token("plate-edge"),
        warn: token("warn"),
        "warn-fill": token("warn-fill"),
        link: token("link"),
        focus: token("focus"),
      },
      boxShadow: {
        float: "var(--shadow)",
      },
    },
  },
  plugins: [],
};
export default config;
