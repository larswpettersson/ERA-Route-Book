#!/usr/bin/env node
/**
 * Generate CSS custom properties from tokens.json (mode/light by default).
 * Usage: tokens-to-css.mjs [theme | all] [output file, relative to the current directory]
 * "all" writes both themes to one file, selected with data-theme="light" or data-theme="dark".
 */
import fs from "node:fs";
import path from "node:path";
import { loadTokensJson, prepareSet, REPO_ROOT } from "../build/token-utils.mjs";

const theme = process.argv[2] || "mode/light";
const tokensJson = loadTokensJson();

const cssVarName = (name) =>
  "--" + name.replace(/\./g, "-").replace(/_/g, "-");

const blocks = theme === "all"
  ? [["mode/light", ':root, [data-theme="light"]'], ["mode/dark", '[data-theme="dark"]']]
  : [[theme, ":root"]];

const lines = [`/* Generated from tokens.json (${blocks.map(([set]) => set).join(", ")}) */`];
for (const [set, selector] of blocks) {
  lines.push(`${selector} {`);
  for (const token of prepareSet(set, tokensJson)) {
    if (token.type !== "color") continue;
    lines.push(`  ${cssVarName(token.name)}: ${token.value};`);
  }
  lines.push("}");
}
lines.push("");

const outPath = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.join(REPO_ROOT, "dist", `tokens-${theme.replace("/", "-")}.css`);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, lines.join("\n"));
console.log("Wrote", outPath);
