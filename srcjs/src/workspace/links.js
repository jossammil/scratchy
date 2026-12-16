// Links between boards: scratchy://board/<boardId>?element=<elementId>.
// Board IDs never change on rename, so a link survives renames and moves;
// imports and copies that do change IDs rewrite links with remapLinks().
const BOARD_LINK = /^scratchy:\/\/board\/([\w-]+)\/?(?:\?element=([\w-]+))?$/i;

export const boardLink = (boardId, elementId = null) =>
  `scratchy://board/${boardId}${elementId ? `?element=${elementId}` : ""}`;

/** { boardId, elementId } for a board link, otherwise null. */
export function parseBoardLink(link) {
  const m = typeof link === "string" && link.trim().match(BOARD_LINK);
  return m ? { boardId: m[1], elementId: m[2] || null } : null;
}

export const isBoardLink = (link) => Boolean(parseBoardLink(link));

/** #board=<id>&element=<id> in a page address, for deep links into the workspace. */
export function parseBoardHash(hash) {
  const params = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const boardId = params.get("board");
  return boardId && /^[\w-]+$/.test(boardId)
    ? { boardId, elementId: /^[\w-]+$/.test(params.get("element") || "") ? params.get("element") : null }
    : null;
}

/** Every board link in a scene: [{ elementId, boardId, targetElementId }]. */
export function boardLinksIn(scene) {
  const found = [];
  for (const e of scene?.elements || []) {
    if (e.isDeleted) continue;
    const link = parseBoardLink(e.link);
    if (link) found.push({ elementId: e.id, boardId: link.boardId, targetElementId: link.elementId });
  }
  return found;
}

/**
 * Rewrites board links whose board ID is in `boards` (a Map or object of
 * old -> new ID). Returns the same array when nothing changed. With `bump`,
 * changed elements get a new version so a live editor accepts them.
 */
export function remapLinks(elements, boards, { bump = false } = {}) {
  const get = boards instanceof Map ? (id) => boards.get(id) : (id) => boards?.[id];
  let changed = false;
  const next = (elements || []).map((e) => {
    const link = parseBoardLink(e.link);
    const to = link && get(link.boardId);
    if (!to || to === link.boardId) return e;
    changed = true;
    return {
      ...e,
      link: boardLink(to, link.elementId),
      ...(bump
        ? { version: (e.version || 0) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() }
        : {}),
    };
  });
  return changed ? next : elements;
}

/** A scene with its board links remapped (the same object when nothing changed). */
export function remapSceneLinks(scene, boards) {
  if (!scene?.elements) return scene;
  const elements = remapLinks(scene.elements, boards);
  return elements === scene.elements ? scene : { ...scene, elements };
}

/** A board's parentLink with its board ID remapped. */
export function remapParent(parentLink, boards) {
  if (!parentLink?.boardId) return parentLink ?? null;
  const get = boards instanceof Map ? (id) => boards.get(id) : (id) => boards?.[id];
  const to = get(parentLink.boardId);
  return to && to !== parentLink.boardId ? { ...parentLink, boardId: to } : parentLink;
}

/** The text a shape shows: its own text, or its bound label's. */
export function elementLabel(element, elements) {
  if (!element) return "";
  if (element.type === "text") return (element.originalText || element.text || "").trim();
  const bound = (element.boundElements || []).find((b) => b.type === "text");
  const label = bound && elements.find((e) => e.id === bound.id && !e.isDeleted);
  return (label?.originalText || label?.text || "").trim();
}

/**
 * The element that should carry a link for a selection: a bound label's
 * container (so the whole shape links), otherwise the element itself.
 */
export function linkTarget(element, elements) {
  if (element?.type === "text" && element.containerId) {
    const container = elements.find((e) => e.id === element.containerId && !e.isDeleted);
    if (container) return container;
  }
  return element || null;
}
