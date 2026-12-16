// Quarto (.qmd) export for a browser project: bundles slides.qmd using
// format: excalidraw-revealjs, rendered slide SVGs, and editable .excalidraw scenes.
import { zip, strToU8 } from "fflate";
import { parseMaster } from "../projects/markdown.js";

const packZip = (files) =>
  new Promise((resolve, reject) =>
    zip(files, { level: 6 }, (error, data) => (error ? reject(error) : resolve(data))),
  );

const slug = (s) =>
  String(s || "slide")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "slide";

const yamlQuote = (s) => JSON.stringify(String(s || "Untitled"));

// R chunks per canvas, from the master source, as written (```{r ...}).
function chunksByNode(source) {
  if (!source) return new Map();
  try {
    return new Map(
      parseMaster(source).nodes.map((n) => [
        n.id,
        n.blocks.filter((b) => b.kind === "chunk").map((b) => `\`\`\`${b.chunk.info}\n${b.text}\n\`\`\``),
      ]),
    );
  } catch {
    return new Map();
  }
}

/**
 * Builds the Quarto slides.qmd text for a deck of slides. A canvas with R
 * chunks is followed by a slide holding those chunks, live, so
 * `quarto render` runs them.
 */
export function buildQuartoSource(deck, slideFiles, source = "") {
  const chunks = chunksByNode(source);
  const lines = [
    "---",
    `title: ${yamlQuote(deck.title)}`,
    "format:",
    "  excalidraw-revealjs:",
    "    excalidraw:",
    "      paper: dots",
    "---",
    "",
  ];
  deck.slides.forEach((item, i) => {
    const file = slideFiles[i];
    lines.push(`## ${item.node.title}`);
    lines.push("");
    lines.push(`![${item.node.title}](${file}){fig-align="center" width="100%"}`);
    lines.push("");
    const code = chunks.get(item.node.id) || [];
    if (code.length) {
      lines.push(`## ${item.node.title}: R {.scrollable}`, "");
      for (const c of code) lines.push(c, "");
    }
  });
  return lines.join("\n");
}

/** Exports a frozen deck snapshot as a portable Quarto ZIP ready for `quarto render`. */
export async function exportQuarto(
  S,
  deck,
  { source = "", progress = () => {} } = {},
) {
  const files = {};
  const slideFiles = [];
  for (let i = 0; i < deck.slides.length; i++) {
    const item = deck.slides[i];
    const num = String(i + 1).padStart(2, "0");
    const name = `${num}-${slug(item.node.title)}`;
    const svgPath = `slides/${name}.svg`;
    slideFiles.push(svgPath);
    const svg = await S.exportScene(
      {
        ...item.scene,
        elements: item.scene.elements.some((e) => e.id === item.frame.id)
          ? item.scene.elements
          : [item.frame, ...item.scene.elements],
      },
      { type: "svg", as: "blob", frameId: item.frame.id, padding: 0, background: true },
    );
    files[svgPath] = new Uint8Array(await svg.arrayBuffer());
    files[`canvases/${name}.excalidraw`] = strToU8(JSON.stringify(item.scene, null, 2));
    progress(i + 1, deck.slides.length);
  }
  files["slides.qmd"] = strToU8(buildQuartoSource(deck, slideFiles, source));
  if (source) files["project.md"] = strToU8(source);
  files["README.txt"] = strToU8(
    [
      `${deck.title} — Quarto presentation exported from scratchy`,
      "",
      "To render with the hand-drawn excalidraw-revealjs theme in R:",
      '  scratchy::use_excalidraw_slides(".", file = "slides.qmd", overwrite = FALSE)',
      "  quarto render slides.qmd",
      "",
      "Editable Excalidraw canvases are in canvases/, and slide graphics are in slides/.",
      "R chunks (```{r}) follow their slide and run when Quarto renders the deck.",
      "",
    ].join("\n"),
  );
  return new Blob([await packZip(files)], { type: "application/zip" });
}
