// Running a canvas's R chunks: never automatically, only on Run. Output is
// drawn under each chunk's code and saved with the canvas; editing the code
// afterwards greys the output out until the chunk runs again.
import { parseMaster } from "../projects/markdown.js";
import { binding, chunkOutputScene } from "../presentations/layout.js";
import { WebRRuntime } from "./webr.js";
import { LocalRRuntime, parseLocalAddress } from "./local.js";
import { askText } from "../dom.js";

export class ChunkRunner {
  constructor(workspace, { webr = () => new WebRRuntime() } = {}) {
    this.w = workspace;
    this.makeWebR = webr;
    this.local = LocalRRuntime.saved();
    this.webr = null;
    this.busy = false;
    // R's scratchy_connect() can open the site with #r=...&token=...
    const fromUrl = parseLocalAddress(location.href);
    if (fromUrl) {
      this.local = new LocalRRuntime(fromUrl);
      this.local.save();
      history.replaceState(null, "", location.pathname + location.search);
    }
  }
  /** The runtime chunks go to: the user's R session when connected, else webR. */
  runtime() {
    if (this.local) return this.local;
    if (!this.webr) this.webr = this.makeWebR();
    return this.webr;
  }
  async connect() {
    const text = await askText(this.w.root, {
      title: "Connect to R on this computer",
      label: "Address printed by scratchy::scratchy_connect()",
      placeholder: "http://127.0.0.1:…/#token=…",
      confirmLabel: "Connect",
    });
    if (!text) return null;
    const address = parseLocalAddress(text);
    if (!address) throw new Error("That is not an address from scratchy_connect(): it starts with http://127.0.0.1 and has a token.");
    const local = new LocalRRuntime(address);
    await local.start();
    local.save();
    this.local = local;
    this.say(`Chunks now run in ${local.label}.`);
    return local;
  }
  disconnect() {
    LocalRRuntime.forget();
    this.local = null;
    this.say("Chunks now run in R in this browser (webR).");
  }
  say(text) {
    this.w.notice = text;
    this.w.renderStatus();
  }
  /** The chunks of the active canvas, from its project's saved source. */
  async chunks() {
    const s = this.w.active;
    const board = s && this.w.boards.get(s.board.id);
    if (!board?.projectId || !board.nodeId) return null;
    const project = await this.w.store.project(board.projectId);
    if (!project?.source) return null;
    const node = parseMaster(project.source).nodes.find((n) => n.id === board.nodeId);
    return node ? { project, node, blocks: node.blocks.filter((b) => b.kind === "chunk") } : null;
  }
  /** Runs every chunk on the active canvas (or just `blockId`), top to bottom. */
  async run(blockId = null) {
    if (this.busy) throw new Error("R is still running the last chunks.");
    await this.w.flush();
    const found = await this.chunks();
    if (!found) throw new Error("Open a project canvas with R chunks (```{r}) to run them.");
    const blocks = found.blocks.filter((b) => !blockId || b.id === blockId);
    if (!blocks.length) throw new Error("This canvas has no R chunks. Add one in Source as ```{r}.");
    const session = this.w.active;
    const rt = this.runtime();
    this.busy = true;
    try {
      if (!rt.started)
        this.say(
          rt instanceof WebRRuntime
            ? "Starting R in this browser. The first start downloads webR (about 30 MB) from webr.r-wasm.org…"
            : `Connecting to ${rt.label}…`,
        );
      await rt.start();
      let errors = 0;
      for (const [i, block] of blocks.entries()) {
        this.say(`Running chunk ${i + 1} of ${blocks.length} in ${rt.label}…`);
        const result = await rt.run(block.text);
        if (result.error) errors++;
        if (this.w.active !== session) throw new Error("The canvas changed while R was running; its output was not placed.");
        this.place(session, found.project.id, found.node.id, block, result);
      }
      await this.w.flush();
      this.say(
        `Ran ${blocks.length} ${blocks.length === 1 ? "chunk" : "chunks"} in ${rt.label}${errors ? `; ${errors} with errors` : ""}.`,
      );
    } finally {
      this.busy = false;
    }
  }
  /** Replaces a chunk's previous output with `result`, under its code. */
  place(session, projectId, nodeId, block, result) {
    const api = session.ctrl.api;
    const all = api.getSceneElements();
    const code = all.find(
      (e) => !e.isDeleted && binding(e)?.nodeId === nodeId && binding(e)?.blockId === block.id && binding(e)?.role !== "output",
    );
    const old = all.filter((e) => binding(e)?.nodeId === nodeId && binding(e)?.blockId === block.id && binding(e)?.role === "output");
    const at = code
      ? { x: code.x, y: code.y + code.height + 12, frameId: code.frameId, width: Math.max(320, code.width) }
      : { x: 64, y: Math.max(130, ...all.filter((e) => !e.isDeleted && e.type !== "frame").map((e) => e.y + e.height + 24)), frameId: `slide_${nodeId}` };
    const made = chunkOutputScene(projectId, nodeId, block.id, block.text, result, at);
    if (Object.keys(made.files).length) api.addFiles(Object.values(made.files));
    const ids = new Set(made.elements.map((e) => e.id));
    // Make room: what sat below the old output moves by the change in height.
    const live = old.filter((e) => !e.isDeleted);
    const end = (list) => (list.length ? Math.max(...list.map((e) => e.y + e.height)) + 12 : at.y);
    const oldEnd = end(live),
      delta = end(made.elements) - oldEnd;
    const mine = (e) => binding(e)?.nodeId === nodeId && binding(e)?.blockId === block.id;
    const kept = all.filter((e) => !ids.has(e.id)).map((e) => {
      if (old.includes(e))
        return e.isDeleted ? e : { ...e, isDeleted: true, version: e.version + 1, versionNonce: e.versionNonce + 1 };
      if (delta && !e.isDeleted && e.type !== "frame" && !mine(e) && e.y >= oldEnd - 1)
        return { ...e, y: e.y + delta, version: e.version + 1, versionNonce: e.versionNonce + 1 };
      return e;
    });
    const versioned = made.elements.map((e) => {
      const prior = all.find((o) => o.id === e.id);
      return prior ? { ...e, version: prior.version + 1 } : e;
    });
    api.updateScene({ elements: [...kept, ...versioned], captureUpdate: "IMMEDIATELY" });
  }
  /** True when the active canvas shows R chunk code. */
  activeHasChunks() {
    const s = this.w.active;
    const api = s?.ctrl?.api;
    // Before the editor is ready, go by the project's source.
    if (!api) return /^\s*```\s*\{r[\s,}]/im.test(s?.projectSnapshot?.source || "");
    return api.getSceneElements().some((e) => !e.isDeleted && binding(e)?.kind === "chunk");
  }
}
