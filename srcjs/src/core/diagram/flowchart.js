// Mermaid flowcharts as data, for two-way editing. parseFlowchart() reads the
// common syntax into a model (nodes, edges, subgraphs) and remembers where each
// node and link was written; patchFlowchart() applies a changed model to the
// source with the smallest edits it can, leaving comments, styles, classDef
// and lines it doesn't understand untouched. Mermaid itself stays the judge of
// what a diagram looks like; this only needs to find and rewrite statements.

export class UnsupportedEdit extends Error {
  constructor(message) {
    super(message);
    this.name = "UnsupportedEdit";
  }
}

// Node shapes, longest opener first. `shape` names follow Mermaid's vertex types.
const SHAPES = [
  ["(((", ")))", "doublecircle"],
  ["((", "))", "circle"],
  ["([", "])", "stadium"],
  ["[[", "]]", "subroutine"],
  ["[(", ")]", "cylinder"],
  ["[/", "/]", "lean_right"],
  ["[/", "\\]", "trapezoid"],
  ["[\\", "\\]", "lean_left"],
  ["[\\", "/]", "inv_trapezoid"],
  ["{{", "}}", "hexagon"],
  ["(", ")", "round"],
  ["[", "]", "square"],
  ["{", "}", "diamond"],
  [">", "]", "odd"],
];
const SHAPE_BY_NAME = new Map(SHAPES.map(([open, close, name]) => [name, [open, close]]));
export const FLOWCHART_SHAPES = SHAPES.map((s) => s[2]);

const ID = /^[\p{L}\p{N}_][\p{L}\p{N}_]*/u;
const HEADER = /^\s*(flowchart|graph)\b\s*([A-Za-z]{2})?\s*;?\s*$/;
const KEYWORD = /^\s*(subgraph|end|direction|classDef|class|style|linkStyle|click|accTitle|accDescr|%%)\b/;
// -- text -->, == text ==>, -. text .->
const TEXT_LINK = /^(\s*)(<)?(--|==|-\.)(?![->=.])\s*(.+?)\s*(-{2,}>|-{3,}|={2,}>|={3,}|\.-+>|\.-+)(?=\s|$|[\p{L}\p{N}_"])/u;
// -->, ---, -.->, ==>, <-->, --o, --x, with an optional |text|
const PIPE_LINK = /^(\s*)([<ox])?(-{2,}|={2,}|-\.+-)([>ox])?(?:\s*\|([^|]*)\|)?/;

/** A label as shown: line breaks and the characters Mermaid writes as codes. */
export const decodeLabel = (s) =>
  s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/#quot;/g, '"')
    .replace(/#35;/g, "#");

/** A label as Mermaid source: quoted when it holds anything Mermaid treats as syntax. */
export function encodeLabel(label) {
  const text = String(label).replace(/\r?\n/g, "<br>").replace(/"/g, "#quot;");
  return /^[\p{L}\p{N} _.,:;!?'+*/=-]*$/u.test(text) && text.trim() === text && text
    ? text
    : `"${text}"`;
}

function readNode(text, at) {
  const m = text.slice(at).match(ID);
  if (!m) return null;
  let end = at + m[0].length;
  const node = { id: m[0], start: at, shape: null, label: null };
  for (const [open, close, name] of SHAPES) {
    if (!text.startsWith(open, end)) continue;
    let bodyStart = end + open.length,
      bodyEnd;
    if (text[bodyStart] === '"') {
      const q = text.indexOf('"', bodyStart + 1);
      if (q < 0 || !text.startsWith(close, q + 1)) continue;
      node.label = decodeLabel(text.slice(bodyStart + 1, q));
      bodyEnd = q + 1;
    } else {
      bodyEnd = text.indexOf(close, bodyStart);
      if (bodyEnd < 0) continue;
      const raw = text.slice(bodyStart, bodyEnd);
      // A shorter opener can match inside a longer shape's syntax; skip those.
      if (/^[[\](){}/\\]/.test(raw) && name !== "odd") continue;
      node.label = decodeLabel(raw.trim());
    }
    node.shape = name;
    end = bodyEnd + close.length;
    break;
  }
  if (text.startsWith("@{", end)) throw new UnsupportedEdit("shape@{…} syntax");
  const cls = text.slice(end).match(/^:::([\w-]+)/);
  if (cls) {
    node.className = cls[1];
    end += cls[0].length;
  }
  node.end = end;
  node.raw = text.slice(at, end);
  return node;
}

function readLink(text, at) {
  const rest = text.slice(at);
  let m = rest.match(TEXT_LINK);
  if (m) {
    const close = m[5];
    return {
      start: at + m[1].length,
      end: at + m[0].length,
      raw: m[0].slice(m[1].length),
      label: decodeLabel(m[4]),
      stroke: m[3] === "==" ? "thick" : m[3] === "-." ? "dotted" : "normal",
      head: close.endsWith(">") ? "arrow" : "none",
      tail: m[2] ? "arrow" : "none",
    };
  }
  m = rest.match(PIPE_LINK);
  if (!m) return null;
  const body = m[3];
  const head = { ">": "arrow", o: "circle", x: "cross" }[m[4]] || "none";
  const tail = { "<": "arrow", o: "circle", x: "cross" }[m[2]] || "none";
  return {
    start: at + m[1].length,
    end: at + m[0].length,
    raw: m[0].slice(m[1].length),
    label: m[5] === undefined ? "" : decodeLabel(m[5].trim()),
    stroke: body.startsWith("=") ? "thick" : body.includes(".") ? "dotted" : "normal",
    head,
    tail,
  };
}

/** One statement: node (link node)*. Returns null for anything else. */
function readStatement(text, at, end) {
  const items = [];
  let i = at;
  const skip = () => {
    while (i < end && /\s/.test(text[i])) i++;
  };
  skip();
  const first = readNode(text, i);
  if (!first || first.end > end) return null;
  items.push(first);
  i = first.end;
  for (;;) {
    skip();
    if (i >= end) break;
    if (text[i] === "&") throw new UnsupportedEdit("& (several nodes at once)");
    if (/^\w+@/.test(text.slice(i))) throw new UnsupportedEdit("edge IDs (e1@-->)");
    const link = readLink(text, i);
    if (!link || link.end > end) return null;
    i = link.end;
    skip();
    if (text[i] === "&") throw new UnsupportedEdit("& (several nodes at once)");
    const node = readNode(text, i);
    if (!node || node.end > end) return null;
    items.push(link, node);
    i = node.end;
  }
  return items;
}

/**
 * Reads a flowchart. Returns { direction, nodes, edges, groups, statements,
 * opaque, lines } where nodes are { key, label, shape } in order of first
 * mention, edges are { key, from, to, label, stroke, head, tail } and groups
 * are subgraphs { key, label, members }. `opaque` lists lines that are not
 * understood (they are kept as written).
 */
export function parseFlowchart(source) {
  const lines = String(source).split("\n");
  let headerSeen = false,
    direction = "TD";
  const nodes = new Map(),
    edges = [],
    groups = [],
    stack = [],
    statements = [],
    opaque = [],
    pairCount = new Map();
  let linkStyle = false;
  const addNode = (n, place) => {
    let node = nodes.get(n.id);
    if (!node) {
      node = { key: n.id, label: n.id, shape: "square", defined: false, mentions: [] };
      nodes.set(n.id, node);
    }
    node.mentions.push(place);
    if (n.shape && !node.defined) {
      node.label = n.label;
      node.shape = n.shape;
      node.defined = true;
      node.definition = place;
    }
    for (const g of stack) if (!g.members.includes(n.id)) g.members.push(n.id);
  };
  lines.forEach((line, li) => {
    const code = line.replace(/%%.*$/, "");
    if (!code.trim()) return;
    if (!headerSeen) {
      const h = code.match(HEADER);
      if (h) {
        headerSeen = true;
        direction = (h[2] || "TD").toUpperCase();
        return;
      }
      if (/^\s*---/.test(code) || /^\s*[\w-]+:/.test(code)) return; // frontmatter
      throw new UnsupportedEdit("not a flowchart");
    }
    const kw = code.match(KEYWORD);
    if (kw) {
      const word = kw[1];
      if (word === "subgraph") {
        const m = code.match(/^\s*subgraph\s+([\p{L}\p{N}_]+)?\s*(?:\[\s*"?(.*?)"?\s*\])?\s*$/u);
        const key = m?.[1] || `subgraph${groups.length + 1}`;
        const label = m?.[2] ?? (m?.[1] ? m[1] : code.replace(/^\s*subgraph\s+/, "").trim());
        const g = { key, label: decodeLabel(label), members: [], line: li };
        groups.push(g);
        stack.push(g);
      } else if (word === "end") stack.pop();
      else if (word === "linkStyle") linkStyle = true;
      return;
    }
    // Statements may be separated by semicolons.
    let at = 0;
    for (const part of code.split(";")) {
      const start = at,
        end = at + part.length;
      at = end + 1;
      if (!part.trim()) continue;
      const items = readStatement(line, start, end);
      if (!items) {
        opaque.push(li);
        continue;
      }
      const statement = { line: li, start: items[0].start, end: items.at(-1).end, items };
      const si = statements.push(statement) - 1;
      items.forEach((item, ii) => {
        if (ii % 2 === 0) addNode(item, { statement: si, item: ii });
      });
      for (let ii = 1; ii < items.length; ii += 2) {
        const from = items[ii - 1].id,
          to = items[ii + 1].id,
          pair = `${from}->${to}`,
          n = (pairCount.get(pair) || 0) + 1;
        pairCount.set(pair, n);
        const link = items[ii];
        edges.push({
          key: `${pair}#${n}`,
          from,
          to,
          label: link.label,
          stroke: link.stroke,
          head: link.head,
          tail: link.tail,
          place: { statement: si, item: ii },
        });
      }
    }
  });
  if (!headerSeen) throw new UnsupportedEdit("not a flowchart");
  return {
    type: "flowchart",
    direction,
    nodes: [...nodes.values()],
    edges,
    groups,
    statements,
    opaque,
    linkStyle,
    lines,
  };
}

/** The parts of a model that the drawing can change, for comparison. */
export function plainModel(model) {
  return {
    nodes: model.nodes.map(({ key, label, shape }) => ({ key, label, shape })),
    edges: model.edges.map(({ key, from, to, label, stroke, head, tail }) => ({
      key,
      from,
      to,
      label: label || "",
      stroke: stroke || "normal",
      head: head || "arrow",
      tail: tail || "none",
    })),
  };
}

export function nodeSource(id, label, shape) {
  if ((!shape || shape === "square") && (label === id || label == null)) return id;
  const [open, close] = SHAPE_BY_NAME.get(shape) || SHAPE_BY_NAME.get("square");
  return `${id}${open}${encodeLabel(label ?? id)}${close}`;
}

export function linkSource({ label = "", stroke = "normal", head = "arrow", tail = "none" }) {
  const body = stroke === "thick" ? "==" : stroke === "dotted" ? "-.-" : "--";
  const heads = { arrow: ">", circle: "o", cross: "x", none: "" };
  const tails = { arrow: "<", circle: "o", cross: "x", none: "" };
  let core = `${tails[tail] || ""}${body}${heads[head] ?? ">"}`;
  // An open link needs three characters: --- or ===.
  if (head === "none" && stroke !== "dotted") core = `${tails[tail] || ""}${body}${body[0]}`;
  if (stroke === "dotted" && head !== "none") core = `${tails[tail] || ""}-.-${heads[head]}`;
  return label ? `${core}|${String(label).replace(/\r?\n/g, "<br>").replace(/\|/g, "#124;")}|` : core;
}

/** A new flowchart's source. */
export function printFlowchart(model) {
  const out = [`flowchart ${model.direction || "TD"}`];
  const linked = new Set(model.edges.flatMap((e) => [e.from, e.to]));
  const written = new Set();
  const ref = (key) => {
    const n = model.nodes.find((x) => x.key === key);
    if (written.has(key) || !n) return key;
    written.add(key);
    return nodeSource(n.key, n.label, n.shape);
  };
  for (const n of model.nodes) if (!linked.has(n.key)) out.push(`    ${ref(n.key)}`);
  for (const e of model.edges) out.push(`    ${ref(e.from)} ${linkSource(e)} ${ref(e.to)}`);
  return out.join("\n");
}

/**
 * Applies `next` (plain nodes and edges, as from the drawing) to `source`.
 * Throws UnsupportedEdit when a change can't be written without risking the
 * rest of the source.
 */
export function patchFlowchart(source, next) {
  const model = parseFlowchart(source);
  const before = plainModel(model),
    oldNodes = new Map(before.nodes.map((n) => [n.key, n])),
    newNodes = new Map(next.nodes.map((n) => [n.key, n])),
    oldEdges = new Map(before.edges.map((e) => [e.key, e])),
    newEdges = new Map(next.edges.map((e) => [e.key, e]));
  const lines = [...model.lines];
  // Statement edits: items replaced by new raw text, links removed (splitting chains).
  const statements = model.statements.map((s) => ({
    ...s,
    raws: s.items.map((it) => it.raw),
    cut: new Set(),
    dropNodes: new Set(),
  }));
  const removedNodes = [...oldNodes.keys()].filter((k) => !newNodes.has(k));
  const removedEdges = model.edges.filter((e) => !newEdges.has(e.key));
  const addedEdges = next.edges.filter((e) => !oldEdges.has(e.key));
  const addedNodes = next.nodes.filter((n) => !oldNodes.has(n.key));
  if (model.linkStyle && (removedEdges.length || addedEdges.length))
    throw new UnsupportedEdit("linkStyle, which numbers the links");
  if (model.opaque.length && removedNodes.length)
    throw new UnsupportedEdit(`line ${model.opaque[0] + 1}, which this editor can't read`);

  // Labels and shapes.
  for (const n of next.nodes) {
    const old = oldNodes.get(n.key);
    if (!old || (old.label === n.label && old.shape === n.shape)) continue;
    const node = model.nodes.find((x) => x.key === n.key);
    const place = node.definition || node.mentions[0];
    statements[place.statement].raws[place.item] = nodeSource(n.key, n.label, n.shape);
  }
  // Link labels and styles.
  for (const e of model.edges) {
    const now = newEdges.get(e.key);
    if (!now) continue;
    const was = oldEdges.get(e.key);
    if (was.label === now.label && was.stroke === now.stroke && was.head === now.head && was.tail === now.tail)
      continue;
    statements[e.place.statement].raws[e.place.item] = linkSource(now);
  }
  for (const e of removedEdges) statements[e.place.statement].cut.add(e.place.item);
  for (const key of removedNodes)
    for (const place of model.nodes.find((x) => x.key === key).mentions)
      statements[place.statement].dropNodes.add(place.item);

  // Rewrite changed statements, splitting chains where links were removed.
  const stillMentioned = new Map();
  for (const s of statements) {
    const segments = [];
    let current = [0];
    for (let i = 1; i < s.items.length; i += 2) {
      if (s.cut.has(i) || s.dropNodes.has(i - 1) || s.dropNodes.has(i + 1)) {
        segments.push(current);
        current = [i + 1];
      } else current.push(i, i + 1);
    }
    segments.push(current);
    s.segments = segments;
    for (const seg of segments)
      if (seg.length > 1)
        for (let k = 0; k < seg.length; k += 2) stillMentioned.set(s.items[seg[k]].id, true);
  }
  const keptLone = new Set();
  const byLine = new Map();
  for (const s of statements) {
    const changed =
      s.cut.size || s.dropNodes.size || s.raws.some((r, i) => r !== s.items[i].raw);
    if (!changed) continue;
    const parts = [];
    for (const seg of s.segments) {
      if (seg.length === 1) {
        // A node left on its own by a removed link stays if it carries its label
        // and shape, or if nothing else mentions it any more.
        const i0 = seg[0],
          node = s.items[i0];
        if (s.dropNodes.has(i0)) continue;
        const bare = s.raws[i0] === node.id;
        if (bare && (stillMentioned.get(node.id) || keptLone.has(node.id))) continue;
        keptLone.add(node.id);
      }
      parts.push(seg.map((i) => s.raws[i]).join(" "));
    }
    if (!byLine.has(s.line)) byLine.set(s.line, []);
    byLine.get(s.line).push({ start: s.start, end: s.end, parts });
  }
  for (const [li, edits] of byLine) {
    let line = lines[li];
    const indent = line.match(/^\s*/)[0];
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      const replacement = edit.parts.join(`\n${indent}`);
      line = line.slice(0, edit.start) + replacement + line.slice(edit.end);
    }
    // A line whose only statements were removed goes entirely.
    lines[li] = line.replace(/^\s*;?\s*$/, "\u0000");
  }

  // Lines that refer to removed nodes: style, click and class.
  const gone = new Set(removedNodes);
  lines.forEach((line, li) => {
    const m = line.match(/^(\s*)(style|click)\s+([\p{L}\p{N}_]+)/u);
    if (m && gone.has(m[3])) lines[li] = "\u0000";
    const c = line.match(/^(\s*class\s+)([^\s]+)(\s+.*)$/);
    if (c) {
      const ids = c[2].split(",").filter((id) => !gone.has(id));
      lines[li] = ids.length ? `${c[1]}${ids.join(",")}${c[3]}` : "\u0000";
    }
  });

  // Additions go at the end, in the indentation the diagram already uses.
  const indent =
    model.statements.map((s) => lines[s.line]?.match(/^\s*/)[0]).find((x) => x) || "    ";
  const written = new Set(model.nodes.map((n) => n.key).filter((k) => !gone.has(k)));
  const ref = (key) => {
    if (written.has(key)) return key;
    written.add(key);
    const n = newNodes.get(key);
    return nodeSource(key, n?.label ?? key, n?.shape);
  };
  const tail = [];
  for (const e of addedEdges) {
    if (!newNodes.has(e.from) || !newNodes.has(e.to)) continue;
    tail.push(`${indent}${ref(e.from)} ${linkSource(e)} ${ref(e.to)}`);
  }
  for (const n of addedNodes) if (!written.has(n.key)) tail.push(`${indent}${ref(n.key)}`);

  let out = lines.filter((l) => l !== "\u0000");
  if (tail.length) {
    let end = out.length;
    while (end > 0 && !out[end - 1].trim()) end--;
    out = [...out.slice(0, end), ...tail, ...out.slice(end)];
  }
  const result = out.join("\n");
  // The result must read back as the requested model.
  const check = plainModel(parseFlowchart(result));
  const want = plainModel({ nodes: next.nodes, edges: next.edges });
  if (!sameModel(check, want)) throw new UnsupportedEdit("a change this editor can't write safely");
  return result;
}

/** Same nodes and links, ignoring edge numbering and order. */
export function sameModel(a, b) {
  const nodes = (m) =>
    JSON.stringify(m.nodes.map((n) => [n.key, n.label, n.shape]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
  const edges = (m) =>
    JSON.stringify(
      m.edges.map((e) => [e.from, e.to, e.label || "", e.stroke, e.head, e.tail].join("\u0001")).sort(),
    );
  return nodes(a) === nodes(b) && edges(a) === edges(b);
}
