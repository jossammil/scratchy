// End-to-end tests of the website (site-dist/) in a real browser.
//
//   cd srcjs && npm run build && npm run site   # builds the bundle and site-dist/
//   npm run e2e                                 # Chromium (uses installed Chrome if present)
//   BROWSER=webkit npm run e2e                  # WebKit, Safari's engine
//   SHOTS=dir npm run e2e                       # also save screenshots
//
// One PASS / FAIL / SKIP line per check; the exit code says whether all passed.

import { chromium, webkit } from "playwright";
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fromObsidian } from "../src/extras/obsidian.js";
import { withinLimit } from "./limit.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const site = path.join(root, "site-dist");
const fixture = path.join(root, "srcjs/test/fixtures/r-scene.excalidraw.md");
const engine = process.env.BROWSER === "webkit" ? "webkit" : "chromium";
const shots = process.env.SHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });

// --- a static server for site-dist ---
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
  ".excalidrawlib": "application/json", ".txt": "text/plain", ".md": "text/markdown" };
const server = http.createServer(async (req, res) => {
  try {
    let file = path.join(site, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(site)) throw new Error("outside");
    if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end("Not found"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

// --- checks ---
let failed = 0;
async function check(name, fn) {
  try {
    const r = await withinLimit(fn());
    if (r && r.skip) { console.log(`SKIP  ${name}: ${r.skip}`); return; }
    console.log(`PASS  ${name}${r && r !== true ? `: ${typeof r === "string" ? r : JSON.stringify(r)}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message.split("\n")[0]}`);
    if (shots) await page.screenshot({ path: path.join(shots, `FAIL-${name}.png`) }).catch(() => {});
  }
}
const expect = (ok, msg) => { if (!ok) throw new Error(msg); };

const browser = engine === "webkit" ? await webkit.launch()
  : await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
console.log(`engine: ${engine} ${browser.version()}  site: ${url}`);
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, colorScheme: "light" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/favicon|Slow network|Permissions policy violation: unload/.test(m.text())) errors.push(m.text()); });

const ready = () => page.waitForFunction(() => window.scratchy?.ctrl?.api, null, { timeout: 30000 });
const scene = () => page.evaluate(() => window.scratchy.ctrl.getSceneData().elements.filter((e) => !e.isDeleted));
const openTab = async (tab) => {
  await page.evaluate((tab) => window.scratchy.ctrl.api.toggleSidebar({ name: "scratchy", tab, force: true }), tab);
  await page.waitForSelector(".exr-sidebar");
};
const sidebarButton = (text) => page.locator(".exr-sidebar button", { hasText: text }).first();
const download = async (text) => {
  const [d] = await Promise.all([page.waitForEvent("download"), sidebarButton(text).click()]);
  return { name: d.suggestedFilename(), text: readFileSync(await d.path(), "latin1") };
};

await check("loads", async () => {
  await page.goto(url);
  await ready();
  const v = await page.evaluate(() => window.scratchy.version);
  expect(await page.title() === "Untitled · scratchy", `title ${await page.title()}`);
  return `scratchy ${v}`;
});

await check("draws a rectangle with the mouse", async () => {
  await page.getByTitle(/^Rectangle/).first().click();
  const canvas = await page.locator(".ws-editor:not([hidden])").boundingBox();
  await page.mouse.move(canvas.x + canvas.width * .45, canvas.y + canvas.height * .4);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * .65, canvas.y + canvas.height * .6, { steps: 5 });
  await page.mouse.up();
  const els = await scene();
  expect(els.length === 1 && els[0].type === "rectangle", `scene: ${els.map((e) => e.type)}`);
  await page.waitForFunction(() => document.title.startsWith("• "));
});

await check("keeps the drawing after a reload", async () => {
  await page.waitForTimeout(800);
  await page.reload();
  await ready();
  const els = await scene();
  expect(els.length === 1, `${els.length} elements`);
});

await check("adds a sticker library to Excalidraw's library", async () => {
  await openTab("stickers");
  await page.locator(".exr-item", { hasText: "Stick Figures" }).locator("button").click();
  await page.waitForSelector(".library-unit", { timeout: 10000 });
  return `${await page.locator(".library-unit").count()} stickers`;
});

await check("searches stickers and inserts one with a click", async () => {
  await openTab("stickers");
  const before = (await scene()).length;
  await page.locator(".exr-sticker-search").fill("heart");
  await page.locator(".exr-sticker-tile").first().waitFor({ timeout: 10000 });
  await page.locator(".exr-sticker-tile").first().click();
  await page.waitForFunction((n) => window.scratchy.ctrl.getSceneData().elements.filter((e) => !e.isDeleted).length > n, before);
  await page.locator(".exr-sticker-search").fill("");
});

await check("adds an Open Peeps person", async () => {
  await openTab("people");
  await sidebarButton("Add person").click();
  await page.waitForFunction(() => window.scratchy.ctrl.getSceneData().elements.some((e) => e.type === "image"), null, { timeout: 10000 });
});

await check("applies the chalkboard preset", async () => {
  await page.evaluate(() => window.scratchy.ctrl.api.updateScene({ appState: { selectedElementIds: {} } }));
  await openTab("style");
  await sidebarButton("chalkboard").click();
  const bg = await page.evaluate(() => window.scratchy.ctrl.api.getAppState().viewBackgroundColor);
  expect(bg === "#2f3d33", bg);
  const rough = (await scene()).find((e) => e.type === "rectangle").roughness;
  expect(rough === 2, `roughness ${rough}`);
});

await check("converts Mermaid", async () => {
  await openTab("mermaid");
  const before = (await scene()).length;
  await sidebarButton("Add to drawing").click();
  await page.waitForFunction((n) => window.scratchy.ctrl.getSceneData().elements.length > n, before, { timeout: 20000 });
  return `${(await scene()).length - before} elements`;
});

await check("Mermaid code pane follows the selected flowchart both ways", async () => {
  const pane = page.locator(".exr-sidebar textarea[aria-label='Mermaid code']");
  await page.evaluate(async () => {
    const c = window.scratchy.ctrl;
    await c.mermaid("flowchart LR\n  P[Plan] --> Q[Build]");
    const p = c.api.getSceneElements().find((e) => e.customData?.scratchy?.diagram?.key === "P" && e.type !== "text");
    c.api.updateScene({ appState: { selectedElementIds: { [p.id]: true } } });
  });
  await openTab("mermaid");
  await page.waitForFunction(() => document.querySelector(".exr-sidebar textarea")?.value.includes("P[Plan]"), null, { timeout: 5000 });
  // Typing redraws: the new node appears, P keeps its id.
  await pane.fill("flowchart LR\n  P[Plan] --> Q[Build]\n  Q --> R[Ship]");
  await page.waitForFunction(
    () => window.scratchy.ctrl.api.getSceneElements().some((e) => e.customData?.scratchy?.diagram?.key === "R"),
    null,
    { timeout: 10000 },
  );
  // A canvas rename comes back into the pane.
  await page.evaluate(() => {
    const api = window.scratchy.ctrl.api,
      q = api.getSceneElements().find((e) => e.customData?.scratchy?.diagram?.key === "Q" && e.type === "text");
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((e) =>
        e.id === q.id ? { ...e, text: "Test", originalText: "Test", version: e.version + 1 } : e,
      ),
    });
  });
  await page.waitForFunction(() => document.querySelector(".exr-sidebar textarea")?.value.includes("Q[Test]"), null, { timeout: 5000 });
  return await pane.inputValue();
});

await check("templates: swimlanes are shapes in lanes; a saved selection comes back as its own diagram", async () => {
  await page.evaluate(() => window.scratchy.ctrl.setScene({ type: "excalidraw", elements: [] }));
  await openTab("templates");
  await page.locator(".exr-template", { hasText: "Swimlanes" }).click();
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams().length === 1, null, { timeout: 15000 });
  const lanes = await page.evaluate(() => {
    const els = window.scratchy.ctrl.api.getSceneElements();
    const role = (r) => els.filter((e) => e.customData?.scratchy?.diagram?.role === r);
    return { images: els.filter((e) => e.type === "image").length, groups: role("group").map((g) => [g.x, g.width]), nodes: role("node").length };
  });
  expect(lanes.images === 0 && lanes.nodes === 4, `subgraphs drawn as ${JSON.stringify(lanes)}`);
  expect(lanes.groups.length === 2 && lanes.groups[0][0] === lanes.groups[1][0] && lanes.groups[0][1] === lanes.groups[1][1], `lanes ${JSON.stringify(lanes.groups)}`);
  // Select the diagram, save it, add a copy.
  await page.evaluate(() => {
    const api = window.scratchy.ctrl.api;
    api.updateScene({ appState: { selectedElementIds: Object.fromEntries(api.getSceneElements().filter((e) => !e.containerId).map((e) => [e.id, true])) } });
  });
  await page.getByLabel("Template name").fill("Order flow");
  await page.locator(".exr-sidebar button", { hasText: "Save selection" }).click();
  await page.locator(".exr-saved .exr-template", { hasText: "Order flow" }).click();
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams().length === 2, null, { timeout: 5000 });
  const ds = await page.evaluate(() => window.scratchy.ctrl.diagrams());
  expect(ds[0].diagramId !== ds[1].diagramId && ds[0].source === ds[1].source, JSON.stringify(ds));
  await page.getByRole("button", { name: "Remove the template “Order flow”" }).click();
  await page.waitForFunction(() => window.scratchy.ctrl.savedTemplates().length === 0, null, { timeout: 5000 });
  return `${lanes.nodes} steps in ${lanes.groups.length} lanes`;
});

await check("flowchart steps: palette click, + handle and drop all join the code", async () => {
  await page.evaluate(() => window.scratchy.ctrl.setScene({ type: "excalidraw", elements: [] }));
  await openTab("mermaid");
  await page.locator(".exr-step", { hasText: "Start / end" }).click();
  const code = () => page.evaluate(() => window.scratchy.ctrl.diagrams()[0]?.source || "");
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.source.includes("Start([Start])"), null, { timeout: 5000 });
  await page.evaluate(() => window.scratchy.ctrl.api.toggleSidebar({ name: "scratchy", force: false }));
  await page.getByRole("button", { name: "Add a connected step below" }).click();
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.source.includes("Start --> Step"), null, { timeout: 5000 });
  // Drop a decision on the new step.
  await page.evaluate(() => {
    const c = window.scratchy.ctrl, s = c.api.getAppState(), z = s.zoom.value;
    const step = c.api.getSceneElements().find((e) => e.customData?.scratchy?.diagram?.key === "Step" && e.type !== "text");
    const dt = new DataTransfer();
    dt.setData("application/x-scratchy-step", "decision");
    const at = { clientX: (step.x + step.width / 2 + s.scrollX) * z + s.offsetLeft, clientY: (step.y + step.height / 2 + s.scrollY) * z + s.offsetTop };
    c.el.querySelector("canvas.interactive").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, ...at }));
  });
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.source.includes("Step --> Decision{Decision}"), null, { timeout: 5000 });
  const src = await code();
  expect(src === "flowchart TD\n    Start([Start])\n    Start --> Step\n    Step --> Decision{Decision}", src);
  return src.split("\n").length + " lines";
});

// Screen points on diagram parts, and real mouse drags, for the checks below.
// WebKit can apply a drag's last pointer moves after the button is released, and Excalidraw
// then ends the drag short of where it went: let the drawing catch up before letting go.
const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const release = async (x, y) => {
  await frames();
  await page.mouse.move(x, y);
  await frames();
  await page.mouse.up();
};
// Switches tool and waits until the editor shows it: a press that comes first (WebKit on a
// slow runner) would drag with the old tool, moving a shape instead of drawing an arrow.
const useTool = async (type) => {
  await page.evaluate((type) => window.scratchy.ctrl.api.setActiveTool({ type }), type);
  await page.waitForFunction((type) => window.scratchy.ctrl.api.getAppState().activeTool.type === type, type, { timeout: 5000 });
  await frames();
};
const partOf = (role, key) =>
  page.evaluate(([role, key]) => {
    const c = window.scratchy.ctrl, s = c.api.getAppState(), z = s.zoom.value;
    const e = c.api.getSceneElements().find((x) => x.customData?.scratchy?.diagram?.role === role && x.customData.scratchy.diagram.key === key);
    const at = (px, py) => [(px + s.scrollX) * z + s.offsetLeft, (py + s.scrollY) * z + s.offsetTop];
    const [sx, sy] = at(e.x + 8, e.y + e.height / 2);
    const [cx, cy] = at(e.x + e.width / 2, e.y + e.height / 2);
    const [ex] = at(e.x + e.width - 8, 0);
    return { id: e.id, x: e.x, y: e.y, w: e.width, h: e.height, sx, sy, cx, cy, ex, z };
  }, [role, key]);
const mouseDrag = async (x1, y1, x2, y2) => {
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 5 });
  await page.mouse.move(x2, y2, { steps: 5 });
  await release(x2, y2);
};
const sourceOf = (type) => page.evaluate((type) => window.scratchy.ctrl.diagrams().find((d) => d.type === type)?.source, type);
// Waits for the first diagram's code to match `re`; says what the code was if it never does.
const codeMatches = async (re, what) => {
  try {
    await page.waitForFunction((src) => new RegExp(src).test(window.scratchy.ctrl.diagrams()[0].source), re.source, { timeout: 5000 });
  } catch {
    const d = await page.evaluate(() => window.scratchy.ctrl.diagrams()[0]);
    const loose = await page.evaluate(() =>
      window.scratchy.ctrl.api
        .getSceneElements()
        .filter((e) => e.type === "arrow" && e.customData?.scratchy?.diagram?.role !== "edge")
        .map((e) => [e.startBinding?.elementId ?? null, e.endBinding?.elementId ?? null, e.customData?.scratchy?.diagram?.key ?? null]),
    );
    const selected = await page.evaluate(() => {
      const c = window.scratchy.ctrl;
      const ids = Object.keys(c.api.getAppState().selectedElementIds || {});
      const s = c.api.getAppState();
      const flags = ["selectedElementsAreBeingDragged", "newElement", "editingTextElement", "resizingElement", "isResizing"].filter((k) => s[k]);
      return [
        ...c.api.getSceneElements().filter((e) => ids.includes(e.id)).map((e) => `${e.type}:${e.customData?.scratchy?.diagram?.key ?? "-"}@${Math.round(e.x)},${Math.round(e.y)}`),
        ...flags.map((k) => `flag:${k}`),
      ];
    });
    throw new Error(
      `${what}: the code is ${JSON.stringify(d?.source)}${d?.error ? ` (${d.error})` : ""}; loose arrows ${JSON.stringify(loose)}; selected ${JSON.stringify(selected)}`,
    );
  }
};

await check("sequence diagrams: dragging a participant or a message reorders the code and the drawing", async () => {
  await page.evaluate(() => window.scratchy.ctrl.setScene({ type: "excalidraw", elements: [] }));
  await page.evaluate(() =>
    window.scratchy.ctrl.mermaid("sequenceDiagram\n    participant A as Alice\n    participant B as Bob\n    A->>B: Hello\n    B-->>A: Hi\n    loop Daily\n        A->>B: Ping\n    end"),
  );
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.twoWay, null, { timeout: 15000 });
  await page.evaluate(() => window.scratchy.ctrl.api.scrollToContent(undefined, { fitToContent: true }));
  const part = (role, key) =>
    page.evaluate(([role, key]) => {
      const c = window.scratchy.ctrl, s = c.api.getAppState(), z = s.zoom.value;
      const e = c.api.getSceneElements().find((x) => x.customData?.scratchy?.diagram?.role === role && x.customData.scratchy.diagram.key === key);
      // A point on the element's edge (arrows) or inside it (boxes), on the screen.
      const px = e.type === "arrow" ? e.x + e.points.at(-1)[0] * 0.25 : e.x + 10;
      const py = e.type === "arrow" ? e.y : e.y + e.height / 2;
      return { id: e.id, x: e.x, y: e.y, sx: (px + s.scrollX) * z + s.offsetLeft, sy: (py + s.scrollY) * z + s.offsetTop, z };
    }, [role, key]);
  const drag = async (from, dx, dy) => {
    await page.mouse.click(5, 5);
    await page.mouse.move(from.sx, from.sy);
    await page.mouse.down();
    await page.mouse.move(from.sx + dx / 2, from.sy + dy / 2, { steps: 5 });
    await page.mouse.move(from.sx + dx, from.sy + dy, { steps: 5 });
    await release(from.sx + dx, from.sy + dy);
  };
  const code = () => page.evaluate(() => window.scratchy.ctrl.diagrams()[0].source);
  // Alice to the right of Bob.
  const alice = await part("node", "A"),
    bob = await part("node", "B");
  await drag(alice, (bob.x - alice.x + 120) * alice.z, 0);
  await codeMatches(/participant B as Bob\n\s+participant A as Alice/, "Alice dragged past Bob");
  const snapped = await page.evaluate(() => {
    const els = window.scratchy.ctrl.api.getSceneElements();
    const at = (k) => els.find((e) => e.customData?.scratchy?.diagram?.key === k);
    const head = at("A"), life = at("life:A"), hello = at("A->B#1");
    return { head: head.x + head.width / 2, life: life.x, hello: hello.x, sameId: head.id };
  });
  expect(snapped.sameId === alice.id, "Alice keeps her element");
  expect(Math.abs(snapped.head - snapped.life) < 1 && Math.abs(snapped.hello - snapped.life) < 1, `laid out again: ${JSON.stringify(snapped)}`);
  // "Hello" below "Hi", then "Ping" out of the loop.
  const hello = await part("edge", "A->B#1"),
    hi = await part("edge", "B->A#1");
  await drag(hello, 0, (hi.y - hello.y + 12) * hello.z);
  await codeMatches(/Hi\n\s+A->>B: Hello/, "Hello dragged below Hi");
  const ping = await part("edge", "A->B#2"),
    frame = await part("group", "block#1");
  const frameBottom = await page.evaluate((id) => {
    const f = window.scratchy.ctrl.api.getSceneElements().find((e) => e.id === id);
    return f.y + f.height;
  }, frame.id);
  await drag(ping, 0, (frameBottom - ping.y + 20) * ping.z);
  // Its loop is left empty, so the loop goes: Mermaid can't draw an empty block.
  await codeMatches(/Hello\n\s+A->>B: Ping$/, "Ping dragged out of the loop");
  const src = await code();
  expect(src === "sequenceDiagram\n    participant B as Bob\n    participant A as Alice\n    B-->>A: Hi\n    A->>B: Hello\n    A->>B: Ping", src);
  // Mermaid itself reads the code the canvas wrote.
  await page.evaluate(async () => {
    const c = window.scratchy.ctrl, d = c.diagrams()[0];
    await c.updateDiagram(d.diagramId, d.source);
  });
  // The Mermaid tab says the selected diagram is linked both ways.
  await page.evaluate((id) => window.scratchy.ctrl.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), alice.id);
  await openTab("mermaid");
  await page.locator(".exr-msg", { hasText: "Editing the selected sequence diagram" }).waitFor({ timeout: 5000 });
  return `${src.split("\n").length} lines`;
});

await check("mind maps: native topics; dragging, connecting and + edit the code", async () => {
  await page.evaluate(() => window.scratchy.ctrl.setScene({ type: "excalidraw", elements: [] }));
  await page.evaluate(() =>
    window.scratchy.ctrl.mermaid("mindmap\n  root((Plan))\n    Goals\n      Fast\n      Safe\n    Risks\n      Budget\n    Timeline"),
  );
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.twoWay, null, { timeout: 15000 });
  await page.evaluate(() => window.scratchy.ctrl.api.scrollToContent(undefined, { fitToContent: true }));
  const drawn = await page.evaluate(() => window.scratchy.ctrl.api.getSceneElements().filter((e) => e.customData?.scratchy?.diagram).map((e) => e.type));
  expect(!drawn.includes("image") && drawn.filter((t) => t === "arrow").length === 6, `native shapes: ${drawn}`);
  // Fast below Safe.
  const fast = await partOf("node", "Fast"),
    safe = await partOf("node", "Safe");
  await page.mouse.click(5, 5);
  await mouseDrag(fast.sx, fast.sy, fast.sx, fast.sy + (safe.y - fast.y + safe.h) * fast.z);
  await codeMatches(/Safe\n\s+Fast/, "Fast dragged below Safe");
  const kept = await partOf("node", "Fast"),
    safeNow = await partOf("node", "Safe");
  expect(kept.id === fast.id && kept.y > safeNow.y && Math.abs(safeNow.y - fast.y) < 1, `Fast keeps its element and the two swap places: ${JSON.stringify([fast.y, safe.y, kept.y, safeNow.y])}`);
  // An arrow from Timeline to Risks moves Risks, and Budget with it, under Timeline.
  const timeline = await partOf("node", "Timeline"),
    risks = await partOf("node", "Risks");
  await useTool("arrow");
  // Timeline is on the left, where the arrow tool's panel opens: start from its right-hand end.
  await mouseDrag(timeline.ex, timeline.sy, risks.sx, risks.sy);
  await codeMatches(/Timeline\n\s+Risks\n\s+Budget/, "an arrow from Timeline to Risks");
  const edge = await page.evaluate(() => {
    const els = window.scratchy.ctrl.api.getSceneElements();
    const e = els.filter((x) => x.customData?.scratchy?.diagram?.role === "edge" && x.customData.scratchy.diagram.key === "Risks");
    const t = els.find((x) => x.customData?.scratchy?.diagram?.role === "node" && x.customData.scratchy.diagram.key === "Timeline");
    return { n: e.length, stroke: e[0]?.strokeColor, look: e[0]?.customData.scratchy.diagram.look?.strokeColor, from: e[0]?.startBinding?.elementId === t.id };
  });
  expect(edge.n === 1 && edge.from && edge.stroke === edge.look, `one connector, from Timeline, in the branch colour: ${JSON.stringify(edge)}`);
  // "+" on Safe adds a subtopic.
  await useTool("selection");
  const safe2 = await partOf("node", "Safe");
  await page.mouse.click(safe2.cx, safe2.cy);
  await page.getByRole("button", { name: "Add a subtopic to the right" }).click();
  await codeMatches(/Safe\n\s+\[Topic\]/, "+ on Safe");
  const src = await sourceOf("mindmap");
  expect(src === "mindmap\n  root((Plan))\n    Goals\n      Safe\n        [Topic]\n      Fast\n    Timeline\n      Risks\n        Budget", src);
  // Mermaid reads the code the canvas wrote, and the Mermaid tab says the map is linked both ways.
  await page.evaluate(async () => {
    const c = window.scratchy.ctrl, d = c.diagrams()[0];
    await c.updateDiagram(d.diagramId, d.source);
  });
  await openTab("mermaid");
  await page.locator(".exr-msg", { hasText: "Editing the selected mind map" }).waitFor({ timeout: 5000 });
  return `${src.split("\n").length} lines`;
});

await check("org charts: a link drawn to someone replaces their old one, and the chart is laid out again", async () => {
  await page.evaluate(() => window.scratchy.ctrl.setScene({ type: "excalidraw", elements: [] }));
  await page.evaluate(() => window.scratchy.ctrl.template("org"));
  await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.twoWay, null, { timeout: 15000 });
  await page.evaluate(() => window.scratchy.ctrl.api.scrollToContent(undefined, { fitToContent: true }));
  const ops = await partOf("node", "Ops"),
    web = await partOf("node", "Web");
  await useTool("arrow");
  await mouseDrag(ops.sx, ops.sy, web.sx, web.sy);
  await codeMatches(/Ops --> Web/, "an arrow from Ops to Web");
  const src = await sourceOf("flowchart");
  expect(!/Build --> Web/.test(src), src);
  const placed = await page.evaluate(() => {
    const els = window.scratchy.ctrl.api.getSceneElements();
    const at = (k) => els.find((e) => e.customData?.scratchy?.diagram?.role === "node" && e.customData.scratchy.diagram.key === k);
    const edges = els.filter((e) => e.type === "arrow" && e.customData?.scratchy?.diagram?.key?.endsWith("->Web#1"));
    const mid = (e) => e.x + e.width / 2;
    return { web: mid(at("Web")), ops: mid(at("Ops")), below: at("Web").y > at("Ops").y, edges: edges.map((e) => e.customData.scratchy.diagram.key) };
  });
  expect(Math.abs(placed.web - placed.ops) < 1 && placed.below, `Web sits under Operations: ${JSON.stringify(placed)}`);
  expect(placed.edges.length === 1 && placed.edges[0] === "Ops->Web#1", `one link to Web: ${placed.edges}`);
  return src.split("\n").length + " lines";
});

await check("class, ER and state diagrams: native boxes; +, drawn arrows and code edits stay in step", async () => {
  const start = async (id) => {
    await page.evaluate(() => window.scratchy.ctrl.setScene({ type: "excalidraw", elements: [] }));
    await page.evaluate((t) => window.scratchy.ctrl.template(t), id);
    await page.waitForFunction(() => window.scratchy.ctrl.diagrams()[0]?.twoWay, null, { timeout: 15000 });
    await page.evaluate(() => window.scratchy.ctrl.api.scrollToContent(undefined, { fitToContent: true }));
  };
  const plus = async (key, button) => {
    await useTool("selection");
    const box = await partOf("node", key);
    await page.mouse.click(box.cx, box.cy);
    await page.getByRole("button", { name: button }).click();
  };
  // Class: inheritance has hollow triangles; + adds an associated class.
  await start("class");
  const heads = await page.evaluate(() =>
    window.scratchy.ctrl.api.getSceneElements().filter((e) => e.customData?.scratchy?.diagram).map((e) => e.startArrowhead || e.type),
  );
  expect(!heads.includes("image") && heads.filter((h) => h === "triangle_outline").length === 2, `native class boxes: ${heads}`);
  await plus("Circle", "Add a connected class below");
  await codeMatches(/class NewClass\n\s+Circle --> NewClass/, "+ below Circle");
  // A code edit adds a member; the class keeps its box and place.
  const circle = await partOf("node", "Circle");
  await page.evaluate(async () => {
    const c = window.scratchy.ctrl, d = c.diagrams()[0];
    await c.updateDiagram(d.diagramId, d.source.replace("+float radius", "+float radius\n    +area() float"));
  });
  const after = await page.evaluate(() => {
    const els = window.scratchy.ctrl.api.getSceneElements();
    const box = els.find((e) => e.customData?.scratchy?.diagram?.role === "node" && e.customData.scratchy.diagram.key === "Circle");
    return { id: box.id, x: box.x, y: box.y, text: els.find((e) => e.containerId === box.id)?.text };
  });
  expect(after.id === circle.id && Math.abs(after.x - circle.x) < 1 && Math.abs(after.y - circle.y) < 1 && /\+area\(\) float/.test(after.text), JSON.stringify(after));

  // ER: an arrow drawn from ORDER to PRODUCT becomes a one-to-many relationship.
  await start("er");
  const order = await partOf("node", "ORDER"),
    product = await partOf("node", "PRODUCT");
  await useTool("arrow");
  await mouseDrag(order.ex, order.sy, product.sx, product.sy);
  await codeMatches(/ORDER \|\|--o\{ PRODUCT : ""/, "an arrow from ORDER to PRODUCT");

  // State: + adds a state; Mermaid reads what the canvas wrote; the Mermaid tab says it's linked.
  await start("state");
  await plus("Review", "Add a connected state to the right");
  await codeMatches(/\n\s+State\n\s+Review --> State/, "+ beside Review");
  await page.evaluate(async () => {
    const c = window.scratchy.ctrl, d = c.diagrams()[0];
    await c.updateDiagram(d.diagramId, d.source);
  });
  await openTab("mermaid");
  await page.locator(".exr-msg", { hasText: "Editing the selected state diagram" }).waitFor({ timeout: 5000 });
  return "class, er, state";
});

await check("exports PNG and SVG", async () => {
  await openTab("export");
  const png = await download("PNG");
  expect(png.name.endsWith(".png") && png.text.startsWith("\x89PNG"), png.name);
  const svg = await download("SVG");
  expect(svg.name.endsWith(".svg") && svg.text.includes("<svg"), svg.name);
});

await check("exports a self-drawing SVG", async () => {
  await openTab("export");
  const a = await download("Animated SVG");
  const frames = (a.text.match(/@keyframes/g) || []).length;
  expect(frames > 5 && a.text.includes("prefers-reduced-motion"), `${frames} keyframes`);
  return `${frames} keyframes`;
});

await check("saves Obsidian .excalidraw.md that reads back", async () => {
  await openTab("export");
  const md = await download("Obsidian .md");
  const back = JSON.parse(fromObsidian(md.text));
  const n = (await scene()).length;
  expect(back.elements.filter((e) => !e.isDeleted).length === n, `${back.elements.length} vs ${n}`);
});

await check("opens an .excalidraw.md written by R (dropped on the canvas)", async () => {
  const text = readFileSync(fixture, "utf8");
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "plan.excalidraw.md", { type: "text/markdown" }));
    document.querySelector("#app canvas").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, text);
  await page.waitForFunction(() => document.title.startsWith("plan ·"), null, { timeout: 10000 });
  const texts = (await scene()).filter((e) => e.type === "text").map((e) => e.text);
  expect(texts.includes("Ünïcode ✓ text"), texts.join("|"));
});

await check("works offline once loaded", async () => {
  const sw = await page.evaluate(() => navigator.serviceWorker?.ready.then(() => true).catch(() => false));
  if (!sw) return { skip: "no service worker in this browser" };
  // Wait for the worker to finish caching everything in the background.
  const want = await page.evaluate(async () => {
    const src = await (await fetch("sw.js")).text();
    return JSON.parse(src.match(/const CORE = (\[.*?\]);/)[1]).length + JSON.parse(src.match(/const REST = (\[.*?\]);/)[1]).length;
  });
  await page.waitForFunction(async (want) => {
    const keys = await caches.keys();
    const c = keys.length && (await caches.open(keys.find((k) => k.startsWith("scratchy-"))));
    return c && (await c.keys()).length >= want;
  }, want, { timeout: 60000, polling: 500 });
  await context.setOffline(true);
  try {
    await page.reload();
    await ready();
    const els = await page.evaluate(() => window.scratchy.ctrl.mermaid("flowchart LR\n  a --> b").then((x) => x.length));
    expect(els > 0, "Mermaid added nothing");
  } finally {
    await context.setOffline(false);
  }
});

await check("no errors in the page", async () => {
  expect(!errors.length, errors.slice(0, 3).join(" | "));
});

if (shots) await page.screenshot({ path: path.join(shots, `${engine}-final.png`) });
await browser.close();
server.close();
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
