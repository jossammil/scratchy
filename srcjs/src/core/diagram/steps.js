// New flowchart steps: where a step goes, what it is called and how it is
// tagged. Pure, so it can be tested; the editor (mount.jsx) turns the plan
// into Excalidraw elements and the drawing-to-code sync writes the code.
import { diagramTag, diagramsIn, keyFor } from "./canvas.js";
import { parseFlowchart } from "./flowchart.js";
import { topicShapeFor } from "./mindmap.js";

/** The drag-and-drop type of a palette shape; its data is the step kind. */
export const STEP_MIME = "application/x-scratchy-step";

/** The shapes the palette offers, as Mermaid shapes and the Excalidraw shapes that draw them. */
export const STEP_KINDS = [
  { kind: "process", text: "Step", name: "Process", shape: "square", type: "rectangle", width: 150, height: 64 },
  { kind: "decision", text: "Decision", name: "Decision", shape: "diamond", type: "diamond", width: 220, height: 120 },
  { kind: "terminal", text: "Start", name: "Start / end", shape: "stadium", type: "rectangle", round: true, width: 150, height: 60 },
  { kind: "data", text: "Data", name: "Data", shape: "lean_right", type: "rectangle", width: 150, height: 64 },
  { kind: "database", text: "Database", name: "Database", shape: "cylinder", type: "rectangle", width: 140, height: 70 },
  { kind: "subroutine", text: "Subroutine", name: "Subroutine", shape: "subroutine", type: "rectangle", width: 150, height: 64 },
  { kind: "connector", text: "Join", name: "Connector", shape: "circle", type: "ellipse", width: 80, height: 80 },
];
export const stepKind = (kind) => STEP_KINDS.find((k) => k.kind === kind) || STEP_KINDS[0];

const BOX_LABEL = { mindmap: "Topic", class: "NewClass", er: "ENTITY", state: "State" };
const shapeFor = (type, k) =>
  type === "mindmap"
    ? topicShapeFor(k.type, k.round)
    : type === "class"
      ? "class"
      : type === "er"
        ? "entity"
        : type === "state"
          ? (k.kind === "decision" ? "choice" : "state")
          : k.shape;

const SIDES = { right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] };
const GAP = 80;

/** The way a flowchart's code says it flows, as a side: LR right, TD down… */
export function flowSide(source) {
  const m = /^\s*(?:flowchart|graph|direction)\s+(TB|TD|BT|RL|LR)\b/m.exec(source || "");
  return { LR: "right", RL: "left", BT: "up" }[m?.[1]] || "down";
}

/** A diagram for new steps when there is none: an empty top-down flowchart. */
export const EMPTY_FLOWCHART = "flowchart TD";

const box = (e) => ({ x: e.x, y: e.y, right: e.x + (e.width || 0), bottom: e.y + (e.height || 0) });
const overlaps = (a, b, margin = 24) =>
  a.x < b.right + margin && b.x < a.right + margin && a.y < b.bottom + margin && b.y < a.bottom + margin;

/**
 * Plans a new step. Give `fromId` to connect it after that shape (on `side`,
 * or the way the diagram flows), or `at: { x, y }` for where it goes. Its
 * diagram is `diagramId`, the diagram `fromId` belongs to, or a new one
 * (`newDiagramId`). Returns { diagramId, isNew, key, label, kind, frame:
 * { x, y, width, height }, tag, style, fromId, side }.
 */
export function placeStep(elements, { diagramId, fromId, side, at, kind = "process", label, newDiagramId }) {
  const live = elements.filter((e) => !e.isDeleted);
  const byId = new Map(live.map((e) => [e.id, e]));
  const from = fromId ? byId.get(fromId) : null;
  diagramId ||= diagramTag(from)?.diagramId;
  const d = diagramId ? diagramsIn(live).get(diagramId) : null;
  const isNew = !d;
  if (isNew) diagramId = diagramId || newDiagramId();
  const source = d?.source ?? EMPTY_FLOWCHART;
  const type = d?.type ?? "flowchart";
  // Classes and entities are plain boxes; a state is rounded, or a choice.
  const k =
    type === "class" || type === "er"
      ? stepKind("process")
      : type === "state"
        ? kind === "decision"
          ? { ...stepKind("decision"), width: 60, height: 60 }
          : { ...stepKind("process"), round: true }
        : stepKind(kind);
  label ||= BOX_LABEL[type] || k.text;
  // Keys already used, in the code and on the canvas.
  const taken = new Set();
  try {
    for (const n of parseFlowchart(source).nodes) taken.add(n.key);
  } catch {
    /* code the parser can't read still has its tagged keys */
  }
  for (const e of live) if (diagramTag(e)?.diagramId === diagramId) taken.add(diagramTag(e).key);
  const key = keyFor(label, taken);
  // A class or entity is known by its name, which must be new.
  if (type === "class" || type === "er") label = key;
  if (type === "state" && k.kind === "decision") label = "";

  const { width, height } = k;
  let cx, cy;
  side ||= flowSide(source);
  if (from) {
    const [dx, dy] = SIDES[side] || SIDES.down;
    const fcx = from.x + from.width / 2,
      fcy = from.y + from.height / 2;
    cx = fcx + dx * (from.width / 2 + GAP + width / 2);
    cy = fcy + dy * (from.height / 2 + GAP + height / 2);
  } else {
    cx = at?.x ?? 0;
    cy = at?.y ?? 0;
  }
  // Step aside, alternately one way then the other, until the spot is free.
  const SKIP = new Set(["text", "arrow", "line", "frame", "magicframe"]);
  const others = live.filter((e) => !SKIP.has(e.type) && e.id !== from?.id);
  const [px, py] = side === "left" || side === "right" ? [0, height + 40] : [width + 40, 0];
  let frame = { x: cx - width / 2, y: cy - height / 2, width, height };
  for (let i = 1; i < 12 && others.some((o) => overlaps(box(frame), box(o))); i++) {
    const n = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    frame = { ...frame, x: cx - width / 2 + px * n, y: cy - height / 2 + py * n };
  }

  // A new step looks like the one it follows.
  const style = from
    ? Object.fromEntries(
        ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "roughness", "opacity"]
          .filter((p) => from[p] !== undefined)
          .map((p) => [p, from[p]]),
      )
    : {};
  const base = d
    ? { syntax: "mermaid", type: d.type, source: d.source, rev: d.rev ?? 0 }
    : { syntax: "mermaid", type: "flowchart", source, rev: 0 };
  return {
    diagramId,
    isNew,
    key,
    label,
    kind: k,
    frame,
    side,
    fromId: from?.id || null,
    frameId: from?.frameId ?? null,
    groupIds: from ? (from.groupIds || []).filter((g) => !g.startsWith("doublecircle_")) : [],
    style,
    tag: { diagramId, ...base, key, role: "node", shape: shapeFor(base.type, k), elementType: k.type },
  };
}

/** The flowchart node shape a point is on, if any (for drops). */
export function nodeAt(elements, x, y) {
  const hits = elements.filter(
    (e) =>
      !e.isDeleted &&
      diagramTag(e)?.role === "node" &&
      x >= e.x &&
      x <= e.x + e.width &&
      y >= e.y &&
      y <= e.y + e.height,
  );
  return hits.at(-1) || null;
}
