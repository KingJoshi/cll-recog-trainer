// Custom Trigger / Algorithm Label Editor Modal

const CUSTOM_LABEL_MODAL_HTML = `
<div id="customLabelModal" class="solve-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="customLabelTitle" hidden>
  <div class="solve-modal-card">
    <div class="solve-modal-header">
      <h3 id="customLabelTitle" class="solve-modal-title">Customize Algorithm Label</h3>
      <button type="button" id="customLabelCloseBtn" class="solve-modal-close" aria-label="Close dialog">&times;</button>
    </div>
    <div class="solve-modal-body">
      <div class="solve-modal-field">
        <span class="solve-modal-label">Execution Notation (actual moves)</span>
        <p id="customLabelAlgNotation" class="solve-modal-scramble" style="font-family: monospace;"></p>
      </div>
      <div class="solve-modal-field">
        <label for="customLabelInput" class="solve-modal-label">Friendly Display Label (with triggers, notes, etc.)</label>
        <input type="text" id="customLabelInput" class="sim-input" placeholder="e.g. (Righty) (Sledge) or (R U R' U') F'" autocomplete="off" spellcheck="false">
        <p class="hint" style="margin-top: 4px;">Use parentheses or words to highlight triggers. The execution notation remains unchanged.</p>
      </div>
    </div>
    <div class="solve-modal-actions">
      <button type="button" id="customLabelSaveBtn" class="btn btn-primary btn-small">Save Label</button>
      <button type="button" id="customLabelResetBtn" class="btn btn-small">Reset to Default</button>
      <button type="button" id="customLabelCancelBtn" class="btn btn-small">Cancel</button>
    </div>
  </div>
</div>
`;

export function ensureCustomLabelModalDom(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || !doc.body || typeof doc.createElement !== "function") return null;
  const existing = doc.getElementById?.("customLabelModal");
  if (existing) return existing;
  const wrap = doc.createElement("div");
  wrap.innerHTML = CUSTOM_LABEL_MODAL_HTML.trim();
  const node = wrap.firstElementChild;
  if (node) doc.body.appendChild(node);
  return node || null;
}

export function createCustomLabelModal({ modalManager } = {}) {
  const modal = ensureCustomLabelModalDom() || (typeof document !== "undefined" ? document.getElementById("customLabelModal") : null);
  const titleEl = typeof document !== "undefined" ? document.getElementById("customLabelTitle") : null;
  const algNotationEl = typeof document !== "undefined" ? document.getElementById("customLabelAlgNotation") : null;
  const inputEl = typeof document !== "undefined" ? document.getElementById("customLabelInput") : null;
  const closeBtn = typeof document !== "undefined" ? document.getElementById("customLabelCloseBtn") : null;
  const cancelBtn = typeof document !== "undefined" ? document.getElementById("customLabelCancelBtn") : null;
  const saveBtn = typeof document !== "undefined" ? document.getElementById("customLabelSaveBtn") : null;
  const resetBtn = typeof document !== "undefined" ? document.getElementById("customLabelResetBtn") : null;

  let onSaveCb = null;
  let onResetCb = null;

  function open({ id, defaultLabel, rawAlg, currentLabel, onSave, onReset } = {}) {
    if (!modal) return;
    if (titleEl) titleEl.textContent = `Customize Label (${id || ""})`;
    if (algNotationEl) algNotationEl.textContent = rawAlg || "";
    if (inputEl) inputEl.value = currentLabel || defaultLabel || "";
    onSaveCb = typeof onSave === "function" ? onSave : null;
    onResetCb = typeof onReset === "function" ? onReset : null;
    modalManager.open(modal, {
      initialFocus: inputEl,
      onClose: () => {
        onSaveCb = null;
        onResetCb = null;
      }
    });
  }

  function close() {
    if (modal) modalManager.close(modal);
  }

  closeBtn?.addEventListener("click", close);
  cancelBtn?.addEventListener("click", close);
  saveBtn?.addEventListener("click", () => {
    const val = inputEl?.value.trim() || "";
    onSaveCb?.(val);
    close();
  });
  resetBtn?.addEventListener("click", () => {
    onResetCb?.();
    close();
  });
  inputEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = inputEl.value.trim();
      onSaveCb?.(val);
      close();
    }
  });

  return { open, close };
}
