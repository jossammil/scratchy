import test from "node:test";
import assert from "node:assert/strict";
import { parseSequence, plainSequence, sequenceToCode, encodeText, decodeText, arrowStyle, arrowOf } from "../src/core/diagram/sequence.js";
import { layoutSequence, mergeSequence } from "../src/core/diagram/sequence-layout.js";
import { withTag, diagramTag } from "../src/core/diagram/canvas.js";
import { canvasToCode } from "../src/core/diagram/sync.js";
import { UnsupportedEdit } from "../src/core/diagram/flowchart.js";

const SRC = `sequenceDiagram
    %% the checkout
    participant U as User
    participant S as Shop
    U->>S: Add to basket
    S-->>U: Basket updated
    loop Every minute
        S->>Bank: Check payment
        Bank-->>S: Pending
    end
    Note right of Bank: Slow today
    S->>U: Receipt`;

const measure = (text, fs) => {
  const rows = String(text).split("\n");
  return { width: Math.max(...rows.map((r) => r.length)) * fs * 0.55, height: rows.length * fs * 1.25 };
};

// A stand-in for convertToExcalidrawElements: shapes, lines and arrows, with labels as bound text.
let n = 0;
function draw(source, diagramId = "dg_test") {
  const model = parseSequence(source);
  const { skeleton, meta } = layoutSequence(model, { measure, newId: () => `e${++n}` });
  const out = [];
  for (const s of skeleton) {
    const { label, ...rest } = s;
    const points = s.points;
    const e = {
      ...rest,
      width: s.width ?? (points ? Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0])) : measure(s.text, s.fontSize).width),
      height: s.height ?? (points ? Math.max(...points.map((p) => p[1])) - Math.min(...points.map((p) => p[1])) : measure(s.text, s.fontSize).height),
      strokeStyle: s.strokeStyle || "solid",
      isDeleted: false,
      version: 1,
      boundElements: null,
      ...(s.type === "text" ? { originalText: s.text } : {}),
    };
    if (label) e.boundElements = [{ id: `${s.id}_t`, type: "text" }];
    out.push(withTag(e, { diagramId, syntax: "mermaid", type: "sequence", ...(meta.get(s.id) || { key: s.id, role: "decor" }), source, rev: 0 }));
    if (label) {
      const t = { id: `${s.id}_t`, type: "text", text: label.text, originalText: label.text, fontSize: label.fontSize, x: e.x, y: e.y, width: 10, height: 10, containerId: s.id, isDeleted: false, version: 1 };
      out.push(withTag(t, { diagramId, syntax: "mermaid", type: "sequence", key: meta.get(s.id).key, role: "label", source, rev: 0 }));
    }
  }
  return out;
}

const find = (els, role, key) => els.find((e) => !e.isDeleted && diagramTag(e)?.role === role && diagramTag(e).key === key);
const move = (els, id, dx, dy) => els.map((e) => (e.id === id ? { ...e, x: e.x + dx, y: e.y + dy } : e));
const update = (els, id, fn) => els.map((e) => (e.id === id ? fn(e) : e));
const code = (els, source = SRC) => sequenceToCode(els, "dg_test", source)?.source;
const body = (s) => s.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("%%"));

test("reads participants in order, with messages, notes and blocks in source order", () => {
  const m = parseSequence(SRC);
  assert.deepEqual(
    m.participants.map((p) => [p.key, p.label, p.kind]),
    [["U", "User", "participant"], ["S", "Shop", "participant"], ["Bank", "Bank", "participant"]],
  );
  assert.deepEqual(
    m.items.map((it) => `${it.kind}:${it.key}:${it.depth}`),
    ["message:U->S#1:0", "message:S->U#1:0", "open:block#1:0", "message:S->Bank#1:1", "message:Bank->S#1:1", "close:block#1:0", "note:note:Bank#1:0", "message:S->U#2:0"],
  );
  assert.equal(m.items[1].arrow, "-->>");
  assert.equal(m.items[2].label, "Every minute");
  assert.equal(m.items[6].side, "right of");
});

test("code it can't read is an UnsupportedEdit, so the diagram is drawn one way", () => {
  for (const bad of [
    "sequenceDiagram\n  create participant A",
    "sequenceDiagram\n  A->>B: hi; B->>A: ok",
    "sequenceDiagram\n  loop x\n  A->>B: hi",
    "sequenceDiagram\n  A-->>-B: never activated",
    "sequenceDiagram\n  link A: Dashboard @ https://example.com",
    "flowchart TD\n  A --> B",
  ])
    assert.throws(() => parseSequence(bad), UnsupportedEdit, bad);
});

test("text round-trips through Mermaid's entities and line breaks", () => {
  assert.equal(encodeText("a;b #1\nnext"), "a#59;b #35;1<br>next");
  assert.equal(decodeText(encodeText("a;b #1\nnext")), "a;b #1\nnext");
  for (const t of ["->>", "-->>", "->", "-->", "-x", "--x", "-)", "--)", "<<->>", "<<-->>"])
    assert.equal(arrowOf(arrowStyle(t)).arrow, t, t);
});

test("the layout puts participants left to right and items top to bottom, inside their frames", () => {
  const els = draw(SRC);
  const heads = ["U", "S", "Bank"].map((k) => find(els, "node", k));
  assert.ok(heads[0].x + heads[0].width < heads[1].x && heads[1].x + heads[1].width < heads[2].x);
  const ys = ["U->S#1", "S->U#1", "S->Bank#1", "Bank->S#1"].map((k) => find(els, "edge", k).y);
  assert.deepEqual([...ys].sort((a, b) => a - b), ys);
  const frame = find(els, "group", "block#1");
  for (const k of ["S->Bank#1", "Bank->S#1"]) {
    const a = find(els, "edge", k);
    assert.ok(a.y > frame.y && a.y < frame.y + frame.height, k);
  }
  assert.ok(find(els, "edge", "S->U#1").y < frame.y);
  assert.ok(find(els, "note", "note:Bank#1").y > frame.y + frame.height);
  assert.ok(find(els, "decor", "life:Bank"));
});

test("an unchanged drawing gives no new code; moving everything together doesn't either", () => {
  const els = draw(SRC);
  assert.equal(sequenceToCode(els, "dg_test", SRC), null);
  assert.equal(sequenceToCode(els.map((e) => ({ ...e, x: e.x + 300, y: e.y - 80 })), "dg_test", SRC), null);
});

test("dragging a participant sideways reorders the declarations", () => {
  let els = draw(SRC);
  const u = find(els, "node", "U"),
    bank = find(els, "node", "Bank");
  els = move(els, u.id, bank.x - u.x + 200, 0);
  const out = code(els);
  assert.deepEqual(parseSequence(out).participants.map((p) => p.key), ["S", "Bank", "U"]);
  // Messages keep their participants: the arrows still start at U's lifeline.
  assert.deepEqual(plainSequence(parseSequence(out)).items, plainSequence(parseSequence(SRC)).items);
  assert.match(out, /participant S as Shop\n\s+participant Bank\n\s+participant U as User/);
});

test("dragging a message below another moves its line", () => {
  let els = draw(SRC);
  const first = find(els, "edge", "U->S#1"),
    second = find(els, "edge", "S->U#1");
  els = move(els, first.id, 0, second.y - first.y + 10);
  assert.deepEqual(body(code(els)).slice(3, 5), ["S-->>U: Basket updated", "U->>S: Add to basket"]);
});

test("dragging a message into a loop's frame puts it in the loop, indented", () => {
  let els = draw(SRC);
  const msg = find(els, "edge", "S->U#2"),
    inner = find(els, "edge", "S->Bank#1");
  els = move(els, msg.id, 0, inner.y - msg.y + 5);
  const out = code(els);
  assert.match(out, /loop Every minute\n {8}S->>Bank: Check payment\n {8}S->>U: Receipt\n {8}Bank-->>S: Pending\n {4}end/);
});

test("resizing a frame takes in the message below it; deleting a frame unwraps its block", () => {
  let els = draw(SRC);
  const frame = find(els, "group", "block#1"),
    note = find(els, "note", "note:Bank#1");
  const grown = code(update(els, frame.id, (e) => ({ ...e, height: note.y + note.height - e.y + 5 })));
  assert.match(grown, /Pending\n {8}Note right of Bank: Slow today\n {4}end/);
  els = update(els, frame.id, (e) => ({ ...e, isDeleted: true }));
  const out = code(els);
  assert.doesNotMatch(out, /loop|\bend\b/);
  assert.match(out, /\n {4}S->>Bank: Check payment\n {4}Bank-->>S: Pending\n/);
});

test("frames dragged across each other can't be written", () => {
  const src = `sequenceDiagram
    A->>B: one
    loop outer
        A->>B: two
        opt inner
            B->>A: three
        end
    end`;
  let els = draw(src);
  const inner = find(els, "group", "block#2");
  els = update(els, inner.id, (e) => ({ ...e, height: e.height + 200 }));
  assert.throws(() => sequenceToCode(els, "dg_test", src), /blocks that overlap/);
});

test("relabelling edits only the text; a new label for an undeclared participant declares everyone", () => {
  let els = draw(SRC);
  const arrow = find(els, "edge", "S->U#2");
  els = update(els, `${arrow.id}_t`, (t) => ({ ...t, originalText: "Receipt; thanks", text: "Receipt; thanks" }));
  const bank = find(els, "node", "Bank");
  els = update(els, `${bank.id}_t`, (t) => ({ ...t, originalText: "The bank", text: "The bank" }));
  const out = code(els);
  assert.match(out, /\n {4}S->>U: Receipt#59; thanks$/);
  assert.match(out, /participant U as User\n {4}participant S as Shop\n {4}participant Bank as The bank\n/);
});

test("deleting a participant removes its messages and notes", () => {
  let els = draw(SRC);
  els = update(els, find(els, "node", "Bank").id, (e) => ({ ...e, isDeleted: true }));
  const out = code(els);
  assert.doesNotMatch(out, /Bank/);
  // The loop held only Bank's messages, and Mermaid can't draw an empty block.
  assert.doesNotMatch(out, /loop/);
  const kept = "sequenceDiagram\n    loop Idle\n    end\n    A->>B: hi";
  const moved = draw(kept);
  assert.equal(sequenceToCode(moved, "dg_test", kept), null, "a block empty in the code stays");
});

test("an arrow drawn between two lifelines becomes a message; one moved to another lifeline is retargeted", () => {
  let els = draw(SRC);
  const u = find(els, "decor", "life:U"),
    bank = find(els, "decor", "life:Bank");
  const last = find(els, "edge", "S->U#2");
  els = [
    ...els,
    { id: "drawn", type: "arrow", x: bank.x, y: last.y + 40, points: [[0, 0], [u.x - bank.x, 0]], strokeStyle: "dashed", endArrowhead: "arrow", startArrowhead: null, isDeleted: false, boundElements: null },
  ];
  const r = sequenceToCode(els, "dg_test", SRC);
  assert.match(r.source, /S->>U: Receipt\n {4}Bank-->>U:$/);
  assert.deepEqual(r.assign.get("drawn"), { key: "Bank->U#1", role: "edge" });
  // Moving the end of "Add to basket" from Shop's lifeline to the bank's.
  const add = find(els, "edge", "U->S#1");
  els = update(els, add.id, (e) => ({ ...e, points: [[0, 0], [bank.x - e.x, 0]] }));
  assert.match(code(els), /U->>Bank: Add to basket/);
});

test("moving a reply above its request drops the deactivation it no longer has", () => {
  const src = `sequenceDiagram
    A->>+B: request
    B-->>-A: reply`;
  let els = draw(src);
  const req = find(els, "edge", "A->B#1"),
    rep = find(els, "edge", "B->A#1");
  els = move(els, rep.id, 0, req.y - rep.y - 20);
  const out = sequenceToCode(els, "dg_test", src).source;
  // B now speaks first, so the participants are declared to keep A on the left.
  assert.equal(out, "sequenceDiagram\n    participant A\n    participant B\n    B-->>A: reply\n    A->>+B: request");
});

test("the sync writes sequence edits to the code like flowchart edits", () => {
  let els = draw(SRC);
  const first = find(els, "edge", "U->S#1"),
    second = find(els, "edge", "S->U#1");
  els = move(els, first.id, 0, second.y - first.y + 10);
  const r = canvasToCode(els, "dg_test");
  assert.ok(r.source.includes("S-->>U: Basket updated\n    U->>S: Add to basket"));
  assert.equal(r.assign.get(first.id), undefined, "keys stay with their messages");
});

test("a fresh layout over the old keeps ids, colours and the participant row's place", () => {
  const old = draw(SRC).map((e) => ({ ...e, x: e.x + 500, y: e.y + 100 }));
  const shop = find(old, "node", "S");
  const coloured = update(old, shop.id, (e) => ({ ...e, backgroundColor: "#ffc9c9" }));
  const next = SRC.replace("participant U as User\n    participant S as Shop", "participant S as Shop\n    participant U as User");
  const merged = mergeSequence(coloured, draw(next));
  const live = merged.filter((e) => !e.isDeleted);
  const s2 = find(live, "node", "S"),
    u2 = find(live, "node", "U");
  assert.equal(s2.id, shop.id);
  assert.equal(s2.backgroundColor, "#ffc9c9");
  assert.ok(s2.x < u2.x);
  assert.equal(Math.min(s2.x, u2.x), Math.min(...["U", "S", "Bank"].map((k) => find(old, "node", k).x)));
  assert.equal(diagramTag(s2).source, next);
  assert.equal(merged.filter((e) => e.isDeleted).length, 0);
  const label = live.find((e) => e.containerId === s2.id);
  assert.deepEqual(s2.boundElements, [{ id: label.id, type: "text" }]);
});
