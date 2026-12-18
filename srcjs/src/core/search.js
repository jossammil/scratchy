// Text search shared by the workspace (palette, All boards, explorer,
// filmstrip) and the editor's sticker search. Matches are ranked in tiers, so
// exact matches stay predictable and typo matches only fill in below them:
//
//   0  the title is the query
//   1  the title starts with it, or every word starts a word of the title
//   2  every word is in the title
//   3  every word is in the title or the other text
//   4  every word is there, allowing typos
//
// A typo is a bounded Damerau-Levenshtein distance (adjacent swaps count as
// one edit): one edit for words of 4 to 7 letters, two for 8 or more; shorter
// words must match exactly. A word may also be the start of a longer word
// with a typo in it, so results keep up while a word is half typed.

/** Lower case, without accents. */
export const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/** The edits a word of this length may have and still match. */
export const typoLimit = (length) => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/**
 * Edit distance from `a` to `b` (insertions, deletions, substitutions and
 * adjacent swaps), or to the closest start of `b` when `prefix` is set.
 * Gives up early: returns `max + 1` for anything further than `max`.
 */
export function editDistance(a, b, max = Infinity, { prefix = false } = {}) {
  const m = a.length,
    n = b.length;
  if (!prefix && Math.abs(m - n) > max) return max + 1;
  if (m === 0) return 0;
  // Rows are a's letters; with prefix set, the best cell of the last row wins.
  // A row whose best cell is over max ends the search: no later cell can be lower.
  let prev2 = null,
    prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const row = new Array(n + 1);
    row[0] = i;
    let best = row[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      row[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  const d = prefix ? Math.min(...prev) : prev[n];
  return d > max ? max + 1 : d;
}

const tokenCache = new Map();
/** The distinct words of normalized text. */
function tokens(text) {
  let t = tokenCache.get(text);
  if (!t) {
    if (tokenCache.size > 4000) tokenCache.clear();
    t = [...new Set(text.split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
    tokenCache.set(text, t);
  }
  return t;
}

/** Whether `term` is a word of `text` with a typo (or the start of one). */
function typoIn(term, text) {
  const k = typoLimit(term.length);
  if (!k || term.includes(" ")) return false;
  for (const tok of tokens(text)) {
    if (tok.length < term.length - k) continue;
    if (editDistance(term, tok, k, { prefix: true }) <= k) return true;
  }
  return false;
}

// Whether phrase `w` appears in `t` at the start of a word.
const startsWord = (t, w) => {
  for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (i === 0 || /[^\p{L}\p{N}]/u.test(t[i - 1])) return true;
  return false;
};

/** Splits text into normalized search words; "quoted phrases" stay whole. */
export function terms(query) {
  const out = [];
  for (const m of normalize(query).matchAll(/"([^"]*)"?|(\S+)/g)) {
    const t = (m[1] ?? m[2]).trim().replace(/\s+/g, " ");
    if (t) out.push(t);
  }
  return out;
}

/**
 * The tier (0-4, see above) at which `title` and `text` match the search
 * words `list` (from terms()), or -1 if they don't. No words match at tier 0.
 */
export function tier(list, title, text = "") {
  if (!list.length) return 0;
  const t = normalize(title),
    rest = normalize(text);
  const phrase = list.join(" ");
  if (t.trim() === phrase) return 0;
  if (t.startsWith(phrase)) return 1;
  const words = tokens(t);
  if (list.every((w) => (w.includes(" ") ? startsWord(t, w) : words.some((x) => x.startsWith(w))))) return 1;
  if (list.every((w) => t.includes(w))) return 2;
  if (list.every((w) => t.includes(w) || rest.includes(w))) return 3;
  if (list.every((w) => t.includes(w) || rest.includes(w) || typoIn(w, t) || typoIn(w, rest))) return 4;
  return -1;
}

/** Whether `text` contains search word `term` exactly or with a typo. */
export function contains(text, term) {
  const t = normalize(text);
  return t.includes(term) || typoIn(term, t);
}

/** A test for one search: matcher(query)(title, text) is true when they match. */
export const matcher = (query) => {
  const list = terms(query);
  return (title, text) => tier(list, title, text) >= 0;
};

/**
 * Ranks `items` for `query`. `fields(item)` gives { title, text }; ties keep
 * the items' order. Returns [{ item, tier }] for the items that match.
 */
export function rank(items, query, fields) {
  const list = typeof query === "string" ? terms(query) : query;
  return items
    .map((item, i) => {
      const f = fields(item);
      return { item, i, tier: tier(list, f.title, f.text) };
    })
    .filter((r) => r.tier >= 0)
    .sort((a, b) => a.tier - b.tier || a.i - b.i)
    .map(({ item, tier }) => ({ item, tier }));
}
