// TeX -> SVG with MathJax, and an Excalidraw image of it. MathJax loads on
// first use. Its SVG draws glyphs as paths (no fonts), so the image looks the
// same on the canvas, in PowerPoint, PDF and SVG exports, and in R's rsvg.
let engine = null;

async function load() {
  if (engine) return engine;
  engine = (async () => {
    // MathJax 3 is CommonJS: bundled, its exports sit under `default`.
    const cjs = (m) => m.default || m;
    const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, { AllPackages }] = (
      await Promise.all([
        import("mathjax-full/js/mathjax.js"),
        import("mathjax-full/js/input/tex.js"),
        import("mathjax-full/js/output/svg.js"),
        import("mathjax-full/js/adaptors/liteAdaptor.js"),
        import("mathjax-full/js/handlers/html.js"),
        import("mathjax-full/js/input/tex/AllPackages.js"),
      ])
    ).map(cjs);
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({
      // autoload/require fetch extensions at run time, which a bundle can't do.
      packages: AllPackages.filter((p) => p !== "autoload" && p !== "require"),
      formatError: (_jax, err) => {
        throw err;
      },
    });
    const doc = mathjax.document("", { InputJax: tex, OutputJax: new SVG({ fontCache: "none" }) });
    return { adaptor, doc };
  })();
  try {
    return await engine;
  } catch (e) {
    engine = null;
    throw e;
  }
}

const EX = 8; // px per ex at em = 16

/**
 * Typesets TeX into a standalone SVG string.
 * Returns { svg, width, height } with width and height in px at `fontSize`.
 */
export async function mathToSvg(tex, { display = true, fontSize = 28, color = "#1e1e1e" } = {}) {
  const source = String(tex ?? "").trim();
  if (!source) throw new Error("Write an equation first.");
  const { adaptor, doc } = await load();
  let node;
  try {
    node = doc.convert(source, { display, em: 16, ex: EX, containerWidth: 1280 });
  } catch (e) {
    throw new Error(`TeX error: ${e.message || e}`);
  }
  let svg = adaptor.innerHTML(node);
  const scale = fontSize / 16;
  const size = (attr) => {
    const m = new RegExp(`${attr}="([\\d.]+)ex"`).exec(svg);
    return m ? Math.max(1, Math.round(parseFloat(m[1]) * EX * scale * 100) / 100) : 0;
  };
  const width = size("width"),
    height = size("height");
  svg = svg
    .replace(/(<svg[^>]*?) width="[\d.]+ex"/, `$1 width="${width}"`)
    .replace(/(<svg[^>]*?) height="[\d.]+ex"/, `$1 height="${height}"`)
    .replace(/ style="vertical-align:[^"]*"/, "")
    .replace(/currentColor/g, color);
  if (!/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg))
    svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return { svg, width, height };
}

const toDataURL = (svg) => {
  const bytes = new TextEncoder().encode(svg);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:image/svg+xml;base64,${btoa(bin)}`;
};

const rid = () =>
  (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`).replace(/-/g, "").slice(0, 20);

/**
 * An Excalidraw scene holding one equation image. The TeX is kept in
 * customData.scratchy.math so the equation can be edited again.
 */
export async function mathToScene(tex, { display = true, fontSize = 28, color = "#1e1e1e" } = {}) {
  const { svg, width, height } = await mathToSvg(tex, { display, fontSize, color });
  const fileId = rid();
  const element = {
    type: "image",
    id: rid(),
    x: 0,
    y: 0,
    width,
    height,
    fileId,
    status: "saved",
    scale: [1, 1],
    // width/height: the size as typeset, so a resized equation keeps its scale when edited.
    customData: { scratchy: { math: { tex: String(tex).trim(), display, fontSize, color, width, height } } },
  };
  return {
    elements: [element],
    files: { [fileId]: { id: fileId, mimeType: "image/svg+xml", dataURL: toDataURL(svg), created: Date.now() } },
    svg,
  };
}

/** The TeX of an equation image made by mathToScene, or null. */
export const mathOf = (e) => e?.customData?.scratchy?.math || null;
export { toDataURL as svgDataURL };
