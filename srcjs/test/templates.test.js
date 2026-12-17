import test from "node:test";
import assert from "node:assert/strict";
import { parseFlowchart, patchFlowchart, plainModel } from "../src/core/diagram/flowchart.js";
import { modelFromCanvas } from "../src/core/diagram/canvas.js";
import { arrange, layoutHint } from "../src/core/diagram/arrange.js";
import {
  TEMPLATES,
  templateMarkdown,
  tableSkeleton,
  selectionForTemplate,
  templateItem,
  isTemplateItem,
  savedTemplates,
  instantiate,
} from "../src/core/diagram/templates.js";

const tag = (diagramId, key, role, extra = {}) => ({
  customData: { scratchy: { diagram: { diagramId, syntax: "mermaid", type: "flowchart", key, role, source: "", rev: 0, ...extra } } },
});
const box = (id, key, x, y, extra = {}) => ({
  id, type: "rectangle", x, y, width: 120, height: 60, isDeleted: false, boundElements: [{ id: `${id}t`, type: "text" }],
  ...tag("d", key, "node", { shape: "square", elementType: "rectangle" }), ...extra,
});
const label = (id, x, y, text) => ({
  id: `${id}t`, type: "text", x: x + 10, y: y + 20, width: 100, height: 20, text, originalText: text, containerId: id, isDeleted: false,
  ...tag("d", text, "label"),
});
const arrow = (id, from, to, key) => ({
  id, type: "arrow", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [1, 1]], isDeleted: false,
  startBinding: { elementId: from, focus: 0, gap: 6 }, endBinding: { elementId: to, focus: 0, gap: 6 },
  ...tag("d", key, "edge"),
});

test("every built-in flowchart template parses, and its layout hint survives a canvas edit", () => {
  for (const t of TEMPLATES.filter((t) => t.mermaid?.startsWith("flowchart"))) {
    const m = parseFlowchart(t.mermaid);
    assert.ok(m.nodes.length >= 3, `${t.id} has nodes`);
    assert.deepEqual(m.opaque, [], `${t.id} has nothing this editor can't read`);
  }
  const cycle = TEMPLATES.find((t) => t.id === "cycle").mermaid;
  assert.equal(layoutHint(cycle), "cycle");
  assert.equal(layoutHint(TEMPLATES.find((t) => t.id === "swimlanes").mermaid), "lanes");
  assert.equal(layoutHint("flowchart LR\n  %% scratchy-layout: spiral\n  A --> B"), null);
  // Renaming a step on the canvas keeps the hint line.
  const m = plainModel(parseFlowchart(cycle));
  m.nodes.find((n) => n.key === "Do").label = "Try it";
  const next = patchFlowchart(cycle, m);
  assert.match(next, /%% scratchy-layout: cycle/);
  assert.match(next, /Do\[Try it\]/);
});

test("a cycle puts its steps on a circle with arrows bowing outward", () => {
  const keys = ["Plan", "Do", "Check", "Act"];
  const els = keys.flatMap((k, i) => [box(`n${i}`, k, i * 200, 0), label(`n${i}`, i * 200, 0, k)]);
  keys.forEach((k, i) => els.push(arrow(`a${i}`, `n${i}`, `n${(i + 1) % 4}`, `${k}->${keys[(i + 1) % 4]}#1`)));
  const model = parseFlowchart(TEMPLATES.find((t) => t.id === "cycle").mermaid);
  const out = arrange(els, "cycle", model);
  const byId = new Map(out.map((e) => [e.id, e]));
  const c = (id) => [byId.get(id).x + 60, byId.get(id).y + 30];
  const [px, py] = c("n0"), [dx, dy] = c("n1"), [cx2, cy2] = c("n2"), [ax, ay] = c("n3");
  // Plan at the top, Do to the right, Check at the bottom, Act to the left.
  assert.ok(py < dy && py < ay && cy2 > dy && cy2 > ay, "top and bottom");
  assert.ok(dx > px && ax < px && Math.abs(cx2 - px) < 1, "right and left");
  // Labels ride with their shapes.
  assert.equal(byId.get("n1t").x - byId.get("n1").x, 10);
  // Arrows are re-bound, bowed (three points), and bow away from the middle.
  const a = byId.get("a0");
  assert.equal(a.points.length, 3);
  const mid = [a.x + a.points[1][0], a.y + a.points[1][1]];
  const centre = [(px + cx2) / 2, (py + cy2) / 2];
  const chordMid = [(px + dx) / 2, (py + dy) / 2];
  assert.ok(Math.hypot(mid[0] - centre[0], mid[1] - centre[1]) > Math.hypot(chordMid[0] - centre[0], chordMid[1] - centre[1]), "bows outward");
  // The canvas still reads back as the same flowchart.
  const back = modelFromCanvas(out, "d").model;
  assert.deepEqual(back.edges.map((e) => `${e.from}->${e.to}`).sort(), ["Act->Plan", "Check->Act", "Do->Check", "Plan->Do"]);
});

test("swimlanes stack subgraphs as full-width lanes, steps in flow order", () => {
  const model = parseFlowchart(TEMPLATES.find((t) => t.id === "swimlanes").mermaid);
  const lane = (id, key, x, y) => ({
    id, type: "rectangle", x, y, width: 300, height: 200, isDeleted: false, boundElements: [{ id: `${id}t`, type: "text" }],
    ...tag("d", key, "group"),
  });
  const laneLabel = (id, text) => ({ id: `${id}t`, type: "text", x: 0, y: 0, width: 80, height: 20, text, containerId: id, isDeleted: false, ...tag("d", text, "label") });
  const els = [
    lane("g1", "Customer", 0, 0), laneLabel("g1", "Customer"),
    lane("g2", "Shop", 400, 0), laneLabel("g2", "Shop"),
    box("o", "Order", 20, 20), box("p", "Pay", 20, 120), box("k", "Pack", 420, 20), box("s", "Send", 420, 120),
    arrow("e1", "o", "p", "Order->Pay#1"), arrow("e2", "k", "s", "Pack->Send#1"), arrow("e3", "p", "k", "Pay->Pack#1"),
  ];
  const out = new Map(arrange(els, "lanes", model).map((e) => [e.id, e]));
  const g1 = out.get("g1"), g2 = out.get("g2");
  assert.equal(g1.x, g2.x);
  assert.equal(g1.width, g2.width);
  assert.equal(g2.y, g1.y + g1.height, "lanes stack with no gap");
  const inside = (n, g) => n.y >= g.y && n.y + n.height <= g.y + g.height && n.x >= g.x && n.x + n.width <= g.x + g.width;
  assert.ok(inside(out.get("o"), g1) && inside(out.get("p"), g1), "customer steps in the customer lane");
  assert.ok(inside(out.get("k"), g2) && inside(out.get("s"), g2), "shop steps in the shop lane");
  const xs = ["o", "p", "k", "s"].map((id) => out.get(id).x);
  assert.deepEqual([...xs].sort((a, b) => a - b), xs, "left to right in flow order");
  assert.equal(out.get("g1t").x, g1.x + 14, "lane label at the left");
});

test("templates as Markdown, and a table drawn as labelled boxes", () => {
  assert.match(templateMarkdown(TEMPLATES[0]), /^```mermaid\nflowchart LR\n[\s\S]*\n```$/);
  const table = TEMPLATES.find((t) => t.id === "table");
  assert.equal(templateMarkdown(table), "| Option | Cost | Effort |\n| --- | --- | --- |\n| A | Low | High |\n| B | Medium | Medium |\n| C | High | Low |");
  const sk = tableSkeleton(table.table, { x: 10, y: 20, groupId: "g" });
  assert.equal(sk.length, 12);
  assert.deepEqual([sk[0].x, sk[0].y, sk[0].label.text], [10, 20, "Option"]);
  assert.deepEqual([sk[11].x, sk[11].y, sk[11].label.text], [10 + 2 * 170, 20 + 3 * 52, "Low"]);
  assert.ok(sk.every((s) => s.groupIds[0] === "g"));
});

test("a saved template keeps what belongs to the selection and comes back as fresh copies", () => {
  const els = [
    box("a", "A", 0, 0, { groupIds: ["grp"] }), label("a", 0, 0, "A"),
    box("b", "B", 200, 0), label("b", 200, 0, "B"),
    arrow("e", "a", "b", "A->B#1"),
    { id: "lone", type: "ellipse", x: 900, y: 900, width: 10, height: 10, isDeleted: false },
    { id: "gone", type: "rectangle", x: 0, y: 0, width: 1, height: 1, isDeleted: true },
  ];
  assert.throws(() => selectionForTemplate(els, []), /Select the shapes/);
  // Selecting a label brings its box; selecting a box brings its label.
  const picked = selectionForTemplate(els, ["at", "b", "e", "gone"]);
  assert.deepEqual(picked.map((e) => e.id).sort(), ["a", "at", "b", "bt", "e"]);

  const item = templateItem(picked, "  Two steps ", { id: "t1", created: 5 });
  assert.equal(item.name, "Two steps");
  assert.ok(isTemplateItem(item));
  assert.equal(isTemplateItem({ elements: [els[5]] }), false, "ordinary library items aren't templates");
  assert.deepEqual(savedTemplates([{ id: "x", elements: [els[5]] }, item, { ...item, id: "t2", created: 9 }]).map((i) => i.id), ["t2", "t1"]);

  let n = 0;
  const copy = instantiate(item.elements, { newId: () => `id${++n}`, newDiagramId: () => "dg_new" });
  const byOld = new Map(item.elements.map((e, i) => [e.id, copy[i]]));
  const a = byOld.get("a"), at = byOld.get("at"), e = byOld.get("e"), b = byOld.get("b");
  assert.ok(copy.every((c) => !item.elements.some((o) => o.id === c.id)), "all new IDs");
  assert.equal(at.containerId, a.id);
  assert.deepEqual(a.boundElements, [{ id: at.id, type: "text" }]);
  assert.equal(e.startBinding.elementId, a.id);
  assert.equal(e.endBinding.elementId, b.id);
  assert.notEqual(a.groupIds[0], "grp");
  assert.ok(copy.every((c) => !c.customData?.scratchy?.template), "template mark removed");
  assert.ok(copy.filter((c) => c.customData?.scratchy?.diagram).every((c) => c.customData.scratchy.diagram.diagramId === "dg_new"));
  // The copy reads back as its own two-step flowchart.
  assert.deepEqual(modelFromCanvas(copy, "dg_new").model.edges.map((x) => `${x.from}->${x.to}`), ["A->B"]);
});

// An org chart: Lead over Design, Build and Ops; Build over Web and Data.
const ORG = TEMPLATES.find((t) => t.id === "org").mermaid;
const orgDrawing = () => {
  const keys = ["Lead", "Design", "Build", "Ops", "Web", "Data"];
  const els = keys.flatMap((k, i) => [box(`n${k}`, k, i * 50, i * 40), label(`n${k}`, i * 50, i * 40, k)]);
  const links = [["Lead", "Design"], ["Lead", "Build"], ["Lead", "Ops"], ["Build", "Web"], ["Build", "Data"]];
  for (const [a, b] of links) els.push(arrow(`a${a}${b}`, `n${a}`, `n${b}`, `${a}->${b}#1`));
  return els.map((e) => ({ ...e, customData: { scratchy: { diagram: { ...e.customData.scratchy.diagram, source: ORG } } } }));
};

test("an org chart is a tree: each level a row, parents centred over their reports", () => {
  assert.equal(layoutHint(ORG), "tree");
  const out = arrange(orgDrawing(), "tree", parseFlowchart(ORG));
  const at = new Map(out.map((e) => [e.id, e]));
  const cx = (k) => at.get(`n${k}`).x + 60,
    y = (k) => at.get(`n${k}`).y;
  assert.ok(y("Lead") < y("Design") && y("Design") === y("Build") && y("Build") === y("Ops") && y("Ops") < y("Web") && y("Web") === y("Data"));
  assert.ok(cx("Design") < cx("Build") && cx("Build") < cx("Ops") && cx("Web") < cx("Data"));
  assert.equal(cx("Build"), (cx("Web") + cx("Data")) / 2);
  assert.ok(Math.abs(cx("Lead") - (cx("Design") + cx("Ops")) / 2) < 1);
  // No two boxes in a row overlap; arrows follow.
  assert.ok(at.get("nDesign").x + 120 <= at.get("nBuild").x);
  assert.equal(at.get("aBuildWeb").startBinding.elementId, "nBuild");
});

test("in an org chart a new link to someone replaces their old one; the drawing is laid out again", async () => {
  const { canvasToCode, syncDrawing } = await import("../src/core/diagram/sync.js");
  const { rearrange } = await import("../src/core/diagram/arrange.js");
  const els = [...orgDrawing(), { ...arrow("drawn", "nOps", "nWeb", "x"), customData: undefined }];
  const out = canvasToCode(els, "d");
  assert.ok(/Ops --[->] Web/.test(out.source) && !/Build --[->] Web/.test(out.source), out.source);
  assert.deepEqual(out.remove, ["aBuildWeb"]);
  const next = syncDrawing(els);
  assert.equal(next.find((e) => e.id === "aBuildWeb").isDeleted, true);
  const placed = rearrange(next, "d", ORG);
  const at = new Map(placed.map((e) => [e.id, e]));
  assert.equal(at.get("nWeb").x + 60, at.get("nOps").x + 60, "Web now sits under Ops");
  // Outside a tree, a second link is just another link.
  const plain = orgDrawing().map((e) => ({ ...e, customData: { scratchy: { diagram: { ...e.customData.scratchy.diagram, source: ORG.replace("    %% scratchy-layout: tree\n", "") } } } }));
  const both = canvasToCode([...plain, { ...arrow("drawn", "nOps", "nWeb", "x"), customData: undefined }], "d");
  assert.ok(/Ops --[->] Web/.test(both.source) && /Build --[->] Web/.test(both.source), both.source);
});
