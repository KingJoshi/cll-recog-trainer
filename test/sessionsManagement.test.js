import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import {
  collectDeletableEmptySessions,
  getSessionLastUsedAt,
  getDropdownSessionsForPuzzle,
  mergeSessionLists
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

test('Settings Sessions panel includes Delete All Empty button', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="settingsSessionsDeleteEmptyBtn"'));
});
