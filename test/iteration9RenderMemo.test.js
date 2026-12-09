import test from "node:test";
import assert from "node:assert/strict";

import { AppStore } from "../src/state/appStore.js";
import { createSessionLogView } from "../src/features/stats/sessionLogView.js";
import { createSettingsModalController } from "../src/features/modals/settingsModal.js";

function createDelegatedMockContainer() {
  const listeners = new Map();
  let html = "";
  const container = {
    get innerHTML() { return html; },
    set innerHTML(v) { html = String(v); },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    querySelector(sel) {
      if (sel.startsWith("#")) {
        const id = sel.slice(1);
        if (html.includes(`id="${id}"`)) {
          return {
            id,
            value: "",
            dataset: {},
            classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
            closest: () => null
          };
        }
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
    async dispatchMock(evName, target) {
      const ev = {
        target,
        stopPropagation() {},
        preventDefault() {}
      };
      for (const fn of (listeners.get(evName) || [])) {
        await fn(ev);
      }
    },
    _listenerCount(evName) {
      return (listeners.get(evName) || []).length;
    }
  };
  return container;
}

test("sessionLogView memoizes session analytics and charts across pagination & delegates events cleanly", async () => {
  const prevDoc = globalThis.document;
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = undefined;
  globalThis.document = undefined;

  try {
    const store = new AppStore();
    store.state.currentPuzzle = "222";
    store.state.mode = "solve";
    store.state.advancedMode = true;
    store.state.chartsStatsOpen = true;
    store.state.sessionLogPageSize = 5;

    let targetReads = 0;
    const solves = [];
    for (let i = 0; i < 15; i++) {
      const base = {
        uid: `sv-${i}`,
        puzzle: "222",
        target: "full",
        ms: 3000 + i * 100,
        rawMs: 3000 + i * 100,
        at: 1000 + i * 10,
        scramble: "R U R'"
      };
      if (i === 1) {
        // Track how often an off-page interior solve (#2 after descending sort) is analyzed
        solves.push(new Proxy(base, {
          get(t, p) {
            if (p === "target") targetReads += 1;
            return t[p];
          }
        }));
      } else {
        solves.push(base);
      }
    }
    store.state.sessions = [{
      id: "default",
      name: "2x2 Test",
      puzzle: "222",
      target: "full",
      solves
    }];
    store.state.activeSessionId = "default";

    const view = createSessionLogView({ appStore: store });
    const container = createDelegatedMockContainer();

    // First render scans all 15 solves (off-page sv-1 included)
    view.render(container);
    assert.ok(targetReads > 0);
    assert.equal(container._listenerCount("click"), 1);
    assert.equal(container._listenerCount("change"), 1);
    assert.ok(container.innerHTML.includes("(1/3)"));

    // Navigate to Page 2 via delegated click -> chart & full-session analytics cache HIT!
    // sv-1 is on Page 3, so it shouldn't be rescanned at all during Page 1 -> Page 2 transition!
    const readsAfterInitial = targetReads;
    await container.dispatchMock("click", {
      closest: (sel) => (sel === "#logPageNextBtn" ? { id: "logPageNextBtn" } : null)
    });
    assert.equal(store.state.sessionLogPage, 2);
    assert.ok(container.innerHTML.includes("(2/3)"));
    assert.equal(targetReads, readsAfterInitial, "off-page solve must not be rescanned when memoized analytics hits");
    assert.equal(container._listenerCount("click"), 1, "delegated click listener must not multiply");

    // Switching solve data invalidates cache and updates page count / stats
    solves.push({
      uid: "sv-new",
      puzzle: "222",
      target: "full",
      ms: 2100,
      rawMs: 2100,
      at: 2000,
      scramble: "U R2"
    });
    view.render(container);
    assert.ok(targetReads > readsAfterInitial, "adding a solve must invalidate analytics memoization");
  } finally {
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLs;
  }
});

test("settingsModal defers hidden DOM writes while closed and flushes on open()", () => {
  const prevDoc = globalThis.document;
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = undefined;

  const classOps = [];
  const makeEl = (id, { hidden = false } = {}) => ({
    id,
    hidden,
    checked: false,
    disabled: false,
    value: "",
    textContent: "",
    dataset: {},
    innerHTML: "",
    classList: {
      toggle(cls, flag) {
        classOps.push({ id, cls, flag });
      },
      add() {},
      remove() {},
      contains: () => false
    },
    setAttribute() {},
    addEventListener() {},
    querySelectorAll: () => [],
    querySelector: () => null
  });

  const modal = makeEl("settingsModal", { hidden: true });
  const noneBtn = makeEl("settingsStatsModeNoneBtn");
  const basicBtn = makeEl("settingsStatsModeBasicBtn");
  const advBtn = makeEl("settingsStatsModeAdvancedBtn");
  const eventsGrid = makeEl("settingsEventsGrid");
  const byId = new Map([
    ["settingsModal", modal],
    ["settingsStatsModeNoneBtn", noneBtn],
    ["settingsStatsModeBasicBtn", basicBtn],
    ["settingsStatsModeAdvancedBtn", advBtn],
    ["settingsEventsGrid", eventsGrid]
  ]);

  globalThis.document = {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {}
  };

  try {
    const store = new AppStore();
    store.state.advancedMode = false;
    let openedModal = false;
    const modalManager = {
      open(m) {
        openedModal = true;
        m.hidden = false;
      },
      close(m) {
        m.hidden = true;
      }
    };

    const ctrl = createSettingsModalController({ appStore: store, modalManager });
    // Store notifications while closed must NOT touch hidden DOM nodes
    classOps.length = 0;
    eventsGrid.innerHTML = "";
    ctrl.renderToggles();
    store.notify("advancedMode", true);
    store.notify("visibleEvents", ["222", "333"]);
    assert.equal(classOps.length, 0, "hidden settingsModal must skip toggle DOM mutations");
    assert.equal(eventsGrid.innerHTML, "", "hidden settingsModal must skip events grid innerHTML");

    // Opening flushes dirty sections and opens the modal
    ctrl.open();
    assert.equal(openedModal, true);
    assert.ok(classOps.some(op => op.id === "settingsStatsModeBasicBtn" && op.cls === "active"));
    assert.ok(eventsGrid.innerHTML.includes("settings-events-grid"));
  } finally {
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLs;
  }
});
