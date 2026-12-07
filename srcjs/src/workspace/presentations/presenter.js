// The read-only browser slideshow with background pre-rendering and zero-flash transitions.
import { renderSlide } from "./export.js";
export async function present(workspace, deck, { startIndex = 0 } = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "ws-presenter";
  dialog.setAttribute("aria-label", `${deck.title} slideshow`);
  const stage = document.createElement("div");
  stage.className = "ws-presenter-stage";
  const image = document.createElement("img");
  image.alt = deck.slides[startIndex]?.node.title || deck.slides[0].node.title;
  const blackout = document.createElement("div");
  blackout.className = "ws-presenter-blackout";
  blackout.hidden = true;
  blackout.textContent = "Screen paused — press B or click to resume";
  stage.append(image, blackout);
  const controls = document.createElement("nav"),
    status = document.createElement("span");
  status.setAttribute("aria-live", "polite");
  const button = (label, fn) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = fn;
    controls.append(b);
    return b;
  };
  let index = Math.max(0, Math.min(deck.slides.length - 1, startIndex)),
    request = 0,
    url = null,
    idleTimer = null;
  const rendered = new Map();
  const prefetch = (i) => {
    if (i < 0 || i >= deck.slides.length || rendered.has(i)) return;
    rendered.set(i, renderSlide(workspace.S, deck.slides[i]));
  };
  const wakeControls = () => {
    dialog.classList.remove("ws-presenter-idle");
    clearTimeout(idleTimer);
    if (document.fullscreenElement === dialog)
      idleTimer = setTimeout(() => dialog.classList.add("ws-presenter-idle"), 2500);
  };
  async function show(i) {
    index = Math.max(0, Math.min(deck.slides.length - 1, i));
    const ticket = ++request;
    const slide = deck.slides[index],
      label = `${index + 1} / ${deck.slides.length} · ${slide.node.title}`;
    previous.disabled = index === 0;
    next.disabled = index === deck.slides.length - 1;
    if (!rendered.has(index)) {
      status.textContent = `Rendering ${label}`;
      rendered.set(index, renderSlide(workspace.S, slide));
    } else {
      status.textContent = label;
    }
    const blob = await rendered.get(index);
    if (ticket !== request || !dialog.open) return;
    const nextUrl = URL.createObjectURL(blob);
    const loader = new Image();
    loader.src = nextUrl;
    await loader.decode().catch(() => {});
    if (ticket !== request || !dialog.open) {
      URL.revokeObjectURL(nextUrl);
      return;
    }
    if (url) URL.revokeObjectURL(url);
    url = nextUrl;
    image.src = url;
    image.alt = slide.node.title;
    image.style.visibility = "visible";
    status.textContent = label;
    // Preload adjacent slides silently so advancing never flickers.
    prefetch(index + 1);
    prefetch(index - 1);
  }
  const previous = button("Previous slide", () => workspace.run(() => show(index - 1))),
    next = button("Next slide", () => workspace.run(() => show(index + 1)));
  controls.append(status);
  const toggleFullscreen = () =>
    workspace.run(async () => {
      if (document.fullscreenElement === dialog) await document.exitFullscreen?.();
      else await dialog.requestFullscreen?.();
      wakeControls();
    });
  button("Fullscreen", toggleFullscreen);
  button("Exit slideshow", () => dialog.close());
  dialog.append(stage, controls);
  workspace.root.append(dialog);
  let touchStartX = null;
  stage.onclick = () => {
    if (!blackout.hidden) {
      blackout.hidden = true;
      return;
    }
    if (index < deck.slides.length - 1) workspace.run(() => show(index + 1));
  };
  stage.ontouchstart = (e) => {
    touchStartX = e.changedTouches?.[0]?.clientX ?? null;
  };
  stage.ontouchend = (e) => {
    if (touchStartX === null) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? touchStartX) - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) < 40) return;
    workspace.run(() => show(dx < 0 ? index + 1 : index - 1));
  };
  dialog.onmousemove = wakeControls;
  dialog.onkeydown = (e) => {
    wakeControls();
    const key = e.key;
    // Space advances unless it is pressing one of the slideshow's buttons.
    const space = key === " " && e.target.tagName !== "BUTTON";
    if (["ArrowRight", "PageDown", "ArrowDown"].includes(key) || space) {
      e.preventDefault();
      blackout.hidden = true;
      workspace.run(() => show(index + 1));
    } else if (["ArrowLeft", "PageUp", "ArrowUp", "Backspace"].includes(key)) {
      e.preventDefault();
      blackout.hidden = true;
      workspace.run(() => show(index - 1));
    } else if (key === "Home") {
      e.preventDefault();
      blackout.hidden = true;
      workspace.run(() => show(0));
    } else if (key === "End") {
      e.preventDefault();
      blackout.hidden = true;
      workspace.run(() => show(deck.slides.length - 1));
    } else if (key.toLowerCase() === "f") {
      e.preventDefault();
      toggleFullscreen();
    } else if (key.toLowerCase() === "b") {
      e.preventDefault();
      blackout.hidden = !blackout.hidden;
    }
  };
  dialog.onclose = () => {
    request++;
    clearTimeout(idleTimer);
    if (url) URL.revokeObjectURL(url);
    if (document.fullscreenElement === dialog) document.exitFullscreen?.();
    dialog.remove();
  };
  dialog.showModal();
  await show(index);
  next.focus();
  return dialog;
}
