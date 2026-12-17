// Laying a freshly drawn diagram over the one on the canvas, for diagram
// types that are laid out again from their code after every change (sequence
// diagrams, mind maps). Every part takes its place from the fresh layout,
// moved so an anchor stays where it was; parts that were there before keep
// their ids and anything the user set, such as colours. A part whose tag
// carries `look` (the colours the layout gave it) takes the fresh layout's
// colours unless the user changed them; one that just joined takes them too.
import { diagramTag } from "./canvas.js";

const STYLE_KEYS = ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity"];
const bump = (e) => ({
  ...e,
  version: (e.version || 1) + 1,
  versionNonce: Math.floor(Math.random() * 2 ** 31),
  updated: Date.now(),
});
const pick = (e, keys) => Object.fromEntries(keys.filter((k) => k in e).map((k) => [k, e[k]]));

export const corner = (list) => (list.length ? { x: Math.min(...list.map((e) => e.x)), y: Math.min(...list.map((e) => e.y)) } : null);

/**
 * Merges `fresh` into `existing` by role and key. `anchors` are functions
 * from a list of elements to a point (or null); the first that finds a point
 * in both drawings holds the diagram in place. `keep(fresh)` lists the style
 * properties a kept element keeps. Returns the diagram's elements, with
 * removed ones marked deleted.
 */
export function mergeLaidOut(existing, fresh, { anchors = [], keep, decorate = (e) => e, origin = null, frameId, groupIds = [] } = {}) {
  const live = existing.filter((e) => !e.isDeleted),
    exById = new Map(live.map((e) => [e.id, e]));
  const keyOf = (e) => {
    const t = diagramTag(e);
    return t && t.role !== "label" && !e.containerId ? `${t.role}:${t.key}` : null;
  };
  const exIndex = new Map();
  for (const e of live) {
    const k = keyOf(e);
    if (k) exIndex.set(k, e);
  }
  let from = null,
    to = null;
  for (const a of anchors) {
    const f = a(fresh),
      t = a(live);
    if (f && t) {
      from = f;
      to = t;
      break;
    }
  }
  from ||= corner(fresh) || { x: 0, y: 0 };
  to ||= corner(live) || origin || from;
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const host = { frameId: frameId ?? live[0]?.frameId ?? null };
  const place = (e) => decorate({ ...e, x: e.x + dx, y: e.y + dy, ...host, groupIds: [...new Set([...(e.groupIds || []), ...groupIds])] });
  keep ||= (fr) => (fr.type === "text" ? ["strokeColor"] : STYLE_KEYS);
  const idMap = new Map(),
    used = new Set(),
    match = new Map();
  for (const fr of fresh) {
    if (fr.containerId) continue;
    const k = keyOf(fr),
      ex = k && exIndex.get(k);
    if (ex && ex.type === fr.type && !used.has(ex.id)) {
      used.add(ex.id);
      idMap.set(fr.id, ex.id);
      match.set(fr.id, ex);
    }
  }
  const boundText = (e) => {
    const b = (e?.boundElements || []).find((x) => x.type === "text");
    return b ? exById.get(b.id) : null;
  };
  for (const fr of fresh) {
    if (!fr.containerId || !idMap.has(fr.containerId)) continue;
    const exLabel = boundText(exById.get(idMap.get(fr.containerId)));
    if (exLabel && !used.has(exLabel.id)) {
      used.add(exLabel.id);
      idMap.set(fr.id, exLabel.id);
      match.set(fr.id, exLabel);
    }
  }
  const styleOf = (ex, fr, keys) => {
    const look = diagramTag(ex)?.look,
      fresh = diagramTag(fr)?.look;
    // Colours the layout chose follow the layout, as do those of a shape or
    // arrow that just joined the diagram; colours the user chose stay.
    const follow = look ? Object.entries(look).every(([k, v]) => ex[k] === v) && look : fresh;
    if (follow) keys = keys.filter((k) => !(k in follow));
    // Text that can't be seen is never what the user wanted.
    if (fr.type === "text" && ex.strokeColor === "transparent") keys = keys.filter((k) => k !== "strokeColor");
    return pick(ex, keys);
  };
  const rebind = (b) => (b?.elementId ? { ...b, elementId: idMap.get(b.elementId) || b.elementId } : b);
  const out = fresh.map((fr) => {
    const ex = match.get(fr.id);
    const base = ex
      ? bump({
          ...fr,
          ...styleOf(ex, fr, keep(fr)),
          id: ex.id,
          x: fr.x + dx,
          y: fr.y + dy,
          groupIds: ex.groupIds,
          frameId: ex.frameId,
          link: ex.link ?? null,
          locked: ex.locked,
          version: ex.version,
          customData: { ...ex.customData, scratchy: { ...ex.customData?.scratchy, diagram: diagramTag(fr) } },
        })
      : place(fr);
    const next = { ...base };
    if (fr.containerId) next.containerId = idMap.get(fr.containerId) || fr.containerId;
    if (fr.startBinding) next.startBinding = rebind(fr.startBinding);
    if (fr.endBinding) next.endBinding = rebind(fr.endBinding);
    return next;
  });
  for (const e of live) if (!used.has(e.id)) out.push(bump({ ...e, isDeleted: true }));
  const finalIds = new Set(out.map((e) => e.id));
  const bound = new Map();
  const bind = (host, entry) => (bound.get(host) || bound.set(host, []).get(host)).push(entry);
  for (const e of out) {
    if (e.isDeleted) continue;
    if (e.containerId) bind(e.containerId, { id: e.id, type: "text" });
    if (e.type === "arrow") for (const b of [e.startBinding, e.endBinding]) if (b?.elementId) bind(b.elementId, { id: e.id, type: "arrow" });
  }
  return out.map((e) => {
    if (e.isDeleted || e.type === "text") return e;
    const own = bound.get(e.id) || [];
    // Arrows drawn by hand to a part of the diagram stay bound to it.
    const other = (exById.get(e.id)?.boundElements || []).filter((b) => b.type !== "text" && !finalIds.has(b.id));
    const all = [...own, ...other.filter((b) => !own.some((o) => o.id === b.id))];
    return { ...e, boundElements: all.length ? all : null };
  });
}
