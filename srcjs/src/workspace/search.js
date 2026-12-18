// Workspace search: the query language shared by the palette, All boards and
// the explorer, on top of the ranked text matching in core/search.js.
//
// Besides words, a query may hold filters:
//   in:<project>      boards and canvases of a project
//   folder:<name>     boards in a folder (or its subfolders)
//   label:<text>      boards with this text in their drawing
//   type:board|canvas|project|command
//   pinned            pinned boards (also is:pinned)
//   updated:<7d       changed in the last 7 days (h, d, w, m, y; >30d for older; today)
// A value with spaces goes in quotes: in:"Q3 review".
import { normalize, terms, tier, contains } from "../core/search.js";
import { el } from "./dom.js";

const KEYS = new Set(["in", "folder", "label", "type", "is", "updated"]);
const TYPE_NAMES = {
  board: "board", boards: "board", drawing: "board", drawings: "board",
  canvas: "canvas", canvases: "canvas", slide: "canvas", slides: "canvas",
  project: "project", projects: "project",
  command: "command", commands: "command", action: "command", actions: "command",
};
const UNITS = { h: 36e5, d: 864e5, w: 7 * 864e5, m: 30 * 864e5, y: 365 * 864e5 };

/**
 * Splits a query into { terms, filters, text }: terms are the search words
 * (see core/search.js), filters [{ key, value, raw }] the filter tokens, with
 * raw as typed, and text the rest of the query.
 */
export function parseQuery(query) {
  const filters = [],
    text = [];
  for (const m of String(query || "").matchAll(/([^\s:"]+):("[^"]*"?|\S*)|"[^"]*"?|\S+/g)) {
    const raw = m[0],
      key = m[1] && normalize(m[1]);
    if (key && KEYS.has(key)) filters.push({ key, value: normalize(m[2].replace(/^"|"$/g, "")).trim(), raw });
    else if (normalize(raw) === "pinned") filters.push({ key: "is", value: "pinned", raw });
    else text.push(raw);
  }
  return { filters, terms: terms(text.join(" ")), text: text.join(" ") };
}

/** A test on a time for an updated: value, or null if it isn't one. */
export function updatedTest(value, now = Date.now()) {
  if (value === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return (t) => t >= d.getTime();
  }
  const m = /^(<=?|>=?)?(\d+(?:\.\d+)?)([hdwmy])?$/.exec(value);
  if (!m) return null;
  const since = now - Number(m[2]) * UNITS[m[3] || "d"];
  return m[1]?.startsWith(">") ? (t) => t < since : (t) => t >= since;
}

/** The type a type: value names, or null. */
export const typeName = (value) => TYPE_NAMES[value] || null;

const has = (text, value) => terms(value).every((w) => contains(text, w));

/**
 * Whether something passes every filter. `facts` describes it: { type,
 * project, folder, labels, pinned, updatedAt }; anything but its type is
 * missing for a command, which then fails the board filters. Filters with no
 * value yet (in: while typing) or a value that isn't understood are skipped.
 */
export function passes(filters, facts, now = Date.now()) {
  for (const { key, value } of filters) {
    if (!value) continue;
    if (key === "type") {
      const t = typeName(value);
      if (t && facts.type !== t) return false;
    } else if (key === "is") {
      if (value === "pinned" && !facts.pinned) return false;
    } else if (key === "updated") {
      const test = updatedTest(value, now);
      if (test && !(facts.updatedAt && test(facts.updatedAt))) return false;
    } else {
      const field = { in: facts.project, folder: facts.folder, label: facts.labels }[key];
      if (field == null || !has(field, value)) return false;
    }
  }
  return true;
}

const labelText = (b) => (b.labels || []).map((t) => t.text).join(" ");
const plainFacts = (b) => ({ type: "board", labels: labelText(b), pinned: b.pinned, updatedAt: b.updatedAt });

/**
 * Boards matching `query`, best first: by tier (core/search.js), then pinned,
 * then most recently changed. `facts(board)` adds the project and folder the
 * filters look at. Returns [{ board, matches, tier }], where matches are the
 * board's text labels that hold a search word.
 */
export function searchBoards(boards, query, { facts = plainFacts, now = Date.now() } = {}) {
  const q = parseQuery(query);
  return boards
    .filter((b) => !b.deletedAt)
    .map((b) => {
      const f = { ...plainFacts(b), ...facts(b) };
      if (!passes(q.filters, f, now)) return null;
      const t = tier(q.terms, b.title, f.labels);
      if (t < 0) return null;
      const matches = q.terms.length ? (b.labels || []).filter((l) => q.terms.some((w) => contains(l.text, w))) : [];
      return { board: b, matches, tier: t, score: t };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        Number(Boolean(b.board.pinned)) - Number(Boolean(a.board.pinned)) ||
        (b.board.updatedAt || 0) - (a.board.updatedAt || 0),
    );
}

/** Whether a title matches the words of a query (filters are ignored). */
export const titleMatches = (query, title) => tier(parseQuery(query).terms, title) >= 0;

/**
 * Chips for the filters in a search box, each with a button that takes it
 * out of the query again. Fills `host` (hidden when there are none) and
 * calls `onChange` after a chip is removed.
 */
export function renderFilterChips(host, input, onChange) {
  const { filters } = parseQuery(input.value);
  host.replaceChildren();
  host.hidden = !filters.length;
  for (const f of filters) {
    const label = f.key === "is" ? f.value : `${f.key}: ${f.value || "…"}`;
    const chip = el("span", undefined, "ws-chip");
    const remove = el("button", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove filter ${label}`);
    remove.onclick = () => {
      input.value = input.value.replace(f.raw, "").replace(/\s{2,}/g, " ").trim();
      onChange();
      input.focus();
    };
    chip.append(el("span", label), remove);
    host.append(chip);
  }
}
