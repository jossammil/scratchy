import test from "node:test";
import assert from "node:assert/strict";
import {
  parseMaster,
  newMaster,
  renameNode,
  setBlockText,
  moveNode,
  duplicateNode,
  setNodeFlag,
  appendText,
  removeBlock,
  stripMarkers,
  reattachMarkers,
  paragraphTex,
} from "../src/workspace/projects/markdown.js";
import {
  projectScene,
  binding,
  cloneScene,
  adoptText,
  mathHash,
  chunkHash,
  chunkOutputScene,
} from "../src/workspace/presentations/layout.js";
import { parseLocalAddress, LocalRRuntime } from "../src/workspace/runtime/local.js";
import { mathToSvg, mathToScene, svgDataURL } from "../src/core/math.js";
import { toHex6, planSlideLayers } from "../src/workspace/presentations/export.js";
import { buildQuartoSource } from "../src/workspace/presentations/quarto.js";
import { emptyScene, packScene } from "../src/workspace/model.js";
import { createBackup, readBackup } from "../src/workspace/backup.js";
import { unzipSync, strFromU8 } from "fflate";

test("master headings get stable identities and preserve a parent overview", () => {
  const p = parseMaster(
    "---\ntitle: Research\n---\n\n# Overview\n\nA paragraph.\n\n## Methods\n\n- One\n- Two\n\n### Detail\n\n```r\nplot(1:5)\n```\n\n# Results\n",
    { assignIds: true },
  );
  assert.equal(p.title, "Research");
  assert.equal(p.nodes.length, 4);
  assert.equal(p.nodes[1].parentId, p.nodes[0].id);
  assert.equal(p.nodes[0].blocks[0].text, "A paragraph.");
  assert.deepEqual(parseMaster(p.source), p);
  assert.equal(p.nodes[2].blocks[0].kind, "code");
  assert.equal(p.nodes[1].blocks[0].text, "• One\n• Two");
  const initial = parseMaster("Text first.\n\n# Next", { assignIds: true });
  assert.equal(initial.nodes[0].title, "Overview");
  assert.equal(initial.nodes[0].blocks[0].text, "Text first.");
});
test("renaming, nesting, moving and duplicating retain source content and IDs", () => {
  const p = parseMaster("# A\n\nA body.\n\n## Child\n\nChild body.\n\n# B\n", { assignIds: true });
  let source = renameNode(p.source, p.nodes[0].id, "A renamed");
  source = moveNode(source, p.nodes[0].id, p.nodes[2].id);
  let q = parseMaster(source);
  assert.equal(q.nodes[0].title, "B");
  assert.equal(q.nodes[1].id, p.nodes[0].id);
  assert.equal(q.nodes[1].parentId, p.nodes[2].id);
  assert.equal(q.nodes[2].blocks[0].text, "Child body.");
  assert.throws(() => moveNode(source, q.nodes[1].id, q.nodes[2].id), /inside itself/);
  q = parseMaster(duplicateNode(source, p.nodes[0].id));
  assert.equal(q.nodes.length, 5);
  assert.equal(new Set(q.nodes.map((n) => n.id)).size, 5);
  assert.equal(q.nodes[3].title, "A renamed copy");
  assert.notEqual(q.nodes[3].blocks[0].id, p.nodes[0].blocks[0].id);
});
test("canvas text edits preserve links, simple lists, code and literal Markdown characters", () => {
  const p = parseMaster(
      "# A\n\nRead [the docs](https://example.com) now.\n\n- First\n- Second\n\n```r\nx <- 1\n```\n",
      { assignIds: true },
    ),
    n = p.nodes[0];
  let source = setBlockText(p.source, n.id, n.blocks[0].id, "Read the docs today.");
  assert.match(source, /\[the docs\]\(https:\/\/example.com\)/);
  source = setBlockText(source, n.id, n.blocks[1].id, "• First changed\n• Second\n• Third");
  assert.equal(parseMaster(source).nodes[0].blocks[1].kind, "list");
  source = setBlockText(source, n.id, n.blocks[2].id, "x <- 2");
  assert.match(source, /```r\nx <- 2/);
  source = appendText(source, n.id, "# literal [text] *asterisk*", "annotation");
  assert.equal(parseMaster(source).nodes.length, 1);
  assert.equal(parseMaster(source).nodes[0].blocks.at(-1).text, "# literal [text] *asterisk*");
  source = removeBlock(source, n.id, "annotation");
  assert.equal(parseMaster(source).nodes[0].blocks.length, 3);
});
test("invalid IDs, malformed YAML and excessive nesting are rejected without a partial parse", () => {
  const p = parseMaster(newMaster("Test"), { assignIds: true });
  assert.throws(
    () => parseMaster(p.source + p.source.slice(p.source.indexOf("<!--"))),
    /Duplicate Scratchy ID/,
  );
  assert.throws(() => parseMaster("---\ntitle: [\n---\n# A"));
  assert.throws(() => parseMaster("---\ntitle: Test"), /not closed/);
  const deep = parseMaster("# A\n\n## B\n\n###### C\n\n# D", { assignIds: true });
  assert.throws(() => moveNode(deep.source, deep.nodes[0].id, deep.nodes[3].id), /six/);
});
test("an image adjacent to paragraph text gets a separate linked image block", () => {
  const p = parseMaster("# Slide\n\nBody text.\n![Results](assets/results.png)\nMore text.", {
    assignIds: true,
  });
  assert.deepEqual(
    p.nodes[0].blocks.map((b) => b.kind),
    ["paragraph", "image", "paragraph"],
  );
  assert.equal(p.nodes[0].blocks[1].url, "assets/results.png");
  assert.deepEqual(parseMaster(p.source), p);
});
test("source refresh retains drawings, annotation positions and styles; reflow is explicit", () => {
  const p = parseMaster("# Title\n\nBody", { assignIds: true }),
    n = p.nodes[0];
  let scene = projectScene("project", n);
  const body = scene.elements.find((e) => binding(e)?.kind === "paragraph");
  body.x = 400;
  body.y = 370;
  body.fontSize = 40;
  body.strokeColor = "#e03131";
  scene.elements.push({ id: "drawing", type: "rectangle", x: 300, y: 400, width: 40, height: 60 });
  const q = parseMaster(setBlockText(p.source, n.id, n.blocks[0].id, "New body")).nodes[0],
    updated = projectScene("project", q, scene),
    changed = updated.elements.find((e) => e.id === body.id);
  assert.equal(changed.x, 400);
  assert.equal(changed.y, 370);
  assert.equal(changed.fontSize, 40);
  assert.equal(changed.strokeColor, "#e03131");
  assert.deepEqual(
    updated.elements.find((e) => e.id === "drawing"),
    scene.elements.at(-1),
  );
  assert.equal(
    projectScene("project", q, scene, { reflow: true }).elements.find((e) => e.id === body.id).x,
    64,
  );
  assert.equal(
    projectScene(
      "project",
      parseMaster(setNodeFlag(p.source, n.id, "hidden")).nodes[0],
      scene,
    ).elements.some((e) => binding(e)?.kind === "title"),
    false,
  );
  const adopted = adoptText(
    { ...emptyScene(), elements: [body] },
    "project",
    n.id,
    new Map([[body.id, n.blocks[0].id]]),
  );
  assert.equal(binding(adopted.elements[0]).role, "annotation");
  const clone = cloneScene(updated, "other", "copy");
  assert.equal(clone.elements[0].id, "slide_copy");
  assert.equal(binding(clone.elements.find((e) => e.type === "text")).nodeId, "copy");
});
test("project ZIP carries ordinary Markdown, nested canvases and complete recovery metadata", async () => {
  const parsed = parseMaster("---\ntitle: Portable\n---\n# Parent\n\n## Child", {
      assignIds: true,
    }),
    nodes = parsed.nodes.map((n, i) => ({
      id: n.id,
      parentId: n.parentId,
      title: n.title,
      level: n.level,
      boardId: `board-${i}`,
    }));
  const boards = [];
  for (const [i, node] of parsed.nodes.entries()) {
    const packed = await packScene(projectScene("project", node));
    boards.push({
      id: `board-${i}`,
      title: node.title,
      fileName: `${node.title}.excalidraw`,
      projectId: "project",
      folderId: null,
      revision: 0,
      createdAt: 1,
      updatedAt: 1,
      snapshotAt: 1,
      deletedAt: null,
      ...packed,
    });
  }
  const data = {
    boards,
    folders: [],
    revisions: [],
    assets: [],
    projects: [{ id: "project", title: "Portable", managed: true, nodes, resources: {} }],
    documents: [{ id: "project", source: parsed.source, draft: null }],
    projectVersions: [],
    workspace: [{ id: "state", openIds: ["board-0"], activeId: "board-0", libraryItems: [] }],
  };
  const zip = await createBackup(data, { projectId: "project" }),
    files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.equal(strFromU8(files["project.md"]), parsed.source);
  assert.equal(Object.keys(files).filter((p) => p.startsWith("canvases/")).length, 2);
  assert.ok(Object.keys(files).some((p) => /canvases\/Parent--[^/]+\/Child--/.test(p)));
  assert.equal((await readBackup(zip)).projects[0].nodes[1].parentId, nodes[0].id);
});

test("rich Markdown supports Mermaid fences, pipe tables, blockquotes and Clean View round-trip", () => {
  const md = [
    "---",
    "title: Rich deck",
    "---",
    "",
    "# Visuals",
    "",
    "> Key callout note",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    "| Speed | Fast |",
    "",
    "```mermaid",
    "flowchart LR",
    "  A --> B",
    "```",
  ].join("\n");
  const parsed = parseMaster(md, { assignIds: true });
  const kinds = parsed.nodes[0].blocks.map((b) => b.kind);
  assert.deepEqual(kinds, ["blockquote", "table", "mermaid"]);
  assert.equal(parsed.nodes[0].blocks[1].table.headers.length, 2);
  assert.equal(parsed.nodes[0].blocks[1].table.rows[0][1], "Fast");

  // Clean View strips ID markers and re-attaches them across prose edits.
  const clean = stripMarkers(parsed.source);
  assert.ok(!clean.includes("<!-- scratchy:"));
  const editedClean = clean.replace("Key callout note", "Updated callout");
  const reattached = reattachMarkers(editedClean, parsed.source);
  const reparsed = parseMaster(reattached);
  assert.equal(reparsed.nodes[0].id, parsed.nodes[0].id);
  assert.equal(reparsed.nodes[0].blocks[0].id, parsed.nodes[0].blocks[0].id);

  // Projecting blockquote, table and Mermaid into Excalidraw shapes.
  const mermaidMock = {
    [parsed.nodes[0].blocks[2].id]: {
      elements: [{ id: "m1", type: "rectangle", x: 10, y: 10, width: 120, height: 60, isDeleted: false }],
      files: {},
    },
  };
  const scene = projectScene("proj", parsed.nodes[0], emptyScene(), { mermaidScenes: mermaidMock });
  assert.ok(scene.elements.some((e) => binding(e)?.kind === "blockquote" && e.type === "rectangle"));
  assert.ok(scene.elements.some((e) => binding(e)?.kind === "table" && e.type === "rectangle"));
  assert.ok(scene.elements.some((e) => binding(e)?.kind === "mermaid" && e.type === "rectangle"));
});

test("layout clears removed links, bumps renamed frame versionNonce, and clones secondary frames safely", () => {
  const p = parseMaster("# Slide\n\nRead [docs](https://example.com).", { assignIds: true });
  const s1 = projectScene("proj", p.nodes[0]);
  const textEl = s1.elements.find((e) => binding(e)?.kind === "paragraph");
  assert.equal(textEl.link, "https://example.com");

  const noLink = parseMaster(p.source.replace("[docs](https://example.com)", "Plain text"));
  const s2 = projectScene("proj", noLink.nodes[0], s1);
  assert.equal(s2.elements.find((e) => e.id === textEl.id).link, null);

  const renamed = parseMaster(renameNode(noLink.source, p.nodes[0].id, "Renamed slide"));
  const s3 = projectScene("proj", renamed.nodes[0], s2);
  assert.equal(s3.elements[0].name, "Renamed slide");
  assert.notEqual(s3.elements[0].versionNonce, s2.elements[0].versionNonce);

  s3.elements.push({ id: "user-frame", type: "frame", x: 100, y: 100, width: 200, height: 150, isDeleted: false });
  const cloned = cloneScene(s3, "proj2", "newNode");
  const frames = cloned.elements.filter((e) => e.type === "frame");
  assert.equal(frames.length, 2);
  assert.equal(frames[0].id, "slide_newNode");
  assert.notEqual(frames[1].id, "slide_newNode");
});

test("PPTX helpers normalize colors and batch non-overlapping raster layers; Quarto builds qmd", () => {
  assert.equal(toHex6("#fff"), "ffffff");
  assert.equal(toHex6("transparent", "1e1e1e"), "1e1e1e");
  assert.equal(toHex6("#1971C2"), "1971c2");

  const frame = { id: "slide_1", type: "frame", x: 0, y: 0, width: 1280, height: 720 };
  const els = [
    frame,
    { id: "r1", type: "rectangle", x: 20, y: 20, width: 100, height: 60 },
    { id: "t1", type: "text", x: 30, y: 30, width: 80, height: 30, text: "A" },
    { id: "r2", type: "rectangle", x: 300, y: 20, width: 100, height: 60 },
    { id: "t2", type: "text", x: 310, y: 30, width: 80, height: 30, text: "B" },
    { id: "overlay", type: "ellipse", x: 25, y: 25, width: 90, height: 40 },
  ];
  const layers = planSlideLayers(els, frame);
  const rasters = layers.filter((l) => l.kind === "raster");
  assert.equal(rasters.length, 2);
  assert.deepEqual(
    rasters[0].elements.map((e) => e.id),
    ["r1", "r2"],
  );
  assert.deepEqual(
    rasters[1].elements.map((e) => e.id),
    ["overlay"],
  );

  const qmd = buildQuartoSource({ title: "My Talk", slides: [{ node: { title: "Intro" } }] }, [
    "slides/01-Intro.svg",
  ]);
  assert.match(qmd, /excalidraw-revealjs/);
  assert.match(qmd, /## Intro/);
  assert.match(qmd, /slides\/01-Intro\.svg/);
});

test("equations: $$ blocks and math paragraphs become math blocks; prices and lists stay text", () => {
  const p = parseMaster(
    "# T\n\n$$\nE=mc^2\n$$\n\nIt costs $5 and $10.\n\nArea is $\\pi r^2$ here.\n\n$$x^2$$\n\n- item $a$\n\n| a | b |\n|---|---|\n| $x$ | 2 |\n",
    { assignIds: true },
  );
  assert.deepEqual(p.warnings, []);
  const blocks = p.nodes[0].blocks;
  assert.deepEqual(
    blocks.map((b) => b.kind),
    ["math", "paragraph", "math", "math", "list", "table"],
  );
  assert.deepEqual(blocks[0].math, { tex: "E=mc^2", display: true });
  assert.equal(blocks[1].text, "It costs $5 and $10.");
  assert.equal(blocks[2].math.display, false);
  assert.match(blocks[2].math.tex, /^\\text\{Area is \}\{\\pi r\^2\}\\text\{ here\.\}$/);
  assert.deepEqual(blocks[3].math, { tex: "x^2", display: true });
  assert.equal(blocks[4].text, "• item $a$");
  // Editing list text on the canvas keeps the inline math as written.
  const node = p.nodes[0];
  const edited = setBlockText(p.source, node.id, blocks[4].id, "• item $a$ and $b$");
  assert.match(edited, /\* item \$a\$ and \$b\$/);
  assert.match(edited, /\$\$\nE=mc\^2\n\$\$/);
});

test("paragraphTex escapes prose and wraps long paragraphs into array rows", () => {
  const tree = parseMaster("# T\n\nA {b} 100% c_d $x$ " + "word ".repeat(30) + "\n").nodes[0].blocks[0];
  assert.equal(tree.kind, "math");
  assert.match(tree.math.tex, /^\\begin\{array\}\{l\}/);
  assert.match(tree.math.tex, /\\\{b\\\} 100\\% c\\_d/);
  assert.equal(paragraphTex({ type: "paragraph", children: [{ type: "text", value: "plain" }] }), "\\text{plain}");
});

test("equations typeset to self-contained SVG and land on slides, reused until the TeX changes", async () => {
  const r = await mathToSvg("\\frac{a}{b}");
  assert.ok(r.width > 0 && r.height > 0);
  assert.match(r.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="[\d.]+" height="[\d.]+"/);
  assert.doesNotMatch(r.svg, /currentColor|<text|font-family/);
  await assert.rejects(mathToSvg("\\frac{a}{"), /TeX error/);
  const scene = await mathToScene("x^2", { display: false });
  assert.equal(scene.elements[0].customData.scratchy.math.tex, "x^2");
  assert.ok(scene.files[scene.elements[0].fileId].dataURL.startsWith("data:image/svg+xml;base64,"));

  const parsed = parseMaster("# Slide\n\n$$\na+b\n$$\n", { assignIds: true });
  const node = parsed.nodes[0],
    block = node.blocks[0];
  const mathImages = { [block.id]: { dataURL: svgDataURL(r.svg), width: 200, height: 80 } };
  const first = projectScene("p1", node, emptyScene(), { mathImages });
  const img = first.elements.find((e) => binding(e)?.kind === "math");
  assert.equal(img.type, "image");
  assert.equal(binding(img).mathHash, mathHash(block.math));
  assert.equal(img.x, 640 - 100);
  assert.ok(first.files[img.fileId]);
  // Moved and resized by hand, then refreshed without new typesetting: kept as is.
  const moved = { ...first, elements: first.elements.map((e) => (e.id === img.id ? { ...e, x: 300, width: 400, height: 160 } : e)) };
  const again = projectScene("p1", node, moved, {});
  const kept = again.elements.find((e) => e.id === img.id);
  assert.deepEqual([kept.x, kept.width, kept.height], [300, 400, 160]);
  // A TeX error falls back to the source text with the message.
  const broken = parseMaster("# Slide\n\n$$\n\\frac{\n$$\n", { assignIds: true }).nodes[0];
  const failed = projectScene("p1", broken, emptyScene(), { mathImages: { [broken.blocks[0].id]: { error: "TeX error: Missing close brace" } } });
  assert.ok(failed.elements.some((e) => e.type === "text" && e.text.startsWith("[Equation error: TeX error")));
});

test("R chunks: {r} fences are runnable, plain r fences stay code, and edits keep options", () => {
  const p = parseMaster("# T\n\n```{r}\nmean(1:10)\n```\n\n```{r fig, echo=FALSE}\nplot(1)\n```\n\n```r\ninert()\n```\n", { assignIds: true });
  const [a, b, c] = p.nodes[0].blocks;
  assert.deepEqual([a.kind, b.kind, c.kind], ["chunk", "chunk", "code"]);
  assert.equal(b.chunk.info, "{r fig, echo=FALSE}");
  const edited = setBlockText(p.source, p.nodes[0].id, b.id, "plot(2)");
  assert.match(edited, /```\{r fig, echo=FALSE\}\nplot\(2\)\n```/);
});

test("chunk output sits under its code, survives source edits, and greys out when the code changes", () => {
  const parsed = parseMaster("# T\n\n```{r}\nmean(1:10)\n```\n\nAfter.\n", { assignIds: true });
  const node = parsed.nodes[0],
    block = node.blocks[0];
  const first = projectScene("p", node, emptyScene());
  const code = first.elements.find((e) => binding(e)?.blockId === block.id);
  assert.equal(code.fontFamily, 3);
  const out = chunkOutputScene("p", node.id, block.id, block.text, {
    text: "[1] 5.5",
    images: [{ dataURL: "data:image/png;base64,AAAA", width: 960, height: 600 }],
  }, { x: code.x, y: code.y + code.height + 12, frameId: code.frameId });
  assert.deepEqual(out.elements.map((e) => e.type), ["text", "image"]);
  assert.equal(out.elements[1].height, 300);
  assert.ok(out.elements.every((e) => binding(e).role === "output" && binding(e).codeHash === chunkHash(block.text)));
  assert.equal(Object.values(out.files)[0].mimeType, "image/png");
  const withOut = { ...first, elements: [...first.elements, ...out.elements], files: { ...first.files, ...out.files } };
  // Same code: output kept as it is.
  const same = projectScene("p", node, withOut);
  const kept = same.elements.filter((e) => binding(e)?.role === "output");
  assert.equal(kept.length, 2);
  assert.ok(kept.every((e) => e.opacity === 100));
  // Changed code: output kept but stale, and moved down if the code grew into it.
  const longer = parseMaster(parsed.source.replace("mean(1:10)", "x <- 1:10\ny <- x^2\nz <- y + 1\nmean(z)")).nodes[0];
  const after = projectScene("p", longer, withOut);
  const stale = after.elements.filter((e) => binding(e)?.role === "output");
  const grown = after.elements.find((e) => binding(e)?.blockId === block.id && binding(e)?.role !== "output");
  assert.ok(stale.every((e) => e.opacity === 40 && binding(e).stale));
  assert.ok(Math.min(...stale.map((e) => e.y)) >= grown.y + grown.height);
  // Reflow puts the text after a chunk below the chunk's output.
  const reflowed = projectScene("p", longer, withOut, { reflow: true });
  const paragraph = reflowed.elements.find((e) => e.originalText === "After.");
  const outs = reflowed.elements.filter((e) => binding(e)?.role === "output");
  assert.ok(paragraph.y >= Math.max(...outs.map((e) => e.y + e.height)));
  // Chunk removed from the source: its output goes too.
  const gone = parseMaster(parsed.source.replace(/<!-- scratchy:block [^>]+ -->\n```\{r\}\nmean\(1:10\)\n```\n/, "")).nodes[0];
  assert.equal(projectScene("p", gone, withOut).elements.filter((e) => binding(e)?.role === "output").length, 0);
  // Errors are printed in red.
  const err = chunkOutputScene("p", node.id, block.id, "stop('x')", { text: "", error: "x", images: [] });
  assert.equal(err.elements[0].text, "Error: x");
  assert.equal(err.elements[0].strokeColor, "#c92a2a");
});

test("Quarto export keeps R chunks live on a slide after their canvas", () => {
  const source = "# Intro\n\nHello.\n\n# Analysis\n\n```{r fig, echo=FALSE}\nplot(1)\n```\n";
  const p = parseMaster(source, { assignIds: true });
  const qmd = buildQuartoSource(
    { title: "T", slides: p.nodes.map((n) => ({ node: n })) },
    ["slides/01.svg", "slides/02.svg"],
    p.source,
  );
  assert.match(qmd, /## Analysis: R \{\.scrollable\}\n\n```\{r fig, echo=FALSE\}\nplot\(1\)\n```/);
  assert.doesNotMatch(qmd, /## Intro: R/);
});

test("local R addresses need 127.0.0.1 and a token, and calls carry it", async () => {
  assert.deepEqual(parseLocalAddress("http://127.0.0.1:7777/#token=abc"), { url: "http://127.0.0.1:7777", token: "abc" });
  assert.deepEqual(
    parseLocalAddress("https://jossammil.github.io/scratchy/#r=http%3A%2F%2F127.0.0.1%3A7777&token=abc"),
    { url: "http://127.0.0.1:7777", token: "abc" },
  );
  assert.equal(parseLocalAddress("http://example.com:7777/#token=abc"), null);
  assert.equal(parseLocalAddress("http://127.0.0.1:7777/"), null);
  const calls = [];
  const rt = new LocalRRuntime({ url: "http://127.0.0.1:7777", token: "abc" }, async (url, init) => {
    calls.push([url, init.headers.Authorization, JSON.parse(init.body)]);
    return { ok: true, status: 200, json: async () => ({ text: "[1] 2", error: null, images: [] }) };
  });
  assert.deepEqual(await rt.run("1 + 1"), { text: "[1] 2", error: null, images: [] });
  assert.deepEqual(calls[0], ["http://127.0.0.1:7777/eval", "Bearer abc", { code: "1 + 1" }]);
  const refused = new LocalRRuntime({ url: "http://127.0.0.1:1", token: "x" }, async () => ({ ok: false, status: 401 }));
  await assert.rejects(refused.run("1"), /refused the token/);
});
test("board links on generated text survive re-layout; Markdown board links apply", () => {
  const p = parseMaster("# Title\n\nBody", { assignIds: true }),
    n = p.nodes[0];
  const scene = projectScene("project", n);
  const body = scene.elements.find((e) => binding(e)?.kind === "paragraph");
  body.link = "scratchy://board/detail-1";
  const again = projectScene("project", parseMaster(p.source).nodes[0], scene);
  assert.equal(again.elements.find((e) => e.id === body.id).link, "scratchy://board/detail-1");
  body.link = "https://stale.example";
  const cleared = projectScene("project", parseMaster(p.source).nodes[0], scene);
  assert.equal(cleared.elements.find((e) => e.id === body.id).link, null);
  const linked = parseMaster("# Title\n\nSee [the details](scratchy://board/abc-2)", { assignIds: true }).nodes[0];
  const fromMarkdown = projectScene("project", linked);
  assert.equal(
    fromMarkdown.elements.find((e) => binding(e)?.kind === "paragraph").link,
    "scratchy://board/abc-2",
  );
});
