import test from "node:test";
import assert from "node:assert/strict";
import {
  parseFlowchart,
  patchFlowchart,
  plainModel,
  printFlowchart,
  encodeLabel,
  linkSource,
  UnsupportedEdit,
  sameModel,
} from "../src/core/diagram/flowchart.js";

const SRC = `flowchart LR
    %% a comment that must survive
    A[Start] --> B{Is it ok?}
    B -->|yes| C(Done)
    B -- no --> D[[Retry]] -.-> A
    classDef warn fill:#f96
    class D warn
    style C fill:#bfb`;

const edit = (source, fn) => {
  const m = plainModel(parseFlowchart(source));
  fn(m);
  return patchFlowchart(source, m);
};

test("reads nodes, shapes, labels and links in source order", () => {
  const m = parseFlowchart(SRC);
  assert.equal(m.direction, "LR");
  assert.deepEqual(
    m.nodes.map((n) => [n.key, n.label, n.shape]),
    [
      ["A", "Start", "square"],
      ["B", "Is it ok?", "diamond"],
      ["C", "Done", "round"],
      ["D", "Retry", "subroutine"],
    ],
  );
  assert.deepEqual(
    m.edges.map((e) => [e.key, e.label, e.stroke, e.head]),
    [
      ["A->B#1", "", "normal", "arrow"],
      ["B->C#1", "yes", "normal", "arrow"],
      ["B->D#1", "no", "normal", "arrow"],
      ["D->A#1", "", "dotted", "arrow"],
    ],
  );
  const g = parseFlowchart("graph TD\n  subgraph one [First part]\n    x --- y\n  end\n  y ==> z((Z))");
  assert.deepEqual(g.groups.map((x) => [x.key, x.label, x.members]), [["one", "First part", ["x", "y"]]]);
  assert.deepEqual(g.edges.map((e) => [e.stroke, e.head]), [["normal", "none"], ["thick", "arrow"]]);
  assert.equal(g.nodes.find((n) => n.key === "z").shape, "circle");
});

test("renames and reshapes in place, keeping everything else", () => {
  const out = edit(SRC, (m) => {
    m.nodes.find((n) => n.key === "B").label = "Looks right?";
    m.nodes.find((n) => n.key === "C").shape = "stadium";
  });
  assert.equal(
    out,
    SRC.replace("B{Is it ok?}", "B{Looks right?}").replace("C(Done)", "C([Done])"),
  );
});

test("adds nodes and links at the end, defining new nodes where first used", () => {
  const out = edit(SRC, (m) => {
    m.nodes.push({ key: "E", label: "Ship (v2)", shape: "round" });
    m.edges.push({ key: "C->E#1", from: "C", to: "E", label: "", stroke: "normal", head: "arrow", tail: "none" });
    m.nodes.push({ key: "F", label: "F", shape: "square" });
  });
  assert.ok(out.startsWith(SRC.split("\n").slice(0, 8).join("\n")));
  assert.match(out, /\n {4}C --> E\("Ship \(v2\)"\)\n {4}F$/);
  assert.equal(parseFlowchart(out).nodes.find((n) => n.key === "E").label, "Ship (v2)");
});

test("removing a link splits its chain; removing a node drops its links and styles", () => {
  const cut = edit(SRC, (m) => {
    m.edges = m.edges.filter((e) => e.key !== "B->D#1");
  });
  assert.match(cut, /\n {4}D\[\[Retry\]\] -\.-> A\n/);
  assert.doesNotMatch(cut, /-- no -->/);
  const dropped = edit(SRC, (m) => {
    m.nodes = m.nodes.filter((n) => n.key !== "C");
    m.edges = m.edges.filter((e) => e.from !== "C" && e.to !== "C");
  });
  assert.doesNotMatch(dropped, /\bC\b/);
  assert.doesNotMatch(dropped, /style/);
  assert.match(dropped, /%% a comment that must survive/);
  const gone = edit(SRC, (m) => {
    m.nodes = m.nodes.filter((n) => n.key !== "D");
    m.edges = m.edges.filter((e) => e.from !== "D" && e.to !== "D");
  });
  assert.doesNotMatch(gone, /class D|Retry/);
});

test("link labels and styles change in place", () => {
  const out = edit(SRC, (m) => {
    const e = m.edges.find((x) => x.key === "B->C#1");
    e.label = "ok";
    e.stroke = "thick";
  });
  assert.match(out, /B ==>\|ok\| C\(Done\)/);
  assert.equal(linkSource({ head: "none" }), "---");
  assert.equal(linkSource({ stroke: "dotted" }), "-.->");
  assert.equal(linkSource({ stroke: "dotted", head: "none" }), "-.-");
  assert.equal(linkSource({ tail: "arrow", label: "both" }), "<-->|both|");
});

test("labels are quoted when they hold syntax", () => {
  assert.equal(encodeLabel("Plain words"), "Plain words");
  assert.equal(encodeLabel("Two\nlines"), '"Two<br>lines"');
  assert.equal(encodeLabel('Say "hi" [now]'), '"Say #quot;hi#quot; [now]"');
});

test("refuses edits it can't make safely", () => {
  assert.throws(() => parseFlowchart("sequenceDiagram\n A->>B: hi"), UnsupportedEdit);
  assert.throws(() => parseFlowchart("flowchart TD\n A & B --> C"), UnsupportedEdit);
  const styled = "flowchart TD\n A --> B\n linkStyle 0 stroke:red";
  assert.throws(
    () => edit(styled, (m) => m.edges.push({ key: "B->A#1", from: "B", to: "A", label: "", stroke: "normal", head: "arrow", tail: "none" })),
    UnsupportedEdit,
  );
  // Label-only edits are still fine with linkStyle.
  assert.match(edit(styled, (m) => (m.nodes[0].label = "Go")), /A\[Go\] --> B/);
});

test("printed flowcharts read back as the same model", () => {
  const model = {
    direction: "TD",
    nodes: [
      { key: "a", label: "First step", shape: "stadium" },
      { key: "b", label: "Choose", shape: "diamond" },
      { key: "c", label: "c", shape: "square" },
      { key: "lonely", label: "On its own", shape: "square" },
    ],
    edges: [
      { key: "a->b#1", from: "a", to: "b", label: "", stroke: "normal", head: "arrow", tail: "none" },
      { key: "b->c#1", from: "b", to: "c", label: "yes", stroke: "dotted", head: "arrow", tail: "none" },
    ],
  };
  const src = printFlowchart(model);
  assert.ok(sameModel(plainModel(parseFlowchart(src)), plainModel(model)), src);
});

import { modelFromCanvas, mergeDiagram, diagramsIn, withTag, keyFor, diagramTag } from "../src/core/diagram/canvas.js";
import { canvasToCode, syncDrawing, diagramType } from "../src/core/diagram/sync.js";

// A drawn flowchart: A[Start] --> B{Ok?}, as the converter tags it.
const FLOW = "flowchart TD\n    A[Start] --> B{Ok?}";
const tag = (e, t) => withTag(e, { diagramId: "d1", syntax: "mermaid", type: "flowchart", source: FLOW, rev: 0, ...t });
const shape = (id, type, x, y, key, label, extra = {}) => [
  tag({ id, type, x, y, width: 120, height: 60, boundElements: [{ id: `${id}-t`, type: "text" }], version: 1, ...extra }, { key, role: "node", shape: type === "diamond" ? "diamond" : "square", elementType: type }),
  tag({ id: `${id}-t`, type: "text", x: x + 10, y: y + 20, width: 100, height: 20, text: label, originalText: label, containerId: id, version: 1 }, { key, role: "label" }),
];
const arrow = (id, from, to, key, extra = {}) =>
  tag({ id, type: "arrow", x: 0, y: 0, width: 10, height: 10, points: [[0, 0], [10, 10]], startBinding: { elementId: from }, endBinding: { elementId: to }, endArrowhead: "arrow", strokeWidth: 2, strokeStyle: "solid", version: 1, ...extra }, { key, role: "edge" });
const drawn = () => [...shape("a", "rectangle", 0, 0, "A", "Start"), ...shape("b", "diamond", 0, 200, "B", "Ok?"), arrow("ab", "a", "b", "A->B#1")];

test("the drawing reads back as its flowchart; renames and new connected steps become code", () => {
  const els = drawn();
  assert.equal(diagramType(FLOW), "flowchart");
  assert.equal(diagramType("---\ntitle: x\n---\nsequenceDiagram\n A->>B: hi"), "sequence");
  assert.equal(canvasToCode(els, "d1"), null, "unchanged drawing, no new code");
  // Rename B on the canvas, and connect a new hand-drawn shape to it.
  els.find((e) => e.id === "b-t").originalText = "Looks ok?";
  els.push(
    { id: "c", type: "rectangle", x: 0, y: 400, width: 120, height: 60, boundElements: [{ id: "c-t", type: "text" }] },
    { id: "c-t", type: "text", text: "Ship it", originalText: "Ship it", containerId: "c" },
    { id: "bc", type: "arrow", startBinding: { elementId: "b" }, endBinding: { elementId: "c" }, endArrowhead: "arrow", strokeWidth: 2, strokeStyle: "solid", points: [[0, 0], [0, 100]] },
    { id: "loose", type: "rectangle", x: 500, y: 0, width: 50, height: 50 },
  );
  const result = canvasToCode(els, "d1");
  assert.equal(result.source, "flowchart TD\n    A[Start] --> B{Looks ok?}\n    B --> Ship_it[Ship it]");
  assert.deepEqual(Object.fromEntries(result.assign), {
    c: { key: "Ship_it", role: "node" },
    "c-t": { key: "Ship_it", role: "label" },
    bc: { key: "B->Ship_it#1", role: "edge" },
  });
  const synced = syncDrawing(els);
  assert.equal(diagramsIn(synced).get("d1").source, result.source);
  assert.equal(diagramTag(synced.find((e) => e.id === "c")).key, "Ship_it");
  assert.equal(diagramTag(synced.find((e) => e.id === "loose")), null, "unconnected shapes stay out");
  assert.equal(syncDrawing(synced), null, "a synced drawing is stable");
});

test("deleting an arrow or node on the canvas removes it from the code; unsupported code is reported", () => {
  const noLink = drawn().filter((e) => e.id !== "ab");
  assert.equal(canvasToCode(noLink, "d1").source, "flowchart TD\n    A[Start]\n    B{Ok?}");
  const dashed = drawn().map((e) => (e.id === "ab" ? { ...e, strokeStyle: "dashed", endArrowhead: null } : e));
  assert.match(canvasToCode(dashed, "d1").source, /A\[Start\] -\.- B\{Ok\?\}/);
  const styled = drawn().map((e) =>
    diagramTag(e) ? withTag(e, { ...diagramTag(e), source: `${FLOW}\n    linkStyle 0 stroke:red` }) : e,
  );
  const r = canvasToCode(styled.filter((e) => e.id !== "ab"), "d1");
  assert.match(r.error, /linkStyle/);
  const flagged = syncDrawing(styled.filter((e) => e.id !== "ab"));
  assert.match(diagramTag(flagged.find((e) => e.id === "a")).error, /linkStyle/);
});

test("merging new code keeps moved nodes, swaps shapes in place and places new nodes by the layout", () => {
  const els = drawn().map((e) => (e.id === "a" ? { ...e, x: 300, y: 50, strokeColor: "#e03131" } : e));
  // Fresh conversion of: A[Begin] --> B((Ok?)) --> C[New]  (laid out at the origin)
  const ftag = (e, t) => withTag(e, { diagramId: "d1", type: "flowchart", source: "new", rev: 0, ...t });
  const fresh = [
    ftag({ id: "fa", type: "rectangle", x: 0, y: 0, width: 120, height: 60, boundElements: [{ id: "fa-t", type: "text" }] }, { key: "A", role: "node" }),
    ftag({ id: "fa-t", type: "text", x: 10, y: 20, width: 90, height: 20, text: "Begin", originalText: "Begin", containerId: "fa" }, { key: "A", role: "label" }),
    ftag({ id: "fb", type: "ellipse", x: 0, y: 200, width: 80, height: 80, boundElements: [] }, { key: "B", role: "node" }),
    ftag({ id: "fc", type: "rectangle", x: 0, y: 400, width: 120, height: 60, boundElements: [] }, { key: "C", role: "node" }),
    ftag({ id: "fab", type: "arrow", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [0, 1]], startBinding: { elementId: "fa" }, endBinding: { elementId: "fb" } }, { key: "A->B#1", role: "edge" }),
    ftag({ id: "fbc", type: "arrow", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [0, 1]], startBinding: { elementId: "fb" }, endBinding: { elementId: "fc" } }, { key: "B->C#1", role: "edge" }),
  ];
  const out = mergeDiagram(els, fresh);
  const live = out.filter((e) => !e.isDeleted),
    get = (id) => live.find((e) => e.id === id);
  assert.equal(get("a").x, 300, "moved node stays");
  assert.equal(get("a").strokeColor, "#e03131", "styled node keeps its style");
  assert.equal(get("a-t").originalText, "Begin", "label updated");
  assert.equal(get("b").type, "ellipse", "shape swapped in place, same id");
  assert.equal(get("ab").startBinding.elementId, "a");
  assert.ok(get("fc"), "new node added");
  // B's centre moved by the median offset of kept nodes, so C sits below it.
  assert.ok(get("fc").y > get("b").y);
  assert.equal(get("fbc").startBinding.elementId, "b");
  assert.equal(get("fbc").endBinding.elementId, "fc");
  assert.deepEqual(get("b").boundElements.map((x) => x.id).sort(), ["ab", "fbc"]);
  assert.ok(out.find((e) => e.id === "b-t").isDeleted, "label dropped when the new code has none");
});

test("keys made from labels are valid, unique Mermaid IDs", () => {
  const taken = new Set(["Start"]);
  assert.equal(keyFor("Start", taken), "Start2");
  assert.equal(keyFor("end", taken), "end_");
  assert.equal(keyFor("Café menu!", taken), "Cafe_menu");
  assert.equal(keyFor("", taken), "step");
});

import { placeStep, flowSide, nodeAt } from "../src/core/diagram/steps.js";
import { routeArrow, bendFor } from "../src/core/diagram/canvas.js";

test("new steps go the way the diagram flows, step aside from what is there, and join the code", () => {
  assert.equal(flowSide("flowchart LR\n A"), "right");
  assert.equal(flowSide("graph BT"), "up");
  assert.equal(flowSide("flowchart TD"), "down");
  const els = drawn(); // A at (0,0), B diamond at (0,200), both 120 × 60, TD
  const p = placeStep(els, { fromId: "b", kind: "process" });
  assert.equal(p.diagramId, "d1");
  assert.equal(p.side, "down");
  assert.equal(p.key, "Step");
  assert.deepEqual(p.tag, { diagramId: "d1", syntax: "mermaid", type: "flowchart", source: FLOW, rev: 0, key: "Step", role: "node", shape: "square", elementType: "rectangle" });
  assert.equal(p.frame.x + p.frame.width / 2, 60, "centred under B");
  assert.ok(p.frame.y >= 260 + 80, "a gap below B");
  // Below A is B, so a step added below A steps aside.
  const q = placeStep(els, { fromId: "a", side: "down", kind: "decision" });
  assert.ok(q.frame.x > 120 || q.frame.x + q.frame.width < 0, JSON.stringify(q.frame));
  assert.equal(q.tag.shape, "diamond");
  // Keys avoid ones in use.
  assert.equal(placeStep(els, { fromId: "a", label: "A" }).key, "A2");
  // No diagram: a new flowchart.
  const n = placeStep([], { kind: "database", at: { x: 10, y: 10 }, newDiagramId: () => "dnew" });
  assert.equal(n.isNew, true);
  assert.equal(n.diagramId, "dnew");
  assert.equal(n.tag.source, "flowchart TD");
  assert.equal(n.tag.shape, "cylinder");
  // A placed step becomes code through the usual sync.
  const node = withTag({ id: "s", type: "rectangle", ...p.frame, boundElements: [{ id: "bs", type: "arrow" }] }, p.tag);
  const arrow = routeArrow({ id: "bs", type: "arrow", endArrowhead: "arrow", strokeWidth: 2, strokeStyle: "solid" }, els.find((e) => e.id === "b"), node);
  const synced = syncDrawing([...els, node, arrow]);
  assert.equal(diagramsIn(synced).get("d1").source, `${FLOW}\n    B --> Step`);
  const db = withTag({ id: "x", type: "rectangle", x: 500, y: 0, width: 140, height: 70 }, { ...n.tag, diagramId: "d1", source: FLOW, key: "Database" });
  assert.match(diagramsIn(syncDrawing([...els, db])).get("d1").source, /Database\[\(Database\)\]$/);
  assert.equal(nodeAt(els, 60, 230)?.id, "b");
  assert.equal(nodeAt(els, 500, 500), null);
});

test("arrows between the same two shapes bow apart; sharp and rounded boxes write back", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(bendFor), [0, 40, -40, 80, -80]);
  const a = { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 50 },
    b = { id: "b", type: "rectangle", x: 300, y: 0, width: 100, height: 50 };
  const straight = routeArrow({ id: "r" }, a, b),
    bowed = routeArrow({ id: "r" }, a, b, 40);
  assert.equal(straight.points.length, 2);
  assert.equal(bowed.points.length, 3);
  assert.ok(Math.abs(bowed.y + bowed.points[1][1] - (25 + 40)) < 1e-9, "bows 40 px to one side");
  // Merging code that adds a second link between kept nodes bows it.
  const ftag = (e, t) => withTag(e, { diagramId: "d1", type: "flowchart", source: "x", rev: 0, ...t });
  const fresh = [
    ftag({ id: "fa", type: "rectangle", x: 0, y: 0, width: 120, height: 60, boundElements: [] }, { key: "A", role: "node" }),
    ftag({ id: "fb", type: "diamond", x: 0, y: 200, width: 120, height: 60, boundElements: [] }, { key: "B", role: "node" }),
    ftag({ id: "f1", type: "arrow", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [0, 1]], startBinding: { elementId: "fa" }, endBinding: { elementId: "fb" } }, { key: "A->B#1", role: "edge" }),
    ftag({ id: "f2", type: "arrow", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [0, 1]], startBinding: { elementId: "fb" }, endBinding: { elementId: "fa" } }, { key: "B->A#1", role: "edge" }),
  ];
  const out = mergeDiagram(drawn(), fresh).filter((e) => !e.isDeleted);
  assert.equal(out.find((e) => e.id === "ab").points.length, 2, "kept link untouched");
  assert.equal(out.find((e) => e.id === "f2").points.length, 3, "new link between the same pair bows");
  // Rounding a square box, or squaring a stadium, changes its Mermaid shape.
  const els = drawn().map((e) => (e.id === "a" ? { ...e, roundness: { type: 3 } } : e));
  assert.match(canvasToCode(els, "d1").source, /A\(Start\)/);
});
