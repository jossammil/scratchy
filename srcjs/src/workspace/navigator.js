// Moving between linked boards: following scratchy://board links, the
// breadcrumb trail and Back, detail boards, relinking broken links and
// #board= deep links.
import { emptyScene } from "./model.js";
import {
  boardLink,
  parseBoardLink,
  parseBoardHash,
  elementLabel,
  linkTarget,
} from "./links.js";
import { el } from "./dom.js";

const TRAIL_LIMIT = 50;
const typing = (target) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export class BoardLinks {
  constructor(workspace) {
    this.w = workspace;
    // Boards visited by following links, ending with the board shown now.
    this.trail = [];
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "ArrowLeft" || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (typing(e.target) || !this.canGoBack()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.w.run(() => this.back());
      },
      true,
    );
    window.addEventListener("hashchange", () => this.w.run(() => this.openHash()));
  }

  /** The handler for a link opened in an editor. Returns true when it was a board link. */
  handle(link, element, session) {
    let target = parseBoardLink(link);
    if (!target) {
      // A link to this page with #board= is a deep link into this workspace.
      try {
        const url = new URL(link, location.href);
        if (url.origin === location.origin && url.pathname === location.pathname)
          target = parseBoardHash(url.hash);
      } catch {}
    }
    if (!target) return false;
    this.w.run(() => this.follow(target, session, element?.id));
    return true;
  }

  async follow({ boardId, elementId }, from = this.w.active, sourceElementId = null) {
    const board = this.w.boards.get(boardId);
    if (!board || board.deletedAt) return this.missing(boardId, from, sourceElementId);
    const fromId = from?.board.id;
    if (fromId && this.trail.at(-1) !== fromId) this.trail = [fromId];
    if (boardId !== fromId) this.trail.push(boardId);
    if (this.trail.length > TRAIL_LIMIT) this.trail = this.trail.slice(-TRAIL_LIMIT);
    await this.w.switchTo(boardId);
    if (elementId && !(await this.w.sessions.get(boardId)?.ctrl.focusElement(elementId))) {
      this.w.notice = "The linked shape is no longer on that board.";
      this.w.renderStatus();
    }
    this.w.projects.renderBar();
  }

  canGoBack() {
    return this.trail.length > 1 && this.trail.at(-1) === this.w.activeId;
  }

  async back() {
    if (!this.canGoBack()) return;
    this.trail.pop();
    while (this.trail.length && !this.live(this.trail.at(-1))) this.trail.pop();
    const id = this.trail.at(-1);
    if (id) await this.w.switchTo(id);
    this.w.projects.renderBar();
  }

  live(id) {
    const b = this.w.boards.get(id);
    return Boolean(b && !b.deletedAt);
  }

  /**
   * The boards above `boardId`, oldest first, ending with it: the trail of
   * followed links when it leads here, otherwise the chain of parent boards
   * (detail boards), otherwise the project's heading outline.
   */
  crumbs(boardId = this.w.activeId) {
    if (!boardId) return [];
    if (this.trail.length > 1 && this.trail.at(-1) === boardId)
      return this.trail.filter((id) => this.live(id));
    const chain = [boardId],
      seen = new Set(chain);
    let parent = this.w.boards.get(boardId)?.parentLink?.boardId;
    while (parent && !seen.has(parent) && this.live(parent) && chain.length < 20) {
      chain.unshift(parent);
      seen.add(parent);
      parent = this.w.boards.get(parent)?.parentLink?.boardId;
    }
    if (chain.length > 1) return chain;
    const p = this.w.projects.items.find((x) => x.id === this.w.boards.get(boardId)?.projectId);
    let node = p?.nodes.find((n) => n.boardId === boardId);
    const path = [];
    while (node && path.length < 20) {
      if (this.live(node.boardId)) path.unshift(node.boardId);
      node = node.parentId && p.nodes.find((n) => n.id === node.parentId);
    }
    return path.length ? path : [boardId];
  }

  /** Opens a crumb: the trail is cut back to it. */
  async openCrumb(boardId) {
    const i = this.trail.indexOf(boardId);
    if (i >= 0 && this.trail.at(-1) === this.w.activeId) this.trail = this.trail.slice(0, i + 1);
    await this.w.switchTo(boardId);
    this.w.projects.renderBar();
  }

  /** The breadcrumb navigation for the project bar. */
  breadcrumb(projectTitle) {
    const nav = el("nav", undefined, "project-breadcrumb");
    nav.setAttribute("aria-label", "Breadcrumb");
    const list = el("ol");
    nav.append(list);
    const item = (child) => {
      const li = el("li");
      li.append(child);
      list.append(li);
    };
    item(el("span", projectTitle, "crumb-project"));
    if (this.w.projects.documentId) return nav;
    let ids = this.crumbs();
    // Long trails keep the first board and the last three.
    const elided = ids.length > 5;
    if (elided) ids = [ids[0], null, ...ids.slice(-3)];
    ids.forEach((id, i) => {
      if (id === null) return item(el("span", "…", "crumb-gap"));
      const title = this.w.boards.get(id)?.title || "Untitled";
      if (i === ids.length - 1) {
        const here = el("span", title, "crumb-current");
        here.setAttribute("aria-current", "page");
        return item(here);
      }
      const b = el("button", title, "crumb");
      b.type = "button";
      b.title = `Open ${title}`;
      b.onclick = () => this.w.run(() => this.openCrumb(id));
      item(b);
    });
    return nav;
  }

  /** The single shape that the active board's selection stands for, if any. */
  selected(s = this.w.active) {
    const api = s?.ctrl?.api;
    if (!api) return null;
    const elements = api.getSceneElements(),
      ids = Object.keys(api.getAppState().selectedElementIds || {});
    const targets = new Map();
    for (const id of ids) {
      const t = linkTarget(
        elements.find((e) => e.id === id),
        elements,
      );
      if (t) targets.set(t.id, t);
    }
    return targets.size === 1 ? { element: [...targets.values()][0], elements } : null;
  }

  /** Asks for a board and links the selected shape to it. */
  async linkSelection(s = this.w.active) {
    const pick = this.selected(s);
    if (!pick) throw new Error("Select one shape to link it to a board.");
    const boardId = await this.w.palette.pickBoard({
      placeholder: "Link the selected shape to…",
      exclude: [s.board.id],
    });
    if (!boardId) return;
    await s.ctrl.setLink(pick.element.id, boardLink(boardId));
    await this.w.flush(s);
    this.w.notice = `Linked to “${this.w.boards.get(boardId)?.title}”. Click the link icon on the shape to open it.`;
    this.w.renderStatus();
  }

  /**
   * Makes a new board for the selected shape, named after its text, links
   * the shape to it and opens it. In a Markdown project the board is a new
   * canvas under the current one; otherwise it sits in the same folder.
   */
  async createDetail(s = this.w.active) {
    const pick = this.selected(s);
    if (!pick) throw new Error("Select one shape to make a detail board for it.");
    const parent = s.board,
      title = (elementLabel(pick.element, pick.elements).split("\n")[0] || "Detail").slice(0, 80);
    await this.w.flush(s);
    const project = this.w.projects.items.find((p) => p.id === parent.projectId);
    let board;
    if (project?.managed) {
      const node = project.nodes.find((n) => n.boardId === parent.id);
      board = (await this.w.projects.manager.addCanvas(project.id, title, node?.id ?? null)).board;
    } else {
      board = await this.w.store.create(emptyScene(), {
        title,
        folderId: parent.folderId,
        projectId: parent.projectId,
      });
    }
    board = await this.w.store.patch(board.id, {
      parentLink: { boardId: parent.id, elementId: pick.element.id },
    });
    this.w.boards.set(board.id, board);
    await s.ctrl.setLink(pick.element.id, boardLink(board.id));
    await this.w.flush(s);
    await this.follow({ boardId: board.id }, s);
    this.w.notice = `Created “${title}”. The breadcrumb leads back to “${parent.title}”.`;
    this.w.renderStatus();
    return board;
  }

  /** Copies a link to the active board (and its selected shape, if one). */
  async copyLink({ element = false } = {}) {
    const s = this.w.active;
    if (!s) throw new Error("Open a board first.");
    const pick = element ? this.selected(s) : null;
    if (element && !pick) throw new Error("Select one shape to copy a link to it.");
    const link = boardLink(s.board.id, pick?.element.id);
    await navigator.clipboard.writeText(link);
    this.w.notice = `Copied ${link}. Paste it as a shape's link (Ctrl+K on a selected shape) to link to it.`;
    this.w.renderStatus();
    return link;
  }

  /** A followed link whose board is gone: restore it, relink or remove the link. */
  async missing(boardId, from, elementId) {
    const board = this.w.boards.get(boardId);
    await this.w.projects.dialog("Linked board not found", (body, d) => {
      const action = (label, fn) => {
        const b = el("button", label);
        b.type = "button";
        b.onclick = () => {
          d.close();
          this.w.run(fn);
        };
        body.append(b);
      };
      body.append(
        el(
          "p",
          board
            ? `This link goes to “${board.title}”, which is in Trash.`
            : "This link goes to a board that is not in this workspace. It may have been deleted, or the drawing came from another browser.",
        ),
      );
      if (board)
        action("Restore and open", async () => {
          await this.w.store.restore(boardId);
          await this.w.refresh();
          await this.follow({ boardId }, from);
        });
      if (from && elementId) {
        action("Link to another board…", async () => {
          const to = await this.w.palette.pickBoard({
            placeholder: "Link this shape to…",
            exclude: [from.board.id],
          });
          if (!to) return;
          await from.ctrl.setLink(elementId, boardLink(to));
          await this.w.flush(from);
        });
        action("Remove link", async () => {
          await from.ctrl.setLink(elementId, null);
          await this.w.flush(from);
        });
      }
    });
  }

  /** Opens the board named by #board= in the page address, then clears it. */
  async openHash() {
    const target = parseBoardHash(location.hash);
    if (!target) return false;
    history.replaceState(null, "", location.pathname + location.search);
    if (!this.live(target.boardId)) {
      this.w.notice = "That board link is not in this browser's workspace.";
      this.w.renderStatus();
      return false;
    }
    this.trail = [];
    await this.w.switchTo(target.boardId);
    if (target.elementId) await this.w.sessions.get(target.boardId)?.ctrl.focusElement(target.elementId);
    return true;
  }

  /** Command palette entries. */
  commands() {
    const s = this.w.active;
    if (!s) return [];
    const list = [];
    if (this.canGoBack())
      list.push({
        kind: "Link",
        title: `Back to ${this.w.boards.get(this.trail.at(-2))?.title || "previous board"}`,
        subtitle: "Return along the followed links (Alt+←)",
        search: "back previous link breadcrumb",
        run: () => this.back(),
      });
    if (this.selected(s))
      list.push(
        {
          kind: "Link",
          title: "Link selected shape to a board…",
          subtitle: "Clicking the shape's link opens that board",
          search: "link shape board connect hyperlink",
          run: () => this.linkSelection(s),
        },
        {
          kind: "Link",
          title: "Create detail board from selected shape",
          subtitle: "A new board named after the shape, linked from it",
          search: "detail board drill down sub board child linked",
          run: () => this.createDetail(s),
        },
        {
          kind: "Link",
          title: "Copy link to selected shape",
          subtitle: "A scratchy://board link that opens this board at the shape",
          search: "copy link element shape",
          run: () => this.copyLink({ element: true }),
        },
      );
    list.push({
      kind: "Link",
      title: "Copy link to this board",
      subtitle: "Paste it as a shape's link on another board",
      search: "copy link board url",
      run: () => this.copyLink(),
    });
    return list;
  }
}
