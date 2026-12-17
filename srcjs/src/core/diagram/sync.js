// Keeping a diagram's code and drawing in step, drawing to code. Pure, so the
// workspace can call it while saving without loading the editor; code to
// drawing (codeToCanvas) is in mermaid.js because it needs Mermaid.
import { diagramsIn, diagramTag, modelFromCanvas, retag } from "./canvas.js";
import { parseFlowchart, patchFlowchart, plainModel, sameModel, UnsupportedEdit } from "./flowchart.js";
import { parseSequence, sequenceToCode } from "./sequence.js";
import { parseMindmap, mindmapToCode } from "./mindmap.js";
import { parseClass, classToCode } from "./class.js";
import { parseEr, erToCode } from "./er.js";
import { parseState, stateToCode } from "./state.js";
import { layoutHint } from "./arrange.js";

/** Which kind of Mermaid diagram some code is, from its first keyword. */
export function diagramType(code) {
  const lines = String(code || "").split("\n");
  let i = 0;
  if (/^\s*---\s*$/.test(lines[0] || "")) {
    i = 1;
    while (i < lines.length && !/^\s*---\s*$/.test(lines[i])) i++;
    i++;
  }
  for (; i < lines.length; i++) {
    const line = lines[i].replace(/%%.*$/, "").trim();
    if (!line) continue;
    const word = line.split(/\s+/)[0];
    if (/^(flowchart|graph)$/.test(word)) return "flowchart";
    if (word === "sequenceDiagram") return "sequence";
    if (word === "classDiagram" || word === "classDiagram-v2") return "class";
    if (word === "erDiagram") return "er";
    if (/^stateDiagram/.test(word)) return "state";
    if (word === "mindmap") return "mindmap";
    return word;
  }
  return "unknown";
}

/** Diagram types whose drawing edits are written back to the code. */
export const TWO_WAY = new Set(["flowchart", "sequence", "mindmap", "class", "er", "state"]);
/** Diagram types that steps from the shape palette and the "+" handles join. */
export const STEPPED = new Set(["flowchart", "mindmap", "class", "er", "state"]);
/** Diagram types laid out again from their code after a change on the canvas. */
export const RELAID = new Set(["sequence", "mindmap"]);

// Readers and writers for the diagram types drawn from their code alone.
const NATIVE = {
  sequence: { parse: parseSequence, toCode: sequenceToCode },
  mindmap: { parse: parseMindmap, toCode: mindmapToCode },
  class: { parse: parseClass, toCode: classToCode },
  er: { parse: parseEr, toCode: erToCode },
  state: { parse: parseState, toCode: stateToCode },
};

const cantWrite = (error) => ({
  error: `This change can't be written to the Mermaid code (it uses ${error.message}). Edit the code instead.`,
});

/**
 * The code a drawing now shows for diagram `diagramId`, if the drawing changed
 * it. Returns null when nothing changed, { source, assign } for new code (and
 * tags for shapes and arrows that joined), or { error } when the change can't
 * be written to the code.
 */
export function canvasToCode(elements, diagramId) {
  const d = diagramsIn(elements).get(diagramId);
  if (!d || !TWO_WAY.has(d.type) || typeof d.source !== "string") return null;
  const native = NATIVE[d.type];
  if (native) {
    // A diagram drawn one way (code this editor can't read) has no node shapes.
    if (!d.elements.some((e) => diagramTag(e)?.role === "node")) return null;
    try {
      return native.toCode(elements, diagramId, d.source);
    } catch (error) {
      if (!(error instanceof UnsupportedEdit)) throw error;
      // Code that no longer reads (edited elsewhere) is left alone.
      try {
        native.parse(d.source);
      } catch {
        return null;
      }
      return cantWrite(error);
    }
  }
  let before;
  try {
    before = plainModel(parseFlowchart(d.source));
  } catch {
    return null;
  }
  let { model, assign } = modelFromCanvas(elements, diagramId);
  let remove = [];
  if (layoutHint(d.source) === "tree") ({ model, remove } = oneParent(model, before, elements, diagramId));
  if (sameModel(before, model)) return assign.size || remove.length ? { source: d.source, assign, remove } : null;
  try {
    return { source: patchFlowchart(d.source, model), assign, remove };
  } catch (error) {
    if (!(error instanceof UnsupportedEdit)) throw error;
    return cantWrite(error);
  }
}

/**
 * In a tree (an org chart), a step has one parent: a link drawn to a step
 * that has one replaces the old link. Returns { model, remove } where remove
 * lists the arrows of the links dropped.
 */
function oneParent(model, before, elements, diagramId) {
  const had = new Set(before.edges.map((e) => `${e.from}->${e.to}`));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const isNew = (e) => {
    const t = diagramTag(byId.get(e.elementId));
    return !(t?.diagramId === diagramId && t.role === "edge" && t.key?.startsWith(`${e.from}->${e.to}#`) && had.has(`${e.from}->${e.to}`));
  };
  const into = new Map();
  for (const e of model.edges) (into.get(e.to) || into.set(e.to, []).get(e.to)).push(e);
  const drop = new Set();
  for (const list of into.values()) {
    const fresh = list.filter(isNew);
    if (list.length < 2 || !fresh.length) continue;
    const keep = fresh.at(-1);
    for (const e of list) if (e !== keep) drop.add(e);
  }
  if (!drop.size) return { model, remove: [] };
  return { model: { ...model, edges: model.edges.filter((e) => !drop.has(e)) }, remove: [...drop].map((e) => e.elementId) };
}

/** Applies canvasToCode() to every diagram in a drawing. Returns new elements, or null. */
export function syncDrawing(elements) {
  let next = elements,
    changed = false;
  for (const [id, d] of diagramsIn(elements)) {
    const result = canvasToCode(next, id);
    if (!result) {
      if (d.error) {
        next = retag(next, id, { source: d.source, type: d.type });
        changed = true;
      }
      continue;
    }
    if (result.error) {
      if (d.error === result.error) continue;
      next = retag(next, id, { source: d.source, type: d.type, error: result.error });
    } else {
      next = retag(next, id, { source: result.source, type: d.type, assign: result.assign });
      if (result.remove?.length) next = dropArrows(next, result.remove);
    }
    changed = true;
  }
  return changed ? next : null;
}

/** Deletes arrows `ids` (links a change replaced) with their labels. */
export function dropArrows(elements, ids) {
  const gone = new Set(ids);
  return elements.map((e) =>
    gone.has(e.id) || gone.has(e.containerId)
      ? { ...e, isDeleted: true, version: (e.version || 1) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) }
      : e.boundElements?.some((b) => gone.has(b.id))
        ? { ...e, boundElements: e.boundElements.filter((b) => !gone.has(b.id)), version: (e.version || 1) + 1 }
        : e,
  );
}
