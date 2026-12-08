import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCaseHistogramData,
  renderCaseSolvesHistogramHtml,
  renderCaseSolvesModalBodyHtml
} from '../src/features/modals/caseSolvesModal.js';

test('buildCaseHistogramData handles small/identical sets and isolates extreme outliers', () => {
  assert.strictEqual(buildCaseHistogramData([]), null);
  assert.strictEqual(buildCaseHistogramData([1400]), null);

  // Small 2-solve sample
  const two = buildCaseHistogramData([1200, 1800]);
  assert.ok(two);
  assert.strictEqual(two.totalCount, 2);
  assert.strictEqual(two.outlierCount, 0);
  assert.strictEqual(two.bins.reduce((s, b) => s + b.count, 0), 2);

  // Identical solves
  const identical = buildCaseHistogramData([1500, 1500, 1500]);
  assert.ok(identical);
  assert.strictEqual(identical.totalCount, 3);
  assert.strictEqual(identical.bins.reduce((s, b) => s + b.count, 0), 3);

  // 9 clean solves + 1 severe slip at 9.50s -> isolated into outlier bin without squishing normal range
  const withOutlier = buildCaseHistogramData([1100, 1250, 1300, 1380, 1410, 1450, 1520, 1600, 1700, 9500]);
  assert.ok(withOutlier);
  assert.strictEqual(withOutlier.outlierCount, 1);
  assert.ok(withOutlier.upperEdge <= 2000, `Main bins should stay focused on normal range (got upperEdge=${withOutlier.upperEdge})`);
  const outlierBin = withOutlier.bins[withOutlier.bins.length - 1];
  assert.strictEqual(outlierBin.isOutlier, true);
  assert.strictEqual(outlierBin.count, 1);
  assert.strictEqual(withOutlier.bins.reduce((s, b) => s + b.count, 0), 10);
});

test('renderCaseSolvesModalBodyHtml displays Best, Median, Trim 10%, Worst, and outlier-aware histogram', () => {
  const times = [1100, 1250, 1300, 1380, 1410, 1450, 1520, 1600, 1700, 9500];
  const entries = times.map((ms, i) => ({
    solve: { uid: `s-${i}` },
    solveNum: i + 1,
    at: 1000 + i * 1000,
    ms,
    fullMs: ms,
    recogMs: Math.round(ms * 0.35),
    execMs: Math.round(ms * 0.65),
    moveCount: 9,
    tps: 6.0,
    pauseCount: ms > 5000 ? 2 : 0,
    pauseMs: ms > 5000 ? 3200 : 0,
    moves: "R U R' U' R' F R F'",
    layerColor: 'White'
  }));

  const html = renderCaseSolvesModalBodyHtml({ entries, caseLabel: 'T1' });
  assert.ok(html.includes('Best') && html.includes('1.10s'));
  assert.ok(html.includes('Median') && html.includes('1.43s'));
  assert.ok(html.includes('Trim 10%') && html.includes('1.45s'));
  assert.ok(html.includes('Excl. top/bot 10%'));
  assert.ok(!html.includes('Mean 2.22s'));
  assert.ok(html.includes('Worst') && html.includes('9.50s'));

  assert.ok(html.includes('case-solves-hist-card'));
  assert.ok(html.includes('chart-ref-median'));
  assert.ok(html.includes('chart-ref-trim'));
  assert.ok(html.includes('chart-hist-bar-outlier'));
  assert.ok(html.includes('Outliers (1)'));

  // Single-solve edge case omits histogram cleanly while preserving summary cards
  const singleHtml = renderCaseSolvesModalBodyHtml({ entries: [entries[0]], caseLabel: 'T1' });
  assert.ok(singleHtml.includes('Best') && singleHtml.includes('1.10s'));
  assert.ok(!singleHtml.includes('case-solves-hist-card'));
  assert.strictEqual(renderCaseSolvesHistogramHtml([1100]), '');
});
