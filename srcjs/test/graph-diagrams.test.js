import test from "node:test";
import assert from "node:assert/strict";
import { parseClass, layoutClass, classToCode } from "../src/core/diagram/class.js";
import { parseEr, layoutEr, erToCode } from "../src/core/diagram/er.js";
import { parseState, layoutState, stateToCode, START_KEY, END_KEY } from "../src/core/diagram/state.js";
import { layered } from "../src/core/diagram/graph-layout.js";
import { withTag, diagramTag, mergeDiagram } from "../src/core/diagram/canvas.js";
import { canvasToCode, syncDrawing, TWO_WAY, STEPPED } from "../src/core/diagram/sync.js";
import { UnsupportedEdit } from "../src/core/diagram/flowchart.js";
import { TEMPLATES } from "../src/core/diagram/templates.js";

const measure = (text, fs) => {
  const rows = String(text).split("\n");
  return { width: Math.max(...rows.map((r) => r.length)) * fs * 0.55, height: rows.length * fs * 1.25 };
};

const LAYOUT = { class: [parseClass, layoutClass], er: [parseEr, layoutEr], state: [parseState, layoutState] };

// A stand-in for convertToExcalidrawElements: shapes with bound labels, and arrows bound to both ends.
let n = 0;
function draw(type, source, diagramId = "dg") {
  const [parse, layout] = LAYOUT[type];
  const { skeleton, meta } = layout(parse(source), { measure, fontSize: 20, newId: () => `${type}${++n}` });
  const bound = new Map();
  const bind = (id, entry) => (bound.get(id) || bound.set(id, []).get(id)).push(entry);
  const parts = skeleton.map((s) => {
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
    return { e, s, label };
  });
  const tag = { diagramId, syntax: "mermaid", type, source, rev: 0 };
  const els = [];
  for (const { e, s, label } of parts) {
    els.push(withTag({ ...e, boundElements: bound.get(s.id) || null }, { ...tag, ...meta.get(s.id) }));
    if (label) {
      const m = measure(label.text, label.fontSize);
      const top = label.verticalAlign === "top";
      const t = {
        id: `${s.id}_t`,
        type: "text",
        text: label.text,
        originalText: label.text,
        fontSize: label.fontSize,
        textAlign: label.textAlign || "center",
        verticalAlign: label.verticalAlign || "middle",
        x: top ? e.x + 5 : e.x + (e.width || 0) / 2 - m.width / 2,
        y: top ? e.y + 5 : e.y + (e.height || 0) / 2 - m.height / 2,
        ...m,
        containerId: s.id,
        isDeleted: false,
        version: 1,
      };
      els.push(withTag(t, { ...tag, key: meta.get(s.id).key, role: "label" }));
    }
  }
  return els;
}

const find = (els, role, key) => els.find((e) => !e.isDeleted && diagramTag(e)?.role === role && diagramTag(e).key === key);
const update = (els, id, fn) => els.map((e) => (e.id === id ? fn(e) : e));
const relabel = (els, role, key, text) => {
  const host = find(els, role, key);
  const label = els.find((e) => e.containerId === host.id && !e.isDeleted);
  return update(els, label.id, (e) => ({ ...e, text, originalText: text }));
};
const remove = (els, ids) => {
  const gone = new Set(ids);
  return els.map((e) => (gone.has(e.id) || gone.has(e.containerId) ? { ...e, isDeleted: true } : e));
};
// A box and an arrow drawn by hand from `fromId` to it.
function sketch(els, fromId, text, { type = "rectangle", startArrowhead = null, endArrowhead = "arrow", strokeStyle = "solid", x = 900, y = 900 } = {}) {
  const box = { id: `box_${text || "x"}`, type, x, y, width: 160, height: 60, isDeleted: false, version: 1, boundElements: [], strokeStyle: "solid" };
  const arrow = {
    id: `arrow_${text || "x"}`,
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    points: [[0, 0], [10, 10]],
    startArrowhead,
    endArrowhead,
    strokeStyle,
    isDeleted: false,
    version: 1,
    startBinding: { elementId: fromId, focus: 0, gap: 6 },
    endBinding: { elementId: box.id, focus: 0, gap: 6 },
  };
  box.boundElements.push({ id: arrow.id, type: "arrow" });
  const out = [...els.map((e) => (e.id === fromId ? { ...e, boundElements: [...(e.boundElements || []), { id: arrow.id, type: "arrow" }] } : e)), box, arrow];
  if (text) {
    box.boundElements.push({ id: `${box.id}_t`, type: "text" });
    out.push({ id: `${box.id}_t`, type: "text", text, originalText: text, containerId: box.id, x, y, width: 50, height: 25, isDeleted: false, version: 1 });
  }
  return out;
}
const connect = (els, fromId, toId, look = {}) => {
  const arrow = {
    id: `link_${fromId}_${toId}`,
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    points: [[0, 0], [10, 10]],
    startArrowhead: null,
    endArrowhead: "arrow",
    strokeStyle: "solid",
    isDeleted: false,
    version: 1,
    startBinding: { elementId: fromId, focus: 0, gap: 6 },
    endBinding: { elementId: toId, focus: 0, gap: 6 },
    ...look,
  };
  return [
    ...els.map((e) => (e.id === fromId || e.id === toId ? { ...e, boundElements: [...(e.boundElements || []), { id: arrow.id, type: "arrow" }] } : e)),
    arrow,
  ];
};

// ---------------------------------------------------------------- layout

test("the layered layout puts links downhill, cuts crossings and bends long links round boxes", () => {
  const nodes = ["A", "B", "C", "D"].map((key) => ({ key, w: 100, h: 50 }));
  const { pos, waypoints } = layered(nodes, [
    { from: "A", to: "B" },
    { from: "B", to: "C" },
    { from: "A", to: "C" },
    { from: "C", to: "A" },
    { from: "D", to: "C" },
  ]);
  assert.ok(pos.get("A").y < pos.get("B").y && pos.get("B").y < pos.get("C").y, "ranks follow the links, a loop back is ignored");
  assert.equal(pos.get("D").y, pos.get("B").y, "a source sits just above what it feeds");
  assert.ok(waypoints.get(2)?.length === 1, "A->C skips a rank, so it gets a waypoint");
  const boxes = [...pos.values()];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      assert.ok(Math.abs(boxes[i].x - boxes[j].x) >= 100 || Math.abs(boxes[i].y - boxes[j].y) >= 50, "no boxes overlap");
  const side = layered(nodes.slice(0, 2), [{ from: "A", to: "B" }], { dir: "LR" }).pos;
  assert.ok(side.get("A").x < side.get("B").x && side.get("A").y === side.get("B").y, "LR flows left to right");
});

// ---------------------------------------------------------------- class

const CLASS = `classDiagram
  %% animals
  class Animal {
    <<abstract>>
    +String name
    +eat() void
  }
  Animal <|-- Duck
  Animal <|-- Fish
  Duck : +swim()
  Duck : +quack()
  Zoo "1" o-- "many" Animal : houses
  Fish ..> Water : needs
  style Fish fill:#f9f`;

test("reads classes, members, annotations and every kind of relationship", () => {
  const m = parseClass(CLASS);
  const by = new Map(m.nodes.map((x) => [x.key, x]));
  assert.deepEqual([...by.keys()], ["Animal", "Duck", "Fish", "Zoo", "Water"]);
  assert.deepEqual(by.get("Animal").annotations, ["abstract"]);
  assert.deepEqual(by.get("Animal").members, ["+String name", "+eat() void"]);
  assert.deepEqual(by.get("Duck").members, ["+swim()", "+quack()"]);
  assert.equal(by.get("Fish").refs.length, 1, "the style line belongs to Fish");
  assert.deepEqual(
    m.edges.map((e) => [e.key, e.startMark, e.endMark, e.dashed, e.label, e.card1, e.card2]),
    [
      ["Animal->Duck#1", "triangle", null, false, "", "", ""],
      ["Animal->Fish#1", "triangle", null, false, "", "", ""],
      ["Zoo->Animal#1", "aggregation", null, false, "houses", "1", "many"],
      ["Fish->Water#1", null, "arrow", true, "needs", "", ""],
    ],
  );
  for (const bad of ["classDiagram\n  note for Duck \"hi\"", "classDiagram\n  namespace Pond {\n  }", "classDiagram\n  Duck ~~~ Fish"])
    assert.throws(() => parseClass(bad), UnsupportedEdit, bad);
});

test("draws classes as boxes with their members, parents above children", () => {
  const els = draw("class", CLASS);
  const animal = find(els, "node", "Animal"),
    duck = find(els, "node", "Duck");
  assert.ok(animal.y + animal.height <= duck.y, "the parent class is above");
  const text = els.find((e) => e.containerId === animal.id);
  assert.equal(text.text, "«abstract»\nAnimal\n+String name\n+eat() void");
  assert.equal(text.textAlign, "left");
  const inherit = find(els, "edge", "Animal->Duck#1");
  assert.equal(inherit.startArrowhead, "triangle_outline");
  assert.equal(inherit.endArrowhead, null);
  const houses = find(els, "edge", "Zoo->Animal#1");
  assert.equal(houses.startArrowhead, "diamond_outline");
  assert.equal(els.find((e) => e.containerId === houses.id).text, "1 · houses · many");
  assert.equal(find(els, "edge", "Fish->Water#1").strokeStyle, "dashed");
  assert.equal(classToCode(els, "dg", CLASS), null, "an untouched drawing changes nothing");
});

test("class edits on the canvas: members, renames, arrowheads, deletions and new classes", () => {
  const els = draw("class", CLASS);
  // Members typed into a block keep the block, its comments and annotation.
  let r = classToCode(relabel(els, "node", "Animal", "«abstract»\nAnimal\n+String name\n+int legs\n+eat() void"), "dg", CLASS);
  assert.match(r.source, /class Animal \{\n    <<abstract>>\n    \+String name\n    \+int legs\n    \+eat\(\) void\n  \}/);
  // Colon members stay colon members.
  r = classToCode(relabel(els, "node", "Duck", "Duck\n+swim()\n+fly()"), "dg", CLASS);
  assert.match(r.source, /Duck : \+swim\(\)\n  Duck : \+fly\(\)\n/);
  assert.doesNotMatch(r.source, /quack/);
  // A new name renames the class everywhere, and its tags follow.
  r = classToCode(relabel(els, "node", "Fish", "Trout"), "dg", CLASS);
  assert.match(r.source, /Animal <\|-- Trout\n/);
  assert.match(r.source, /Trout \.\.> Water : needs/);
  assert.match(r.source, /style Trout fill/);
  assert.equal(r.assign.get(find(els, "node", "Fish").id).key, "Trout");
  assert.equal(r.assign.get(find(els, "edge", "Animal->Fish#1").id).key, "Animal->Trout#1");
  // A filled diamond makes it composition; the cardinalities stay.
  const houses = find(els, "edge", "Zoo->Animal#1");
  r = classToCode(update(els, houses.id, (e) => ({ ...e, startArrowhead: "diamond" })), "dg", CLASS);
  assert.match(r.source, /Zoo "1" \*-- "many" Animal : houses/);
  // A relabelled relationship keeps its cardinalities, whether or not they were left in the text.
  r = classToCode(relabel(els, "edge", "Zoo->Animal#1", "1 · keeps · many"), "dg", CLASS);
  assert.match(r.source, /Zoo "1" o-- "many" Animal : keeps/);
  r = classToCode(relabel(els, "edge", "Zoo->Animal#1", "keeps"), "dg", CLASS);
  assert.match(r.source, /Zoo "1" o-- "many" Animal : keeps/);
  // Deleting a class takes its lines, links and styles with it.
  const fish = find(els, "node", "Fish");
  r = classToCode(remove(els, [fish.id, find(els, "edge", "Animal->Fish#1").id, find(els, "edge", "Fish->Water#1").id]), "dg", CLASS);
  assert.doesNotMatch(r.source, /Fish/);
  assert.match(r.source, /class Water\n?/, "Water, only mentioned by a removed link, is declared");
  // A box drawn and joined by an arrow becomes a class with an association.
  r = classToCode(sketch(els, find(els, "node", "Duck").id, "Egg\n+hatch()"), "dg", CLASS);
  assert.match(r.source, /class Egg \{\n    \+hatch\(\)\n  \}\n  Duck --> Egg\n?$/);
  assert.equal(r.assign.get("box_Egg\n+hatch()").key, "Egg");
  // Two classes can't share a name.
  assert.throws(() => classToCode(relabel(els, "node", "Fish", "Duck"), "dg", CLASS), UnsupportedEdit);
});

test("a class diagram edited in code keeps the boxes where the user put them", () => {
  const els = draw("class", CLASS);
  const duck = find(els, "node", "Duck");
  const moved = update(els, duck.id, (e) => ({ ...e, x: e.x + 300, y: e.y + 40 }));
  const next = CLASS.replace("Duck : +quack()", "Duck : +quack()\n  Duck : +dive()").replace("Fish ..> Water : needs", "Fish ..> Water : needs\n  Duck <|-- Mallard");
  const merged = mergeDiagram(moved.filter((e) => diagramTag(e)), draw("class", next)).filter((e) => !e.isDeleted);
  const kept = find(merged, "node", "Duck");
  assert.equal(kept.id, duck.id);
  assert.equal(kept.x, duck.x + 300, "the moved class stays put, top left held");
  assert.equal(kept.y, duck.y + 40);
  const label = merged.find((e) => e.containerId === kept.id);
  assert.equal(label.text, "Duck\n+swim()\n+quack()\n+dive()");
  assert.equal(label.y, kept.y + 5, "member text starts at the top");
  assert.ok(find(merged, "node", "Mallard"), "a new class is drawn");
  assert.equal(find(merged, "edge", "Duck->Mallard#1").startArrowhead, "triangle_outline");
});

// ---------------------------------------------------------------- ER

const ER = `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE-ITEM : contains
  CUSTOMER }|..|{ DELIVERY-ADDRESS : uses
  CUSTOMER {
    string name
    string custNumber PK
  }
  ORDER {
    int orderNumber PK
  }`;

test("reads and draws entities, attributes and crow's-foot relationships", () => {
  const m = parseEr(ER);
  assert.deepEqual(m.nodes.map((x) => [x.key, x.attributes]), [
    ["CUSTOMER", ["string name", "string custNumber PK"]],
    ["ORDER", ["int orderNumber PK"]],
    ["LINE-ITEM", []],
    ["DELIVERY-ADDRESS", []],
  ]);
  assert.deepEqual(m.edges.map((e) => [e.key, e.left, e.right, e.dashed, e.label]), [
    ["CUSTOMER->ORDER#1", "one", "many", false, "places"],
    ["ORDER->LINE-ITEM#1", "one", "oneMany", false, "contains"],
    ["CUSTOMER->DELIVERY-ADDRESS#1", "oneMany", "oneMany", true, "uses"],
  ]);
  const els = draw("er", ER);
  const places = find(els, "edge", "CUSTOMER->ORDER#1");
  assert.deepEqual([places.startArrowhead, places.endArrowhead], ["crowfoot_one", "crowfoot_many"]);
  assert.equal(els.find((e) => e.containerId === find(els, "node", "CUSTOMER").id).text, "CUSTOMER\nstring name\nstring custNumber PK");
  assert.equal(erToCode(els, "dg", ER), null);
});

test("ER edits on the canvas: attributes, cardinalities, labels and new entities", () => {
  const els = draw("er", ER);
  let r = erToCode(relabel(els, "node", "ORDER", "ORDER\nint orderNumber PK\ndate placed"), "dg", ER);
  assert.match(r.source, /ORDER \{\n    int orderNumber PK\n    date placed\n  \}/);
  r = erToCode(relabel(els, "node", "LINE-ITEM", "LINE-ITEM\nint qty"), "dg", ER);
  assert.match(r.source, /LINE-ITEM \{\n    int qty\n  \}/);
  const places = find(els, "edge", "CUSTOMER->ORDER#1");
  r = erToCode(update(els, places.id, (e) => ({ ...e, endArrowhead: "circle_outline", strokeStyle: "dashed" })), "dg", ER);
  assert.match(r.source, /CUSTOMER \|\|\.\.o\| ORDER : places/);
  r = erToCode(relabel(els, "edge", "CUSTOMER->ORDER#1", "puts in"), "dg", ER);
  assert.match(r.source, /CUSTOMER \|\|--o\{ ORDER : "puts in"/);
  r = erToCode(sketch(els, find(els, "node", "ORDER").id, "INVOICE"), "dg", ER);
  assert.match(r.source, /INVOICE\n  ORDER \|\|--o\{ INVOICE : ""$/);
});

// ---------------------------------------------------------------- state

const STATE = `stateDiagram-v2
  [*] --> Still
  Still --> Moving : push
  Moving --> Still
  Moving --> Crash
  state "Crashed hard" as Crash
  state check <<choice>>
  Crash --> check
  check --> [*] : if fixed
  Still : Not moving`;

test("reads states, descriptions, choices and the start and end", () => {
  const m = parseState(STATE);
  assert.deepEqual(m.nodes.map((x) => [x.key, x.shape, x.label]), [
    [START_KEY, "start", ""],
    ["Still", "state", "Not moving"],
    ["Moving", "state", "Moving"],
    ["Crash", "state", "Crashed hard"],
    ["check", "choice", ""],
    [END_KEY, "end", ""],
  ]);
  assert.deepEqual(m.edges.map((e) => [e.key, e.label]), [
    ["[*]->Still#1", ""],
    ["Still->Moving#1", "push"],
    ["Moving->Still#1", ""],
    ["Moving->Crash#1", ""],
    ["Crash->check#1", ""],
    ["check->[*]end#1", "if fixed"],
  ]);
  for (const bad of ["stateDiagram-v2\n  state Big {\n    A --> B\n  }", "stateDiagram-v2\n  note right of A : hi"])
    assert.throws(() => parseState(bad), UnsupportedEdit, bad);
});

test("draws states with a start dot on top, and writes canvas edits back", () => {
  const els = draw("state", STATE);
  const start = find(els, "node", START_KEY),
    still = find(els, "node", "Still");
  assert.equal(start.type, "ellipse");
  assert.ok(start.y < still.y, "the start comes first");
  assert.equal(find(els, "node", "check").type, "diamond");
  assert.equal(els.find((e) => e.containerId === find(els, "node", "Crash").id).text, "Crashed hard");
  assert.equal(stateToCode(els, "dg", STATE), null);

  let r = stateToCode(relabel(els, "node", "Still", "Parked"), "dg", STATE);
  assert.match(r.source, /Still : Parked$/);
  r = stateToCode(relabel(els, "node", "Crash", "Wrecked"), "dg", STATE);
  assert.match(r.source, /state "Wrecked" as Crash/);
  r = stateToCode(relabel(els, "node", "Moving", "On the move"), "dg", STATE);
  assert.match(r.source, /Moving : On the move/);
  r = stateToCode(relabel(els, "edge", "Still->Moving#1", "shove"), "dg", STATE);
  assert.match(r.source, /Still --> Moving : shove/);
  r = stateToCode(sketch(els, find(els, "node", "Moving").id, "Braking hard"), "dg", STATE);
  assert.match(r.source, /Braking_hard : Braking hard\n  Moving --> Braking_hard$/);
  r = stateToCode(connect(els, find(els, "node", "Moving").id, find(els, "node", END_KEY).id), "dg", STATE);
  assert.match(r.source, /Moving --> \[\*\]$/);
  r = stateToCode(remove(els, [find(els, "edge", "Moving->Crash#1").id]), "dg", STATE);
  assert.doesNotMatch(r.source, /Moving --> Crash/);
  assert.throws(() => stateToCode(connect(els, still.id, start.id), "dg", STATE), UnsupportedEdit, "nothing can lead into the start");
});

test("class, ER and state diagrams are two-way and take new steps", () => {
  for (const t of ["class", "er", "state"]) {
    assert.ok(TWO_WAY.has(t) && STEPPED.has(t), t);
  }
  const els = draw("class", CLASS);
  const r = canvasToCode(relabel(els, "node", "Fish", "Trout"), "dg");
  assert.match(r.source, /Animal <\|-- Trout/);
  const synced = syncDrawing(relabel(els, "node", "Fish", "Trout"));
  assert.equal(diagramTag(synced.find((e) => e.id === find(els, "node", "Fish").id)).key, "Trout");
});

test("the class, data model and state templates read with these readers", () => {
  for (const [id, type] of [["class", "class"], ["er", "er"], ["state", "state"]]) {
    const code = TEMPLATES.find((t) => t.id === id).mermaid;
    const els = draw(type, code);
    assert.ok(els.filter((e) => diagramTag(e).role === "node").length >= 3, id);
    assert.equal(canvasToCode(els, "dg"), null, `${id} reads back unchanged`);
  }
});
