// Small DOM helpers shared by the workspace and project UIs.

/** Creates an element with optional text and class. */
export const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

/**
 * Template tag for static markup laid out over several lines. Line breaks
 * between tags are dropped, so no stray text nodes appear; other line breaks
 * (inside a tag or in running text) become single spaces.
 */
export const html = (strings) =>
  strings
    .join("")
    .replace(/>\s*\n\s*/g, ">")
    .replace(/\s*\n\s*</g, "<")
    .replace(/\s*\n\s*/g, " ")
    .trim();

/** Theme-aware modal text prompt replacing native window.prompt(). */
export function askText(
  root,
  { title = "Rename", label = "Name", value = "", placeholder = "", confirmLabel = "Save" } = {},
) {
  return new Promise((resolve) => {
    const dialog = el("dialog", undefined, "ws-prompt");
    const form = el("form");
    form.method = "dialog";
    const heading = el("h2", title);
    const fieldLabel = el("label", label);
    const input = el("input");
    input.type = "text";
    input.value = value;
    input.placeholder = placeholder;
    input.setAttribute("aria-label", label);
    fieldLabel.append(input);
    const buttons = el("div", undefined, "ws-dialog-buttons");
    const cancel = el("button", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => dialog.close("cancel");
    const ok = el("button", confirmLabel, "ws-primary");
    ok.type = "submit";
    ok.value = "ok";
    buttons.append(cancel, ok);
    form.append(heading, fieldLabel, buttons);
    dialog.append(form);
    root.append(dialog);
    dialog.addEventListener(
      "close",
      () => {
        const result = dialog.returnValue === "ok" ? input.value.trim() : null;
        dialog.remove();
        resolve(result || null);
      },
      { once: true },
    );
    dialog.showModal();
    input.focus();
    input.select();
  });
}

/** Theme-aware confirmation modal replacing window.confirm(). */
export function confirmDialog(root, { title = "Confirm", message = "", confirmLabel = "Continue" } = {}) {
  return new Promise((resolve) => {
    const dialog = el("dialog", undefined, "ws-prompt");
    const form = el("form");
    form.method = "dialog";
    const buttons = el("div", undefined, "ws-dialog-buttons");
    const cancel = el("button", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => dialog.close("cancel");
    const ok = el("button", confirmLabel, "ws-primary");
    ok.type = "submit";
    ok.value = "ok";
    buttons.append(cancel, ok);
    form.append(el("h2", title), el("p", message), buttons);
    dialog.append(form);
    root.append(dialog);
    dialog.addEventListener(
      "close",
      () => {
        const accepted = dialog.returnValue === "ok";
        dialog.remove();
        resolve(accepted);
      },
      { once: true },
    );
    dialog.showModal();
    ok.focus();
  });
}
