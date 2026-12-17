// Starting points for common diagrams. All but the table are Mermaid (flow,
// mind map, class, ER and state diagrams), so they stay editable both as
// code and on the canvas; the table is plain shapes.
// Templates the user saves from a selection live in Excalidraw's library,
// marked so the gallery can tell them from ordinary library items.

export const TEMPLATES = [
  {
    id: "process",
    name: "Linear process",
    description: "Steps in order, left to right",
    mermaid: "flowchart LR\n    Plan --> Build\n    Build --> Test\n    Test --> Ship",
  },
  {
    id: "cycle",
    name: "Cycle",
    description: "A loop that comes back round",
    mermaid:
      "flowchart LR\n    %% scratchy-layout: cycle\n    Plan --> Do\n    Do --> Check\n    Check --> Act\n    Act --> Plan",
  },
  {
    id: "swimlanes",
    name: "Swimlanes",
    description: "Who does each step",
    mermaid: [
      "flowchart LR",
      "    %% scratchy-layout: lanes",
      "    subgraph Customer",
      "        Order([Order]) --> Pay[Pay]",
      "    end",
      "    subgraph Shop",
      "        Pack[Pack] --> Send([Send])",
      "    end",
      "    Pay --> Pack",
    ].join("\n"),
  },
  {
    id: "decision",
    name: "Decision tree",
    description: "Questions that branch",
    mermaid: [
      "flowchart TD",
      "    Ready{Ready to ship?}",
      "    Ready -->|Yes| Ship([Ship it])",
      "    Ready -->|No| Wait{Can it wait?}",
      "    Wait -->|Yes| Later([Plan it for later])",
      "    Wait -->|No| Fix[Fix it now]",
    ].join("\n"),
  },
  {
    id: "timeline",
    name: "Timeline",
    description: "Milestones in order",
    mermaid: [
      "flowchart LR",
      "    Q1([Q1: Research]) --> Q2([Q2: Prototype])",
      "    Q2 --> Q3([Q3: Pilot])",
      "    Q3 --> Q4([Q4: Launch])",
    ].join("\n"),
  },
  {
    id: "org",
    name: "Org chart",
    description: "Who reports to whom",
    mermaid: [
      "flowchart TD",
      "    %% scratchy-layout: tree",
      "    Lead[Team lead]",
      "    Lead --> Design[Design]",
      "    Lead --> Build[Engineering]",
      "    Lead --> Ops[Operations]",
      "    Build --> Web[Web]",
      "    Build --> Data[Data]",
    ].join("\n"),
  },
  {
    id: "mindmap",
    name: "Mind map",
    description: "Ideas branching from one topic",
    mermaid: [
      "mindmap",
      "  root((Project))",
      "    Goals",
      "      Faster releases",
      "      Fewer bugs",
      "    People",
      "      Design",
      "      Engineering",
      "    Risks",
      "      Budget",
      "    Timeline",
    ].join("\n"),
  },
  {
    id: "class",
    name: "Class diagram",
    description: "Classes, members and how they relate",
    mermaid: [
      "classDiagram",
      "  class Shape {",
      "    <<abstract>>",
      "    +area() float",
      "  }",
      "  class Circle {",
      "    +float radius",
      "  }",
      "  class Square {",
      "    +float side",
      "  }",
      "  Shape <|-- Circle",
      "  Shape <|-- Square",
      '  Drawing "1" *-- "many" Shape : holds',
    ].join("\n"),
  },
  {
    id: "er",
    name: "Data model",
    description: "Entities, attributes and relationships",
    mermaid: [
      "erDiagram",
      "  CUSTOMER ||--o{ ORDER : places",
      "  ORDER ||--|{ LINE-ITEM : contains",
      "  PRODUCT ||--o{ LINE-ITEM : \"appears in\"",
      "  CUSTOMER {",
      "    int id PK",
      "    string name",
      "  }",
      "  ORDER {",
      "    int id PK",
      "    int customer FK",
      "  }",
    ].join("\n"),
  },
  {
    id: "state",
    name: "State machine",
    description: "States and what moves between them",
    mermaid: [
      "stateDiagram-v2",
      "  [*] --> Draft",
      "  Draft --> Review : submit",
      "  Review --> Draft : changes asked",
      "  Review --> Published : approve",
      "  Published --> [*]",
    ].join("\n"),
  },
  {
    id: "table",
    name: "Table",
    description: "Rows and columns of boxes",
    table: {
      headers: ["Option", "Cost", "Effort"],
      rows: [
        ["A", "Low", "High"],
        ["B", "Medium", "Medium"],
        ["C", "High", "Low"],
      ],
    },
  },
];

export const templateById = (id) => TEMPLATES.find((t) => t.id === id) || null;

/** A template as Markdown for a project's source: a mermaid block or a table. */
export function templateMarkdown(t) {
  if (t.mermaid) return "```mermaid\n" + t.mermaid + "\n```";
  const row = (cells) => `| ${cells.join(" | ")} |`;
  return [row(t.table.headers), row(t.table.headers.map(() => "---")), ...t.table.rows.map(row)].join("\n");
}

/** Skeleton elements (for convertToExcalidrawElements) drawing a table at (x, y). */
export function tableSkeleton(table, { x = 0, y = 0, colWidth = 170, rowHeight = 52, groupId = "table" } = {}) {
  const rows = [table.headers, ...table.rows];
  return rows.flatMap((cells, r) =>
    cells.map((text, c) => ({
      type: "rectangle",
      x: x + c * colWidth,
      y: y + r * rowHeight,
      width: colWidth,
      height: rowHeight,
      strokeColor: "#495057",
      backgroundColor: r === 0 ? "#e7f5ff" : r % 2 ? "#ffffff" : "#f8f9fa",
      fillStyle: "solid",
      strokeWidth: r === 0 ? 2 : 1,
      roughness: 1,
      roundness: null,
      groupIds: [groupId],
      label: { text: String(text), fontSize: r === 0 ? 20 : 18 },
    })),
  );
}

// --- Templates saved from a selection ---

const marked = (e) => Boolean(e?.customData?.scratchy?.template);

/** True for a library item saved as a template. */
export const isTemplateItem = (item) => Array.isArray(item?.elements) && item.elements.length > 0 && item.elements.every(marked);

/** The saved templates in a library, newest first. */
export const savedTemplates = (items = []) =>
  items.filter(isTemplateItem).sort((a, b) => (b.created || 0) - (a.created || 0));

/**
 * The selected elements with what belongs to them: a container's label, a
 * label's container, an arrow's label. Throws if nothing is selected.
 */
export function selectionForTemplate(elements, selectedIds) {
  const live = elements.filter((e) => !e.isDeleted);
  const byId = new Map(live.map((e) => [e.id, e]));
  const keep = new Set([...selectedIds].filter((id) => byId.has(id)));
  if (!keep.size) throw new Error("Select the shapes to save as a template first.");
  for (const id of [...keep]) {
    const e = byId.get(id);
    if (e.containerId && byId.has(e.containerId)) keep.add(e.containerId);
  }
  for (const e of live) if (e.containerId && keep.has(e.containerId)) keep.add(e.id);
  return live.filter((e) => keep.has(e.id));
}

/** A library item holding `elements` as a template called `name`. */
export function templateItem(elements, name, { id, created = Date.now() } = {}) {
  const title = String(name || "").trim() || "My template";
  return {
    id,
    status: "unpublished",
    created,
    name: title,
    elements: elements.map((e) => ({
      ...e,
      customData: { ...e.customData, scratchy: { ...e.customData?.scratchy, template: { name: title } } },
    })),
  };
}

/**
 * Fresh copies of a saved template's elements to add to a drawing: new IDs
 * throughout (bindings, labels, groups follow), the template mark removed,
 * and each diagram a new diagram so it doesn't merge with the one it came from.
 */
export function instantiate(elements, { newId, newDiagramId }) {
  const ids = new Map(elements.map((e) => [e.id, newId()]));
  const groups = new Map(),
    diagrams = new Map();
  const group = (g) => groups.get(g) || groups.set(g, newId()).get(g);
  const diagram = (d) => diagrams.get(d) || diagrams.set(d, newDiagramId()).get(d);
  const bind = (b) => (b && ids.has(b.elementId) ? { ...b, elementId: ids.get(b.elementId) } : null);
  return elements.map((e) => {
    const { template: _t, ...scratchy } = e.customData?.scratchy || {};
    if (scratchy.diagram) scratchy.diagram = { ...scratchy.diagram, diagramId: diagram(scratchy.diagram.diagramId) };
    const customData = { ...e.customData, scratchy };
    if (!Object.keys(scratchy).length) delete customData.scratchy;
    const out = {
      ...e,
      id: ids.get(e.id),
      groupIds: (e.groupIds || []).map(group),
      frameId: e.frameId && ids.has(e.frameId) ? ids.get(e.frameId) : null,
      containerId: e.containerId ? ids.get(e.containerId) || null : e.containerId,
      boundElements: e.boundElements
        ? e.boundElements.filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id) }))
        : e.boundElements,
      customData: Object.keys(customData).length ? customData : undefined,
      seed: Math.floor(Math.random() * 2 ** 31),
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      updated: Date.now(),
    };
    if ("startBinding" in e) out.startBinding = bind(e.startBinding);
    if ("endBinding" in e) out.endBinding = bind(e.endBinding);
    return out;
  });
}
