// Slides from a frozen project snapshot: rendered frames for the slideshow
// and PDF, and editable text over raster layers for PowerPoint.
import { slideFrame, ensureFrame } from "./layout.js";

export async function deckSnapshot(workspace, projectId, subtree = null) {
  if (
    [...workspace.sessions.values()].some(
      (s) => s.board.projectId === projectId && s.ctrl.api.getAppState().editingTextElement,
    )
  )
    throw new Error("Finish editing canvas text before presenting or exporting.");
  await workspace.flushAll();
  await workspace.projects.manager.idle();
  const p = await workspace.store.project(projectId);
  if (!p?.managed) throw new Error("Link the project to Markdown before presenting it.");
  if (p.draft !== null)
    throw new Error("Apply or discard the master Markdown draft before presenting or exporting.");
  const selected = new Set();
  for (const n of p.nodes)
    if (!subtree || n.id === subtree || selected.has(n.parentId)) selected.add(n.id);
  const slides = [];
  for (const n of p.nodes)
    if (selected.has(n.id) && n.include) {
      const data = await workspace.store.board(n.boardId);
      if (!data || data.board.deletedAt) continue;
      const scene = ensureFrame(structuredClone(data.scene), n.id, n.title),
        frame = slideFrame(scene, n.id);
      const missing = scene.elements.filter(
        (e) => !e.isDeleted && e.customData?.scratchy?.markdown?.kind === "missing-image",
      );
      if (missing.length)
        throw new Error(`Resolve the missing image on “${n.title}” before exporting.`);
      const outside = scene.elements.filter(
        (e) =>
          !e.isDeleted &&
          e.id !== frame.id &&
          (e.x < frame.x ||
            e.y < frame.y ||
            e.x + e.width > frame.x + frame.width ||
            e.y + e.height > frame.y + frame.height),
      );
      slides.push({ node: n, scene, frame, outside });
    }
  if (!slides.length) throw new Error("This selection has no included slides.");
  return {
    title: p.title,
    projectId,
    revision: p.revision,
    slides,
    overflow: slides
      .filter((s) => s.outside.length)
      .map((s) => ({ title: s.node.title, elements: s.outside.map((e) => e.id) })),
  };
}
export async function renderSlide(
  S,
  slide,
  { scale = 2, elements = slide.scene.elements, background = true } = {},
) {
  // exportingFrame fixes the bounds even when the slide contains little content.
  return S.exportScene(
    {
      ...slide.scene,
      elements: elements.some((e) => e.id === slide.frame.id)
        ? elements
        : [slide.frame, ...elements],
    },
    { type: "png", as: "blob", frameId: slide.frame.id, padding: 0, scale, background },
  );
}
const dataURL = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Normalizes Excalidraw CSS colors to 6-digit hex (no #) for PptxGenJS. */
export function toHex6(color, fallback = "ffffff") {
  if (typeof color !== "string") return fallback;
  const c = color.trim().toLowerCase();
  if (!c || c === "transparent" || c === "none") return fallback;
  const hex = c.startsWith("#") ? c.slice(1) : c;
  if (/^[0-9a-f]{6}$/.test(hex)) return hex;
  if (/^[0-9a-f]{3}$/.test(hex)) return hex.replace(/(.)/g, "$1$1");
  if (/^[0-9a-f]{8}$/.test(hex)) return hex.slice(0, 6);
  return fallback;
}

const bbox = (e) => ({
  x1: Math.min(e.x, e.x + (e.width || 0)),
  y1: Math.min(e.y, e.y + (e.height || 0)),
  x2: Math.max(e.x, e.x + (e.width || 0)),
  y2: Math.max(e.y, e.y + (e.height || 0)),
});
const overlaps = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

/**
 * Splits a slide's live elements into minimal z-ordered layers:
 *   { kind: "raster", elements } | { kind: "text", element }.
 * Non-overlapping shapes are coalesced into a single raster layer so a slide
 * with many labeled shapes does not emit N redundant full-slide PNGs.
 */
export function planSlideLayers(elements, frame) {
  const live = elements.filter((e) => !e.isDeleted && e.id !== frame.id);
  const layers = [];
  let activeRaster = null;
  let textsSinceRaster = [];
  for (const e of live) {
    if (e.type !== "text") {
      const eb = bbox(e);
      if (!activeRaster || textsSinceRaster.some((tb) => overlaps(eb, tb))) {
        activeRaster = { kind: "raster", elements: [e] };
        layers.push(activeRaster);
        textsSinceRaster = [];
      } else {
        activeRaster.elements.push(e);
      }
      continue;
    }
    if (
      e.x + e.width <= frame.x ||
      e.y + e.height <= frame.y ||
      e.x >= frame.x + frame.width ||
      e.y >= frame.y + frame.height
    )
      continue;
    layers.push({ kind: "text", element: e });
    textsSinceRaster.push(bbox(e));
  }
  return layers;
}

export async function exportPowerPoint(
  S,
  deck,
  { portableFonts = false, progress = () => {} } = {},
) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  const first = deck.slides[0].frame;
  pptx.defineLayout({ name: "SCRATCHY", width: first.width / 96, height: first.height / 96 });
  pptx.layout = "SCRATCHY";
  pptx.title = deck.title;
  pptx.author = "Scratchy";
  const fonts = {
    1: "Virgil",
    2: "Arial",
    3: "Cascadia Code",
    5: "Excalifont",
    6: "Nunito",
    7: "Lilita One",
    8: "Comic Shanns",
    9: "Liberation Sans",
  };
  const valignMap = { top: "top", middle: "middle", bottom: "bottom" };
  for (let i = 0; i < deck.slides.length; i++) {
    const item = deck.slides[i],
      slide = pptx.addSlide(),
      f = item.frame;
    slide.background = {
      color: toHex6(item.scene.appState.viewBackgroundColor, "ffffff"),
    };
    const layers = planSlideLayers(item.scene.elements, f);
    for (const layer of layers) {
      if (layer.kind === "raster") {
        slide.addImage({
          data: await dataURL(
            await renderSlide(S, item, { elements: layer.elements, background: false }),
          ),
          x: 0,
          y: 0,
          w: f.width / 96,
          h: f.height / 96,
        });
      } else {
        const e = layer.element;
        const x = Math.max(0, e.x - f.x);
        const y = Math.max(0, e.y - f.y);
        const w = Math.max(8, Math.min(f.width - x, e.x + e.width - f.x - x));
        const h = Math.max(8, Math.min(f.height - y, e.y + e.height - f.y - y));
        slide.addText(e.text || e.originalText || "", {
          x: x / 96,
          y: y / 96,
          w: w / 96,
          h: h / 96,
          fontFace: portableFonts ? "Arial" : fonts[e.fontFamily] || "Arial",
          fontSize: e.fontSize * 0.75,
          color: toHex6(e.strokeColor, "1e1e1e"),
          margin: 0,
          breakLine: false,
          align: e.textAlign || "left",
          valign: valignMap[e.verticalAlign] || (e.containerId ? "middle" : "top"),
          rotate: ((e.angle || 0) * 180) / Math.PI,
          lineSpacingMultiple: e.lineHeight || 1.25,
          transparency: 100 - (e.opacity ?? 100),
          objectName: e.id,
          ...(e.link && /^https?:\/\//i.test(e.link) ? { hyperlink: { url: e.link } } : {}),
        });
      }
    }
    progress(i + 1, deck.slides.length);
  }
  return pptx.write({ outputType: "blob", compression: true });
}
export async function exportPDF(S, deck, { progress = () => {} } = {}) {
  const { PDFDocument } = await import("pdf-lib"),
    doc = await PDFDocument.create();
  doc.setTitle(deck.title);
  doc.setCreator("Scratchy");
  for (let i = 0; i < deck.slides.length; i++) {
    const item = deck.slides[i],
      png = await doc.embedPng(await (await renderSlide(S, item)).arrayBuffer());
    const page = doc.addPage([item.frame.width * 0.75, item.frame.height * 0.75]);
    page.drawImage(png, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
    progress(i + 1, deck.slides.length);
  }
  return new Blob([await doc.save()], { type: "application/pdf" });
}
