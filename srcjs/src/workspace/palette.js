// Command palette (Cmd/Ctrl+K): instant keyboard navigation across boards,
// project slides, and workspace actions.
import { el } from "./dom.js";
import { tier } from "../core/search.js";
import { parseQuery, passes, renderFilterChips } from "./search.js";
import { SIDEBAR } from "../extras/sidebar.jsx";

export class CommandPalette {
  constructor(workspace) {
    this.w = workspace;
    this.dialog = el("dialog", undefined, "ws-palette");
    this.dialog.id = "ws-palette";
    this.dialog.setAttribute("aria-label", "Command palette");
    this.input = el("input");
    this.input.type = "search";
    this.input.id = "ws-palette-input";
    this.input.placeholder = "Jump to a board, slide, or run a command…";
    this.input.setAttribute("aria-label", "Search boards and commands");
    this.list = el("div", undefined, "ws-palette-list");
    this.list.setAttribute("role", "listbox");
    this.chips = el("div", undefined, "ws-chips");
    this.chips.hidden = true;
    this.dialog.append(this.input, this.chips, this.list);
    workspace.root.append(this.dialog);
    this.items = [];
    this.selected = 0;

    this.input.oninput = () => this.render();
    this.input.onkeydown = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (this.items.length) this.select((this.selected + 1) % this.items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (this.items.length)
          this.select((this.selected - 1 + this.items.length) % this.items.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        this.runSelected();
      }
    };
    this.dialog.onclick = (e) => {
      if (e.target === this.dialog) this.dialog.close();
    };
    this.dialog.addEventListener("close", () => this.endPick(null));
  }
  open() {
    this.endPick(null);
    this.show("Jump to a board, slide, or run a command…");
  }
  show(placeholder) {
    this.input.value = "";
    this.input.placeholder = placeholder;
    this.selected = 0;
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
    this.input.focus();
  }
  /** Lets the user choose a board. Resolves to its ID, or null if they cancel. */
  pickBoard({ placeholder = "Choose a board…", exclude = [] } = {}) {
    this.endPick(null);
    return new Promise((resolve) => {
      this.picking = { resolve, exclude: new Set(exclude) };
      this.show(placeholder);
    });
  }
  endPick(value) {
    const pick = this.picking;
    this.picking = null;
    pick?.resolve(value);
  }
  boardEntries(exclude = new Set()) {
    const w = this.w,
      projectMap = new Map(w.projects.items.map((proj) => [proj.id, proj])),
      list = [];
    for (const b of [...w.boards.values()]
      .filter((b) => !b.deletedAt && !exclude.has(b.id))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)) {
      const proj = projectMap.get(b.projectId);
      const sub = proj?.managed
        ? proj.title
        : w.folderPath(b.folderId) || proj?.title || "My sketches";
      const labels = (b.labels || []).map((l) => l.text).join(" ");
      list.push({
        kind: proj?.managed ? "Slide" : "Board",
        title: b.title,
        subtitle: sub,
        search: `${sub} ${labels}`,
        facts: { ...w.boardFacts(b), labels, pinned: b.pinned, updatedAt: b.updatedAt },
        boardId: b.id,
        run: () => w.switchTo(b.id),
      });
    }
    return list;
  }
  /** One entry per project, opening its first canvas or board. */
  projectEntries() {
    const w = this.w,
      list = [];
    for (const p of w.projects.items.filter((p) => !p.deletedAt)) {
      const boards = [...w.boards.values()].filter((b) => b.projectId === p.id && !b.deletedAt);
      const first = p.nodes?.find((n) => w.boards.has(n.boardId))?.boardId || boards[0]?.id;
      if (!first) continue;
      list.push({
        kind: "Project",
        title: p.title,
        subtitle: `${boards.length} ${p.managed ? (boards.length === 1 ? "canvas" : "canvases") : boards.length === 1 ? "board" : "boards"}`,
        search: "project",
        facts: { type: "project", project: p.title, updatedAt: p.updatedAt },
        run: () => w.switchTo(first),
      });
    }
    return list;
  }
  /** The tools sidebar's tabs that make or save something, for the drawing on show. */
  sidebarEntries(session) {
    return [
      ["mermaid", "Mermaid diagram", "Write or paste Mermaid code and get editable shapes", "flowchart sequence mind map class er state insert"],
      ["math", "Equation", "Write LaTeX and add it to the drawing", "latex tex math formula insert"],
      ["export", "Export drawing", "PNG, SVG, animated SVG and other files", "download save image picture"],
    ].map(([tab, title, subtitle, words]) => ({
      kind: "Action",
      title,
      subtitle,
      search: `${subtitle} ${words}`,
      run: () => session.ctrl.api.toggleSidebar({ name: SIDEBAR, tab, force: true }),
    }));
  }
  entries() {
    if (this.picking) return this.boardEntries(this.picking.exclude);
    const w = this.w;
    const p = w.projects.current();
    const n = w.projects.node();
    const list = [
      {
        kind: "Action",
        title: "New drawing / slide",
        subtitle: p?.managed ? `Add canvas to ${p.title}` : "Create a blank board",
        run: () => w.createBoard(),
      },
      {
        kind: "Action",
        title: "New Markdown project",
        subtitle: "Create a nested multi-board presentation project",
        run: () => w.projects.create(),
      },
      {
        kind: "Action",
        title: w.projects.sidebarMode === "slides" ? "Switch sidebar to Outline" : "Switch sidebar to Slides filmstrip",
        subtitle: "Toggle thumbnail slide rail in left sidebar",
        run: () =>
          w.projects.setSidebarMode(w.projects.sidebarMode === "slides" ? "outline" : "slides"),
      },
      {
        kind: "Action",
        title: w.splitId ? "Close split view" : "Toggle side-by-side split view",
        subtitle: "Edit two boards side by side",
        run: () => w.toggleSplit(),
      },
      {
        kind: "Action",
        title: "All boards",
        subtitle: "Browse, search, assemble decks, or restore ZIP (Ctrl+P)",
        run: () => w.showCollection(),
      },
      {
        kind: "Action",
        title: "Send to story…",
        subtitle: w.story.online
          ? `Add this drawing to a story in ${w.story.peer}`
          : "Add this drawing to a story in RUMB or Story Studio",
        search: "send story rumb story studio slide presentation",
        run: () => w.story.open(),
      },
      ...(w.active ? this.sidebarEntries(w.active) : []),
      {
        kind: "Action",
        title: "Back up workspace ZIP",
        subtitle: "Export all boards, projects, history and assets",
        run: () => w.backup(),
      },
    ];
    if (p?.managed) {
      list.push(
        {
          kind: "Project",
          title: `Open Master Markdown (${p.title})`,
          subtitle: "Edit project.md source with split preview",
          run: () => w.projects.showMaster(p.id),
        },
        {
          kind: "Project",
          title: `Present ${p.title}`,
          subtitle: "Start read-only browser slideshow from slide 1",
          run: () => w.projects.export(p.id, "present"),
        },
      );
      if (n)
        list.push({
          kind: "Code",
          title: "Run R chunks on this canvas",
          subtitle: `In ${w.runner.local ? w.runner.local.label : "R in this browser (webR)"}`,
          search: "run r chunks code quarto webr execute",
          run: () => w.runner.run(),
        });
      list.push(
        w.runner.local
          ? {
              kind: "Code",
              title: "Disconnect from R on this computer",
              subtitle: "Run chunks in the browser (webR) instead",
              run: () => w.runner.disconnect(),
            }
          : {
              kind: "Code",
              title: "Connect to R on this computer…",
              subtitle: "Paste the address from scratchy::scratchy_connect()",
              search: "connect local r session rstudio",
              run: () => w.runner.connect(),
            },
      );
      if (n) {
        list.push({
          kind: "Project",
          title: `Present from current slide (${n.title})`,
          subtitle: p.title,
          run: () => w.projects.export(p.id, "present", null, false, n.id),
        });
      }
      list.push(
        {
          kind: "Export",
          title: `Export ${p.title} to PowerPoint (.pptx)`,
          subtitle: "Editable text over layered drawings",
          run: () => w.projects.export(p.id, "pptx"),
        },
        {
          kind: "Export",
          title: `Export ${p.title} to PDF`,
          subtitle: "High-resolution rendered slides",
          run: () => w.projects.export(p.id, "pdf"),
        },
        {
          kind: "Export",
          title: `Export ${p.title} to Quarto (.qmd ZIP)`,
          subtitle: "Ready for excalidraw-revealjs",
          run: () => w.projects.export(p.id, "quarto"),
        },
      );
    }
    if (w.mirror?.supported) {
      list.push({
        kind: "Backup",
        title: w.mirror.active ? "Sync local mirror folder now" : "Mirror workspace to local folder…",
        subtitle: w.mirror.label(),
        run: () => (w.mirror.active ? w.mirror.syncNow() : w.mirror.connect()),
      });
    }
    list.push(...w.links.commands());
    list.push(...this.projectEntries());
    list.push(...this.boardEntries());
    return list;
  }
  render() {
    // Ranked by tier (exact, prefix, in title, in text, typo); ties keep the list's order.
    const q = parseQuery(this.input.value),
      now = Date.now();
    renderFilterChips(this.chips, this.input, () => this.render());
    this.items = this.entries()
      .map((item, i) => {
        if (!passes(q.filters, item.facts || { type: "command" }, now)) return null;
        const t = tier(q.terms, item.title, item.search || `${item.subtitle} ${item.kind}`);
        return t < 0 ? null : { item, i, t };
      })
      .filter(Boolean)
      .sort((a, b) => a.t - b.t || a.i - b.i)
      .slice(0, 40)
      .map((r) => r.item);
    this.selected = Math.min(this.selected, Math.max(0, this.items.length - 1));
    this.list.replaceChildren();
    if (!this.items.length) {
      this.list.append(
        el("p", this.picking ? "No matching boards." : "No matching boards or commands.", "ws-palette-empty"),
      );
      return;
    }
    this.items.forEach((item, i) => {
      const row = el("button", undefined, `ws-palette-item${i === this.selected ? " selected" : ""}`);
      row.type = "button";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === this.selected));
      row.append(
        el("span", item.kind, "ws-palette-kind"),
        el("span", item.title, "ws-palette-title"),
        el("small", item.subtitle, "ws-palette-sub"),
      );
      row.onmouseenter = () => this.select(i);
      row.onclick = () => {
        this.selected = i;
        this.runSelected();
      };
      this.list.append(row);
    });
  }
  select(index) {
    this.selected = index;
    const rows = this.list.querySelectorAll(".ws-palette-item");
    rows.forEach((r, i) => {
      r.classList.toggle("selected", i === index);
      r.setAttribute("aria-selected", String(i === index));
    });
    rows[index]?.scrollIntoView({ block: "nearest" });
  }
  runSelected() {
    const item = this.items[this.selected];
    if (!item) return;
    if (this.picking) {
      this.endPick(item.boardId);
      this.dialog.close();
      return;
    }
    this.dialog.close();
    this.w.run(() => item.run());
  }
}
