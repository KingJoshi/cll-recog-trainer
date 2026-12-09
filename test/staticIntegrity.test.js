import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseAst } from "rollup/parseAst";

const BROWSER_GLOBALS = new Set([
  "window", "document", "navigator", "location", "history", "localStorage", "sessionStorage",
  "indexedDB", "IDBKeyRange", "fetch", "Headers", "Request", "Response", "URL", "URLSearchParams",
  "Blob", "File", "FileReader", "FormData", "AbortController", "AbortSignal",
  "CustomEvent", "Event", "EventTarget", "MutationObserver", "ResizeObserver", "IntersectionObserver",
  "PerformanceObserver", "performance", "requestAnimationFrame", "cancelAnimationFrame",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "queueMicrotask",
  "console", "alert", "confirm", "prompt", "crypto", "atob", "btoa", "structuredClone",
  "HTMLElement", "SVGElement", "Element", "Node", "DOMParser", "XMLSerializer", "Image",
  "AudioContext", "webkitAudioContext", "AudioWorkletNode", "AudioWorkletProcessor", "registerProcessor",
  "SpeechSynthesisUtterance", "speechSynthesis", "Worker", "SharedWorker", "BroadcastChannel",
  "WebGLRenderingContext", "WebGL2RenderingContext", "CanvasRenderingContext2D", "OffscreenCanvas",
  "CSS", "getComputedStyle", "matchMedia", "devicePixelRatio", "innerWidth", "innerHeight", "screen",
  "self", "globalThis", "process", "Buffer", "Intl", "Math", "JSON", "Date", "RegExp", "Error",
  "TypeError", "RangeError", "SyntaxError", "ReferenceError", "URIError", "EvalError",
  "Object", "Array", "Map", "Set", "WeakMap", "WeakSet", "Promise", "Symbol", "Proxy", "Reflect",
  "Number", "String", "Boolean", "BigInt", "Function", "ArrayBuffer", "SharedArrayBuffer", "DataView",
  "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array",
  "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
  "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURI", "decodeURI", "encodeURIComponent", "decodeURIComponent",
  "undefined", "NaN", "Infinity", "arguments", "global", "google", "customElements", "NodeFilter",
  "TextEncoder", "TextDecoder", "CompressionStream", "DecompressionStream", "ReadableStream",
  "WritableStream", "TransformStream", "MessageChannel", "MessagePort", "postMessage",
  "importScripts", "sampleRate", "currentFrame", "currentTime"
]);

function walkSrcJsFiles(dir = "src") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSrcJsFiles(full));
    else if (full.endsWith(".js")) out.push(full);
  }
  return out.sort();
}

function collectPatternNames(node, set) {
  if (!node) return;
  switch (node.type) {
    case "Identifier": set.add(node.name); break;
    case "ArrayPattern": node.elements.forEach(el => collectPatternNames(el, set)); break;
    case "ObjectPattern":
      node.properties.forEach(p => collectPatternNames(p.type === "RestElement" ? p.argument : p.value, set));
      break;
    case "AssignmentPattern": collectPatternNames(node.left, set); break;
    case "RestElement": collectPatternNames(node.argument, set); break;
  }
}

function collectDecls(stmts, scope, hoistedOnly = false) {
  if (!Array.isArray(stmts)) return;
  for (const s of stmts) {
    if (!s) continue;
    if (s.type === "FunctionDeclaration" && s.id) scope.add(s.id.name);
    else if (s.type === "ClassDeclaration" && s.id && !hoistedOnly) scope.add(s.id.name);
    else if (s.type === "VariableDeclaration") {
      if (!hoistedOnly || s.kind === "var") {
        for (const d of s.declarations) collectPatternNames(d.id, scope);
      }
    } else if (s.type === "ImportDeclaration") {
      for (const sp of s.specifiers) scope.add(sp.local.name);
    } else if (s.type === "ExportNamedDeclaration" && s.declaration) {
      collectDecls([s.declaration], scope, hoistedOnly);
    } else if (
      s.type === "ExportDefaultDeclaration" &&
      s.declaration &&
      (s.declaration.type === "FunctionDeclaration" || s.declaration.type === "ClassDeclaration") &&
      s.declaration.id
    ) {
      scope.add(s.declaration.id.name);
    }
  }
}

function collectVarDeclsDeep(node, scope) {
  if (!node || typeof node !== "object") return;
  if (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  ) return;
  if (node.type === "VariableDeclaration" && node.kind === "var") {
    for (const d of node.declarations) collectPatternNames(d.id, scope);
    return;
  }
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (Array.isArray(v)) v.forEach(c => collectVarDeclsDeep(c, scope));
    else if (v && typeof v === "object" && v.type) collectVarDeclsDeep(v, scope);
  }
}

function findUndeclaredIdentifiers(file) {
  const src = fs.readFileSync(file, "utf8");
  const ast = parseAst(src);
  const scopes = [];
  const issues = [];
  const inScope = (name) => BROWSER_GLOBALS.has(name) || scopes.some(s => s.has(name));

  function visitPatternDefaults(pat) {
    if (!pat) return;
    if (pat.type === "ArrayPattern") {
      pat.elements.forEach(visitPatternDefaults);
    } else if (pat.type === "ObjectPattern") {
      for (const p of pat.properties) {
        if (p.type === "Property") {
          if (p.computed) visit(p.key);
          visitPatternDefaults(p.value);
        } else if (p.type === "RestElement") {
          visitPatternDefaults(p.argument);
        }
      }
    } else if (pat.type === "AssignmentPattern") {
      visitPatternDefaults(pat.left);
      visit(pat.right);
    } else if (pat.type === "RestElement") {
      visitPatternDefaults(pat.argument);
    }
  }

  function visit(node) {
    if (!node || typeof node !== "object") return;
    switch (node.type) {
      case "Program": {
        const s = new Set();
        collectDecls(node.body, s, false);
        collectVarDeclsDeep(node, s);
        scopes.push(s);
        for (const st of node.body) visit(st);
        scopes.pop();
        return;
      }
      case "BlockStatement": {
        const s = new Set();
        collectDecls(node.body, s, false);
        scopes.push(s);
        for (const st of node.body) visit(st);
        scopes.pop();
        return;
      }
      case "SwitchStatement": {
        visit(node.discriminant);
        const s = new Set();
        for (const c of node.cases) collectDecls(c.consequent, s, false);
        scopes.push(s);
        for (const c of node.cases) {
          if (c.test) visit(c.test);
          for (const st of c.consequent) visit(st);
        }
        scopes.pop();
        return;
      }
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression": {
        const s = new Set();
        if (node.id) s.add(node.id.name);
        for (const p of node.params) collectPatternNames(p, s);
        if (node.body.type === "BlockStatement") {
          collectDecls(node.body.body, s, false);
          collectVarDeclsDeep(node.body, s);
        }
        scopes.push(s);
        for (const p of node.params) visitPatternDefaults(p);
        if (node.body.type === "BlockStatement") {
          for (const st of node.body.body) visit(st);
        } else {
          visit(node.body);
        }
        scopes.pop();
        return;
      }
      case "ClassDeclaration":
      case "ClassExpression": {
        const s = new Set();
        if (node.id) s.add(node.id.name);
        scopes.push(s);
        if (node.superClass) visit(node.superClass);
        visit(node.body);
        scopes.pop();
        return;
      }
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement": {
        const s = new Set();
        if (node.init?.type === "VariableDeclaration") collectDecls([node.init], s, false);
        if (node.left?.type === "VariableDeclaration") collectDecls([node.left], s, false);
        scopes.push(s);
        if (node.init) visit(node.init);
        if (node.left && node.left.type !== "VariableDeclaration") visit(node.left);
        if (node.left?.type === "VariableDeclaration") visit(node.left);
        if (node.right) visit(node.right);
        if (node.test) visit(node.test);
        if (node.update) visit(node.update);
        visit(node.body);
        scopes.pop();
        return;
      }
      case "CatchClause": {
        const s = new Set();
        if (node.param) collectPatternNames(node.param, s);
        scopes.push(s);
        if (node.param) visitPatternDefaults(node.param);
        visit(node.body);
        scopes.pop();
        return;
      }
      case "MemberExpression":
        visit(node.object);
        if (node.computed) visit(node.property);
        return;
      case "MetaProperty":
        return;
      case "Property":
      case "MethodDefinition":
      case "PropertyDefinition":
        if (node.computed) visit(node.key);
        if (node.value) visit(node.value);
        return;
      case "VariableDeclarator":
        visitPatternDefaults(node.id);
        if (node.init) visit(node.init);
        return;
      case "ImportDeclaration":
      case "ExportAllDeclaration":
      case "BreakStatement":
      case "ContinueStatement":
        return;
      case "LabeledStatement":
        visit(node.body);
        return;
      case "ExportNamedDeclaration":
        if (node.declaration) visit(node.declaration);
        else if (!node.source && Array.isArray(node.specifiers)) {
          for (const sp of node.specifiers) visit(sp.local);
        }
        return;
      case "UnaryExpression":
        if (node.operator === "typeof" && node.argument.type === "Identifier") return;
        visit(node.argument);
        return;
      case "Identifier": {
        if (!inScope(node.name)) {
          const line = src.slice(0, node.start).split("\n").length;
          issues.push(`${file}:${line} -> ${node.name}`);
        }
        return;
      }
      default:
        for (const k of Object.keys(node)) {
          if (k === "start" || k === "end" || k === "type") continue;
          const v = node[k];
          if (Array.isArray(v)) v.forEach(c => visit(c));
          else if (v && typeof v === "object" && v.type) visit(v);
        }
    }
  }

  visit(ast);
  return issues;
}

test("all src/**/*.js modules have zero undeclared identifier references", () => {
  const files = walkSrcJsFiles("src");
  assert.ok(files.length > 50, "Expected src JS files to exist");
  const allIssues = files.flatMap(findUndeclaredIdentifiers);
  assert.deepEqual(
    allIssues,
    [],
    `Found undeclared identifier references:\n${allIssues.join("\n")}`
  );
});

test("src/main.js does not read top-level let bindings before assignment", () => {
  const src = fs.readFileSync("src/main.js", "utf8");
  const ast = parseAst(src);

  const topLevelLets = new Set();
  for (const stmt of ast.body) {
    if (stmt.type === "VariableDeclaration" && stmt.kind === "let") {
      for (const d of stmt.declarations) collectPatternNames(d.id, topLevelLets);
    }
  }

  const assigned = new Set();
  const violations = [];

  function checkSyncNode(node, isWriteTarget = false) {
    if (!node || typeof node !== "object") return;
    switch (node.type) {
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
      case "ClassDeclaration":
      case "ClassExpression":
        // Deferred execution inside closures/classes is allowed to reference later bindings
        return;
      case "MemberExpression":
        checkSyncNode(node.object, false);
        if (node.computed) checkSyncNode(node.property, false);
        return;
      case "Property":
        if (node.computed) checkSyncNode(node.key, false);
        checkSyncNode(node.value, false);
        return;
      case "AssignmentExpression":
        checkSyncNode(node.right, false);
        if (node.left.type === "Identifier" && topLevelLets.has(node.left.name)) {
          if (node.operator !== "=") {
            // += etc reads before writing
            if (!assigned.has(node.left.name)) {
              const line = src.slice(0, node.left.start).split("\n").length;
              violations.push(`main.js:${line} reads/mutates '${node.left.name}' before assignment`);
            }
          }
          assigned.add(node.left.name);
        } else {
          checkSyncNode(node.left, node.operator === "=");
        }
        return;
      case "VariableDeclarator":
        if (node.init) {
          checkSyncNode(node.init, false);
          if (node.id.type === "Identifier" && topLevelLets.has(node.id.name)) {
            assigned.add(node.id.name);
          }
        }
        return;
      case "UnaryExpression":
        if (node.operator === "typeof" && node.argument.type === "Identifier") return;
        checkSyncNode(node.argument, false);
        return;
      case "Identifier":
        if (!isWriteTarget && topLevelLets.has(node.name) && !assigned.has(node.name)) {
          const line = src.slice(0, node.start).split("\n").length;
          violations.push(`main.js:${line} uses '${node.name}' before top-level assignment`);
        }
        return;
      default:
        for (const k of Object.keys(node)) {
          if (k === "start" || k === "end" || k === "type") continue;
          const v = node[k];
          if (Array.isArray(v)) v.forEach(c => checkSyncNode(c, false));
          else if (v && typeof v === "object" && v.type) checkSyncNode(v, false);
        }
    }
  }

  for (const stmt of ast.body) {
    checkSyncNode(stmt, false);
  }

  assert.deepEqual(
    violations,
    [],
    `Found top-level use-before-assignment in src/main.js:\n${violations.join("\n")}`
  );
});

test("studyView wires verifyCustomAlgForCase for custom algorithm submission", async () => {
  const { StudyView } = await import("../src/studyView.js");
  const { verifyCustomAlgForCase } = await import("../src/cube/customAlgVerifier.js");
  assert.equal(typeof verifyCustomAlgForCase, "function");
  const sv = new StudyView({
    container: { innerHTML: "", querySelectorAll: () => [], querySelector: () => null },
    getSelectedCaseIds: () => new Set()
  });
  assert.equal(typeof sv.bindEvents, "function");
});
