import test from 'node:test';
import assert from 'node:assert/strict';

import { ensure3x3FoundationOpaque } from '../src/cube/cubeColors.js';
import { createCubeStageController } from '../src/ui/cubeStageController.js';
import { createInlineCubeManager } from '../src/features/study/inlineCubePlayer.js';

function installGlobals(overrides) {
  const prev = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, k in globalThis ? globalThis[k] : undefined);
    if (v === undefined) delete globalThis[k];
    else globalThis[k] = v;
  }
  return () => {
    for (const [k, oldVal] of prev.entries()) {
      if (oldVal === undefined) delete globalThis[k];
      else globalThis[k] = oldVal;
    }
  };
}

function makeFakeElement(tag = 'div') {
  const node = {
    tagName: tag.toUpperCase(),
    style: {},
    className: '',
    dataset: {},
    childNodes: [],
    parentNode: null,
    isConnected: true,
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    get firstChild() {
      return node.childNodes[0] || null;
    },
    appendChild(child) {
      if (!child) return child;
      child.parentNode = node;
      node.childNodes.push(child);
      return child;
    },
    contains(child) {
      return node.childNodes.includes(child);
    },
    remove() {
      if (node.parentNode && Array.isArray(node.parentNode.childNodes)) {
        const idx = node.parentNode.childNodes.indexOf(node);
        if (idx >= 0) node.parentNode.childNodes.splice(idx, 1);
      }
      node.parentNode = null;
    },
    get innerHTML() {
      return '';
    },
    set innerHTML(_val) {
      for (const c of node.childNodes) c.parentNode = null;
      node.childNodes.length = 0;
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  return node;
}

test('ensure3x3FoundationOpaque is a no-op that never mounts throwaway 3D elements on body', async () => {
  let bodyAppends = 0;
  let customElementLookups = 0;
  const restore = installGlobals({
    window: {},
    customElements: {
      get: () => {
        customElementLookups += 1;
        return null;
      }
    },
    document: {
      body: {
        appendChild() {
          bodyAppends += 1;
        }
      }
    }
  });

  try {
    await ensure3x3FoundationOpaque();
    assert.strictEqual(bodyAppends, 0);
    assert.strictEqual(customElementLookups, 0);
  } finally {
    restore();
  }
});

test('cubeStageController lazy-loads ScrambleDisplay once, applies queued scramble, and reuses instance across puzzles', async () => {
  let constructed = 0;
  let loadCount = 0;

  class MockScrambleDisplay {
    constructor() {
      constructed += 1;
      this.idNum = constructed;
      this.event = '';
      this.visualization = '';
      this.scramble = '';
      this.parentNode = null;
      this.player = {
        hintFacelets: 'none',
        pauseCalled: 0,
        jumpToEndCalled: 0,
        pause() { this.pauseCalled += 1; },
        jumpToEnd() { this.jumpToEndCalled += 1; },
        experimentalModel: {
          catchUpMove: { set() {} },
          twistySceneModel: { orbitCoordinatesRequest: { set() {} } }
        },
        experimentalCurrentThreeJSPuzzleObject: async () => null
      };
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.childNodes)) {
        const idx = this.parentNode.childNodes.indexOf(this);
        if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      }
      this.parentNode = null;
    }
  }

  let resolveLoad;
  const loadDisplay = () => {
    loadCount += 1;
    return new Promise(resolve => { resolveLoad = resolve; });
  };

  const container = makeFakeElement('div');
  const restore = installGlobals({
    window: undefined,
    document: {
      createElement: (tag) => makeFakeElement(tag),
      querySelector: () => null,
      documentElement: { setAttribute() {}, removeAttribute() {} }
    }
  });

  try {
    const appStore = {
      state: {
        currentPuzzle: '222',
        showReflection: true,
        darkMode: false,
        customEvents: []
      },
      saveSettings() {},
      notify() {}
    };

    const ctrl = createCubeStageController({
      appStore,
      displayContainer: container,
      loadDisplay
    });

    // Deduplicated concurrent mount requests before lazy load settles
    ctrl.mountScrambleDisplay('222');
    ctrl.mountScrambleDisplay('222');
    assert.strictEqual(loadCount, 1);

    // Scramble applied while async load is pending must be applied once mounted
    ctrl.applyScrambleToDisplay("R U' F2");
    resolveLoad(MockScrambleDisplay);
    await new Promise(r => setTimeout(r, 0));

    const firstEl = ctrl.getDisplay();
    assert.ok(firstEl);
    assert.strictEqual(constructed, 1);
    assert.strictEqual(firstEl.event, '222');
    assert.strictEqual(firstEl.scramble, "R U' F2");
    assert.strictEqual(container.childNodes.includes(firstEl), true);

    // Switching across puzzles reuses exact same ScrambleDisplay instance and updates .event
    ctrl.mountScrambleDisplay('333oh');
    assert.strictEqual(constructed, 1);
    assert.strictEqual(ctrl.getDisplay(), firstEl);
    assert.strictEqual(firstEl.event, '333');

    ctrl.mountScrambleDisplay('444');
    assert.strictEqual(constructed, 1);
    assert.strictEqual(ctrl.getDisplay(), firstEl);
    assert.strictEqual(firstEl.event, '444');

    // Mounting another valid puzzle re-attaches without extra construction
    ctrl.mountScrambleDisplay('555');
    assert.strictEqual(constructed, 1);
    assert.strictEqual(firstEl.event, '555');
  } finally {
    restore();
  }
});

test('inlineCubePlayer enforces hard maxLive cap even when all mounted cards are intersecting', async () => {
  class FakeInlineDisplay {
    constructor() {
      this.event = '';
      this.visualization = '';
      this.scramble = '';
      this.parentNode = null;
      this.player = {
        hintFacelets: 'none',
        tempoScale: 1,
        pause() {},
        experimentalModel: {
          indexer: {
            addFreshListener(fn) { fn({ timestampToIndex: () => 0 }); },
            get: async () => ({ timestampToIndex: () => 0 })
          },
          detailedTimelineInfo: { addFreshListener() {} },
          coarseTimelineInfo: { addFreshListener() {} }
        }
      };
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.childNodes)) {
        const idx = this.parentNode.childNodes.indexOf(this);
        if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      }
      this.parentNode = null;
    }
  }

  let ioCallback = null;
  class MockIntersectionObserver {
    constructor(cb) {
      ioCallback = cb;
    }
    observe() {}
    disconnect() {}
  }

  const wraps = ['c1', 'c2', 'c3', 'c4'].map(id => {
    const cardEl = makeFakeElement('article');
    const wrapEl = makeFakeElement('div');
    wrapEl.dataset = { cubeId: id, cubePuzzle: '222', cubeSetup: '', cubeMoves: 'R U' };
    wrapEl.closest = () => cardEl;
    return wrapEl;
  });

  const container = {
    querySelectorAll(sel) {
      return sel.includes('.tut-3d-wrap') ? wraps : [];
    }
  };

  const restore = installGlobals({
    window: {},
    IntersectionObserver: MockIntersectionObserver
  });

  const mgr = createInlineCubeManager({
    maxLive: 2,
    loadDisplay: async () => FakeInlineDisplay
  });

  try {
    mgr.mountAll(container, {});
    await new Promise(r => setTimeout(r, 10));

    // Mark all 4 cards as intersecting simultaneously
    ioCallback(wraps.map(w => ({ target: w, isIntersecting: true })));
    await new Promise(r => setTimeout(r, 20));

    const mountedCount = wraps.filter(w =>
      w.childNodes.some(child => child instanceof FakeInlineDisplay)
    ).length;
    assert.strictEqual(mountedCount, 2);
  } finally {
    mgr.teardown();
    restore();
  }
});
