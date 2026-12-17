// Keeping a diagram's code and drawing in step, drawing to code. Pure, so the
// workspace can call it while saving without loading the editor; code to
// drawing (codeToCanvas) is in mermaid.js because it needs Mermaid.
import { diagramsIn, diagramTag, modelFromCanvas, retag } from "./canvas.js";
import { parseFlowchart, patchFlowchart, plainModel, sameModel, UnsupportedEdit } from "./flowchart.js";
import { parseSequence, sequenceToCode } from "./sequence.js";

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
export const TWO_WAY = new Set(["flowchart", "sequence"]);
/** Diagram types that steps from the shape palette and the "+" handles join. */
export const STEPPED = new Set(["flowchart"]);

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
  if (d.type === "sequence") {
    // A sequence diagram drawn one way (code this editor can't read) has no participant boxes.
    if (!d.elements.some((e) => diagramTag(e)?.role === "node")) return null;
    try {
      return sequenceToCode(elements, diagramId, d.source);
    } catch (error) {
      if (!(error instanceof UnsupportedEdit)) throw error;
      // Code that no longer reads (edited elsewhere) is left alone.
      try {
        parseSequence(d.source);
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
  const { model, assign } = modelFromCanvas(elements, diagramId);
  if (sameModel(before, model)) return assign.size ? { source: d.source, assign } : null;
  try {
    return { source: patchFlowchart(d.source, model), assign };
  } catch (error) {
    if (!(error instanceof UnsupportedEdit)) throw error;
    return cantWrite(error);
  }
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
    } else next = retag(next, id, { source: result.source, type: d.type, assign: result.assign });
    changed = true;
  }
  return changed ? next : null;
}
