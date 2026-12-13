import { readFileSync } from "node:fs";

// Check both the initial shell and the dialog mounted on demand.
export const appMarkup = ["../index.html", "../src/features/modals/settings.html"]
  .map(file => readFileSync(new URL(file, import.meta.url), "utf8"))
  .join("\n");
