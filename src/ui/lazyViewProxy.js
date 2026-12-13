// Lazy Proxy wrapper for deferred feature views/wizards so inactive routes stay out of the initial JS bundle

export function createLazyViewProxy({
  load,
  onLoadError,
  passiveMethods = [],
  syncFallbacks = {},
  syncMethodFallbacks = {}
} = {}) {
  const passiveSet = new Set(passiveMethods);
  let instance = null;
  let loadPromise = null;
  const pendingOps = [];
  const pendingProps = new Map();

  function flushPendingOps(inst) {
    const ops = pendingOps.splice(0, pendingOps.length);
    for (const op of ops) {
      if (op.type === "set") {
        try {
          inst[op.prop] = op.value;
        } catch (err) {
          console.error(`Failed applying lazy property ${String(op.prop)}:`, err);
        }
      } else if (op.type === "call") {
        try {
          const fn = inst?.[op.prop];
          const res = typeof fn === "function" ? fn.apply(inst, op.args) : undefined;
          op.resolve?.(res);
        } catch (err) {
          op.reject?.(err);
        }
      }
    }
  }

  function ensureLoaded() {
    if (instance) return Promise.resolve(instance);
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      try {
        const inst = await load();
        if (!inst) {
          throw new Error("Lazy view loader returned empty instance");
        }
        instance = inst;
        flushPendingOps(inst);
        return inst;
      } catch (err) {
        const ops = pendingOps.splice(0, pendingOps.length);
        loadPromise = null;
        for (const op of ops) {
          if (op.type !== "call") continue;
          if (onLoadError) op.resolve?.(undefined);
          else op.reject?.(err);
        }
        onLoadError?.(err);
        throw err;
      }
    })();
    return loadPromise;
  }

  return new Proxy({}, {
    get(_target, prop) {
      if (prop === "__isLazyLoaded") return Boolean(instance);
      if (instance) {
        const val = instance[prop];
        return typeof val === "function" ? val.bind(instance) : val;
      }
      if (prop === "then" || typeof prop === "symbol") return undefined;
      if (pendingProps.has(prop)) return pendingProps.get(prop);
      if (Object.prototype.hasOwnProperty.call(syncFallbacks, prop)) {
        return syncFallbacks[prop];
      }
      if (Object.prototype.hasOwnProperty.call(syncMethodFallbacks, prop)) {
        return syncMethodFallbacks[prop];
      }
      return (...args) => {
        if (!loadPromise && passiveSet.has(prop)) {
          return undefined;
        }
        return new Promise((resolve, reject) => {
          pendingOps.push({ type: "call", prop, args, resolve, reject });
          ensureLoaded().catch(() => {});
        });
      };
    },
    set(_target, prop, value) {
      if (instance) {
        instance[prop] = value;
        return true;
      }
      pendingProps.set(prop, value);
      pendingOps.push({ type: "set", prop, value });
      return true;
    }
  });
}
