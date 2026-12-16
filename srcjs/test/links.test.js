import test from "node:test";
import assert from "node:assert/strict";
import {
  boardLink,
  parseBoardLink,
  isBoardLink,
  parseBoardHash,
  boardLinksIn,
  remapLinks,
  remapSceneLinks,
  remapParent,
  elementLabel,
  linkTarget,
} from "../src/workspace/links.js";

test("board links round trip and reject other links", () => {
  const id = "3f2a9c1e-77b0-4f6a-9d2e-0c5b8a1e2f3d";
  assert.equal(boardLink(id), `scratchy://board/${id}`);
  assert.deepEqual(parseBoardLink(boardLink(id, "el_9-x")), { boardId: id, elementId: "el_9-x" });
  assert.deepEqual(parseBoardLink(`scratchy://board/${id}/`), { boardId: id, elementId: null });
  for (const link of [null, "", "https://example.com", "scratchy://board/", "scratchy://board/a b", "javascript:alert(1)"])
    assert.equal(isBoardLink(link), false, String(link));
  assert.deepEqual(parseBoardHash("#board=abc&element=e1"), { boardId: "abc", elementId: "e1" });
  assert.deepEqual(parseBoardHash("#board=abc&element=<x>"), { boardId: "abc", elementId: null });
  assert.equal(parseBoardHash("#r=http://127.0.0.1&token=1"), null);
});

test("remapping rewrites only moved boards and keeps element targets", () => {
  const elements = [
    { id: "a", type: "rectangle", link: boardLink("old", "e1"), version: 3 },
    { id: "b", type: "rectangle", link: boardLink("kept"), version: 1 },
    { id: "c", type: "text", link: "https://example.com", version: 1 },
    { id: "d", type: "rectangle", link: null, version: 1 },
  ];
  const map = new Map([["old", "new"]]);
  const next = remapLinks(elements, map, { bump: true });
  assert.equal(next[0].link, boardLink("new", "e1"));
  assert.equal(next[0].version, 4);
  assert.equal(next[1], elements[1]);
  assert.equal(next[2], elements[2]);
  assert.equal(elements[0].link, boardLink("old", "e1"), "input left untouched");
  assert.equal(remapLinks(elements, { other: "x" }), elements, "same array when nothing moved");
  const scene = { type: "excalidraw", elements };
  assert.equal(remapSceneLinks(scene, {}), scene);
  assert.equal(remapSceneLinks(scene, { old: "new" }).elements[0].link, boardLink("new", "e1"));
  assert.deepEqual(remapParent({ boardId: "old", elementId: "a" }, map), { boardId: "new", elementId: "a" });
  assert.equal(remapParent(null, map), null);
  assert.deepEqual(
    boardLinksIn({ elements: [...elements, { id: "z", link: boardLink("gone"), isDeleted: true }] }),
    [
      { elementId: "a", boardId: "old", targetElementId: "e1" },
      { elementId: "b", boardId: "kept", targetElementId: null },
    ],
  );
});

test("a shape's label names its detail board and the container carries the link", () => {
  const elements = [
    { id: "box", type: "rectangle", boundElements: [{ type: "text", id: "label" }] },
    { id: "label", type: "text", containerId: "box", text: "Data\npipeline", originalText: "Data pipeline" },
    { id: "free", type: "text", text: "Note" },
  ];
  assert.equal(elementLabel(elements[0], elements), "Data pipeline");
  assert.equal(elementLabel(elements[2], elements), "Note");
  assert.equal(linkTarget(elements[1], elements), elements[0]);
  assert.equal(linkTarget(elements[2], elements), elements[2]);
});
