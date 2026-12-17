// Mermaid class diagrams as boxes and arrows, both ways. A class is a box
// whose text is its name (annotations such as «interface» above it) and then
// its members, one per line. A relationship is an arrow whose heads say what
// kind it is: a hollow triangle for inheritance, a filled diamond for
// composition, a hollow diamond for aggregation, an arrowhead for an
// association, a dashed line for a dependency or realization. Cardinalities
// are shown in the arrow's label, around its own text.
import { UnsupportedEdit } from "./flowchart.js";
import { keyFor } from "./canvas.js";
import { markOf } from "./heads.js";
import { BLANK, bodyOf, tailOf, edgeKeys, graphToCode, layoutGraph, textLines, strip } from "./graph.js";

const HEADER = /^\s*classDiagram(-v2)?\s*$/;
const NAME = "[\\p{L}\\p{N}_-]+";
const MARK_L = "<\\||\\*|o|<|\\(\\)";
const MARK_R = "\\|>|\\*|o|>|\\(\\)";
const RELATION = new RegExp(
  `^(${NAME})\\s*(?:"([^"]*)"\\s*)?(${MARK_L})?(--|\\.\\.)(${MARK_R})?\\s*(?:"([^"]*)"\\s*)?(${NAME})\\s*(?::(.*))?$`,
  "u",
);
const CLASS = new RegExp(`^class\\s+(${NAME})(?:~([^~]+)~)?(?:\\["([^"]*)"\\])?(\\s*:::\\s*[\\w-]+)?\\s*(\\{)?\\s*(\\})?\\s*$`, "u");
const MEMBER = new RegExp(`^(${NAME})\\s*:(.*)$`, "u");
const ANNOTATION = new RegExp(`^<<\\s*([^>]+?)\\s*>>\\s*(${NAME})\\s*$`, "u");
const DECORATION = /^(classDef|style|cssClass|click|link|callback|accTitle|accDescr)\b/;
const TARGETED = new RegExp(`^(?:style|click|link|callback)\\s+(${NAME})\\b`, "u");

const MARKS = { "<|": "triangle", "|>": "triangle", "*": "composition", o: "aggregation", "<": "arrow", ">": "arrow", "()": "lollipop" };
const LEFT = { triangle: "<|", composition: "*", aggregation: "o", arrow: "<", lollipop: "()" };
const RIGHT = { triangle: "|>", composition: "*", aggregation: "o", arrow: ">", lollipop: "()" };
const HEADS = { triangle: "triangle_outline", composition: "diamond", aggregation: "diamond_outline", arrow: "arrow", lollipop: "circle_outline" };

/**
 * Reads a class diagram. Returns { type, nodes, edges, lines, direction,
 * insertAt, indent } where nodes are classes ({ key, label, generic,
 * annotations, members, style, defs, refs, … }) and edges relationships
 * ({ key, from, to, startMark, endMark, line, label, card1, card2 }).
 * Throws UnsupportedEdit for syntax it doesn't know (notes, namespaces…).
 */
export function parseClass(source) {
  const { lines, first } = bodyOf(source, HEADER);
  const nodes = new Map(),
    edges = [];
  let direction = null;
  const node = (key) => {
    if (!nodes.has(key))
      nodes.set(key, { key, label: null, generic: null, annotations: [], members: [], style: "none", defs: [], refs: [], memberLines: [], annotationLines: [] });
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
    if (/^(note|namespace)\b/.test(line)) throw new UnsupportedEdit(`${line.split(/\s/)[0]}s`);
    if ((m = CLASS.exec(line))) {
      const n = node(m[1]);
      if (m[2]) n.generic = m[2];
      if (m[3] !== undefined) n.label = m[3];
      n.defs.push(i);
      n.declLine = i;
      if (m[5] && !m[6]) {
        n.style = "block";
        n.blockStart = i;
        for (i++; i < lines.length && lines[i].trim() !== "}"; i++) {
          const inner = lines[i].trim();
          n.defs.push(i);
          if (!inner || /^%%/.test(inner)) continue;
          const a = /^<<\s*([^>]+?)\s*>>$/.exec(inner);
          if (a) {
            n.annotations.push(a[1]);
            n.annotationLines.push(i);
          } else {
            n.members.push(inner);
            n.memberLines.push(i);
            n.memberIndent ??= lines[i].match(/^\s*/)[0];
          }
        }
        if (i >= lines.length) throw new UnsupportedEdit("a class block without its closing brace");
        n.defs.push(i);
        n.blockEnd = i;
      }
      continue;
    }
    if ((m = ANNOTATION.exec(line))) {
      const n = node(m[2]);
      n.annotations.push(m[1]);
      n.annotationLines.push(i);
      n.defs.push(i);
      continue;
    }
    if ((m = RELATION.exec(line))) {
      const [, from, card1, left, link, right, card2, to, label] = m;
      node(from);
      node(to);
      edges.push({
        from,
        to,
        startMark: left ? MARKS[left] : null,
        endMark: right ? MARKS[right] : null,
        dashed: link === "..",
        label: (label ?? "").trim(),
        card1: card1 ?? "",
        card2: card2 ?? "",
        line: i,
      });
      continue;
    }
    if ((m = MEMBER.exec(line))) {
      const n = node(m[1]);
      if (n.style === "none") n.style = "colon";
      n.members.push(m[2].trim());
      n.memberLines.push(i);
      n.defs.push(i);
      continue;
    }
    throw new UnsupportedEdit(`a line this editor can't read (${line.slice(0, 40)})`);
  }
  const { insertAt, indent } = tailOf(lines, first);
  return { type: "class", nodes: [...nodes.values()], edges: edgeKeys(edges), lines, direction, insertAt, indent };
}

const shownName = (n) => n.label ?? (n.generic ? `${n.key}<${n.generic}>` : n.key);
const nodeText = (n) => [...n.annotations.map((a) => `«${a}»`), shownName(n), ...n.members].join("\n");

const BOX = { type: "rectangle", roundness: null, strokeColor: "#1e1e1e", backgroundColor: "#e7f5ff", fillStyle: "solid", strokeWidth: 2, roughness: 1 };

export const CLASS_KIND = {
  type: "class",
  parse: parseClass,
  sigNode: (n) => JSON.stringify([n.label ?? null, n.generic ?? null, n.annotations, n.members]),
  sigEdge: (e) => JSON.stringify([e.startMark, e.endMark, Boolean(e.dashed), e.label, e.card1, e.card2]),
  fromCanvas(c, old, taken) {
    const lines = textLines(c.text);
    const annotations = [];
    while (lines.length > 1 && /^(«.+»|<<.+>>)$/.test(lines[0])) annotations.push(lines.shift().replace(/^(«|<<)\s*|\s*(»|>>)$/g, ""));
    const first = lines.shift() || "";
    let key, label = null, generic = null;
    if (old?.label != null) {
      // A class with a label keeps its name; the first line is the label.
      key = old.key;
      label = first;
    } else {
      const m = new RegExp(`^(${NAME})(?:[<~](.+)[>~])?$`, "u").exec(first);
      if (m) [key, generic] = [m[1], m[2] ?? null];
      else key = keyFor(first || "Class", new Set([...taken].filter((k) => k !== old?.key)));
      if (!old || key !== old.key) {
        if (taken.has(key) && key !== old?.key) throw new UnsupportedEdit("two classes with the same name");
        taken.add(key);
      }
    }
    return { key, label, generic, annotations, members: lines, shape: "class" };
  },
  edgeFromCanvas(c, old) {
    const a = c.element;
    const card1 = old?.card1 ?? "",
      card2 = old?.card2 ?? "";
    const label = strip(c.text, c.shown, card1, card2);
    if (/\n/.test(label ?? "")) throw new UnsupportedEdit("line breaks in a relationship label");
    return {
      startMark: markOf(a.startArrowhead),
      endMark: markOf(a.endArrowhead),
      dashed: Boolean(a.strokeStyle && a.strokeStyle !== "solid"),
      label: label === null ? (old?.label ?? "") : label,
      card1,
      card2,
    };
  },
  nodeEdit(old, n, model) {
    const replace = new Map(),
      append = [];
    const pad = (i) => model.lines[i].match(/^\s*/)[0];
    const members = n.members;
    // The declaration line carries a changed label or generic type.
    if ((n.label ?? null) !== (old.label ?? null) || (n.generic ?? null) !== (old.generic ?? null)) {
      if (old.declLine === undefined) {
        if (n.label != null || n.generic) append.push(`class ${n.key}${n.generic ? `~${n.generic}~` : ""}${n.label != null ? `["${n.label.replace(/"/g, "'")}"]` : ""}`);
      } else {
        const m = CLASS.exec(model.lines[old.declLine].trim());
        const head = `class ${n.key}${n.generic ? `~${n.generic}~` : ""}${n.label != null ? `["${n.label.replace(/"/g, "'")}"]` : ""}${m[4] || ""}`;
        const tail = old.style === "block" ? " {" : m[5] && m[6] ? " {}" : "";
        replace.set(old.declLine, [pad(old.declLine) + head + tail]);
      }
    }
    if (JSON.stringify(old.annotations) !== JSON.stringify(n.annotations)) {
      for (const i of old.annotationLines) replace.set(i, []);
      if (old.style === "block") {
        const at = old.blockStart;
        const inner = old.memberIndent ?? pad(at) + "  ";
        const head = replace.get(at) || [model.lines[at]];
        replace.set(at, [...head, ...n.annotations.map((a) => `${inner}<<${a}>>`)]);
      } else append.push(...n.annotations.map((a) => `<<${a}>> ${n.key}`));
    }
    if (JSON.stringify(old.members) !== JSON.stringify(members)) {
      for (const i of old.memberLines) replace.set(i, []);
      if (old.style === "block") {
        const inner = old.memberIndent ?? pad(old.blockStart) + "  ";
        replace.set(old.blockEnd, [...members.map((m) => inner + m), model.lines[old.blockEnd]]);
      } else if (old.style === "colon" && old.memberLines.length) {
        const at = old.memberLines[0];
        replace.set(at, members.map((m) => `${pad(at)}${n.key} : ${m}`));
      } else if (old.declLine !== undefined && members.length) {
        const at = old.declLine,
          head = replace.get(at)?.[0] ?? model.lines[at].replace(/\s*\{\s*\}\s*$/, "");
        replace.set(at, [`${head.replace(/\s*$/, "")} {`, ...members.map((m) => `${pad(at)}  ${m}`), `${pad(at)}}`]);
      } else if (members.length) append.push(`class ${n.key} {`, ...members.map((m) => `  ${m}`), "}");
    }
    return { replace, append };
  },
  nodeLines(n) {
    const head = `class ${n.key}${n.generic ? `~${n.generic}~` : ""}${n.label != null ? `["${n.label.replace(/"/g, "'")}"]` : ""}`;
    return [
      ...n.annotations.map((a) => `<<${a}>> ${n.key}`),
      ...(n.members.length ? [`${head} {`, ...n.members.map((m) => `  ${m}`), "}"] : [head]),
    ];
  },
  declare: (n) => [`class ${n.key}`],
  edgeLine(e) {
    const left = e.startMark ? LEFT[e.startMark] : "",
      right = e.endMark ? RIGHT[e.endMark] : "";
    const c1 = e.card1 ? ` "${e.card1}"` : "",
      c2 = e.card2 ? `"${e.card2}" ` : "";
    return `${e.from}${c1} ${left}${e.dashed ? ".." : "--"}${right} ${c2}${e.to}${e.label ? ` : ${e.label}` : ""}`;
  },
  box(n, { measure, fontSize }) {
    const text = nodeText(n);
    const t = measure(text, fontSize);
    return {
      w: Math.max(150, t.width + 32),
      h: Math.max(60, t.height + 24),
      shape: "class",
      element: BOX,
      label: { text, fontSize, textAlign: n.members.length ? "left" : "center", verticalAlign: n.members.length ? "top" : "middle" },
    };
  },
  arrow: (e) => ({
    startArrowhead: e.startMark ? HEADS[e.startMark] : null,
    endArrowhead: e.endMark ? HEADS[e.endMark] : null,
    strokeStyle: e.dashed ? "dashed" : "solid",
    label: [e.card1, e.label, e.card2].filter(Boolean).join(" · "),
  }),
  empty: (m) => !m.nodes.length,
};

export const layoutClass = (model, options) => layoutGraph(CLASS_KIND, model, options);
export const classToCode = (elements, diagramId, source) => graphToCode(CLASS_KIND, elements, diagramId, source);
