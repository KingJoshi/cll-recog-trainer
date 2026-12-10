import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import {
  collectDeletableEmptySessions,
  getEffectiveSessionTimingMode,
  getSessionLastSolveAt,
  getSessionLastUsedAt,
  getDropdownSessionsForPuzzle,
  getSessionsForPuzzle,
  inferSolvePuzzleAndTarget,
  inferSolveTimingMode,
  mergeMultipleSessions,
  mergeSessionLists,
  planRestructureSessionsByTarget,
  restructureSessionsByTarget,
  splitSessionByTarget,
  planSessionSplitByTarget
} from '../src/state/sessionStore.js';
import { mergeSyncPayloads } from '../src/services/syncMerge.js';
import { computeSessionDelta, applySessionDeltas } from '../src/services/syncDeltaLog.js';
import { formatSolveDate } from '../src/services/htmlUtils.js';
import { renderSessionsManagerListHtml } from '../src/features/modals/settingsModal.js';

test('getSessionLastUsedAt and getDropdownSessionsForPuzzle sort MRU first and respect hiddenFromDropdown', () => {
  const sOld = {
    id: 's-old',
    puzzle: '222',
    name: 'Old Practice',
    updatedAt: 1000,
    solves: [{ ms: 2000, at: 5000 }]
  };
  const sRecentSolve = {
    id: 's-recent-solve',
    puzzle: '222',
    name: 'Recent Solve Session',
    updatedAt: 2000,
    solves: [{ ms: 1800, at: 9000 }]
  };
  const sSwitched = {
    id: 's-switched',
    puzzle: '222',
    name: 'Just Switched',
    lastUsedAt: 12000,
    updatedAt: 12000,
    solves: []
  };
  const sHidden = {
    id: 's-hidden',
    puzzle: '222',
    name: 'Hidden Session',
    lastUsedAt: 20000,
    hiddenFromDropdown: true,
    solves: [{ ms: 1500, at: 20000 }]
  };
  const s333 = {
    id: 's-333',
    puzzle: '333',
    name: '3x3 Main',
    lastUsedAt: 99999,
    solves: []
  };

  assert.strictEqual(getSessionLastUsedAt(sOld), 5000);
  assert.strictEqual(getSessionLastUsedAt(sRecentSolve), 9000);
  assert.strictEqual(getSessionLastUsedAt(sSwitched), 12000);

  const ordered = getDropdownSessionsForPuzzle(
    [sOld, sRecentSolve, sSwitched, sHidden, s333],
    '222',
    's-old'
  );
  assert.deepStrictEqual(
    ordered.map(s => s.id),
    ['s-recent-solve', 's-old', 's-switched'],
    'Must exclude non-active hidden sessions and order by most recent solve first, placing empty sessions after solved ones'
  );

  // Active hidden session remains visible in the dropdown
  const withActiveHidden = getDropdownSessionsForPuzzle(
    [sOld, sRecentSolve, sHidden],
    '222',
    's-hidden'
  );
  assert.strictEqual(withActiveHidden[0].id, 's-hidden');
  assert.strictEqual(withActiveHidden.length, 3);

  // Empty sessions tie-break by lastUsedAt when neither has solves
  const sEmptyOlder = { id: 'e-old', puzzle: '222', lastUsedAt: 1000, solves: [] };
  const sEmptyNewer = { id: 'e-new', puzzle: '222', lastUsedAt: 5000, solves: [] };
  assert.deepStrictEqual(
    getDropdownSessionsForPuzzle([sEmptyOlder, sEmptyNewer], '222', 'e-old').map(s => s.id),
    ['e-new', 'e-old']
  );

  // Fallback to all matching if every matching session is hidden and none is active
  const allHidden = [
    { ...sOld, hiddenFromDropdown: true },
    { ...sRecentSolve, hiddenFromDropdown: true }
  ];
  const fallback = getDropdownSessionsForPuzzle(allHidden, '222', 'non-existent');
  assert.deepStrictEqual(fallback.map(s => s.id), ['s-recent-solve', 's-old']);
});

test('mergeSessionLists and mergeSyncPayloads preserve hiddenFromDropdown and lastUsedAt', () => {
  const localSess = {
    id: 'sess-1',
    puzzle: '333',
    name: '3x3 OH Drills',
    target: 'full',
    hiddenFromDropdown: false,
    updatedAt: 1000,
    lastUsedAt: 1500,
    solves: [{ ms: 12000, at: 1500, scramble: "R U R'" }]
  };
  const remoteSess = {
    id: 'sess-1',
    puzzle: '333',
    name: '3x3 OH Drills',
    target: 'full',
    hiddenFromDropdown: true,
    updatedAt: 3000,
    lastUsedAt: 4500,
    solves: [{ ms: 11500, at: 4500, scramble: "F R U'" }]
  };

  const listMerged = mergeSessionLists([localSess], [remoteSess]);
  assert.strictEqual(listMerged.length, 1);
  assert.strictEqual(listMerged[0].hiddenFromDropdown, true);
  assert.strictEqual(listMerged[0].lastUsedAt, 4500);

  const { merged } = mergeSyncPayloads(
    { schemaVersion: 2, updatedAt: 1000, settings: {}, sessions: [localSess] },
    { schemaVersion: 2, updatedAt: 3000, settings: {}, sessions: [remoteSess] }
  );
  const synced = merged.sessions.find(s => s.id === 'sess-1');
  assert.ok(synced);
  assert.strictEqual(synced.hiddenFromDropdown, true);
  assert.strictEqual(synced.lastUsedAt, 4500);
});

test('renderSessionsManagerListHtml and index.html expose Sessions tab controls and MRU list', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="sessionShowInDropdownCheckbox"'));
  assert.ok(html.includes('data-settings-tab="sessions"'));
  assert.ok(html.includes('data-settings-panel="sessions"'));
  assert.ok(html.includes('id="settingsSessionsList"'));
  assert.ok(html.includes('id="settingsNewSessionBtn"'));
  assert.ok(html.includes('id="settingsSessionsShowAllBtn"'));
  assert.ok(html.includes('id="settingsSessionsHideEmptyBtn"'));
  assert.ok(html.includes('id="settingsSessionEditor"'));

  const listHtml = renderSessionsManagerListHtml({
    sessions: [
      { id: 'a', puzzle: '222', name: 'Older Solve Session', target: 'cll', updatedAt: 1000, lastUsedAt: 1000, solves: [{ ms: 2100, at: 1000 }] },
      { id: 'b', puzzle: '222', name: 'Newest Hidden Session', target: 'full', hiddenFromDropdown: true, updatedAt: 9500, lastUsedAt: 9500, solves: [{ ms: 1800, at: 5000 }] },
      { id: 'd', puzzle: '222', name: 'Empty Edited Session', target: 'full', updatedAt: 99999, lastUsedAt: 99999, solves: [] },
      { id: 'c', puzzle: '333', name: '3x3 Only', target: 'pll', updatedAt: 9000, lastUsedAt: 9000, solves: [] }
    ],
    activeSessionId: 'a',
    puzzleFilter: '222'
  });

  assert.ok(!listHtml.includes('3x3 Only'), 'Filtered 2x2 list must omit 3x3 session');
  assert.ok(listHtml.indexOf('Newest Hidden Session') < listHtml.indexOf('Older Solve Session'), 'Session with most recent solve must render first');
  assert.ok(listHtml.indexOf('Older Solve Session') < listHtml.indexOf('Empty Edited Session'), 'Empty session must render after solved sessions even with newer updatedAt');
  assert.ok(listHtml.includes('data-session-visible-id="a"'));
  assert.ok(listHtml.includes('data-session-edit-id="b"'));
  assert.ok(listHtml.includes('data-session-delete-id="b"'));
  assert.ok(listHtml.includes('Hidden'));
  assert.ok(listHtml.includes('Active'));
});

test('collectDeletableEmptySessions deletes all empty sessions when puzzle has non-empty session, and keeps one when all empty', () => {
  const sessions = [
    // 222 has non-empty session 'full-222', so both empty sessions (including active 'empty-active-222') are deletable
    { id: 'full-222', puzzle: '222', solves: [{ id: 's1' }], lastUsedAt: 100 },
    { id: 'empty-active-222', puzzle: '222', solves: [], lastUsedAt: 200 },
    { id: 'empty-other-222', puzzle: '222', solves: [], lastUsedAt: 50 },
    // 333 has ONLY empty sessions, none active -> keep most recently used ('empty-new-333')
    { id: 'empty-old-333', puzzle: '333', solves: [], lastUsedAt: 100 },
    { id: 'empty-new-333', puzzle: '333', solves: [], lastUsedAt: 500 },
    { id: 'empty-mid-333', puzzle: '333', solves: [], lastUsedAt: 300 },
    // skewb has ONLY empty sessions, with an active session -> keep active even if older
    { id: 'empty-active-skewb', puzzle: 'skewb', solves: [], lastUsedAt: 10 },
    { id: 'empty-newer-skewb', puzzle: 'skewb', solves: [], lastUsedAt: 900 }
  ];

  const allDeletable = collectDeletableEmptySessions(sessions, {
    puzzleFilter: 'all',
    activeSessionId: 'empty-active-222'
  }).map(s => s.id);
  assert.deepStrictEqual(allDeletable, [
    'empty-active-222',
    'empty-other-222',
    'empty-old-333',
    'empty-mid-333',
    'empty-active-skewb'
  ]);

  // Respects puzzleFilter scoping
  const only333 = collectDeletableEmptySessions(sessions, {
    puzzleFilter: '333',
    activeSessionId: 'empty-active-222'
  }).map(s => s.id);
  assert.deepStrictEqual(only333, ['empty-old-333', 'empty-mid-333']);

  // Preserves active session when all sessions in the filtered puzzle are empty
  const onlySkewb = collectDeletableEmptySessions(sessions, {
    puzzleFilter: 'skewb',
    activeSessionId: 'empty-active-skewb'
  }).map(s => s.id);
  assert.deepStrictEqual(onlySkewb, ['empty-newer-skewb']);
});

test('Settings Sessions panel includes Delete All Empty, Merge, Target filter, and Split Mixed controls', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="settingsSessionsDeleteEmptyBtn"'));
  assert.ok(html.includes('id="settingsSessionsMergeBtn"'));
  assert.ok(html.includes('id="settingsSessionsMergePanel"'));
  assert.ok(html.includes('id="settingsSessionsTargetFilter"'));
  assert.ok(html.includes('id="settingsSessionsRestructureBtn"'));
  assert.ok(html.includes('id="settingsSessionsRestructurePanel"'));
});

test('mergeMultipleSessions merges multiple same-puzzle sessions chronologically with deduplication', () => {
  const s1 = { id: 'a', puzzle: '222', name: 'Main', lastUsedAt: 100, solves: [{ id: 's1', at: 100, ms: 2500 }, { id: 's3', at: 300, ms: 2100 }] };
  const s2 = { id: 'b', puzzle: '222', name: 'Alt 1', lastUsedAt: 400, solves: [{ id: 's2', at: 200, ms: 2400 }, { id: 's3', at: 300, ms: 2100 }] };
  const s3 = { id: 'c', puzzle: '222', name: 'Alt 2', lastUsedAt: 500, solves: [{ id: 's4', at: 500, ms: 1900 }] };
  const other = { id: 'd', puzzle: '333', name: '3x3 Main', lastUsedAt: 200, solves: [{ id: 's9', at: 200, ms: 12000 }] };

  // Reject cross-puzzle merge
  const crossRes = mergeMultipleSessions([s1, s2, other], { sourceIds: ['b', 'd'], targetId: 'a' });
  assert.strictEqual(crossRes.ok, false);

  // Reject cross-target merge within the same puzzle (e.g. full + cross / f2l / face)
  const diffTarget = { id: 'e', puzzle: '222', target: 'face', name: '2x2 1st Face', lastUsedAt: 600, solves: [{ id: 's5', at: 600, ms: 900, target: 'face' }] };
  const crossTargetRes = mergeMultipleSessions([s1, s2, diffTarget], { sourceIds: ['b', 'e'], targetId: 'a' });
  assert.strictEqual(crossTargetRes.ok, false);
  assert.match(crossTargetRes.reason, /same solve target/i);

  // Reject empty selection
  const emptyRes = mergeMultipleSessions([s1, s2], { sourceIds: [], targetId: 'a' });
  assert.strictEqual(emptyRes.ok, false);

  // Keep source sessions when deleteSources: false
  const keepRes = mergeMultipleSessions([s1, s2, s3, other], {
    sourceIds: ['b', 'c'],
    targetId: 'a',
    deleteSources: false,
    now: 9999
  });
  assert.strictEqual(keepRes.ok, true);
  assert.deepStrictEqual(keepRes.removedIds, []);
  assert.strictEqual(keepRes.sessions.length, 4);
  assert.strictEqual(keepRes.addedSolves, 2);
  assert.strictEqual(keepRes.totalSolves, 4);

  // Merge 3 sessions into target 'a' and delete sources
  const res = mergeMultipleSessions([s1, s2, s3, other], {
    sourceIds: ['b', 'c', 'a'], // duplicate targetId ignored cleanly
    targetId: 'a',
    deleteSources: true,
    now: 12345
  });
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.removedIds, ['b', 'c']);
  assert.strictEqual(res.addedSolves, 2);
  assert.strictEqual(res.totalSolves, 4);
  assert.strictEqual(res.sessions.length, 2);
  assert.deepStrictEqual(res.target.solves.map(s => s.id), ['s1', 's2', 's3', 's4']);
  assert.strictEqual(res.target.puzzle, '222');
  assert.strictEqual(res.target.target, 'full');
  assert.strictEqual(res.target.lastUsedAt, 500);
  assert.strictEqual(res.target.updatedAt, 12345);
});

test('getSessionsForPuzzle does not leak untyped 222 sessions into 333', () => {
  const untypedLegacy = { id: 'legacy-222', name: 'Session 1', solves: [] };
  const s333 = { id: 's-333', puzzle: '333', name: '3x3 Main', solves: [] };
  assert.deepStrictEqual(getSessionsForPuzzle([untypedLegacy, s333], '333').map(s => s.id), ['s-333']);
  assert.deepStrictEqual(getSessionsForPuzzle([untypedLegacy, s333], '222').map(s => s.id), ['legacy-222']);
});

test('splitSessionByTarget separates mixed puzzles and mixed targets, and Settings UI exposes Split button', () => {
  const mixed = {
    id: 'mixed-all',
    puzzle: '333',
    target: 'full',
    name: '3x3 Main',
    solves: [
      { uid: '3-full', puzzle: '333', target: 'full', ms: 12000, at: 100 },
      { uid: '3-f2l', puzzle: '333', target: 'f2l', ms: 4500, at: 200 },
      { uid: '2-face', puzzle: '222', target: 'face', ms: 900, at: 300 }
    ]
  };
  const sessions = [mixed];
  const res = splitSessionByTarget(sessions, 'mixed-all', {
    getPuzzleShortName: (p) => (p === '333' ? '3x3' : '2x2'),
    getTargetLabel: (t) => t
  });
  assert.strictEqual(res.canSplit, true);
  assert.deepStrictEqual(mixed.solves.map(s => s.uid), ['3-full']);
  assert.strictEqual(res.createdSessions.length, 2);
  const f2lSess = res.createdSessions.find(s => s.target === 'f2l');
  const faceSess = res.createdSessions.find(s => s.target === 'face');
  assert.strictEqual(f2lSess.puzzle, '333');
  assert.strictEqual(faceSess.puzzle, '222');

  const html = renderSessionsManagerListHtml({
    sessions: [
      {
        id: 'm1',
        puzzle: '333',
        target: 'full',
        name: 'Corrupted 3x3',
        solves: [
          { uid: 'a1', puzzle: '333', target: 'full', ms: 11000, at: 10 },
          { uid: 'a2', puzzle: '222', target: 'face', ms: 800, at: 20 }
        ]
      },
      {
        id: 'c1',
        puzzle: '333',
        target: 'full',
        name: 'Clean 3x3',
        solves: [{ uid: 'b1', puzzle: '333', target: 'full', ms: 10500, at: 30 }]
      }
    ],
    activeSessionId: 'c1',
    puzzleFilter: '333'
  });
  assert.ok(html.includes('data-session-split-id="m1"'));
  assert.ok(!html.includes('data-session-split-id="c1"'));
  assert.ok(html.includes('Mixed'));
});

test('inferSolvePuzzleAndTarget handles explicit targets, legacy case IDs, and fallback defaults', () => {
  assert.deepStrictEqual(
    inferSolvePuzzleAndTarget({ puzzle: '222', target: 'face', id: 'H1' }, '222', 'full'),
    { puzzle: '222', target: 'face', inferredFromLegacy: false }
  );
  assert.deepStrictEqual(
    inferSolvePuzzleAndTarget({ id: 'EG1-H1' }, '222', 'full'),
    { puzzle: '222', target: 'eg1', inferredFromLegacy: true }
  );
  assert.deepStrictEqual(
    inferSolvePuzzleAndTarget({ id: 'oll-27' }, '333', 'full'),
    { puzzle: '333', target: 'oll', inferredFromLegacy: true }
  );
  assert.deepStrictEqual(
    inferSolvePuzzleAndTarget({ id: 'Jb' }, '333', 'full'),
    { puzzle: '333', target: 'pll', inferredFromLegacy: true }
  );
  assert.deepStrictEqual(
    inferSolvePuzzleAndTarget({ id: 'H1' }, '222', 'full'),
    { puzzle: '222', target: 'cll', inferredFromLegacy: true }
  );
  assert.deepStrictEqual(
    inferSolvePuzzleAndTarget({ ms: 1200 }, '222', 'layer'),
    { puzzle: '222', target: 'layer', inferredFromLegacy: true }
  );
});

test('renderSessionsManagerListHtml filters by targetFilter and detects single-target mismatches', () => {
  const sessions = [
    {
      id: 's-face',
      puzzle: '222',
      target: 'face',
      name: '2x2 Face Session',
      solves: [{ uid: 'f1', puzzle: '222', target: 'face', ms: 900, at: 100 }]
    },
    {
      id: 's-full',
      puzzle: '222',
      target: 'full',
      name: '2x2 Full Session',
      solves: [{ uid: 'u1', puzzle: '222', target: 'full', ms: 2100, at: 200 }]
    },
    {
      id: 's-mismatch',
      puzzle: '222',
      target: 'full',
      name: 'Mismatched Layer',
      solves: [{ uid: 'l1', puzzle: '222', target: 'layer', ms: 1200, at: 300 }]
    }
  ];

  const faceHtml = renderSessionsManagerListHtml({
    sessions,
    activeSessionId: 's-face',
    puzzleFilter: '222',
    targetFilter: 'face'
  });
  assert.ok(faceHtml.includes('2x2 Face Session'));
  assert.ok(!faceHtml.includes('2x2 Full Session'));
  assert.ok(!faceHtml.includes('Mismatched Layer'));

  const fullHtml = renderSessionsManagerListHtml({
    sessions,
    activeSessionId: 's-face',
    puzzleFilter: '222',
    targetFilter: 'full'
  });
  assert.ok(fullHtml.includes('2x2 Full Session'));
  assert.ok(fullHtml.includes('Mismatched Layer'));
  assert.ok(fullHtml.includes('Target Mismatch'));
  assert.ok(fullHtml.includes('Fix Target'));
});

test('collectDeletableEmptySessions scopes by targetFilter while keeping one session per puzzle', () => {
  const sessions = [
    { id: '222-full-empty', puzzle: '222', target: 'full', lastUsedAt: 10, solves: [] },
    { id: '222-face-empty-1', puzzle: '222', target: 'face', lastUsedAt: 20, solves: [] },
    { id: '222-face-empty-2', puzzle: '222', target: 'face', lastUsedAt: 30, solves: [] },
    { id: '333-only-empty', puzzle: '333', target: 'full', lastUsedAt: 40, solves: [] }
  ];

  const faceDeletable = collectDeletableEmptySessions(sessions, {
    puzzleFilter: '222',
    targetFilter: 'face',
    activeSessionId: '222-full-empty'
  }).map(s => s.id);
  // Since 222-full-empty remains, BOTH empty face sessions can be deleted safely
  assert.deepStrictEqual(faceDeletable, ['222-face-empty-1', '222-face-empty-2']);

  const all333Deletable = collectDeletableEmptySessions(sessions, {
    puzzleFilter: '333',
    targetFilter: 'full',
    activeSessionId: '222-full-empty'
  });
  assert.deepStrictEqual(all333Deletable, []);
});

test('planRestructureSessionsByTarget & restructureSessionsByTarget clean mixed, legacy-untagged, and mismatched sessions', () => {
  const sessions = [
    {
      id: 'layer-mixed',
      puzzle: '222',
      target: 'layer',
      name: '1st Layer Practice',
      solves: [
        { uid: 'l-1', ms: 1400, at: 100 }, // inherits session target 'layer' and gets stamped!
        { uid: 'f-1', puzzle: '222', target: 'face', ms: 850, at: 200 },
        { uid: 'c-1', ms: 2200, at: 250, id: 'H1' } // legacy untagged CLL solve!
      ]
    },
    {
      id: 'mismatch-only',
      puzzle: '222',
      target: 'full',
      name: 'Wrong Header Session',
      solves: [
        { uid: 'f-2', puzzle: '222', target: 'face', ms: 920, at: 300 }
      ]
    }
  ];

  const preview = planRestructureSessionsByTarget(sessions, {
    puzzleFilter: '222',
    targetFilter: 'all',
    destinationMode: 'merge',
    getPuzzleShortName: () => '2x2',
    getTargetLabel: (t) => t
  });
  assert.strictEqual(preview.totalMixedSessions, 2);
  assert.strictEqual(preview.totalMovedSolves, 2);
  assert.strictEqual(preview.totalRetargetedSessions, 1);

  const res = restructureSessionsByTarget(sessions, {
    puzzleFilter: '222',
    targetFilter: 'all',
    destinationMode: 'merge',
    getPuzzleShortName: () => '2x2',
    getTargetLabel: (t) => t,
    now: 50000
  });
  assert.strictEqual(res.changed, true);
  assert.strictEqual(res.restructuredCount, 2);
  assert.strictEqual(res.movedCount, 2);
  assert.strictEqual(res.retargetedCount, 1);

  // Check every session is now strictly target-pure with normalized puzzle/target on every solve
  for (const sess of res.sessions) {
    assert.strictEqual(
      planRestructureSessionsByTarget(res.sessions, { puzzleFilter: sess.puzzle, targetFilter: sess.target }).totalMixedSessions,
      0
    );
    for (const sv of sess.solves) {
      assert.strictEqual(sv.puzzle, sess.puzzle);
      assert.strictEqual(sv.target, sess.target);
    }
  }

  // Test destinationMode: 'create' creates new dedicated sessions even when matching target sessions exist
  const singleMixed = [
    {
      id: 'existing-face',
      puzzle: '222',
      target: 'face',
      name: 'Existing Face',
      solves: [{ uid: 'ef-1', puzzle: '222', target: 'face', ms: 900, at: 50 }]
    },
    {
      id: 'm2',
      puzzle: '222',
      target: 'full',
      name: 'Full With Face',
      solves: [
        { uid: 'fu-1', puzzle: '222', target: 'full', ms: 2000, at: 100 },
        { uid: 'ef-2', puzzle: '222', target: 'face', ms: 950, at: 150 }
      ]
    }
  ];
  const createRes = restructureSessionsByTarget(singleMixed, {
    puzzleFilter: '222',
    destinationMode: 'create',
    getPuzzleShortName: () => '2x2',
    getTargetLabel: (t) => t,
    now: 60000
  });
  assert.strictEqual(createRes.createdSessions.length, 1);
  assert.strictEqual(singleMixed[0].solves.length, 1); // Untouched because destinationMode === 'create'
  assert.strictEqual(createRes.createdSessions[0].solves.length, 1);
  assert.strictEqual(createRes.createdSessions[0].target, 'face');
});

test('UI style guide, button cascade, and Sessions controls distinguish view filters from data/visibility/destructive actions', () => {
  const guide = fs.readFileSync(new URL('../docs/UI_STYLE_GUIDE.md', import.meta.url), 'utf8');
  assert.match(guide, /View Filters/i);
  assert.match(guide, /Data Actions/i);
  assert.match(guide, /Bulk State \/ Visibility Utilities/i);
  assert.match(guide, /Destructive Actions/i);

  const buttonsCss = fs.readFileSync(new URL('../src/styles/components/buttons.css', import.meta.url), 'utf8');
  const xsIdx = buttonsCss.indexOf('.btn-xs {');
  const primaryIdx = buttonsCss.indexOf('.btn-primary {');
  const secondaryIdx = buttonsCss.indexOf('.btn-secondary {');
  const subtleIdx = buttonsCss.indexOf('.btn-subtle {');
  const dangerIdx = buttonsCss.indexOf('.btn-danger {');
  assert.ok(xsIdx > -1 && primaryIdx > -1 && secondaryIdx > -1 && subtleIdx > -1 && dangerIdx > -1);
  assert.ok(xsIdx < primaryIdx, '.btn-xs must precede .btn-primary so semantic colors win');
  assert.ok(xsIdx < secondaryIdx, '.btn-xs must precede .btn-secondary');
  assert.ok(xsIdx < subtleIdx, '.btn-xs must precede .btn-subtle');
  assert.ok(xsIdx < dangerIdx, '.btn-xs must precede .btn-danger');

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const start = html.indexOf('data-settings-panel="sessions"');
  const end = html.indexOf('data-settings-panel="events"');
  assert.ok(start > -1 && end > start);
  const sessionsHtml = html.slice(start, end);

  assert.ok(sessionsHtml.includes('class="ui-action-bar settings-sessions-action-bar"'));
  assert.ok(sessionsHtml.includes('id="settingsNewSessionBtn" class="btn btn-xs btn-primary"'));
  assert.ok(sessionsHtml.includes('id="settingsSessionsMergeBtn" class="btn btn-xs btn-secondary"'));
  assert.ok(sessionsHtml.includes('id="settingsSessionsRestructureBtn" class="btn btn-xs btn-secondary"'));
  assert.ok(sessionsHtml.includes('ui-action-group-danger'));
  assert.ok(sessionsHtml.includes('id="settingsSessionsDeleteEmptyBtn" class="btn btn-xs btn-danger"'));
  assert.ok(sessionsHtml.includes('class="ui-filter-bar settings-sessions-toolbar"'));
  assert.ok(sessionsHtml.includes('class="settings-sessions-visibility-bar"'));
  assert.ok(sessionsHtml.includes('>Dropdown:</span>'));
  assert.ok(sessionsHtml.includes('id="settingsSessionsShowAllBtn" class="btn btn-xs btn-subtle"'));
  assert.ok(sessionsHtml.includes('id="settingsSessionsHideEmptyBtn" class="btn btn-xs btn-subtle"'));
});

test('splitting a mixed session persists across sync against stale pre-split remote without resurrecting or duplicating solves', () => {
  const mixedSolves = [
    { uid: 'u-full-1', puzzle: '222', target: 'full', ms: 2400, rawMs: 2400, scramble: "R U R'", at: 1000 },
    { uid: 'u-face-1', puzzle: '222', target: 'face', ms: 900, rawMs: 900, scramble: "F U R", at: 2000 },
    // Legacy solves without uid or explicit target/puzzle
    { id: 'full', ms: 2600, scramble: "R' U F'", at: 3000 },
    { id: 'H1', track: 'cll', ms: 1400, scramble: "U R U'", at: 4000 }
  ];

  const staleRemoteSession = {
    id: 's-mixed',
    puzzle: '222',
    name: '2x2 Mixed',
    target: 'full',
    updatedAt: 4000,
    lastUsedAt: 4000,
    solves: structuredClone(mixedSolves)
  };

  // Run splitSessionByTarget locally on S1
  const localSessions = [structuredClone(staleRemoteSession)];
  const splitRes = splitSessionByTarget(localSessions, 's-mixed', {
    puzzleShortName: '2x2',
    getPuzzleShortName: () => '2x2',
    getTargetLabel: (t) => t,
    now: 10000
  });
  assert.strictEqual(splitRes.canSplit, true);
  assert.strictEqual(splitRes.createdSessions.length, 2);
  const allLocalSessions = [...localSessions, ...splitRes.createdSessions];

  const localPayload = {
    schemaVersion: 1,
    updatedAt: 10000,
    hasLocalSettings: true,
    settings: { currentPuzzle: '222', activeSessionId: 's-mixed', selectedByTrack: {} },
    sessions: allLocalSessions,
    stats: {},
    caseTags: {},
    customCllLabels: {},
    pblSettings: {},
    preferredAlgs: {},
    savedSmartCubes: [],
    deletedSmartCubes: [],
    tombstones: {},
    timestamps: {}
  };
  const remotePayload = {
    schemaVersion: 1,
    updatedAt: 4000,
    hasLocalSettings: true,
    settings: { currentPuzzle: '222', activeSessionId: 's-mixed', selectedByTrack: {} },
    sessions: [structuredClone(staleRemoteSession)],
    stats: {},
    caseTags: {},
    customCllLabels: {},
    pblSettings: {},
    preferredAlgs: {},
    savedSmartCubes: [],
    deletedSmartCubes: [],
    tombstones: {},
    timestamps: {}
  };

  const syncRes = mergeSyncPayloads(localPayload, remotePayload, null, 11000);
  assert.strictEqual(syncRes.remoteChanged, true, 'Cleaned split state must be marked for upload');

  const mergedS1 = syncRes.merged.sessions.find(s => s.id === 's-mixed');
  assert.ok(mergedS1);
  assert.strictEqual(mergedS1.solves.length, 2, 'Moved face/cll solves must NOT resurrect into s-mixed');
  assert.deepStrictEqual(
    mergedS1.solves.map(s => s.at),
    [1000, 3000],
    'Legacy untagged full solve must remain deduplicated in s-mixed'
  );
  assert.strictEqual(planSessionSplitByTarget(syncRes.merged.sessions, 's-mixed').canSplit, false);

  const mergedFace = syncRes.merged.sessions.find(s => s.target === 'face');
  const mergedCll = syncRes.merged.sessions.find(s => s.target === 'cll');
  assert.ok(mergedFace && mergedFace.solves.length === 1 && mergedFace.solves[0].uid === 'u-face-1');
  assert.ok(mergedCll && mergedCll.solves.length === 1 && mergedCll.solves[0].at === 4000);

  // Bulk restructureSessionsByTarget also stays pure after mergeSessionLists & mergeSyncPayloads
  const bulkRemote = [
    {
      id: 's-bulk',
      puzzle: '333',
      name: '3x3 Old',
      target: 'full',
      updatedAt: 5000,
      solves: [
        { uid: 'b-full', ms: 12000, scramble: 'R U', at: 1000 },
        { id: 'T', ms: 1800, scramble: 'F R', at: 2000 }
      ]
    }
  ];
  const bulkRes = restructureSessionsByTarget(structuredClone(bulkRemote), { now: 20000 });
  assert.strictEqual(bulkRes.changed, true);
  const idbMerged = mergeSessionLists(bulkRes.sessions, structuredClone(bulkRemote));
  assert.strictEqual(idbMerged.find(s => s.id === 's-bulk').solves.length, 1);
  assert.strictEqual(planSessionSplitByTarget(idbMerged, 's-bulk').canSplit, false);
});

test('two-device offline solve recorded in pre-split session routes cleanly into destination without duplicating split solves', () => {
  const sharedFull = { uid: 'u-full-1', puzzle: '222', target: 'full', ms: 2300, rawMs: 2300, scramble: 'R U', at: 1000 };
  const sharedFace = { uid: 'u-face-1', puzzle: '222', target: 'face', ms: 900, rawMs: 900, scramble: 'F U', at: 1500 };
  const offlineNewFace = { uid: 'u-face-offline', puzzle: '222', target: 'face', ms: 850, rawMs: 850, scramble: 'U2 R', at: 2500 };

  const deviceALocal = {
    schemaVersion: 1,
    updatedAt: 2000,
    hasLocalSettings: true,
    settings: { currentPuzzle: '222', activeSessionId: 's1', selectedByTrack: {} },
    sessions: [
      {
        id: 's1',
        puzzle: '222',
        target: 'full',
        name: 'Main',
        splitAt: 2000,
        updatedAt: 2000,
        solves: [sharedFull]
      },
      {
        id: 's2-face',
        puzzle: '222',
        target: 'face',
        name: '2x2 1st Face',
        splitAt: 2000,
        updatedAt: 2000,
        solves: [sharedFace]
      }
    ],
    stats: {},
    caseTags: {},
    customCllLabels: {},
    pblSettings: {},
    preferredAlgs: {},
    savedSmartCubes: [],
    deletedSmartCubes: [],
    tombstones: {},
    timestamps: {}
  };

  const deviceBOfflineRemote = {
    schemaVersion: 1,
    updatedAt: 2500,
    hasLocalSettings: true,
    settings: { currentPuzzle: '222', activeSessionId: 's1', selectedByTrack: {} },
    sessions: [
      {
        id: 's1',
        puzzle: '222',
        target: 'full',
        name: 'Main',
        updatedAt: 2500,
        solves: [sharedFull, sharedFace, offlineNewFace]
      }
    ],
    stats: {},
    caseTags: {},
    customCllLabels: {},
    pblSettings: {},
    preferredAlgs: {},
    savedSmartCubes: [],
    deletedSmartCubes: [],
    tombstones: {},
    timestamps: {}
  };

  const mergedRes = mergeSyncPayloads(deviceALocal, deviceBOfflineRemote, null, 3000);
  const s1 = mergedRes.merged.sessions.find(s => s.id === 's1');
  const s2 = mergedRes.merged.sessions.find(s => s.id === 's2-face');
  assert.strictEqual(s1.solves.length, 1);
  assert.strictEqual(s1.solves[0].uid, 'u-full-1');
  assert.deepStrictEqual(
    s2.solves.map(s => s.uid),
    ['u-face-1', 'u-face-offline'],
    'Old split solve must not duplicate and offline solve from other device must route into s2-face'
  );
  assert.strictEqual(planSessionSplitByTarget(mergedRes.merged.sessions, 's1').canSplit, false);
});

test('retarget-only fix (needsRetargetOnly) persists target across sync against older remote session', () => {
  const legacyFaceSession = {
    id: 's-retarget',
    puzzle: '222',
    name: 'Was Full',
    target: 'full',
    updatedAt: 5000,
    solves: [
      { uid: 'f-1', puzzle: '222', target: 'face', ms: 900, rawMs: 900, at: 1000 }
    ]
  };
  const localSessions = [structuredClone(legacyFaceSession)];
  const splitRes = splitSessionByTarget(localSessions, 's-retarget', { now: 4000 });
  assert.strictEqual(splitRes.canSplit, true);
  assert.strictEqual(splitRes.needsRetargetOnly, true);

  const localPayload = {
    schemaVersion: 1,
    updatedAt: 4000,
    hasLocalSettings: true,
    settings: { currentPuzzle: '222', activeSessionId: 's-retarget', selectedByTrack: {} },
    sessions: localSessions,
    stats: {},
    caseTags: {},
    customCllLabels: {},
    pblSettings: {},
    preferredAlgs: {},
    savedSmartCubes: [],
    deletedSmartCubes: [],
    tombstones: {},
    timestamps: {}
  };
  const staleRemoteWithHigherUpdatedAt = {
    schemaVersion: 1,
    updatedAt: 9000,
    hasLocalSettings: true,
    settings: { currentPuzzle: '222', activeSessionId: 's-retarget', selectedByTrack: {} },
    sessions: [{ ...structuredClone(legacyFaceSession), updatedAt: 9000 }],
    stats: {},
    caseTags: {},
    customCllLabels: {},
    pblSettings: {},
    preferredAlgs: {},
    savedSmartCubes: [],
    deletedSmartCubes: [],
    tombstones: {},
    timestamps: {}
  };

  const mergedRes = mergeSyncPayloads(localPayload, staleRemoteWithHigherUpdatedAt, null, 9500);
  const fixedSess = mergedRes.merged.sessions.find(s => s.id === 's-retarget');
  assert.strictEqual(fixedSess.target, 'face');
  assert.strictEqual(fixedSess.splitAt, 4000);
  assert.strictEqual(planSessionSplitByTarget(mergedRes.merged.sessions, 's-retarget').canSplit, false);
});

test('getSessionLastSolveAt and renderSessionsManagerListHtml show most recent solve datetime instead of session updatedAt', () => {
  const olderSolveTs = Date.UTC(2026, 0, 5, 10, 0, 0);
  const newestSolveTs = Date.UTC(2026, 2, 10, 12, 30, 0);
  const metadataEditTs = Date.UTC(2026, 11, 9, 23, 54, 41);

  const sessWithSolves = {
    id: 's-dated',
    puzzle: '222',
    name: 'Gan251UI',
    target: 'full',
    updatedAt: metadataEditTs,
    lastUsedAt: metadataEditTs,
    solves: [
      { uid: '1', ms: 2500, at: olderSolveTs },
      { uid: '2', ms: 1900, at: newestSolveTs }
    ]
  };
  const emptySess = {
    id: 's-empty',
    puzzle: '222',
    name: 'Empty Edited',
    target: 'full',
    updatedAt: metadataEditTs,
    lastUsedAt: metadataEditTs,
    solves: []
  };

  assert.strictEqual(getSessionLastSolveAt(sessWithSolves), newestSolveTs);
  assert.strictEqual(getSessionLastSolveAt(emptySess), 0);

  const html = renderSessionsManagerListHtml({
    sessions: [sessWithSolves, emptySess],
    activeSessionId: 's-dated',
    puzzleFilter: '222'
  });

  assert.ok(html.includes(formatSolveDate(newestSolveTs)), 'Row must show newest solve datetime');
  assert.ok(!html.includes(formatSolveDate(metadataEditTs)), 'Row must NOT show newer updatedAt/lastUsedAt timestamp');
  assert.ok(html.includes('No solves'), 'Empty session must show No solves');
});

test('session selection and creation sync mode/target via navController.syncModeForTarget and keep solve mode aligned', () => {
  const navSrc = fs.readFileSync(new URL('../src/ui/navController.js', import.meta.url), 'utf8');
  const modalSrc = fs.readFileSync(new URL('../src/features/modals/sessionModal.js', import.meta.url), 'utf8');
  const tabSrc = fs.readFileSync(new URL('../src/features/modals/settingsSessionsTab.js', import.meta.url), 'utf8');
  const hydrationSrc = fs.readFileSync(new URL('../src/state/appStoreHydration.js', import.meta.url), 'utf8');

  assert.ok(navSrc.includes('function syncModeForTarget('));
  assert.ok(navSrc.includes('syncModeForTarget,'));
  assert.match(modalSrc, /switchSession[\s\S]*syncModeForTarget/);
  assert.match(modalSrc, /handleSave[\s\S]*syncModeForTarget/);
  assert.match(tabSrc, /saveSettingsSessionEditor[\s\S]*syncModeForTarget/);
  assert.ok(hydrationSrc.includes('s.mode !== "solve" || (exactMatch.target || "full") === "full"'));
});

test('mixed With Timer vs No Timer solves split cleanly into dedicated timing sessions and stay isolated across sync', () => {
  const timedSolve1 = {
    uid: 'tm-1',
    puzzle: '222',
    target: 'full',
    ms: 3400,
    rawMs: 3400,
    timer: 'Spacebar',
    pickupMs: 380,
    cubeMs: 2600,
    putdownMs: 420,
    smartCube: 'MoYu 2x2',
    moves: [{ move: 'R', t: 100 }],
    at: 1000
  };
  const timedSolve2 = {
    uid: 'tm-2',
    puzzle: '222',
    target: 'full',
    ms: 3100,
    rawMs: 3100,
    timer: 'GAN Smart Timer',
    at: 1500
  };
  const noTimerSolve1 = {
    uid: 'nt-1',
    puzzle: '222',
    target: 'full',
    ms: 2100,
    rawMs: 2100,
    smartCube: 'MoYu 2x2',
    moves: [{ move: 'U', t: 0 }],
    at: 2000
  };

  assert.strictEqual(inferSolveTimingMode(timedSolve1), 'timer');
  assert.strictEqual(inferSolveTimingMode(timedSolve2), 'timer');
  assert.strictEqual(inferSolveTimingMode(noTimerSolve1), 'cube');

  const mixedTimingSession = {
    id: 's-mix-timing',
    puzzle: '222',
    target: 'full',
    name: '2x2 Main',
    updatedAt: 2500,
    solves: [structuredClone(timedSolve1), structuredClone(timedSolve2), structuredClone(noTimerSolve1)]
  };
  assert.strictEqual(getEffectiveSessionTimingMode(mixedTimingSession), 'mixed');

  const listHtml = renderSessionsManagerListHtml({
    sessions: [
      mixedTimingSession,
      { id: 's-pure-cube', puzzle: '222', target: 'full', timingMode: 'cube', name: '2x2 Cube Only', solves: [] }
    ],
    activeSessionId: 's-mix-timing',
    puzzleFilter: '222'
  });
  assert.ok(listHtml.includes('Mixed Timing'));
  assert.ok(listHtml.includes('data-session-split-id="s-mix-timing"'));

  const cubeFilteredHtml = renderSessionsManagerListHtml({
    sessions: [
      mixedTimingSession,
      { id: 's-pure-cube', puzzle: '222', target: 'full', timingMode: 'cube', name: '2x2 Cube Only', solves: [] }
    ],
    activeSessionId: 's-mix-timing',
    puzzleFilter: '222',
    timingFilter: 'cube'
  });
  assert.ok(cubeFilteredHtml.includes('2x2 Cube Only'));
  assert.ok(!cubeFilteredHtml.includes('Mixed Timing'));

  const localSessions = [structuredClone(mixedTimingSession)];
  const splitRes = splitSessionByTarget(localSessions, 's-mix-timing', {
    puzzleShortName: '2x2',
    getPuzzleShortName: () => '2x2',
    getTargetLabel: () => 'Full Solve',
    now: 5000
  });
  assert.strictEqual(splitRes.canSplit, true);
  assert.strictEqual(splitRes.hasTimingSplit, true);
  assert.strictEqual(localSessions[0].timingMode, 'timer');
  assert.strictEqual(localSessions[0].solves.length, 2);
  assert.strictEqual(splitRes.createdSessions.length, 1);
  assert.strictEqual(splitRes.createdSessions[0].timingMode, 'cube');
  assert.strictEqual(splitRes.createdSessions[0].name, '2x2 Main (No Timer)');
  assert.strictEqual(splitRes.createdSessions[0].solves.length, 1);

  // Sync against pre-split remote must keep timed and no-timer solves separated
  const allLocal = [...localSessions, ...splitRes.createdSessions];
  const syncRes = mergeSyncPayloads(
    { schemaVersion: 1, updatedAt: 5000, hasLocalSettings: true, settings: {}, sessions: allLocal, tombstones: {}, timestamps: {} },
    { schemaVersion: 1, updatedAt: 2500, hasLocalSettings: true, settings: {}, sessions: [structuredClone(mixedTimingSession)], tombstones: {}, timestamps: {} },
    null,
    6000
  );
  const syncedTimer = syncRes.merged.sessions.find(s => s.id === 's-mix-timing');
  const syncedCube = syncRes.merged.sessions.find(s => s.timingMode === 'cube');
  assert.strictEqual(syncedTimer.timingMode, 'timer');
  assert.strictEqual(syncedTimer.solves.length, 2);
  assert.strictEqual(syncedCube.solves.length, 1);
  assert.strictEqual(syncedCube.solves[0].uid, 'nt-1');

  // Delta log propagates timingMode cleanly
  const delta = computeSessionDelta(mixedTimingSession, allLocal[0], 7000);
  assert.strictEqual(delta.metaPatch.timingMode, 'timer');
  const rehydrated = applySessionDeltas(mixedTimingSession, [delta]);
  assert.strictEqual(rehydrated.timingMode, 'timer');
});
