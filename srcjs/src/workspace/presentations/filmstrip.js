// Left-sidebar slide filmstrip view: thumbnail cards in presentation order
// with drag-and-drop slide reordering.
import { el } from "../dom.js";
import { moveNode } from "../projects/markdown.js";
import { titleMatches } from "../search.js";

export class SlideFilmstrip {
  constructor(projectUI, host) {
    this.ui = projectUI;
    this.w = projectUI.w;
    this.host = host;
    this.urls = [];
    this.signature = "";
  }
  revoke() {
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
  }
  render(project, query = "") {
    if (!project?.managed) {
      this.revoke();
      this.signature = "";
      this.host.replaceChildren(
        el(
          "p",
          "Select a Markdown project (or Link to Markdown) to view and reorder slides.",
          "filmstrip-empty",
        ),
      );
      return;
    }
    const q = query.trim().toLowerCase();
    const nodes = project.nodes.filter((n) => !q || titleMatches(q, n.title));
    const sig = JSON.stringify([
      project.id,
      project.revision,
      nodes.map((n) => {
        const b = this.w.boards.get(n.boardId);
        // thumbnailAt changes when a new thumbnail replaces one of the same revision.
        return [n.id, n.title, n.level, n.include, b?.revision, Boolean(b?.thumbnail), b?.thumbnailAt];
      }),
      this.w.activeId,
      this.ui.documentId,
      q,
    ]);
    if (sig === this.signature) return;
    this.signature = sig;
    this.revoke();
    this.host.replaceChildren();
    let slideNumber = 0;
    const list = el("ol", undefined, "filmstrip-list");
    list.setAttribute("aria-label", `${project.title} slides`);
    for (let idx = 0; idx < nodes.length; idx++) {
      const n = nodes[idx];
      if (n.include) slideNumber++;
      const board = this.w.boards.get(n.boardId);
      const item = el("li", undefined, "filmstrip-item");
      if (!this.ui.documentId && this.w.activeId === n.boardId) item.classList.add("selected");
      if (!n.include) item.classList.add("excluded");
      item.dataset.nodeId = n.id;
      item.draggable = true;

      const card = el("button", undefined, "filmstrip-card");
      card.type = "button";
      card.setAttribute("aria-label", `${n.include ? `Slide ${slideNumber}: ` : "Excluded: "}${n.title}`);
      card.onclick = () => this.w.run(() => this.w.switchTo(n.boardId));
      card.ondblclick = (e) => {
        e.stopPropagation();
        this.w.run(() => this.ui.renameNodePrompt(project.id, n.id));
      };

      const thumb = el("div", undefined, "filmstrip-thumb");
      if (board?.thumbnail instanceof Blob) {
        const img = el("img");
        img.alt = "";
        const url = URL.createObjectURL(board.thumbnail);
        this.urls.push(url);
        img.src = url;
        thumb.append(img);
      } else {
        thumb.append(el("span", n.title, "filmstrip-placeholder"));
      }
      const badge = el("span", n.include ? String(slideNumber) : "○", "filmstrip-badge");
      thumb.append(badge);

      const meta = el("div", undefined, "filmstrip-meta");
      const title = el("span", n.title, "filmstrip-title");
      title.title = n.title;
      const more = el("button", "⋯", "filmstrip-more");
      more.type = "button";
      more.setAttribute("aria-label", `Actions for ${n.title}`);
      more.onclick = (e) => {
        e.stopPropagation();
        this.w.run(() => this.ui.nodeMenu(project.id, n.id));
      };
      meta.append(title, more);
      card.append(thumb);
      item.append(card, meta);

      item.ondragstart = (e) => {
        item.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-scratchy-node", JSON.stringify([project.id, n.id]));
      };
      item.ondragend = () => {
        item.classList.remove("dragging");
        this.clearDropClasses();
      };
      item.ondragover = (e) => {
        e.preventDefault();
        const rect = item.getBoundingClientRect();
        const after = e.clientY - rect.top > rect.height / 2;
        this.clearDropClasses();
        item.classList.add(after ? "drop-after" : "drop-before");
      };
      item.ondragleave = () => item.classList.remove("drop-before", "drop-after");
      item.ondrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const after = item.classList.contains("drop-after");
        this.clearDropClasses();
        const raw = e.dataTransfer.getData("application/x-scratchy-node");
        if (!raw) return;
        const [projectId, draggedId] = JSON.parse(raw);
        if (projectId !== project.id || draggedId === n.id) return;
        const siblings = project.nodes.filter((x) => x.parentId === n.parentId);
        const targetIndex = siblings.findIndex((x) => x.id === n.id);
        const beforeNode = after ? siblings[targetIndex + 1] || null : n;
        if (beforeNode?.id === draggedId) return;
        this.w.run(() =>
          this.ui.manager.edit(project.id, (s) =>
            moveNode(s, draggedId, n.parentId, beforeNode?.id || null),
          ),
        );
      };
      list.append(item);
    }

    const addWrap = el("div", undefined, "filmstrip-add-wrap");
    const addBtn = el("button", "＋ Add slide", "filmstrip-add");
    addBtn.type = "button";
    addBtn.onclick = () =>
      this.w.run(async () => {
        const b = await this.ui.manager.addCanvas(project.id);
        await this.w.switchTo(b.board.id);
      });
    addWrap.append(addBtn);
    this.host.append(list, addWrap);
  }
  clearDropClasses() {
    for (const el of this.host.querySelectorAll(".drop-before, .drop-after"))
      el.classList.remove("drop-before", "drop-after");
  }
}
