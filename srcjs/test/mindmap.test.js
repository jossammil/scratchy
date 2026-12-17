import test from "node:test";
import assert from "node:assert/strict";
import { parseMindmap, plainTree, mindmapToCode } from "../src/core/diagram/mindmap.js";
import { layoutMindmap, mergeMindmap } from "../src/core/diagram/mindmap-layout.js";
import { withTag, diagramTag } from "../src/core/diagram/canvas.js";
import { canvasToCode } from "../src/core/diagram/sync.js";
import { UnsupportedEdit } from "../src/core/diagram/flowchart.js";

const SRC = `mindmap
  root((Launch))
    Research
      Interviews
      ::icon(fa fa-users)
      Survey
    Build[Build it]
      %% the hard part
      App
      Site
    Sell
    Support`;

const measure = (text, fs) => {
  const rows = String(text).split("\n");
  return { width: Math.max(...rows.map((r) => r.length)) * fs * 0.55, height: rows.length * fs * 1.25 };
};

// A stand-in for convertToExcalidrawElements: shapes with bound labels, and arrows bound to both ends.
let n = 0;
function draw(source, diagramId = "dg_mm") {
  const model = parseMindmap(source);
  const { skeleton, meta } = layoutMindmap(model, { measure, newId: () => `m${++n}` });
  const out = [];
  const bound = new Map();
  const bind = (id, entry) => (bound.get(id) || bound.set(id, []).get(id)).push(entry);
  for (const s of skeleton) {
    const { label, start, end, ...rest } = s;
    const e = { ...rest, strokeStyle: s.strokeStyle || "solid", isDeleted: false, version: 1, boundElements: null };
    if (start) {
      e.startBinding = { elementId: start.id, focus: 0, gap: 6 };
      bind(start.id, { id: s.id, type: "arrow" });
    }
    if (end) {
      e.endBinding = { elementId: end.id, focus: 0, gap: 6 };
      bind(end.id, { id: s.id, type: "arrow" });
    }
    if (label) bind(s.id, { id: `${s.id}_t`, type: "text" });
    out.push({ e, s, label });
  }
  const els = [];
  for (const { e, s, label } of out) {
    els.push(withTag({ ...e, boundElements: bound.get(s.id) || null }, { diagramId, syntax: "mermaid", type: "mindmap", ...meta.get(s.id), source, rev: 0 }));
    if (label) {
      const m = measure(label.text, label.fontSize);
      const t = { id: `${s.id}_t`, type: "text", text: label.text, originalText: label.text, fontSize: label.fontSize, x: e.x, y: e.y, ...m, containerId: s.id, isDeleted: false, version: 1 };
      els.push(withTag(t, { diagramId, syntax: "mermaid", type: "mindmap", key: meta.get(s.id).key, role: "label", source, rev: 0 }));
    }
  }
  return els;
}

const find = (els, role, key) => els.find((e) => !e.isDeleted && diagramTag(e)?.role === role && diagramTag(e).key === key);
const update = (els, id, fn) => els.map((e) => (e.id === id ? fn(e) : e));
const moveTo = (els, id, cx, cy) => update(els, id, (e) => ({ ...e, x: cx - e.width / 2, y: cy - e.height / 2 }));
const centre = (e) => [e.x + e.width / 2, e.y + e.height / 2];
const write = (els, source = SRC) => mindmapToCode(els, "dg_mm", source);
const tree = (source) => {
  const m = parseMindmap(source);
  const walk = (t) => (t.children.length ? { [t.label]: t.children.map(walk) } : t.label);
  return walk(plainTree(m.nodes, m.root));
};
const relabel = (els, key, text) => {
  const node = find(els, "node", key);
  const label = els.find((e) => e.containerId === node.id);
  return update(els, label.id, (e) => ({ ...e, text, originalText: text }));
};

test("reads the tree from indentation, with shapes, IDs and decorations", () => {
  const m = parseMindmap(SRC);
  assert.deepEqual(
    m.nodes.map((x) => [x.key, x.label, x.shape, x.parent]),
    [
      ["root", "Launch", "circle", null],
      ["Research", "Research", "default", "root"],
      ["Interviews", "Interviews", "default", "Research"],
      ["Survey", "Survey", "default", "Research"],
      ["Build", "Build it", "rect", "root"],
      ["App", "App", "default", "Build"],
      ["Site", "Site", "default", "Build"],
      ["Sell", "Sell", "default", "root"],
      ["Support", "Support", "default", "root"],
    ],
  );
  assert.equal(m.step, "  ");
  const shapes = parseMindmap("mindmap\n  a[A]\n    b(B)\n    c)C(\n    d))D((\n    e{{E}}\n    (F)\n    \"G\"");
  assert.deepEqual(shapes.nodes.map((x) => x.shape), ["rect", "round", "cloud", "bang", "hexagon", "round", "default"]);
  assert.equal(parseMindmap('mindmap\n  a["x (y)"]').nodes[0].label, "x (y)");
  assert.equal(parseMindmap("mindmap\n  a[one<br>two]").nodes[0].label, "one\ntwo");
  assert.deepEqual(parseMindmap("mindmap\n  A\n    B\n    B").nodes.map((x) => x.key), ["A", "B", "B#2"]);
});

test("code it can't read is an UnsupportedEdit, so the mind map is drawn one way", () => {
  for (const bad of [
    "mindmap\n  A\n  B",
    'mindmap\n  A["`two\nlines`"]',
    "mindmap\n  A(-odd-)",
    "mindmap\n  ::icon(x)\n  A",
    "mindmap root",
  ])
    assert.throws(() => parseMindmap(bad), UnsupportedEdit, bad);
});

test("the layout splits the branches clockwise: first half right, top down; the rest left, bottom up", () => {
  const els = draw(SRC);
  const root = find(els, "node", "root");
  const [rx, ry] = centre(root);
  const at = (k) => centre(find(els, "node", k));
  assert.ok(at("Research")[0] > rx && at("Build")[0] > rx);
  assert.ok(at("Sell")[0] < rx && at("Support")[0] < rx);
  assert.ok(at("Research")[1] < at("Build")[1]);
  assert.ok(at("Support")[1] < at("Sell")[1], "the left side runs bottom up");
  assert.ok(at("Interviews")[0] > at("Research")[0] && at("Interviews")[1] < at("Survey")[1]);
  // Each branch has its colour; the connector to a topic is keyed by the topic.
  assert.notEqual(find(els, "node", "Research").backgroundColor, find(els, "node", "Build").backgroundColor);
  assert.equal(find(els, "node", "App").backgroundColor, find(els, "node", "Build").backgroundColor);
  const edge = find(els, "edge", "App");
  assert.equal(edge.startBinding.elementId, find(els, "node", "Build").id);
  assert.equal(edge.endBinding.elementId, find(els, "node", "App").id);
  assert.equal(ry, root.y + root.height / 2);
});

test("an unchanged drawing gives no new code", () => {
  assert.equal(write(draw(SRC)), null);
});

test("relabelling a topic rewrites only its text, keeping its ID and brackets", () => {
  let els = relabel(draw(SRC), "Build", "Make it");
  let out = write(els);
  assert.ok(out.source.includes("    Build[Make it]\n"));
  assert.equal(out.source.split("\n").filter((l, i) => l !== SRC.split("\n")[i]).length, 1);
  // A topic with no ID takes the new text as its key.
  els = relabel(draw(SRC), "Sell", "Sell (online)");
  assert.throws(() => write(els), UnsupportedEdit, "brackets can't go in a topic with no border");
  els = relabel(draw(SRC), "Sell", "Market");
  out = write(els);
  assert.ok(out.source.includes("    Market\n"));
  const node = find(els, "node", "Sell");
  assert.deepEqual(out.assign.get(node.id), { key: "Market", role: "node", shape: "default", elementType: "rectangle" });
  // Text with brackets is quoted.
  els = relabel(draw(SRC), "Build", "Build (v2)");
  assert.ok(write(els).source.includes('    Build["Build (v2)"]'));
});

test("dragging a subtopic past its sibling reorders the lines, with their decorations", () => {
  let els = draw(SRC);
  const [, sy] = centre(find(els, "node", "Survey"));
  const ix = centre(find(els, "node", "Interviews"))[0];
  els = moveTo(els, find(els, "node", "Interviews").id, ix, sy + 30);
  const out = write(els).source;
  assert.ok(out.includes("      Survey\n      Interviews\n      ::icon(fa fa-users)\n"), out);
});

test("dragging a main branch round the centre reorders the branches clockwise", () => {
  let els = draw(SRC);
  const [rx, ry] = centre(find(els, "node", "root"));
  // Support (left, upper) moved to the top right, before Research.
  els = moveTo(els, find(els, "node", "Support").id, rx + 200, ry - 400);
  assert.deepEqual(tree(write(els).source).Launch.map((x) => (typeof x === "string" ? x : Object.keys(x)[0])), ["Support", "Research", "Build it", "Sell"]);
});

test("connecting a topic to a new parent moves it there, with its subtopics, reindented", () => {
  let els = draw(SRC);
  const edge = find(els, "edge", "Build");
  els = update(els, edge.id, (e) => ({ ...e, startBinding: { ...e.startBinding, elementId: find(els, "node", "Research").id } }));
  const out = write(els).source;
  assert.deepEqual(tree(out), { Launch: [{ Research: ["Interviews", "Survey", { "Build it": ["App", "Site"] }] }, "Sell", "Support"] });
  assert.ok(out.includes("      Build[Build it]\n        %% the hard part\n        App\n        Site"), out);
});

test("an arrow drawn from a topic to another makes it the parent; one drawn the wrong way round is turned", () => {
  let els = draw(SRC);
  const arrow = (from, to) => ({
    id: `a_${from}_${to}`,
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    points: [[0, 0], [10, 10]],
    isDeleted: false,
    version: 1,
    startBinding: { elementId: find(els, "node", from).id, focus: 0, gap: 6 },
    endBinding: { elementId: find(els, "node", to).id, focus: 0, gap: 6 },
  });
  let out = write([...els, arrow("Sell", "Support")]);
  assert.deepEqual(tree(out.source).Launch.at(-1), { Sell: ["Support"] });
  // The old connector to Support is no longer part of the tree.
  const old = find(els, "edge", "Support");
  assert.equal(out.assign.get(old.id).role, "decor");
  assert.deepEqual(out.assign.get("a_Sell_Support"), { key: "Support", role: "edge" });
  // Drawn from a subtopic to its ancestor: the subtopic moves under it instead of making a loop.
  out = write([...els, arrow("App", "root")]);
  const launch = tree(out.source).Launch;
  assert.ok(launch.includes("App"));
  assert.deepEqual(launch.find((x) => x["Build it"]), { "Build it": ["Site"] });
});

test("a shape drawn and connected to a topic becomes a subtopic", () => {
  let els = draw(SRC);
  const sell = find(els, "node", "Sell");
  const box = { id: "new", type: "rectangle", x: sell.x - 300, y: sell.y, width: 120, height: 50, roundness: null, isDeleted: false, version: 1, boundElements: [{ id: "new_t", type: "text" }, { id: "link", type: "arrow" }] };
  const text = { id: "new_t", type: "text", text: "Ads", originalText: "Ads", containerId: "new", x: 0, y: 0, width: 30, height: 20, isDeleted: false, version: 1 };
  const link = { id: "link", type: "arrow", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [1, 1]], isDeleted: false, version: 1, startBinding: { elementId: "new" }, endBinding: { elementId: sell.id } };
  const out = write([...els, box, text, link]);
  assert.ok(out.source.includes("    Sell\n      [Ads]\n    Support"), out.source);
  assert.deepEqual(out.assign.get("new"), { key: "Ads", role: "node", shape: "rect", elementType: "rectangle" });
  assert.deepEqual(out.assign.get("link"), { key: "Ads", role: "edge" });
});

test("deleting a topic moves its subtopics up; the central topic can't be deleted", () => {
  let els = draw(SRC);
  const build = find(els, "node", "Build");
  els = els.map((e) => (e.id === build.id || e.containerId === build.id ? { ...e, isDeleted: true } : e));
  const out = write(els).source;
  assert.deepEqual(tree(out), { Launch: [{ Research: ["Interviews", "Survey"] }, "App", "Site", "Sell", "Support"] });
  assert.ok(!out.includes("hard part"), "the deleted topic's comment goes with it");
  const fresh = draw(SRC),
    root = find(fresh, "node", "root");
  assert.throws(() => write(fresh.map((e) => (e.id === root.id ? { ...e, isDeleted: true } : e))), UnsupportedEdit);
});

test("the sync writes mind map edits to the code like other diagrams", () => {
  const els = relabel(draw(SRC), "Support", "Help");
  const out = canvasToCode(els, "dg_mm");
  assert.ok(out.source.includes("    Help"));
  const bad = canvasToCode(relabel(draw(SRC), "Support", "Help [24/7]"), "dg_mm");
  assert.match(bad.error, /can't be written/);
});

test("a fresh layout over the old keeps ids and the user's colours, holding the centre in place", () => {
  const before = draw(SRC);
  const root = find(before, "node", "root");
  const moved = before.map((e) => ({ ...e, x: e.x + 500, y: e.y + 300 }));
  const coloured = update(moved, find(moved, "node", "Sell").id, (e) => ({ ...e, backgroundColor: "#ffc9c9" }));
  const next = "mindmap\n  root((Launch))\n    Research\n    Build[Build it]\n      App\n    Sell\n    Support\n    Hire";
  const merged = mergeMindmap(coloured, draw(next)).filter((e) => !e.isDeleted);
  const r2 = find(merged, "node", "root");
  assert.equal(r2.id, root.id);
  assert.deepEqual(centre(r2), centre(find(coloured, "node", "root")));
  assert.equal(find(merged, "node", "Sell").backgroundColor, "#ffc9c9", "a colour the user chose stays");
  // Hire takes a branch colour from the layout; Support, which moved sides, takes its new one.
  assert.equal(find(merged, "node", "Support").backgroundColor, find(draw(next), "node", "Support").backgroundColor);
  assert.ok(!find(merged, "node", "Interviews"));
  // Connectors are bound to the kept shapes.
  const edge = find(merged, "edge", "App");
  assert.equal(edge.startBinding.elementId, find(merged, "node", "Build").id);
  assert.ok(find(merged, "node", "App").boundElements.some((b) => b.id === edge.id));
});

test("a connector drawn by hand takes its branch's colour once it joins; text is never left invisible", () => {
  const els = draw(SRC);
  const support = find(els, "edge", "Support");
  // As tagged by the sync after an arrow was drawn: no `look` yet, the user's black stroke.
  const drawn = withTag({ ...support, strokeColor: "#1e1e1e" }, { ...diagramTag(support), look: undefined });
  const label = find(els, "label", "Sell");
  const hidden = { ...label, strokeColor: "transparent" };
  const merged = mergeMindmap(
    els.map((e) => (e.id === support.id ? drawn : e.id === label.id ? hidden : e)),
    draw(SRC),
  );
  const fresh = draw(SRC);
  assert.equal(merged.find((e) => e.id === support.id).strokeColor, find(fresh, "edge", "Support").strokeColor);
  assert.notEqual(merged.find((e) => e.id === label.id).strokeColor, "transparent");
});
