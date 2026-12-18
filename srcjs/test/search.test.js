import { test } from "node:test";
import assert from "node:assert/strict";
import { editDistance, typoLimit, terms, tier, rank, contains } from "../src/core/search.js";
import { parseQuery, passes, searchBoards, updatedTest, titleMatches } from "../src/workspace/search.js";

test("edit distance counts swaps as one edit, stops early and can match a word's start", () => {
  assert.equal(editDistance("reveiw", "review"), 1);
  assert.equal(editDistance("anlysis", "analysis"), 1);
  assert.equal(editDistance("kitten", "sitting"), 3);
  assert.equal(editDistance("kitten", "sitting", 1), 2, "gives up past the limit");
  assert.equal(editDistance("anlys", "analysis", 1, { prefix: true }), 1);
  assert.equal(editDistance("anlys", "analysis", 1), 2);
  assert.deepEqual([3, 4, 7, 8].map(typoLimit), [0, 1, 1, 2]);
});

test("tiers: exact title, prefix, in title, in text, then typos", () => {
  const t = (q, title, text) => tier(terms(q), title, text);
  assert.equal(t("q3 review", "Q3 Review"), 0);
  assert.equal(t("q3 re", "Q3 Review"), 1);
  assert.equal(t("rev q3", "Q3 Review"), 1, "every word starts a title word");
  assert.equal(t("view", "Q3 Review"), 2);
  assert.equal(t("cafe", "Overview", "Café policy"), 3);
  assert.equal(t("reveiw", "Q3 Review"), 4);
  assert.equal(t("anlysis", "Notes", "Data analysis"), 4);
  assert.equal(t("dta", "Data"), -1, "short words need an exact match");
  assert.equal(t("reveiw missing", "Q3 Review"), -1, "every word must match");
  assert.equal(t('"q3 review"', "Old Q3 review notes"), 1, "a phrase at a word start is a prefix match");
  assert.equal(t('"3 review"', "Old Q3 review notes"), 2, "quoted phrases stay whole");
  assert.equal(t('"review q3"', "Q3 Review"), -1);
  assert.equal(t("", "Anything"), 0);
  assert.ok(contains("Data analysis", "analysys"));
});

test("rank keeps exact matches above typo matches and ties in their order", () => {
  const items = ["Revenue", "Review notes", "Reveiw draft", "Q3 Review", "Unrelated"];
  const out = rank(items, "review", (s) => ({ title: s }));
  assert.deepEqual(out.map((r) => r.item), ["Review notes", "Q3 Review", "Reveiw draft"]);
  assert.deepEqual(out.map((r) => r.tier), [1, 1, 4]);
});

test("queries split into words and filters; quoted values and unknown keys", () => {
  const q = parseQuery('roadmap in:"Q3 plan" folder:work type:canvas pinned updated:<7d http://x.org');
  assert.deepEqual(q.terms, ["roadmap", "http://x.org"]);
  assert.deepEqual(
    q.filters.map((f) => [f.key, f.value]),
    [["in", "q3 plan"], ["folder", "work"], ["type", "canvas"], ["is", "pinned"], ["updated", "<7d"]],
  );
  assert.equal(q.filters[0].raw, 'in:"Q3 plan"');
  assert.deepEqual(parseQuery("in:").filters, [{ key: "in", value: "", raw: "in:" }]);
});

test("filters: project, folder, text, type, pinned and updated", () => {
  const now = Date.UTC(2026, 11, 17);
  const day = 864e5;
  const facts = { type: "canvas", project: "Q3 plan", folder: "Work / Clients", labels: "Retry policy", pinned: true, updatedAt: now - 2 * day };
  const ok = (query) => passes(parseQuery(query).filters, facts, now);
  assert.ok(ok("in:q3"));
  assert.ok(ok("in:\"q3 plan\" folder:clients label:retry type:slides pinned updated:<7d"));
  assert.ok(!ok("in:roadmap"));
  assert.ok(!ok("type:board"));
  assert.ok(!ok("updated:<1d"));
  assert.ok(ok("updated:>1d"));
  assert.ok(ok("in: type:nonsense updated:soon"), "empty or unknown values are skipped");
  assert.ok(!passes(parseQuery("pinned").filters, { type: "command" }, now), "commands fail board filters");
  assert.ok(passes(parseQuery("type:command").filters, { type: "command" }, now));
  assert.equal(updatedTest("2w", now)(now - 10 * day), true);
  assert.equal(updatedTest("soon", now), null);
});

test("searchBoards ranks by tier, then pinned, then recent; filters use the facts given", () => {
  const boards = [
    { id: "a", title: "Notes", updatedAt: 3, labels: [{ id: "l1", text: "Customer reveiw" }] },
    { id: "b", title: "Review", updatedAt: 1, labels: [] },
    { id: "c", title: "Review board", updatedAt: 2, pinned: true, labels: [] },
    { id: "d", title: "Review board", updatedAt: 5, labels: [] },
    { id: "e", title: "Review", updatedAt: 9, deletedAt: 10, labels: [] },
  ];
  const found = searchBoards(boards, "review");
  assert.deepEqual(found.map((r) => r.board.id), ["b", "c", "d", "a"]);
  assert.deepEqual(found.map((r) => r.tier), [0, 1, 1, 4]);
  assert.equal(found[3].matches[0].id, "l1", "a label with a typo is still shown as the match");
  const facts = (b) => ({ project: b.id === "c" ? "Launch" : "My sketches" });
  assert.deepEqual(searchBoards(boards, "in:launch", { facts }).map((r) => r.board.id), ["c"]);
  assert.deepEqual(searchBoards(boards, "pinned").map((r) => r.board.id), ["c"]);
  assert.ok(titleMatches("in:anything revew", "Review"), "the explorer ignores filters and allows typos");
});
