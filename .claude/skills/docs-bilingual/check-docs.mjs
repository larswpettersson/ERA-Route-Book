#!/usr/bin/env node
// Checks that every docs/**/name.md has a matching name.en.md with the same structure.
// Exit code 1 if anything differs.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, join, resolve } from "node:path";

const docs = resolve(process.argv[2] ?? fileURLToPath(new URL("../../../docs", import.meta.url)));
const files = readdirSync(docs, { recursive: true }).filter((f) => f.endsWith(".md"));
const problems = [];

function structure(text) {
  const s = { headings: [], tableRows: 0, listItems: 0, codeBlocks: 0, requirements: [] };
  let inCode = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      if (!inCode) s.codeBlocks++;
      inCode = !inCode;
    } else if (inCode) {
      if (/^\s*@/.test(line)) s.requirements.push(line.trim());
    } else if (/^#{1,6} /.test(line)) s.headings.push(line.match(/^#+/)[0].length);
    else if (/^\s*\|/.test(line)) s.tableRows++;
    else if (/^\s*([-*]|\d+\.) /.test(line)) s.listItems++;
  }
  return s;
}

for (const sv of new Set(files.map((f) => f.replace(/(\.en)?\.md$/, ".md")))) {
  const en = sv.replace(/\.md$/, ".en.md");
  const missing = [sv, en].filter((f) => !existsSync(join(docs, f)));
  if (missing.length) {
    problems.push(`${missing[0]}: missing`);
    continue;
  }
  const [svText, enText] = [sv, en].map((f) => readFileSync(join(docs, f), "utf8"));
  if (!svText.includes(`](${basename(en)})`)) problems.push(`${sv}: no link to ${basename(en)}`);
  if (!enText.includes(`](${basename(sv)})`)) problems.push(`${en}: no link to ${basename(sv)}`);
  const [a, b] = [structure(svText), structure(enText)];
  for (const key of Object.keys(a)) {
    const [x, y] = [JSON.stringify(a[key]), JSON.stringify(b[key])];
    if (x !== y) problems.push(`${sv} / ${basename(en)}: ${key} differ\n    sv ${x}\n    en ${y}`);
  }
}

for (const p of problems) console.log(`FAIL  ${p}`);
console.log(problems.length ? `\n${problems.length} problem(s)` : "All documents exist in Swedish and English with the same structure");
process.exit(problems.length ? 1 : 0);
