import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  computeCfopAverages as statsComputeAvg,
  mapOllCaseTo2Look as statsMapOll,
  mapPllCaseTo2Look as statsMapPll,
  computeOllPllCaseStats as statsComputeCases
} from "../src/cfopStats.js";
import {
  computeCfopAverages,
  mapOllCaseTo2Look,
  mapPllCaseTo2Look,
  computeOllPllCaseStats
} from "../src/cfopAnalyzer.js";

const root = path.resolve(import.meta.dirname, "..");

test("study.css is code-split out of index.css and dynamically loaded by main.js lazy views", () => {
  const indexCss = fs.readFileSync(path.join(root, "src/styles/index.css"), "utf8");
  const mainSrc = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  const viteCfg = fs.readFileSync(path.join(root, "vite.config.js"), "utf8");

  assert.equal(indexCss.includes("features/study.css"), false);
  const hits = [...mainSrc.matchAll(/import\(['"]\.\/styles\/features\/study\.css['"]\)/g)];
  assert.ok(hits.length >= 4, "study.css should be dynamically imported across study/practice/quickSim/settings");
  assert.ok(!viteCfg.includes("**/study-*.css"));
});

test("cfopAnalyzer re-exports exact stats & 2-look mapping functions from cfopStats", () => {
  assert.equal(computeCfopAverages, statsComputeAvg);
  assert.equal(mapOllCaseTo2Look, statsMapOll);
  assert.equal(mapPllCaseTo2Look, statsMapPll);
  assert.equal(computeOllPllCaseStats, statsComputeCases);

  const mappedOll = statsMapOll({ id: "oll-01", shortName: "Dot 1", name: "OLL 01", group: "Dot" });
  assert.equal(mappedOll.id, "2look-oll-dot");
  assert.equal(mappedOll.svgCaseId, "oll-01");

  const mappedPll = statsMapPll({ id: "T", shortName: "T-Perm", name: "T-Perm", group: "Adjacent Corner Swap" });
  assert.equal(mappedPll.id, "2look-pll-adj");

  const avg = statsComputeAvg([
    { ms: 10000, cubeMs: 9200, puzzle: "333" },
    { ms: 12000, cubeMs: 11200, puzzle: "333" },
    { ms: 18000, cubeMs: 17000, puzzle: "333" }
  ]);
  assert.equal(avg.solveCount, 3);
  assert.equal(avg.median.totalMs, 12000);
});
