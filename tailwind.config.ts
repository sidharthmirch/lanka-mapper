import type { Config } from "tailwindcss";

/**
 * Design tokens live as CSS custom properties in globals.css (they flip with
 * the light/dark register). Tailwind cannot apply an opacity modifier to an
 * arbitrary `[var(--x)]` colour, so `bg-[var(--surface)]/90` silently emitted
 * nothing. These names map each token through color-mix so `bg-surface/90`
 * and `border-rule/70` work.
 */
const token = (name: string) => `color-mix(in oklab, var(--${name}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        canvas: token("bg"),
        surface: token("surface"),
        "surface-2": token("surface-2"),
        "surface-3": token("surface-3"),
        ink: token("ink"),
        "ink-2": token("ink-2"),
        "ink-3": token("ink-3"),
        rule: token("border"),
        "rule-2": token("border-2"),
        accent: token("accent"),
      },
    },
  },
  plugins: [],
};
export default config;
