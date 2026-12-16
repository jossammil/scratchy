// How a Markdown heading becomes a canvas: a 1280 x 720 slide frame plus
// linked text and image elements that keep their positions across edits.
import { emptyScene, uid } from "../model.js";
import { isBoardLink } from "../links.js";
import { diagramTag, diagramsIn, mergeDiagram } from "../../core/diagram/canvas.js";

/** The diagram ID of a Mermaid block on a canvas. */
export const blockDiagramId = (nodeId, blockId) => `md_${nodeId}_${blockId}`;
export const SLIDE = { width: 1280, height: 720 };
export const binding = (e) => e.customData?.scratchy?.markdown;
const tagged = (e, metadata) => ({
  ...e,
  customData: { ...e.customData, scratchy: { ...e.customData?.scratchy, markdown: metadata } },
});
const element = (type, id, props) => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
  ...props,
});
const nonce = () => Math.floor(Math.random() * 2147483647);
const dimensions = (text, size, width) =>
  Math.max(
    size * 1.3,
    text
      .split("\n")
      .reduce((n, line) => n + Math.max(1, Math.ceil((line.length * size * 0.55) / width)), 0) *
      size *
      1.3,
  );
const shortHash = (value) => {
  let h = 2166136261;
  const s = String(value || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};
export const chunkHash = (code) => shortHash(String(code || "").trim());
/**
 * Elements showing a chunk's result under its code: printed text (errors in
 * red) and plots as PNG images, grouped, tagged role "output" with the hash
 * of the code that made them so an edit marks them stale.
 * result: { text, error, images: [{ dataURL, width, height }] }.
 */
export function chunkOutputScene(projectId, nodeId, blockId, code, result, { x = 64, y = 0, frameId = null, width = 1152 } = {}) {
  const meta = (part) => ({
    projectId,
    nodeId,
    blockId,
    kind: "chunk-output",
    role: "output",
    codeHash: chunkHash(code),
    part,
  });
  const groupIds = [`out_${nodeId}_${blockId}`];
  const elements = [],
    files = {};
  let top = y;
  const printed = [result.text?.replace(/\s+$/, ""), result.error ? `Error: ${result.error}` : ""]
    .filter(Boolean)
    .join("\n");
  if (printed) {
    const lines = printed.split("\n");
    const shown = lines.length > 40 ? [...lines.slice(0, 40), `… ${lines.length - 40} more lines`] : lines;
    const value = shown.join("\n");
    const t = tagged(
      element("text", `out_${nodeId}_${blockId}_text`, {
        x,
        y: top,
        width,
        height: dimensions(value, 18, width),
        text: value,
        originalText: value,
        fontSize: 18,
        fontFamily: 3,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        autoResize: false,
        lineHeight: 1.25,
        strokeColor: result.error && !result.text ? "#c92a2a" : "#495057",
        frameId,
        groupIds,
        versionNonce: nonce(),
      }),
      meta("text"),
    );
    elements.push(t);
    top += t.height + 12;
  }
  (result.images || []).forEach((img, i) => {
    const fileId = `out_${chunkHash(img.dataURL.slice(-256) + img.dataURL.length)}_${i}`;
    files[fileId] = { id: fileId, mimeType: "image/png", dataURL: img.dataURL, created: Date.now() };
    const w = Math.min(width, 480),
      h = Math.round((w * (img.height || 600)) / (img.width || 960));
    elements.push(
      tagged(
        element("image", `out_${nodeId}_${blockId}_img${i}`, {
          x,
          y: top,
          width: w,
          height: h,
          fileId,
          scale: [1, 1],
          status: "saved",
          frameId,
          groupIds,
          versionNonce: nonce(),
        }),
        meta(`image${i}`),
      ),
    );
    top += h + 12;
  });
  return { elements, files };
}
export const mathHash = (math) => shortHash(`${math?.display ? "D" : "I"}:${math?.tex || ""}`);
export function projectScene(
  projectId,
  node,
  previous = emptyScene(),
  { reflow = false, resources = {}, mermaidScenes = {}, mathImages = {} } = {},
) {
  const old = previous.elements || [],
    frameId = `slide_${node.id}`,
    existingFrame = old.find((e) => e.id === frameId),
    frame = existingFrame
      ? existingFrame.name === node.title
        ? existingFrame
        : {
            ...existingFrame,
            name: node.title,
            version: (existingFrame.version || 1) + 1,
            versionNonce: nonce(),
            updated: Date.now(),
          }
      : element("frame", frameId, { ...SLIDE, name: node.title, locked: true });
  const live = old.filter((e) => !e.isDeleted);
  const generatedAll = new Map();
  // Chunk output is made by running code, not by the source: kept apart.
  const outputs = new Map();
  // Shapes and arrows that joined a block's diagram on the canvas belong to it too.
  const diagramPrefix = blockDiagramId(node.id, "");
  const joined = (e) =>
    !binding(e) && diagramTag(e)?.diagramId?.startsWith(diagramPrefix)
      ? diagramTag(e).diagramId.slice(diagramPrefix.length)
      : null;
  for (const e of live) {
    const b = binding(e);
    if (joined(e)) {
      const blockId = joined(e);
      if (!generatedAll.has(blockId)) generatedAll.set(blockId, []);
      generatedAll.get(blockId).push(e);
    } else if (b?.nodeId === node.id && b.role === "output") {
      if (!outputs.has(b.blockId)) outputs.set(b.blockId, []);
      outputs.get(b.blockId).push(e);
    } else if (b?.nodeId === node.id) {
      if (!generatedAll.has(b.blockId)) generatedAll.set(b.blockId, []);
      generatedAll.get(b.blockId).push(e);
    }
  }
  const generated = new Map(
    [...generatedAll.entries()].map(([id, list]) => [
      id,
      list.find((e) => !binding(e)?.part) || list[0],
    ]),
  );
  const required = new Set(node.blocks.map((b) => b.id));
  if (!node.hidden) required.add("title");
  const elements = live.filter(
    (e) =>
      e.id !== frameId &&
      !joined(e) &&
      (!binding(e) ||
        binding(e).nodeId !== node.id ||
        (binding(e).role === "annotation" && required.has(binding(e).blockId))),
  );
  const files = { ...(previous.files || {}) };
  let y = 130;
  const text = (id, value, kind, top, size = 28) => {
    const prior = generated.get(id),
      annotation = binding(prior || {})?.role === "annotation";
    const base =
      prior ||
      element("text", `md_${node.id}_${id}`, {
        x: 64,
        y: top,
        width: 1152,
        fontSize: size,
        fontFamily: kind === "code" || kind === "chunk" ? 3 : 5,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        autoResize: false,
        lineHeight: 1.3,
        frameId,
      });
    const next = tagged(
      {
        ...base,
        text: value,
        originalText: value,
        height:
          base.originalText === value && !reflow
            ? base.height
            : dimensions(value, base.fontSize || size, base.width || 1152),
        version: base.version + 1,
        versionNonce: nonce(),
        updated: Date.now(),
      },
      {
        projectId,
        nodeId: node.id,
        blockId: id,
        kind,
        role: annotation ? "annotation" : "generated",
      },
    );
    if (reflow && !annotation) Object.assign(next, { x: 64, y: top, width: 1152, frameId });
    const index = elements.findIndex((e) => e.id === next.id);
    if (index >= 0) elements[index] = next;
    else elements.push(next);
    return next;
  };
  if (!node.hidden) text("title", node.title, "title", 48, 48);
  for (const block of node.blocks) {
    if (block.kind === "image") {
      const resource = resources[block.url],
        prior = generated.get(block.id);
      if (resource) {
        const fileId = resource.id || `asset_${block.id}`;
        files[fileId] = { ...resource, id: fileId };
        const base =
          (prior?.type === "image" ? prior : null) ||
          element("image", `md_${node.id}_${block.id}`, {
            x: 64,
            y,
            width: 640,
            height: 300,
            fileId,
            scale: [1, 1],
            status: "saved",
            frameId,
          });
        const changed = base.fileId !== fileId || reflow || !prior;
        const image = tagged(
          {
            ...base,
            fileId,
            ...(reflow ? { x: 64, y, frameId } : {}),
            ...(changed
              ? { version: (base.version || 1) + 1, versionNonce: nonce(), updated: Date.now() }
              : {}),
          },
          { projectId, nodeId: node.id, blockId: block.id, kind: "image", role: "generated" },
        );
        elements.push(image);
        y = Math.max(y, image.y + image.height + 24);
      } else {
        text(block.id, `[Missing image: ${block.url}]`, "missing-image", y);
        y += 70;
      }
    } else if (block.kind === "math") {
      // An equation image, re-typeset only when its TeX changes (mathHash).
      const prior = generated.get(block.id);
      const hash = mathHash(block.math);
      const reuse = prior?.type === "image" && binding(prior)?.mathHash === hash && files[prior.fileId];
      const rendered = mathImages[block.id];
      if (reuse || rendered?.dataURL) {
        const fileId = reuse ? prior.fileId : `math_${hash}`;
        if (!reuse)
          files[fileId] = { id: fileId, mimeType: "image/svg+xml", dataURL: rendered.dataURL, created: Date.now() };
        const fresh = !prior || prior.type !== "image";
        const base = fresh
          ? element("image", `md_${node.id}_${block.id}`, {
              x: 64,
              y,
              fileId,
              scale: [1, 1],
              status: "saved",
              frameId,
            })
          : prior;
        // Keep the user's size and place; a new rendering keeps its height and the TeX's aspect ratio.
        const size = reuse
          ? {}
          : fresh || reflow
            ? { width: rendered.width, height: rendered.height }
            : { width: (prior.height / rendered.height) * rendered.width };
        const image = tagged(
          {
            ...base,
            ...size,
            fileId,
            customData: { ...base.customData, scratchy: { ...base.customData?.scratchy, math: { ...block.math } } },
            ...(reflow ? { x: block.math.display ? Math.max(64, 640 - (size.width ?? base.width) / 2) : 64, y, frameId } : {}),
            ...(fresh && block.math.display ? { x: Math.max(64, 640 - rendered.width / 2) } : {}),
            ...(reuse && !reflow ? {} : { version: (base.version || 1) + 1, versionNonce: nonce(), updated: Date.now() }),
          },
          { projectId, nodeId: node.id, blockId: block.id, kind: "math", mathHash: hash, role: "generated" },
        );
        elements.push(image);
        y = Math.max(y, image.y + image.height + 24);
      } else {
        const msg = rendered?.error ? `[Equation error: ${rendered.error}]\n${block.text}` : block.text;
        const e = text(block.id, msg, "code", y, 24);
        y = Math.max(y, e.y + e.height + 24);
      }
    } else if (block.kind === "chunk") {
      const e = text(block.id, block.text, "chunk", y, 22);
      y = Math.max(y, e.y + e.height + 24);
      const out = outputs.get(block.id) || [];
      if (out.length) {
        const hash = chunkHash(block.text);
        const top = Math.min(...out.map((o) => o.y));
        const bottom = Math.max(...out.map((o) => o.y + o.height));
        const want = e.y + e.height + 12;
        // Follow the code down when it grows into the output, or on reflow.
        const dy = reflow || top < want ? want - top : 0;
        for (const o of out) {
          const stale = binding(o).codeHash !== hash;
          const opacity = stale ? 40 : 100;
          const changed = dy || o.opacity !== opacity;
          elements.push(
            changed
              ? {
                  ...o,
                  y: o.y + dy,
                  ...(reflow ? { frameId } : {}),
                  opacity,
                  customData: { ...o.customData, scratchy: { ...o.customData.scratchy, markdown: { ...binding(o), stale } } },
                  version: (o.version || 1) + 1,
                  versionNonce: nonce(),
                  updated: Date.now(),
                }
              : o,
          );
        }
        y = Math.max(y, bottom + dy + 24);
      }
    } else if (block.kind === "blockquote") {
      const priorGroup = generatedAll.get(block.id) || [];
      const priorBox = priorGroup.find((e) => e.type === "rectangle");
      const priorText = priorGroup.find((e) => e.type === "text");
      const boxId = priorBox?.id || `md_${node.id}_${block.id}_box`;
      const textId = priorText?.id || `md_${node.id}_${block.id}`;
      const width = priorBox && !reflow ? priorBox.width : 1120;
      const textH = dimensions(block.text, priorText?.fontSize || 24, Math.max(200, width - 40));
      const height = Math.max(priorBox && !reflow ? priorBox.height : 72, textH + 28);
      const box = tagged(
        {
          ...(priorBox ||
            element("rectangle", boxId, {
              x: 64,
              y,
              width,
              height,
              strokeColor: "#e67700",
              backgroundColor: "#fff3bf",
              fillStyle: "hachure",
              strokeWidth: 2,
              roundness: { type: 3 },
              frameId,
            })),
          ...(reflow ? { x: 64, y, width: 1120, frameId } : {}),
          height,
          boundElements: [{ id: textId, type: "text" }],
          version: (priorBox?.version || 1) + 1,
          versionNonce: nonce(),
          updated: Date.now(),
        },
        {
          projectId,
          nodeId: node.id,
          blockId: block.id,
          kind: "blockquote",
          part: "box",
          role: "generated",
        },
      );
      const label = tagged(
        {
          ...(priorText ||
            element("text", textId, {
              x: box.x + 20,
              y: box.y + Math.max(12, (box.height - textH) / 2),
              width: Math.max(160, box.width - 40),
              fontSize: 24,
              fontFamily: 5,
              strokeColor: "#5c3c00",
              textAlign: "left",
              verticalAlign: "middle",
              autoResize: false,
              lineHeight: 1.3,
              frameId,
            })),
          x: box.x + 20,
          y: box.y + Math.max(12, (box.height - textH) / 2),
          width: Math.max(160, box.width - 40),
          height: textH,
          containerId: box.id,
          text: block.text,
          originalText: block.text,
          version: (priorText?.version || 1) + 1,
          versionNonce: nonce(),
          updated: Date.now(),
        },
        { projectId, nodeId: node.id, blockId: block.id, kind: "blockquote", role: "generated" },
      );
      elements.push(box, label);
      y = Math.max(y, box.y + box.height + 24);
    } else if (block.kind === "table" && block.table) {
      const priorGroup = generatedAll.get(block.id) || [];
      const hash = shortHash(block.markdown);
      const reusable =
        !reflow &&
        priorGroup.length > 0 &&
        priorGroup.every((e) => binding(e)?.tableHash === hash);
      if (reusable) {
        elements.push(...priorGroup);
        const maxBottom = Math.max(...priorGroup.map((e) => e.y + e.height));
        y = Math.max(y, maxBottom + 24);
      } else {
        const cols = block.table.headers.length;
        const rows = [block.table.headers, ...block.table.rows];
        const tableW = 1152;
        const colW = Math.floor(tableW / cols);
        const rowH = 48;
        const groupId = `grp_${node.id}_${block.id}`;
        const originX = priorGroup.length && !reflow ? Math.min(...priorGroup.map((e) => e.x)) : 64;
        const originY = priorGroup.length && !reflow ? Math.min(...priorGroup.map((e) => e.y)) : y;
        rows.forEach((cells, rIdx) => {
          const isHeader = rIdx === 0;
          cells.forEach((cell, cIdx) => {
            const cx = originX + cIdx * colW;
            const cy = originY + rIdx * rowH;
            const rectId = `md_${node.id}_${block.id}_r${rIdx}c${cIdx}`;
            const txtId = `${rectId}_t`;
            const meta = {
              projectId,
              nodeId: node.id,
              blockId: block.id,
              kind: "table",
              tableHash: hash,
              role: "generated",
            };
            elements.push(
              tagged(
                element("rectangle", rectId, {
                  x: cx,
                  y: cy,
                  width: colW,
                  height: rowH,
                  strokeColor: "#495057",
                  backgroundColor: isHeader ? "#e7f5ff" : rIdx % 2 ? "#ffffff" : "#f8f9fa",
                  fillStyle: "solid",
                  strokeWidth: isHeader ? 2 : 1,
                  roughness: 1,
                  groupIds: [groupId],
                  boundElements: [{ id: txtId, type: "text" }],
                  frameId,
                  versionNonce: nonce(),
                }),
                { ...meta, part: "cell" },
              ),
              tagged(
                element("text", txtId, {
                  x: cx + 10,
                  y: cy + 10,
                  width: Math.max(40, colW - 20),
                  height: rowH - 20,
                  text: cell,
                  originalText: cell,
                  fontSize: isHeader ? 20 : 18,
                  fontFamily: 5,
                  strokeColor: "#1e1e1e",
                  textAlign: "left",
                  verticalAlign: "middle",
                  containerId: rectId,
                  autoResize: false,
                  lineHeight: 1.25,
                  groupIds: [groupId],
                  frameId,
                  versionNonce: nonce(),
                }),
                { ...meta, part: "text" },
              ),
            );
          });
        });
        y = Math.max(y, originY + rows.length * rowH + 24);
      }
    } else if (block.kind === "mermaid") {
      const priorGroup = generatedAll.get(block.id) || [];
      const hash = shortHash(block.text);
      const diagramId = blockDiagramId(node.id, block.id);
      const priorSource = diagramsIn(priorGroup).get(diagramId)?.source;
      // Unchanged code, or code the drawing itself wrote: nothing to redraw.
      const reusable =
        !reflow &&
        priorGroup.length > 0 &&
        (priorSource !== undefined
          ? priorSource === block.text
          : priorGroup.every((e) => binding(e)?.mermaidHash === hash));
      const rendered = mermaidScenes[block.id];
      const meta = {
        projectId,
        nodeId: node.id,
        blockId: block.id,
        kind: "mermaid",
        mermaidHash: hash,
        role: "generated",
      };
      if (reusable) {
        elements.push(...priorGroup.map((e) => tagged(e, meta)));
        const maxBottom = Math.max(...priorGroup.map((e) => e.y + e.height));
        y = Math.max(y, maxBottom + 24);
      } else if (rendered?.elements?.length) {
        // New code merges into the drawing by node: what was moved stays put.
        const keep = reflow ? [] : priorGroup.filter((e) => diagramTag(e)?.diagramId === diagramId);
        const origin =
          priorGroup.length && !reflow
            ? { x: Math.min(...priorGroup.map((e) => e.x)), y: Math.min(...priorGroup.map((e) => e.y)) }
            : { x: 64, y };
        if (rendered.files) Object.assign(files, rendered.files);
        const merged = mergeDiagram(keep, rendered.elements, {
          origin,
          frameId,
          groupIds: [`grp_${node.id}_${block.id}`],
        })
          .filter((e) => !e.isDeleted)
          .map((e) => tagged({ ...e, frameId }, meta));
        elements.push(...merged);
        const maxBottom = Math.max(...merged.map((e) => e.y + (e.height || 0)));
        y = Math.max(y, maxBottom + 24);
      } else {
        const msg = rendered?.error
          ? `[Mermaid diagram error: ${rendered.error}]\n${block.text}`
          : block.text;
        const e = text(block.id, msg, "code", y, 20);
        y = Math.max(y, e.y + e.height + 24);
      }
    } else {
      const e = text(block.id, block.text, block.kind, y);
      const singleLink =
        block.links?.length === 1 && (/^https?:\/\//i.test(block.links[0]) || isBoardLink(block.links[0]))
          ? block.links[0]
          : null;
      // A board link added on the canvas stays until the Markdown gives the block a link.
      if (singleLink) e.link = singleLink;
      else if (binding(e).role === "generated" && !isBoardLink(e.link)) e.link = null;
      if (binding(e).role !== "annotation") y = Math.max(y, e.y + e.height + 24);
    }
  }
  const order = new Map(old.map((e, i) => [e.id, i]));
  elements.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  return {
    ...previous,
    type: "excalidraw",
    elements: [frame, ...elements],
    files,
  };
}
export function adoptText(scene, projectId, nodeId, pairs) {
  return {
    ...scene,
    elements: scene.elements.map((e) =>
      pairs.has(e.id)
        ? tagged(e, {
            projectId,
            nodeId,
            blockId: pairs.get(e.id),
            kind: "paragraph",
            role: "annotation",
          })
        : e,
    ),
  };
}
export function tagAnnotation(e, projectId, nodeId, blockId = `text_${e.id}`) {
  return tagged(e, { projectId, nodeId, blockId, kind: "paragraph", role: "annotation" });
}
export function slideFrame(scene, nodeId) {
  return scene.elements.find(
    (e) => e.type === "frame" && e.id === `slide_${nodeId}` && !e.isDeleted,
  );
}
export function ensureFrame(scene, nodeId, title) {
  if (slideFrame(scene, nodeId)) return scene;
  return {
    ...scene,
    elements: [
      element("frame", `slide_${nodeId}`, { ...SLIDE, name: title, locked: true }),
      ...scene.elements.map((e) => ({ ...e, frameId: e.frameId || `slide_${nodeId}` })),
    ],
  };
}
export function cloneScene(scene, projectId, nodeId) {
  const ids = new Map(scene.elements.map((e) => [e.id, uid()]));
  const primaryFrame = scene.elements.find(
    (e) => e.type === "frame" && e.id.startsWith("slide_") && !e.isDeleted,
  );
  if (primaryFrame) ids.set(primaryFrame.id, `slide_${nodeId}`);
  const groups = new Map();
  const mapGroup = (g) => {
    if (!groups.has(g)) groups.set(g, uid());
    return groups.get(g);
  };
  return {
    ...structuredClone(scene),
    elements: scene.elements.map((e) => {
      const next = {
        ...structuredClone(e),
        id: ids.get(e.id),
        frameId: e.frameId ? ids.get(e.frameId) || `slide_${nodeId}` : null,
        groupIds: (e.groupIds || []).map(mapGroup),
      };
      if (next.containerId) next.containerId = ids.get(next.containerId) || null;
      if (next.boundElements)
        next.boundElements = next.boundElements
          .map((b) => ({ ...b, id: ids.get(b.id) }))
          .filter((b) => b.id);
      for (const key of ["startBinding", "endBinding"])
        if (next[key]) next[key] = { ...next[key], elementId: ids.get(next[key].elementId) };
      if (binding(next)) return tagged(next, { ...binding(next), projectId, nodeId });
      return next;
    }),
  };
}
