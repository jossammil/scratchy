// Automatic local folder mirroring via the File System Access API
// (Chrome/Edge). Persists the directory handle in IndexedDB kv, handles
// permission recovery after restart, and never blocks ZIP backups or saves.
import { unpackScene } from "./model.js";

const slug = (s, fallback = "item") =>
  String(s || fallback)
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || fallback;

async function ensureDir(root, parts) {
  let dir = root;
  for (const part of parts) {
    if (!part || part === "." || part === "..") continue;
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  return dir;
}

async function writeFile(dir, name, content) {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

export class FolderMirror {
  constructor(workspace) {
    this.w = workspace;
    this.supported = typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
    this.handle = null;
    this.state = "off"; // "off" | "active" | "paused" | "error"
    this.lastSyncedAt = null;
    this.lastError = null;
    this.timer = null;
    this.queue = Promise.resolve();
  }
  get active() {
    return this.state === "active" && Boolean(this.handle);
  }
  label() {
    if (!this.supported) return "Folder mirror unavailable in this browser";
    if (!this.handle || this.state === "off") return "Mirror folder: off";
    if (this.state === "paused") return `Mirror paused (${this.handle.name}) · Resume`;
    if (this.state === "error") return `Mirror error: ${this.lastError || "retry"}`;
    return `Mirroring to ${this.handle.name}${this.lastSyncedAt ? ` · ${new Date(this.lastSyncedAt).toLocaleTimeString()}` : ""}`;
  }
  async init() {
    if (!this.supported) return;
    try {
      const saved = await this.w.store.kvGet("mirrorDir");
      if (!saved) return;
      this.handle = saved;
      const perm = await saved.queryPermission?.({ mode: "readwrite" });
      if (perm === "granted") {
        this.state = "active";
        this.scheduleSync(300);
      } else {
        this.state = "paused";
      }
    } catch {
      this.handle = null;
      this.state = "off";
    }
  }
  async connect() {
    if (!this.supported) throw new Error("Local folder mirroring requires Chrome or Edge.");
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    this.handle = handle;
    this.state = "active";
    this.lastError = null;
    await this.w.store.kvSet("mirrorDir", handle);
    await this.syncNow();
    this.w.renderStatus();
  }
  async resume() {
    if (!this.handle) return this.connect();
    const perm = await this.handle.requestPermission?.({ mode: "readwrite" });
    if (perm === "granted") {
      this.state = "active";
      this.lastError = null;
      await this.syncNow();
    } else {
      this.state = "paused";
    }
    this.w.renderStatus();
  }
  async disconnect() {
    clearTimeout(this.timer);
    this.handle = null;
    this.state = "off";
    this.lastError = null;
    await this.w.store.kvSet("mirrorDir", null);
    this.w.renderStatus();
  }
  scheduleSync(delay = 1000) {
    if (!this.active) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.syncNow().catch(() => {});
    }, delay);
  }
  syncNow() {
    if (!this.handle) return Promise.resolve();
    const task = this.queue
      .catch(() => {})
      .then(async () => {
        try {
          const perm = await this.handle.queryPermission?.({ mode: "readwrite" });
          if (perm !== "granted") {
            this.state = "paused";
            this.w.renderStatus();
            return;
          }
          const data = await this.w.store.dump();
          const assets = new Map(data.assets.map((a) => [a.key, a]));
          const activeProjects = (data.projects || []).filter((p) => p.managed && !p.deletedAt);
          if (activeProjects.length) {
            const projectsDir = await ensureDir(this.handle, ["projects"]);
            for (const p of activeProjects) {
              const pDir = await ensureDir(projectsDir, [`${slug(p.title, "project")}--${p.id.slice(0, 8)}`]);
              const doc = (data.documents || []).find((d) => d.id === p.id);
              if (doc?.source) await writeFile(pDir, "project.md", doc.source);
              const canvasesDir = await ensureDir(pDir, ["canvases"]);
              for (let i = 0; i < p.nodes.length; i++) {
                const n = p.nodes[i];
                const b = data.boards.find((x) => x.id === n.boardId && !x.deletedAt);
                if (!b) continue;
                const num = String(i + 1).padStart(2, "0");
                const fileName = `${num}-${slug(n.title, "canvas")}--${n.id.slice(0, 8)}.excalidraw`;
                await writeFile(canvasesDir, fileName, JSON.stringify(unpackScene(b, assets), null, 2));
              }
              for (const [relPath, ref] of Object.entries(p.resources || {})) {
                if (/^(?:\/|\\)|(^|[\\/])\.\.([\\/]|$)/.test(relPath) || /[\\\x00]/.test(relPath))
                  continue;
                const val = assets.get(ref.assetKey)?.dataURL;
                if (!val) continue;
                const parts = relPath.split("/");
                const file = parts.pop();
                const assetDir = await ensureDir(pDir, parts);
                const split = val.indexOf(",");
                const isB64 = val.slice(0, split).endsWith(";base64");
                const bytes = isB64
                  ? Uint8Array.from(atob(val.slice(split + 1)), (c) => c.charCodeAt(0))
                  : new TextEncoder().encode(decodeURIComponent(val.slice(split + 1)));
                await writeFile(assetDir, file, bytes);
              }
            }
          }
          const standalone = data.boards.filter(
            (b) => !b.deletedAt && !activeProjects.some((p) => p.id === b.projectId),
          );
          if (standalone.length) {
            const boardsDir = await ensureDir(this.handle, ["boards"]);
            for (const b of standalone) {
              const fileName = `${slug(b.title, "board")}--${b.id.slice(0, 8)}.excalidraw`;
              await writeFile(boardsDir, fileName, JSON.stringify(unpackScene(b, assets), null, 2));
            }
          }
          this.state = "active";
          this.lastSyncedAt = Date.now();
          this.lastError = null;
        } catch (error) {
          this.state = "error";
          this.lastError = error.message || "Could not write to folder.";
        }
        this.w.renderStatus();
      });
    this.queue = task;
    return task;
  }
}
