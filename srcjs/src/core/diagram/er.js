// Mermaid entity relationship diagrams as boxes and arrows, both ways. An
// entity is a box whose text is its name and then its attributes, one per
// line ("string name PK"). A relationship is an arrow with crow's-foot ends
// for its cardinalities and its label as the arrow's text; a dashed line is a
// non-identifying relationship.
import { UnsupportedEdit } from "./flowchart.js";
import { keyFor } from "./canvas.js";
import { cardinalityOf } from "./heads.js";
import { BLANK, bodyOf, tailOf, edgeKeys, graphToCode, layoutGraph, textLines } from "./graph.js";

const HEADER = /^\s*erDiagram\s*$/;
const NAME = "[\\p{L}\\p{N}_-]+";
const LEFT = { "||": "one", "|o": "zeroOne", "}o": "many", "}|": "oneMany" };
const RIGHT = { "||": "one", "o|": "zeroOne", "o{": "many", "|{": "oneMany" };
const LEFT_OF = Object.fromEntries(Object.entries(LEFT).map(([k, v]) => [v, k]));
const RIGHT_OF = Object.fromEntries(Object.entries(RIGHT).map(([k, v]) => [v, k]));
const RELATION = new RegExp(`^(${NAME})\\s*(\\|\\||\\|o|\\}o|\\}\\|)(--|\\.\\.)(\\|\\||o\\||o\\{|\\|\\{)\\s*(${NAME})\\s*(?::\\s*(.*))?$`, "u");
const ENTITY = new RegExp(`^(${NAME})(?:\\["([^"]*)"\\])?\\s*(\\{)?\\s*(\\})?\\s*$`, "u");
const DECORATION = /^(classDef|style|class|accTitle|accDescr)\b/;
const TARGETED = new RegExp(`^style\\s+(${NAME})\\b`, "u");
const HEADS = { one: "crowfoot_one", zeroOne: "circle_outline", many: "crowfoot_many", oneMany: "crowfoot_one_or_many" };


const unquote = (s) => {
  s = (s ?? "").trim();
  return /^".*"$/.test(s) ? s.slice(1, -1) : s;
};
const quoteLabel = (s) => (/^[\p{L}\p{N}_-]+$/u.test(s) ? s : `"${s.replace(/"/g, "'")}"`);

/**
 * Reads an ER diagram. Returns { type, nodes, edges, lines, direction,
 * insertAt, indent } where nodes are entities ({ key, alias, attributes,
 * defs, refs, … }) and edges relationships ({ key, from, to, left, right,
 * dashed, label, line }). Throws UnsupportedEdit for syntax it doesn't know.
 */
export function parseEr(source) {
  const { lines, first } = bodyOf(source, HEADER);
  const nodes = new Map(),
    edges = [];
  let direction = null;
  const node = (key) => {
    if (!nodes.has(key)) nodes.set(key, { key, alias: null, attributes: [], defs: [], refs: [], attrLines: [] });
    return nodes.get(key);
  };
  for (let i = first; i < lines.length; i++) {
    const raw = lines[i],
      line = raw.trim();
    if (BLANK.test(raw)) continue;
    let m;
    if ((m = /^direction\s+(TB|TD|BT|LR|RL)$/.exec(line))) {
      direction = m[1] === "TD" ? "TB" : m[1];
      continue;
    }
    if (/^accDescr\s*\{/.test(line)) {
      while (i < lines.length && !lines[i].includes("}")) i++;
      continue;
    }
    if (DECORATION.test(line)) {
      if ((m = TARGETED.exec(line))) node(m[1]).refs.push(i);
      continue;
    }
    if ((m = RELATION.exec(line))) {
      const [, from, left, link, right, to, label] = m;
      node(from);
      node(to);
      edges.push({ from, to, left: LEFT[left], right: RIGHT[right], dashed: link === "..", label: unquote(label), line: i });
      continue;
    }
    if ((m = ENTITY.exec(line))) {
      const n = node(m[1]);
      if (m[2] !== undefined) n.alias = m[2];
      n.defs.push(i);
      n.declLine ??= i;
      if (m[3] && !m[4]) {
        n.blockStart = i;
        for (i++; i < lines.length && lines[i].trim() !== "}"; i++) {
          const inner = lines[i].trim();
          n.defs.push(i);
          if (!inner || /^%%/.test(inner)) continue;
          n.attributes.push(inner);
          n.attrLines.push(i);
          n.attrIndent ??= lines[i].match(/^\s*/)[0];
        }
        if (i >= lines.length) throw new UnsupportedEdit("an entity block without its closing brace");
        n.defs.push(i);
        n.blockEnd = i;
      }
      continue;
    }
    throw new UnsupportedEdit(`a line this editor can't read (${line.slice(0, 40)})`);
  }
  const { insertAt, indent } = tailOf(lines, first);
  return { type: "er", nodes: [...nodes.values()], edges: edgeKeys(edges), lines, direction, insertAt, indent };
}

const nameOf = (n) => n.alias ?? n.key;
const BOX = { type: "rectangle", roundness: null, strokeColor: "#1e1e1e", backgroundColor: "#fff4e6", fillStyle: "solid", strokeWidth: 2, roughness: 1 };
const head = (n) => `${n.key}${n.alias != null ? `["${n.alias.replace(/"/g, "'")}"]` : ""}`;

export const ER_KIND = {
  type: "er",
  parse: parseEr,
  sigNode: (n) => JSON.stringify([n.alias ?? null, n.attributes]),
  sigEdge: (e) => JSON.stringify([e.left, e.right, Boolean(e.dashed), e.label]),
  fromCanvas(c, old, taken) {
    const lines = textLines(c.text);
    const first = lines.shift() || "";
    let key,
      alias = null;
    if (old?.alias != null) {
      key = old.key;
      alias = first;
    } else {
      key = new RegExp(`^${NAME}$`, "u").test(first) ? first : keyFor(first || "ENTITY", new Set([...taken].filter((k) => k !== old?.key)));
      if (!old || key !== old.key) {
        if (taken.has(key) && key !== old?.key) throw new UnsupportedEdit("two entities with the same name");
        taken.add(key);
      }
    }
    return { key, alias, attributes: lines, shape: "entity" };
  },
  edgeFromCanvas(c) {
    const a = c.element;
    const label = c.text.trim();
    if (/\n/.test(label)) throw new UnsupportedEdit("line breaks in a relationship label");
    return {
      left: cardinalityOf(a.startArrowhead),
      right: cardinalityOf(a.endArrowhead),
      dashed: Boolean(a.strokeStyle && a.strokeStyle !== "solid"),
      label,
    };
  },
  nodeEdit(old, n, model) {
    const replace = new Map(),
      append = [];
    const pad = (i) => model.lines[i].match(/^\s*/)[0];
    if ((n.alias ?? null) !== (old.alias ?? null)) {
      if (old.declLine === undefined) append.push(head(n));
      else replace.set(old.declLine, [pad(old.declLine) + model.lines[old.declLine].trim().replace(ENTITY, (...m) => head(n) + (m[3] ? (m[4] ? " {}" : " {") : ""))]);
    }
    if (JSON.stringify(old.attributes) !== JSON.stringify(n.attributes)) {
      for (const i of old.attrLines) replace.set(i, []);
      if (old.blockEnd !== undefined) {
        const inner = old.attrIndent ?? pad(old.blockStart) + "  ";
        replace.set(old.blockEnd, [...n.attributes.map((a) => inner + a), model.lines[old.blockEnd]]);
      } else if (old.declLine !== undefined && n.attributes.length) {
        const at = old.declLine,
          line = (replace.get(at)?.[0] ?? model.lines[at]).replace(/\s*\{\s*\}\s*$/, "");
        replace.set(at, [`${line.replace(/\s*$/, "")} {`, ...n.attributes.map((a) => `${pad(at)}  ${a}`), `${pad(at)}}`]);
      } else if (n.attributes.length) append.push(`${head(n)} {`, ...n.attributes.map((a) => `  ${a}`), "}");
    }
    return { replace, append };
  },
  nodeLines: (n) => (n.attributes.length ? [`${head(n)} {`, ...n.attributes.map((a) => `  ${a}`), "}"] : [head(n)]),
  declare: (n) => [head(n)],
  edgeLine: (e) => `${e.from} ${LEFT_OF[e.left]}${e.dashed ? ".." : "--"}${RIGHT_OF[e.right]} ${e.to} : ${quoteLabel(e.label)}`,
  box(n, { measure, fontSize }) {
    const text = [nameOf(n), ...n.attributes].join("\n");
    const t = measure(text, fontSize);
    return {
      w: Math.max(150, t.width + 32),
      h: Math.max(60, t.height + 24),
      shape: "entity",
      element: BOX,
      label: { text, fontSize, textAlign: n.attributes.length ? "left" : "center", verticalAlign: n.attributes.length ? "top" : "middle" },
    };
  },
  arrow: (e) => ({
    startArrowhead: HEADS[e.left],
    endArrowhead: HEADS[e.right],
    strokeStyle: e.dashed ? "dashed" : "solid",
    label: e.label,
  }),
  spacing: { rankGap: 110, nodeGap: 80 },
  empty: (m) => !m.nodes.length,
};

export const layoutEr = (model, options) => layoutGraph(ER_KIND, model, options);
export const erToCode = (elements, diagramId, source) => graphToCode(ER_KIND, elements, diagramId, source);
