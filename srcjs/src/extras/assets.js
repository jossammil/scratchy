// Sticker libraries and Open Peeps people for the editor.

/** The sticker libraries listed in <base>/index.json (written by the build from manifest.csv). */
export async function stickerIndex(base) {
  const res = await fetch(new URL("index.json", base));
  if (!res.ok) throw new Error("The sticker list could not be loaded.");
  return res.json();
}

/** One .excalidrawlib file as a Blob, which Excalidraw's updateLibrary() reads. */
export async function stickerLibrary(base, file) {
  const res = await fetch(new URL(file, base));
  if (!res.ok) throw new Error(`${file} could not be loaded.`);
  return new Blob([await res.text()], { type: "application/vnd.excalidrawlib+json" });
}

const libraryItemCache = new Map();

/** Parses a bundled .excalidrawlib into individual sticker entries [{ index, name, elements }]. */
export async function stickerLibraryItems(base, file) {
  const url = new URL(file, base).href;
  if (libraryItemCache.has(url)) return libraryItemCache.get(url);
  const task = fetch(url)
    .then(async (res) => {
      if (!res.ok) throw new Error(`${file} could not be loaded.`);
      const raw = await res.json();
      const list = raw.libraryItems || raw.library || [];
      return list.map((entry, index) => {
        const elements = (Array.isArray(entry) ? entry : entry.elements || []).filter((e) => !e.isDeleted);
        const textHint = elements.find((e) => e.type === "text" && e.text?.trim())?.text?.trim()?.slice(0, 40) || "";
        return {
          index,
          name: (!Array.isArray(entry) && entry.name) || textHint || `#${index + 1}`,
          elements,
        };
      });
    })
    .catch((err) => {
      libraryItemCache.delete(url);
      throw err;
    });
  libraryItemCache.set(url, task);
  return task;
}

/** Clones a sticker's elements with fresh IDs and normalized origin for ctrl.add(). */
export function stickerItemScene(elements) {
  const live = (elements || []).filter((e) => !e.isDeleted);
  if (!live.length) return { elements: [], files: {} };
  const minX = Math.min(...live.map((e) => e.x || 0));
  const minY = Math.min(...live.map((e) => e.y || 0));
  const ids = new Map(live.map((e) => [e.id, randomId()]));
  const groups = new Map();
  const groupId = randomId();
  const mapGroup = (g) => {
    if (!groups.has(g)) groups.set(g, randomId());
    return groups.get(g);
  };
  return {
    elements: live.map((e) => {
      const copy = {
        ...structuredClone(e),
        id: ids.get(e.id),
        x: (e.x || 0) - minX,
        y: (e.y || 0) - minY,
        groupIds: [...new Set([...(e.groupIds || []).map(mapGroup), groupId])],
      };
      if (copy.containerId) copy.containerId = ids.get(copy.containerId) || null;
      if (copy.boundElements) {
        copy.boundElements = copy.boundElements
          .map((b) => ({ ...b, id: ids.get(b.id) }))
          .filter((b) => b.id);
      }
      for (const key of ["startBinding", "endBinding"]) {
        if (copy[key]?.elementId && ids.has(copy[key].elementId))
          copy[key] = { ...copy[key], elementId: ids.get(copy[key].elementId) };
      }
      return copy;
    }),
    files: {},
  };
}

let dicebear = null;
const loadDicebear = () => (dicebear ||= Promise.all([import("@dicebear/core"), import("@dicebear/open-peeps")]));

/** Choices for each Open Peeps option (face, head, accessories ...), as exc_peep_options() gives. */
export async function peepOptions() {
  const [, openPeeps] = await loadDicebear();
  const props = openPeeps.schema.properties;
  return Object.fromEntries(Object.entries(props).map(([k, p]) => [k, p.items?.enum || p.default]));
}

/** An Open Peeps person as SVG text; options as in DiceBear (seed, face: [..], skinColor: [hex] ...). */
export async function peepSvg(options = {}) {
  const [{ createAvatar }, openPeeps] = await loadDicebear();
  return createAvatar(openPeeps, options).toString();
}

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join("");

/** An SVG (text) as an image element plus its file, ready for controller.add(). */
export function svgImageScene(svg, { x = 0, y = 0, width = 160, height = 160 } = {}) {
  const fileId = randomId();
  const bytes = new TextEncoder().encode(svg);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return {
    elements: [{ type: "image", id: randomId(), x, y, width, height, fileId, status: "saved", scale: [1, 1] }],
    files: { [fileId]: { id: fileId, mimeType: "image/svg+xml", dataURL: `data:image/svg+xml;base64,${btoa(bin)}`, created: Date.now() } },
  };
}
