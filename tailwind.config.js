/** @type {import('tailwindcss').Config} */
import trac from "tailwindcss-react-aria-components";
import contQueries from "@tailwindcss/container-queries";

export default {
  content: [
    "./index.html",
    "./download.html",
    "./src/*.{js,ts,jsx,tsx}",
    "./src/misc/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Onest", "system-ui", "sans-serif"],
        keycap: ["Onest", "system-ui", "sans-serif"],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      borderRadius: {
        control: "var(--r-m)",
        surface: "var(--r-m)",
        panel: "var(--r-xl)",
      },
      // For the pages around the editor (download, about). The editor itself
      // is plain CSS on the same tokens.
      colors: {
        canvas:
          "color-mix(in srgb, var(--bg) calc(<alpha-value> * 100%), transparent)",
        panel:
          "color-mix(in srgb, var(--surface) calc(<alpha-value> * 100%), transparent)",
        raised:
          "color-mix(in srgb, var(--surface) calc(<alpha-value> * 100%), transparent)",
        hover:
          "color-mix(in srgb, var(--fill-2) calc(<alpha-value> * 100%), transparent)",
        selected:
          "color-mix(in srgb, var(--fill-4) calc(<alpha-value> * 100%), transparent)",
        overlay:
          "color-mix(in srgb, var(--surface) calc(<alpha-value> * 100%), transparent)",
        ink: "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        muted:
          "color-mix(in srgb, var(--label-2) calc(<alpha-value> * 100%), transparent)",
        tertiary:
          "color-mix(in srgb, var(--label-2) calc(<alpha-value> * 100%), transparent)",
        "line-subtle":
          "color-mix(in srgb, var(--fill-4) calc(<alpha-value> * 100%), transparent)",
        line: "color-mix(in srgb, var(--fill-2) calc(<alpha-value> * 100%), transparent)",
        "line-strong":
          "color-mix(in srgb, var(--label-2) calc(<alpha-value> * 100%), transparent)",
        wafer:
          "color-mix(in srgb, var(--inverted) calc(<alpha-value> * 100%), transparent)",
        "wafer-hover":
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        "wafer-deep":
          "color-mix(in srgb, var(--on-film) calc(<alpha-value> * 100%), transparent)",
        "accent-foreground":
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        success:
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        warning:
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        danger:
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        focus:
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        primary:
          "color-mix(in srgb, var(--inverted) calc(<alpha-value> * 100%), transparent)",
        "primary-content":
          "color-mix(in srgb, var(--on-inverted) calc(<alpha-value> * 100%), transparent)",
        secondary:
          "color-mix(in srgb, var(--on-film) calc(<alpha-value> * 100%), transparent)",
        accent:
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        "base-content":
          "color-mix(in srgb, var(--label) calc(<alpha-value> * 100%), transparent)",
        "base-100":
          "color-mix(in srgb, var(--surface) calc(<alpha-value> * 100%), transparent)",
        "base-200":
          "color-mix(in srgb, var(--surface) calc(<alpha-value> * 100%), transparent)",
        "base-300":
          "color-mix(in srgb, var(--bg) calc(<alpha-value> * 100%), transparent)",
      },
    },
  },
  plugins: [contQueries, trac({ prefix: "rac" })],
};
