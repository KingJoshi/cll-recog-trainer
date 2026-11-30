import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import {
  collectDeletableEmptySessions,
  getSessionLastUsedAt,
  getDropdownSessionsForPuzzle,
  getSessionsForPuzzle,
  mergeMultipleSessions,
  mergeSessionLists,
  splitSessionByTarget
} from '../src/state/sessionStore.js';
import { mergeSyncPayloads } from '../src/services/syncMerge.js';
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
    ['s-switched', 's-recent-solve', 's-old'],
    'Must exclude non-active hidden sessions and order most recently used first'
  );

  // Active hidden session remains visible in the dropdown
  const withActiveHidden = getDropdownSessionsForPuzzle(
    [sOld, sRecentSolve, sHidden],
    '222',
    's-hidden'
  );
  assert.strictEqual(withActiveHidden[0].id, 's-hidden');
  assert.strictEqual(withActiveHidden.length, 3);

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
      { id: 'a', puzzle: '222', name: 'Older Session', target: 'cll', updatedAt: 1000, lastUsedAt: 1000, solves: [{ ms: 2100, at: 1000 }] },
      { id: 'b', puzzle: '222', name: 'Newest Hidden Session', target: 'full', hiddenFromDropdown: true, updatedAt: 5000, lastUsedAt: 5000, solves: [] },
      { id: 'c', puzzle: '333', name: '3x3 Only', target: 'pll', updatedAt: 9000, lastUsedAt: 9000, solves: [] }
    ],
    activeSessionId: 'a',
    puzzleFilter: '222'
  });

  assert.ok(!listHtml.includes('3x3 Only'), 'Filtered 2x2 list must omit 3x3 session');
  assert.ok(listHtml.indexOf('Newest Hidden Session') < listHtml.indexOf('Older Session'), 'MRU session must render first');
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

test('Settings Sessions panel includes Delete All Empty and Merge controls', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="settingsSessionsDeleteEmptyBtn"'));
  assert.ok(html.includes('id="settingsSessionsMergeBtn"'));
  assert.ok(html.includes('id="settingsSessionsMergePanel"'));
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
