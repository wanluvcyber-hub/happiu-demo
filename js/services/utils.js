/* === HappiU Shared Utilities (HTML Escaping & Accessible Modal Focus Management) === */
(function (root) {
  const HTML_ESCAPE_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, function (ch) {
      return HTML_ESCAPE_MAP[ch];
    });
  }

  const dialogTriggers = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  const boundDialogs = typeof WeakSet !== "undefined" ? new WeakSet() : null;

  function openModal(dialogEl, triggerEl) {
    if (!dialogEl) return;
    const trigger =
      triggerEl instanceof HTMLElement
        ? triggerEl
        : (typeof document !== "undefined" && document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null);

    if (dialogTriggers) {
      dialogTriggers.set(dialogEl, trigger);
    }
    if (boundDialogs && !boundDialogs.has(dialogEl)) {
      boundDialogs.add(dialogEl);
      dialogEl.addEventListener("close", function () {
        const last = dialogTriggers ? dialogTriggers.get(dialogEl) : null;
        if (dialogTriggers) dialogTriggers.delete(dialogEl);
        if (last && last.isConnected && typeof last.focus === "function") {
          last.focus();
        }
      });
    }
    if (!dialogEl.open && typeof dialogEl.showModal === "function") {
      dialogEl.showModal();
    }
  }

  const HappiUUtils = {
    escapeHtml: escapeHtml,
    openModal: openModal
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HappiUUtils;
  }
  if (root) {
    root.HappiUUtils = HappiUUtils;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
