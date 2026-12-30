#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const projectFile = ".codex/pstack/models.json";
const singles = [
  "feature, refactoring", "bug-fix", "perf-issue", "hillclimb", "judgment and prose",
  "hardest tasks", "how explainer", "swarm workers",
];
const panels = ["arena runners", "architect runners", "interrogate reviewers"];
const pool = "arena cross-judge pool";
const inherited = {model: "inherit-parent"};
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const control = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const isName = value => typeof value === "string" && value.length > 0 && value.trim() === value && !control.test(value);
const explicit = ({model}) => model !== "inherit-parent" && model !== "auto";

function preview(file) {
  let raw;
  try {
    raw = readFileSync(file === "-" ? 0 : file ?? projectFile, "utf8");
  } catch (error) {
    if (file !== undefined || error.code !== "ENOENT") throw error;
  }

  const config = raw === undefined ? {version: 1, roles: {}} : JSON.parse(raw.replace(/^\uFEFF/, ""));
  const source = raw === undefined ? "defaults" : file ?? projectFile;
  if (!isObject(config) || config.version !== 1 || !isObject(config.roles)) {
    return {source, errors: ["Expected version 1 and a roles object."]};
  }

  const roles = {};
  const errors = [];
  const ignoredFields = [];
  const checks = new Map();
  function choice(value, path) {
    if (!isObject(value) || !isName(value.model)) {
      errors.push(`${path}: expected an object with a nonempty model name`);
      return;
    }
    const {model, reasoning_effort} = value;
    for (const key of Object.keys(value)) {
      if (key !== "model" && key !== "reasoning_effort") ignoredFields.push(`${path}.${key}`);
    }
    if (Object.hasOwn(value, "reasoning_effort")) {
      if (!explicit(value)) errors.push(`${path}: omit reasoning_effort for ${model}`);
      else if (!isName(reasoning_effort)) errors.push(`${path}: invalid reasoning_effort`);
    }
    const pair = reasoning_effort === undefined ? {model} : {model, reasoning_effort};
    if (explicit(pair)) checks.set(JSON.stringify(pair), pair);
    return pair;
  }

  for (const role of singles) {
    roles[role] = Object.hasOwn(config.roles, role) ? choice(config.roles[role], role) : inherited;
  }
  for (const role of [...panels, pool]) {
    const fallback = role === pool ? [inherited] : [inherited, inherited];
    const entries = Object.hasOwn(config.roles, role) ? config.roles[role] : fallback;
    if (!Array.isArray(entries) || entries.length === 0) {
      errors.push(`${role}: expected a nonempty list`);
      continue;
    }
    roles[role] = entries.map((entry, i) => choice(entry, `${role}[${i}]`));
  }
  if (errors.length) return {source, errors};

  return {
    source, roles, ignoredFields,
    ignoredRoles: Object.keys(config.roles).filter(role => !Object.hasOwn(roles, role)),
    needsHostCheck: [...checks.values()],
    crossJudge: roles[pool].some(explicit) ? "check-vendor" : "skip",
  };
}

function describe({model, reasoning_effort}) {
  return reasoning_effort ? `${model} (${reasoning_effort})` : model;
}

function printPreview({source, roles, ignoredRoles, ignoredFields, needsHostCheck, crossJudge}) {
  console.log(`Source: ${source}`);
  for (const role of singles) console.log(`${role}: ${describe(roles[role])}`);
  for (const role of panels) {
    const runs = roles[role];
    console.log(`${role} (${runs.length} run${runs.length === 1 ? "" : "s"}): ${runs.map(describe).join(", ")}`);
  }
  const judge = crossJudge === "skip" ? "skip" : "check vendor for one judge";
  console.log(`${pool} (${judge}): ${roles[pool].map(describe).join(", ")}`);
  if (ignoredRoles.length) console.log(`Unused roles: ${JSON.stringify(ignoredRoles)}`);
  if (ignoredFields.length) console.log(`Unused fields: ${JSON.stringify(ignoredFields)}`);
  if (needsHostCheck.length) console.log(`Needs host check: ${needsHostCheck.map(describe).join(", ")}`);
}

let report;
let json = false;
try {
  const {positionals, values} = parseArgs({options: {json: {type: "boolean"}}, allowPositionals: true});
  json = values.json;
  if (positionals.length > 1) throw new Error("Usage: node check-models.mjs [--json] [path|-]");
  report = preview(positionals[0]);
} catch (error) {
  report = {errors: [error instanceof SyntaxError ? "Invalid JSON in model configuration." : error.message]};
}
if (json) console.log(JSON.stringify(report, null, 2));
else if (report.errors) console.error(report.errors.join("\n"));
else printPreview(report);
if (report.errors) process.exitCode = 1;
