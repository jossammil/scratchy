// Real-browser acceptance checks for workspace persistence and recovery.
import { chromium, webkit } from "playwright";
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withinLimit } from "../limit.mjs";

const site = path.resolve(fileURLToPath(new URL("../../../site-dist/", import.meta.url)));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (pathname === "/seed.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><title>Workspace fixture</title>");
      return;
    }
    let file = path.resolve(site, `.${pathname}`);
    if (!file.startsWith(site)) throw new Error("outside test site");
    if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const engine = process.env.BROWSER === "webkit" ? "webkit" : "chromium";
const browser =
  engine === "webkit"
    ? await webkit.launch()
    : await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  acceptDownloads: true,
});
const page = await context.newPage(),
  errors = [];
context.on("page", (p) => p.on("pageerror", (error) => errors.push(error.message)));
page.on("pageerror", (error) => errors.push(error.message));
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};
const ready = async (p = page) => {
  await p.waitForFunction(() => window.scratchy?.ctrl?.api, null, { timeout: 30000 });
};
const scene = () =>
  page.evaluate(() => window.scratchy.ctrl.getSceneData().elements.filter((e) => !e.isDeleted));
const add = async (id, p = page) => {
  await p.evaluate(async (id) => {
    await window.scratchy.ctrl.add({
      elements: [
        {
          id,
          type: "rectangle",
          x: 30,
          y: 30,
          width: 100,
          height: 60,
          strokeColor: "#1e1e1e",
          backgroundColor: "#a5d8ff",
          seed: 1,
          version: 1,
        },
      ],
    });
  }, id);
  await p.waitForFunction(
    (id) => window.scratchy.ctrl.api.getSceneElements().some((e) => e.id === id),
    id,
  );
};
let failed = 0,
  first,
  second,
  archiveBytes;
async function check(name, fn) {
  try {
    const result = await withinLimit(fn());
    console.log(`PASS  ${name}${result ? `: ${result}` : ""}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}: ${error.stack}`);
  }
}

try {
  console.log(`workspace engine: ${engine} ${browser.version()}`);
  await check(
    "a blocked upgrade explains how to continue and preserves the old database",
    async () => {
      const c = await browser.newContext(),
        holding = await c.newPage(),
        waiting = await c.newPage();
      await holding.goto(`${url}seed.html`);
      await holding.evaluate(async () => {
        await new Promise((resolve) => {
          const r = indexedDB.open("scratchy", 1);
          r.onupgradeneeded = () => r.result.createObjectStore("kv");
          r.onsuccess = () => {
            window.heldDatabase = r.result;
            const tx = r.result.transaction("kv", "readwrite");
            tx.objectStore("kv").put("Keep this original", "evidence");
            tx.oncomplete = resolve;
          };
        });
      });
      await waiting.goto(url, { waitUntil: "commit" });
      await waiting
        .locator(".ws-notice")
        .getByText("Close other Scratchy windows to finish upgrading", { exact: false })
        .waitFor();
      await holding.evaluate(() => window.heldDatabase.close());
      await ready(waiting);
      expect(
        await waiting.locator("#ws-retry").isHidden(),
        "blocked-upgrade error remained after recovery",
      );
      const evidence = await waiting.evaluate(
        async () =>
          new Promise((resolve) => {
            const r = indexedDB.open("scratchy");
            r.onsuccess = () => {
              const db = r.result,
                value = db.transaction("kv").objectStore("kv").get("evidence");
              value.onsuccess = () => {
                db.close();
                resolve(value.result);
              };
            };
          }),
      );
      expect(evidence === "Keep this original", "legacy keys changed");
      await c.close();
    },
  );
  await check(
    "version-one migration keeps the name, image and original keys exactly once",
    async () => {
      await page.goto(`${url}seed.html`);
      await page.evaluate(async () => {
        const scene = {
          type: "excalidraw",
          version: 2,
          elements: [
            {
              id: "legacy-image",
              type: "image",
              x: 20,
              y: 20,
              width: 100,
              height: 100,
              fileId: "pixel",
              status: "saved",
              scale: [1, 1],
              customData: { provenance: "legacy" },
            },
          ],
          appState: { viewBackgroundColor: "#ffffff" },
          files: {
            pixel: {
              id: "pixel",
              mimeType: "image/png",
              created: 123,
              dataURL:
                "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=",
            },
          },
        };
        await new Promise((resolve, reject) => {
          const r = indexedDB.open("scratchy", 1);
          r.onupgradeneeded = () => r.result.createObjectStore("kv");
          r.onerror = () => reject(r.error);
          r.onsuccess = () => {
            const db = r.result,
              tx = db.transaction("kv", "readwrite");
            tx.objectStore("kv").put(JSON.stringify(scene), "scene");
            tx.objectStore("kv").put("Legacy.excalidraw", "name");
            tx.objectStore("kv").put("dark", "theme");
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        });
      });
      await page.goto(url);
      await ready();
      first = await page.evaluate(() => window.scratchy.workspace.activeId);
      expect(first === "legacy-drawing", first);
      expect((await page.title()).includes("Legacy"), "filename missing");
      expect((await scene())[0].customData.provenance === "legacy", "customData lost");
      const before = await page.evaluate(
        async () => (await window.scratchy.workspace.store.dump()).assets.length,
      );
      expect(before === 1, `assets ${before}`);
      await page.reload();
      await ready();
      expect(
        (await page.evaluate(
          async () => (await window.scratchy.workspace.store.list()).boards.length,
        )) === 1,
        "migration duplicated a board",
      );
      expect((await page.evaluate(() => window.scratchy.workspace.theme)) === "dark", "theme lost");
    },
  );
  await check("rapid switches keep drawings, Undo, viewport and backgrounds isolated", async () => {
    await add("only-A");
    second = await page.evaluate(
      async () => (await window.scratchy.workspace.createBoard(undefined, { title: "Board B" })).id,
    );
    await add("only-B");
    await page.evaluate(() => window.scratchy.ctrl.set({ background: "#fff3bf" }));
    await page.waitForFunction(
      () => window.scratchy.ctrl.api.getAppState().viewBackgroundColor === "#fff3bf",
    );
    // Finish/cancel the insertion's animated pan before simulating a settled viewport.
    await page.evaluate(() => {
      window.scratchy.ctrl.api.scrollToContent([], { animate: false });
      window.scratchy.ctrl.api.updateScene({
        appState: { scrollX: 33, scrollY: 44, zoom: { value: 1.2 } },
      });
    });
    await page.waitForFunction(() => window.scratchy.ctrl.api.getAppState().zoom.value === 1.2);
    await page.evaluate(() => window.scratchy.workspace.flush());
    await page.evaluate((id) => window.scratchy.workspace.switchTo(id), first);
    expect(
      (await scene()).some((e) => e.id === "only-A") &&
        !(await scene()).some((e) => e.id === "only-B"),
      "A was overwritten",
    );
    await page.evaluate((id) => window.scratchy.workspace.switchTo(id), second);
    const view = await page.evaluate(() => window.scratchy.ctrl.api.getAppState());
    expect(
      view.viewBackgroundColor === "#fff3bf" && view.zoom.value === 1.2,
      `background or zoom changed: ${view.viewBackgroundColor}, ${view.zoom.value}`,
    );
    const canvas = page.locator(".ws-editor:not([hidden]) .excalidraw");
    await canvas.click({ position: { x: 550, y: 450 } });
    await page.keyboard.press(`${process.platform === "darwin" ? "Meta" : "Control"}+z`);
    await page.waitForFunction(
      () => !window.scratchy.ctrl.api.getSceneElements().some((e) => e.id === "only-B"),
    );
    expect(!(await scene()).some((e) => e.id === "only-A"), "Undo revealed A in B");
    await page.keyboard.press(`${process.platform === "darwin" ? "Meta" : "Control"}+Shift+z`);
    await page.waitForFunction(() =>
      window.scratchy.ctrl.api.getSceneElements().some((e) => e.id === "only-B"),
    );
    await page.evaluate(() => window.scratchy.workspace.flushAll());
  });
  await check(
    "close and reopen keeps content; a duplicate has no writable file handle",
    async () => {
      await page.evaluate((id) => window.scratchy.workspace.closeBoard(id), first);
      expect(
        !(await page.evaluate((id) => window.scratchy.workspace.sessions.has(id), first)),
        "closed editor retained",
      );
      await page.evaluate((id) => window.scratchy.workspace.switchTo(id), first);
      expect(
        (await scene()).some((e) => e.id === "only-A"),
        "closed board lost",
      );
      await page.evaluate(async (id) => {
        const w = window.scratchy.workspace;
        w.active.handle = {
          createWritable() {
            throw new Error("Original handle must not be used");
          },
        };
        await w.boardAction("duplicate", id);
      }, first);
      expect(
        (await page.evaluate(() => window.scratchy.workspace.active.handle)) === null,
        "duplicate inherited handle",
      );
      await page.evaluate((id) => {
        window.scratchy.workspace.sessions.get(id).handle = null;
      }, first);
    },
  );
  await check(
    "renaming keeps the mounted session and Undo; file-save fallback captures the right board",
    async () => {
      const previous = await page.evaluate(() => {
        window.sameController = window.scratchy.ctrl;
        return window.scratchy.workspace.activeId;
      });
      await page.locator("#ws-actions").selectOption("rename");
      const modal = page.locator("dialog.ws-prompt[open]");
      await modal.waitFor();
      await modal.locator("input").fill("Renamed copy");
      await modal.locator('button[type="submit"]').click();
      await page.waitForFunction(
        () => window.scratchy.workspace.active.board.title === "Renamed copy",
      );
      expect(
        await page.evaluate(() => window.sameController === window.scratchy.ctrl),
        "rename remounted the editor",
      );
      await page.evaluate(() => {
        window.originalPicker = window.showSaveFilePicker;
        window.showSaveFilePicker = undefined;
      });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.evaluate(() => window.scratchy.workspace.saveFile()),
      ]);
      expect(
        download.suggestedFilename() === "Renamed copy.excalidraw",
        download.suggestedFilename(),
      );
      expect(
        (await readFile(await download.path(), "utf8")).includes("only-A"),
        "saved the wrong board",
      );
      await page.evaluate(() => {
        if (window.originalPicker) window.showSaveFilePicker = window.originalPicker;
      });
      expect(
        (await page.evaluate(() => window.scratchy.workspace.activeId)) === previous,
        "save changed active board",
      );
    },
  );
  await check(
    "ordinary image drops insert into the active board without creating a board",
    async () => {
      const count = await page.evaluate(() => window.scratchy.workspace.boards.size);
      await page.evaluate(() => {
        const data = new DataTransfer();
        const bytes = Uint8Array.from(
          atob(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=",
          ),
          (c) => c.charCodeAt(0),
        );
        data.items.add(new File([bytes], "ordinary.png", { type: "image/png" }));
        document
          .querySelector(".ws-editor:not([hidden]) canvas")
          .dispatchEvent(
            new DragEvent("drop", {
              bubbles: true,
              cancelable: true,
              dataTransfer: data,
              clientX: 300,
              clientY: 250,
            }),
          );
      });
      await page.waitForFunction(
        () =>
          window.scratchy.ctrl.api.getSceneElements().filter((e) => e.type === "image").length >= 2,
      );
      expect(
        (await page.evaluate(() => window.scratchy.workspace.boards.size)) === count,
        "ordinary image became a board",
      );
    },
  );
  await check("folders, pins and label search work through the collection UI", async () => {
    await page.evaluate(async (id) => {
      const w = window.scratchy.workspace;
      const parent = await w.store.folder("Research"),
        child = await w.store.folder("Methods", parent.id);
      await w.store.patch(id, { folderId: child.id, pinned: true });
      await w.switchTo(id);
      await w.active.ctrl.add({
        elements: [
          {
            id: "search-label",
            type: "text",
            x: 120,
            y: 150,
            width: 150,
            height: 25,
            text: "Café retry policy",
            originalText: "Café retry policy",
            fontSize: 20,
            fontFamily: 5,
          },
        ],
      });
      await w.flush();
      await w.refresh();
    }, first);
    await page.getByRole("button", { name: "All boards", exact: true }).first().click();
    await page.getByRole("searchbox", { name: "Search boards" }).fill("retry cafe");
    await page.waitForFunction(() => document.querySelectorAll("#ws-results article").length === 1);
    expect(
      (await page.locator("#ws-results").innerText()).includes("Café retry policy"),
      "label snippet missing",
    );
    await page.locator("#ws-search").press("Enter");
    expect(
      (await page.evaluate(() => window.scratchy.workspace.activeId)) === first,
      "search opened wrong board",
    );
    await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      const f = w.folders.find((f) => f.title === "Methods");
      await w.store.deleteFolder(f.id);
      await w.refresh();
    });
    expect(
      await page.evaluate((id) => {
        const w = window.scratchy.workspace;
        return w.boards.get(id).folderId === w.folders.find((f) => f.title === "Research").id;
      }, first),
      "folder deletion deleted or orphaned content",
    );
  });
  await check("search allows typos and filters as chips, in All boards and the palette", async () => {
    const title = await page.evaluate((id) => window.scratchy.workspace.boards.get(id).title, first);
    if (!(await page.locator("#ws-collection[open]").count()))
      await page.getByRole("button", { name: "All boards", exact: true }).first().click();
    const box = page.getByRole("searchbox", { name: "Search boards" });
    const count = () => page.evaluate(() => document.querySelectorAll("#ws-results article").length);
    await box.fill("cafe retyr");
    await page.waitForFunction(() => document.querySelectorAll("#ws-results article").length === 1);
    expect((await page.locator("#ws-results").innerText()).includes("Café retry policy"), "typo search missed the label");
    await box.fill("folder:research pinned");
    await page.waitForFunction(() => document.querySelectorAll("#ws-search-chips .ws-chip").length === 2);
    expect((await count()) === 1, `folder and pin filters: ${await count()} boards`);
    await page.getByRole("button", { name: "Remove filter pinned" }).click();
    expect((await box.inputValue()) === "folder:research", `chip removal left "${await box.inputValue()}"`);
    await box.fill("folder:nowhere");
    await page.waitForFunction(() => document.querySelectorAll("#ws-results article").length === 0);
    await box.fill("");
    await page.keyboard.press("Escape");
    const mod = process.platform === "darwin" ? "Meta" : "Control";
    await page.keyboard.press(`${mod}+k`);
    await page.locator("#ws-palette[open]").waitFor();
    await page.locator("#ws-palette-input").fill("type:board retyr polcy");
    await page.waitForFunction(() => document.querySelectorAll(".ws-palette-item").length >= 1);
    const titles = await page.locator(".ws-palette-title").allInnerTexts();
    expect(titles[0] === title, `palette typo search: ${JSON.stringify(titles)}`);
    await page.locator("#ws-palette-input").fill("type:project");
    await page.waitForFunction(() => document.querySelectorAll(".ws-palette-item").length >= 1);
    const kinds = await page.locator(".ws-palette-kind").allInnerTexts();
    expect(kinds.every((k) => /project/i.test(k)), `type:project listed ${JSON.stringify(kinds)}`);
    // In a search box Escape first clears the text; the next one closes the palette.
    await page.locator("#ws-palette-input").fill("");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#ws-palette").open);
  });
  await check("history previews and restores; clear preserves the previous drawing", async () => {
    await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      await w.flush();
      await w.store.checkpoint(w.activeId);
    });
    await add("later-edit");
    await page.evaluate(() => window.scratchy.workspace.flush());
    const versionId = await page.evaluate(
      async () =>
        (await window.scratchy.workspace.store.history(window.scratchy.workspace.activeId))[0].id,
    );
    await page.evaluate(() =>
      window.scratchy.workspace.showHistory(window.scratchy.workspace.activeId),
    );
    await page.locator("#ws-versions button").first().click();
    await page.waitForFunction(() => window.scratchy.workspace.preview?.api);
    expect(await page.locator("#ws-preview").isVisible(), "preview missing");
    await page.getByRole("button", { name: "Restore this version", exact: true }).click();
    await page.waitForFunction(() => !document.querySelector("#ws-history").open);
    expect(!(await scene()).some((e) => e.id === "later-edit"), "restore did not replace content");
    expect(
      (await page.evaluate(
        async () =>
          (await window.scratchy.workspace.store.history(window.scratchy.workspace.activeId))
            .length,
      )) >= 2,
      "restore discarded previous current version",
    );
    await page.evaluate(() => window.scratchy.ctrl.reset());
    await page.waitForFunction(() => !window.scratchy.ctrl.api.getSceneElements().length);
    await page.evaluate(() => window.scratchy.workspace.flush());
    const versions = await page.evaluate(async () =>
      window.scratchy.workspace.store.history(window.scratchy.workspace.activeId),
    );
    expect(
      versions.some((v) => v.id === versionId),
      "earlier history disappeared",
    );
    await page.evaluate(
      ({ first, versionId }) => window.scratchy.workspace.restoreVersion(first, versionId),
      { first, versionId },
    );
  });
  await check("trash restores content and expiry releases unreferenced assets", async () => {
    await page.evaluate((id) => window.scratchy.workspace.boardAction("trash", id), second);
    expect(
      await page.evaluate(
        async (id) => Boolean((await window.scratchy.workspace.store.board(id)).board.deletedAt),
        second,
      ),
      "not trashed",
    );
    await page.evaluate((id) => window.scratchy.workspace.boardAction("restore", id), second);
    expect(
      (await scene()).some((e) => e.id === "only-B"),
      "restored board lost content",
    );
    await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        before = (await w.store.dump()).assets.length;
      const disposable = await w.store.create(
        {
          type: "excalidraw",
          elements: [{ id: "disposable-image", type: "image", fileId: "unique" }],
          files: {
            unique: {
              id: "unique",
              mimeType: "image/png",
              dataURL: "data:image/png;base64,dW5pcXVl",
            },
          },
          appState: {},
        },
        { title: "Expiry fixture" },
      );
      await w.store.trash(disposable.id);
      await w.store.expire(Date.now() + 31 * 86400000);
      if (await w.store.board(disposable.id)) throw new Error("expired board survived");
      if ((await w.store.dump()).assets.length !== before)
        throw new Error("expired image was retained");
    });
  });
  await check("a full ZIP restores a fresh browser and reimport is idempotent", async () => {
    const [download, bytes] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate(async () => {
        const blob = await window.scratchy.workspace.backup();
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      }),
    ]);
    archiveBytes = bytes;
    expect(download.suggestedFilename().endsWith(".zip"), "not a ZIP download");
    const freshContext = await browser.newContext();
    const fresh = await freshContext.newPage();
    await fresh.goto(url);
    await ready(fresh);
    const result = await fresh.evaluate(
      async (bytes) => window.scratchy.workspace.restoreBackup(new Blob([new Uint8Array(bytes)])),
      archiveBytes,
    );
    expect(result.fresh && result.added >= 3, `fresh restore ${JSON.stringify(result)}`);
    expect(
      await fresh.evaluate(() =>
        window.scratchy.workspace.folders.some((f) => f.title === "Research"),
      ),
      "folders missing",
    );
    expect(
      await fresh.evaluate(
        async (id) => (await window.scratchy.workspace.store.history(id)).length > 0,
        first,
      ),
      "history missing",
    );
    const again = await fresh.evaluate(
      async (bytes) => window.scratchy.workspace.restoreBackup(new Blob([new Uint8Array(bytes)])),
      archiveBytes,
    );
    expect(again.added === 0, `reimport added ${again.added} duplicates`);
    await freshContext.close();
  });
  await check(
    "restoring an older ZIP preserves current content and does not repeat conflict copies",
    async () => {
      await page.evaluate((id) => window.scratchy.workspace.switchTo(id), second);
      await add("keep-new-content");
      await page.evaluate(() => window.scratchy.workspace.flush());
      const result = await page.evaluate(
        async (bytes) => window.scratchy.workspace.restoreBackup(new Blob([new Uint8Array(bytes)])),
        archiveBytes,
      );
      expect(result.added >= 1, "conflicting archive did not create a separate board");
      expect(
        (await scene()).some((e) => e.id === "keep-new-content"),
        "existing current content overwritten",
      );
      const again = await page.evaluate(
        async (bytes) => window.scratchy.workspace.restoreBackup(new Blob([new Uint8Array(bytes)])),
        archiveBytes,
      );
      expect(again.added === 0, `repeated conflict restore added ${again.added} boards`);
    },
  );
  await check("two windows preserve stale edits as a recovered board", async () => {
    const other = await context.newPage();
    await other.goto(url);
    await ready(other);
    await other.evaluate((id) => window.scratchy.workspace.switchTo(id), second);
    await add("newest-window", page);
    await page.evaluate(() => window.scratchy.workspace.flush());
    await add("stale-window", other);
    await other.evaluate(() => window.scratchy.workspace.flush());
    const recovered = await other.evaluate(() => ({
      id: window.scratchy.workspace.activeId,
      title: window.scratchy.workspace.active.board.title,
    }));
    expect(
      recovered.id !== second && recovered.title.includes("recovered"),
      JSON.stringify(recovered),
    );
    expect(
      (await scene()).some((e) => e.id === "newest-window"),
      "current window overwritten",
    );
    await other.close();
  });
  await check("failed writes expose retry and a downloadable current drawing", async () => {
    await page.evaluate(() => {
      window.originalPut = IDBObjectStore.prototype.put;
      const failedId = window.scratchy.workspace.activeId;
      IDBObjectStore.prototype.put = function (value, ...args) {
        if (this.name === "boards" && value.id === failedId)
          throw new DOMException("Storage full", "QuotaExceededError");
        return window.originalPut.call(this, value, ...args);
      };
    });
    await add("must-recover");
    await page.evaluate(async () => {
      try {
        await window.scratchy.workspace.flush();
      } catch {}
    });
    expect(
      await page.getByRole("button", { name: "Download current drawing", exact: true }).isVisible(),
      "recovery action missing",
    );
    const wait = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download current drawing", exact: true }).click();
    const download = await wait;
    const text = await readFile(await download.path(), "utf8");
    expect(text.includes("must-recover"), "download did not contain unsaved edits");
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = window.originalPut;
    });
    await page.getByRole("button", { name: "Retry save", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#ws-retry").hidden);
  });
  await check("history stays bounded and images remain shared", async () => {
    const result = await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      const data = await w.store.board("legacy-drawing"),
        before = (await w.store.dump()).assets.length;
      const created = await w.store.create(data.scene, { title: "Retention fixture" });
      let b = created;
      for (let i = 0; i < 55; i++) {
        await w.store.patch(b.id, { snapshotAt: 0 });
        const scene = {
          ...data.scene,
          appState: {
            ...data.scene.appState,
            viewBackgroundColor: `#${(i + 1).toString(16).padStart(6, "0")}`,
          },
        };
        b = (await w.store.save(b.id, b.revision, scene)).board;
      }
      const dump = await w.store.dump();
      return { count: (await w.store.history(b.id)).length, assets: dump.assets.length, before };
    });
    expect(result.count === 50, `history count ${result.count}`);
    expect(
      result.assets === result.before,
      `history duplicated image assets: ${result.before} -> ${result.assets}`,
    );
  });
  await check(
    "large collections stay lazy; ten open editors and narrow-screen controls work",
    async () => {
      const result = await page.evaluate(async () => {
        const w = window.scratchy.workspace;
        for (let i = 0; i < 1000; i++)
          await w.store.create(undefined, { title: `Collection ${i}` });
        await w.refresh();
        const collection = [...w.boards.values()].filter((b) => b.title.startsWith("Collection "));
        const before = w.sessions.size;
        for (const b of collection.slice(0, Math.max(0, 10 - before))) await w.switchTo(b.id);
        return { boards: w.boards.size, editors: w.sessions.size, before };
      });
      expect(result.boards >= 1000 && result.editors === 10, JSON.stringify(result));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "All boards", exact: true }).first().click();
      await page.getByRole("searchbox", { name: "Search boards" }).fill("Collection 999");
      expect(
        await page.getByRole("searchbox", { name: "Search boards" }).isVisible(),
        "mobile search missing",
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "horizontal page overflow",
      );
      await page.locator("#ws-collection [data-close]").click();
      await page.setViewportSize({ width: 1280, height: 800 });
    },
  );
  await check("workspace opens and searches offline after reload", async () => {
    await withinLimit(page.evaluate(() => window.scratchy.workspace.flushAll()), 30_000).catch((e) => {
      throw new Error(`saving the open boards: ${e.message}`);
    });
    expect(
      await page.evaluate(() =>
        Promise.race([
          navigator.serviceWorker.ready.then(() => true),
          new Promise((r) => setTimeout(() => r(false), 30_000)),
        ]),
      ),
      "the service worker never became ready",
    );
    await page.waitForFunction(async () => {
      const keys = await caches.keys();
      const cache = await caches.open(keys.find((k) => k.startsWith("scratchy-")));
      return (
        Boolean(await cache.match("workspace/index.js")) &&
        Boolean(await cache.match("workspace/index.css"))
      );
    });
    await context.setOffline(true);
    try {
      await page.reload();
      await ready();
      expect(
        (await page.evaluate(() => window.scratchy.workspace.sessions.size)) === 1,
        "reload eagerly mounted hidden editors",
      );
      await page.keyboard.press(`${process.platform === "darwin" ? "Meta" : "Control"}+p`);
      await page.getByRole("searchbox", { name: "Search boards" }).fill("Collection 999");
      await page.locator("#ws-search").press("Enter");
      await page.waitForFunction(
        () => window.scratchy.workspace.active?.board.title === "Collection 999",
      );
    } finally {
      await context.setOffline(false);
    }
  });
  await check("command palette, split view, and standalone-to-deck assembly work", async () => {
    const mod = process.platform === "darwin" ? "Meta" : "Control";
    await page.keyboard.press(`${mod}+k`);
    await page.locator("#ws-palette[open]").waitFor();
    await page.locator("#ws-palette-input").fill("Split");
    await page.locator("#ws-palette-input").press("Enter");
    await page.waitForFunction(() => Boolean(window.scratchy.workspace.splitId));
    expect(
      await page.locator("#ws-editors.is-split").isVisible(),
      "split view did not activate",
    );
    await page.locator("#ws-split").click();
    await page.waitForFunction(() => !window.scratchy.workspace.splitId);

    const deck = await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      const ids = [...w.boards.values()]
        .filter((b) => !b.deletedAt && b.projectId === "my-sketches")
        .slice(0, 2)
        .map((b) => b.id);
      const res = await w.projects.manager.createFromBoards("Assembled Deck", ids);
      return { count: res.project.nodes.length, title: res.project.title };
    });
    expect(deck.title === "Assembled Deck" && deck.count === 2, JSON.stringify(deck));
  });
  await check("the palette opens Mermaid, Equation and Export; <br/> in a flowchart becomes a line break", async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const p = await c.newPage();
      p.on("pageerror", (error) => errors.push(error.message));
      await p.goto(url);
      await ready(p);
      const mod = process.platform === "darwin" ? "Meta" : "Control";
      for (const [typed, title, tab] of [["equat", "Equation", "Equation"], ["export draw", "Export drawing", "Export"], ["flowchart", "Mermaid diagram", "Mermaid"]]) {
        await p.keyboard.press(`${mod}+k`);
        await p.locator("#ws-palette[open]").waitFor();
        await p.locator("#ws-palette-input").fill(typed);
        const first = await p.locator(".ws-palette-title").first().innerText();
        expect(first === title, `“${typed}” finds ${first} first`);
        await p.locator("#ws-palette-input").press("Enter");
        await p.locator(`.exr-sidebar [role="tab"][data-state="active"]`, { hasText: tab }).waitFor({ timeout: 10000 });
      }
      await p.locator(".exr-sidebar textarea").first().fill('flowchart LR\n  A["Line one<br/>Line two"] -->|"yes<br>please"| B[Plain]');
      await p.locator(".exr-sidebar").getByRole("button", { name: "Add to drawing" }).click();
      await p.waitForFunction(() => window.scratchy.ctrl.getSceneData().elements.some((e) => e.type === "text"), null, { timeout: 30000 });
      const texts = await p.evaluate(() => window.scratchy.ctrl.getSceneData().elements.filter((e) => e.type === "text").map((e) => e.originalText ?? e.text));
      expect(texts.includes("Line one\nLine two") && texts.includes("yes\nplease") && texts.includes("Plain"), `labels: ${JSON.stringify(texts)}`);
    } finally {
      await c.close();
    }
  });
  await check("the site follows the browser's light or dark until one is chosen", async () => {
    const c = await browser.newContext({ colorScheme: "dark" });
    try {
      const p = await c.newPage();
      p.on("pageerror", (error) => errors.push(error.message));
      const theme = () => p.evaluate(() => window.scratchy.workspace.theme);
      const open = async (scheme) => {
        await p.emulateMedia({ colorScheme: scheme });
        await p.goto(url);
        await ready(p);
        await p.waitForFunction(() => window.scratchy.workspace.state);
        return theme();
      };
      expect((await open("dark")) === "dark", "a first visit in the dark is light");
      await add("theme-shape", p);
      await p.evaluate(() => window.scratchy.workspace.persistLayout());
      expect((await open("light")) === "light", "the first visit's dark was kept as if chosen");
      // Picked in the editor, as its menu does: kept from then on.
      await p.evaluate(() => window.scratchy.ctrl.set({ theme: "dark" }));
      await p.waitForFunction(() => window.scratchy.workspace.theme === "dark");
      await p.evaluate(() => window.scratchy.workspace.persistLayout());
      expect((await open("light")) === "dark", "the choice was not kept");
    } finally {
      await c.close();
    }
  });
  await check("board links: follow, back, breadcrumbs, detail boards, relink and restore", async () => {
    const ids = await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      const a = await w.createBoard(undefined, { title: "Link source" });
      const b = await w.createBoard(undefined, { title: "Link target" });
      await w.sessions.get(b.id).ctrl.add({
        elements: [{ id: "target-shape", type: "rectangle", x: 900, y: 900, width: 80, height: 40 }],
      });
      await w.flush(w.sessions.get(b.id));
      await w.switchTo(a.id);
      const s = w.sessions.get(a.id);
      await s.ctrl.add({
        elements: [
          { id: "to-b", type: "rectangle", x: 0, y: 0, width: 120, height: 60 },
          { id: "to-gone", type: "rectangle", x: 200, y: 0, width: 120, height: 60 },
        ],
      });
      await s.ctrl.setLink("to-b", `scratchy://board/${b.id}?element=target-shape`);
      await s.ctrl.setLink("to-gone", "scratchy://board/no-such-board");
      await w.flush(s);
      return { a: a.id, b: b.id };
    });
    // Following a link opens the board at the shape; the trail leads back.
    await page.evaluate(({ b }) => {
      const w = window.scratchy.workspace,
        s = w.active,
        el = s.ctrl.api.getSceneElements().find((e) => e.id === "to-b");
      return w.links.handle(el.link, el, s) && w.navigation;
    }, ids);
    await page.waitForFunction((b) => window.scratchy.workspace.activeId === b, ids.b);
    await page.waitForFunction(() => window.scratchy.ctrl.api.getAppState().selectedElementIds["target-shape"]);
    const crumbs = await page.locator(".project-breadcrumb li").allTextContents();
    expect(crumbs.join("|") === "My sketches|Link source|Link target", crumbs.join("|"));
    await page.keyboard.press("Alt+ArrowLeft");
    await page.waitForFunction((a) => window.scratchy.workspace.activeId === a, ids.a);
    // A detail board is named after the shape, linked from it, and leads back.
    await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        s = w.active;
      await s.ctrl.add({
        elements: [{ id: "box", type: "rectangle", x: 0, y: 200, width: 160, height: 60 }],
      });
      await s.ctrl.add({
        elements: [{ id: "box-label", type: "text", x: 10, y: 210, width: 140, height: 25, text: "Data pipeline", originalText: "Data pipeline", containerId: "box", fontSize: 20 }],
      });
      s.ctrl.api.updateScene({
        elements: s.ctrl.api.getSceneElements().map((e) =>
          e.id === "box" ? { ...e, boundElements: [{ type: "text", id: "box-label" }] } : e,
        ),
        appState: { selectedElementIds: { "box-label": true } },
      });
    });
    // The press outlasts the save that follows a change, which must not replace the button under it.
    await page.locator(".project-bar button", { hasText: "Detail board" }).click({ delay: 600 });
    await page
      .waitForFunction(
        (a) => window.scratchy.workspace.activeId !== a && window.scratchy.workspace.active?.board.title === "Data pipeline",
        ids.a,
      )
      .catch(async (e) => {
        const state = await page.evaluate(() => {
          const w = window.scratchy.workspace;
          return {
            error: w.errorMessage,
            active: w.active?.board.title,
            selected: Object.keys(w.active?.ctrl.api.getAppState().selectedElementIds || {}),
          };
        });
        throw new Error(`detail board did not open: ${JSON.stringify(state)}; ${e.message.split("\n")[0]}`);
      });
    const detail = await page.evaluate(() => window.scratchy.workspace.activeId);
    const linked = await page.evaluate(
      async ({ a }) => (await window.scratchy.workspace.store.board(a)).scene.elements.find((e) => e.id === "box").link,
      ids,
    );
    expect(linked === `scratchy://board/${detail}`, `detail link ${linked}`);
    await page.locator(".project-breadcrumb .crumb", { hasText: "Link source" }).click();
    await page.waitForFunction((a) => window.scratchy.workspace.activeId === a, ids.a);
    // Opened directly, a detail board's breadcrumb comes from its parent.
    await page.evaluate((d) => {
      const w = window.scratchy.workspace;
      w.links.trail = [];
      return w.switchTo(d);
    }, detail);
    const parentCrumbs = await page.locator(".project-breadcrumb li").allTextContents();
    expect(parentCrumbs.join("|") === "My sketches|Link source|Data pipeline", parentCrumbs.join("|"));
    // A link to a missing board offers to relink it.
    await page.evaluate((a) => window.scratchy.workspace.switchTo(a), ids.a);
    await page.evaluate(() => {
      const w = window.scratchy.workspace,
        s = w.active,
        el = s.ctrl.api.getSceneElements().find((e) => e.id === "to-gone");
      w.links.handle(el.link, el, s);
    });
    await page.locator("dialog.project-dialog[open]", { hasText: "Linked board not found" }).waitFor();
    await page.locator("dialog.project-dialog[open] button", { hasText: "Link to another board" }).click();
    await page.locator("#ws-palette[open]").waitFor();
    await page.locator("#ws-palette-input").fill("Link target");
    await page.locator("#ws-palette-input").press("Enter");
    await page.waitForFunction(
      (b) => window.scratchy.ctrl.api.getSceneElements().find((e) => e.id === "to-gone")?.link === `scratchy://board/${b}`,
      ids.b,
    );
    // Restoring a backup whose boards collide with changed ones re-keys them; links follow.
    const restored = await page.evaluate(async ({ a, b }) => {
      const w = window.scratchy.workspace;
      await w.flushAll();
      const data = await w.store.dump();
      for (const id of [a, b]) {
        const s = w.sessions.get(id) || (await w.ensureSession(id));
        await s.ctrl.add({ elements: [{ id: `changed-${id}`, type: "ellipse", x: 500, y: 500, width: 20, height: 20 }] });
        await w.flush(s);
      }
      const result = await w.store.importArchive(data);
      const newA = result.boardIds[a],
        newB = result.boardIds[b],
        copy = await w.store.board(newA);
      // The same archive again adds nothing, and a backup of the result validates.
      const repeat = await w.store.importArchive(data);
      await w.refresh();
      const roundTrip = await w.restoreBackup(await w.backup());
      return {
        moved: newA !== a && newB !== b,
        link: copy.scene.elements.find((e) => e.id === "to-b").link,
        newB,
        repeatAdded: repeat.added,
        roundTripAdded: roundTrip.added,
      };
    }, ids);
    expect(restored.repeatAdded === 0, `repeat import added ${restored.repeatAdded}`);
    expect(restored.roundTripAdded === 0, `backup round trip added ${restored.roundTripAdded}`);
    expect(restored.moved, "restore did not re-key the changed boards");
    expect(
      restored.link === `scratchy://board/${restored.newB}?element=target-shape`,
      `restored link ${restored.link}`,
    );
    await page.evaluate(() => window.scratchy.workspace.refresh());
  });
  await check(
    "a fresh browser: Split works first time, tabs are readable, saves keep later edits, phones fit",
    async () => {
      const c = await browser.newContext({ viewport: { width: 1280, height: 800 } }),
        p = await c.newPage();
      p.on("pageerror", (error) => errors.push(error.message));
      try {
        await p.goto(url);
        await ready(p);
        // With a single board, Split used to do nothing until a second existed.
        expect(
          (await p.evaluate(() => [...window.scratchy.workspace.boards.values()].filter((b) => !b.deletedAt).length)) === 1,
          "a fresh browser should start with one board",
        );
        await p.locator("#ws-split").click();
        await p.waitForFunction(() => Boolean(window.scratchy.workspace.splitId));
        expect(
          (await p.locator(".ws-editor:not([hidden])").count()) === 2,
          "split view should show two editors",
        );
        await p.locator("#ws-split").click();
        await p.waitForFunction(() => !window.scratchy.workspace.splitId);

        // The workspace's aria-selected rule used to fade Excalidraw's active sidebar tab.
        await p.locator('.ws-editor:not([hidden]) [title^="scratchy: stickers"]').click();
        await p.locator(".exr-sidebar").waitFor();
        await p.mouse.move(640, 700);
        const contrast = await p.evaluate(() => {
          const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
          const lum = (s) => {
            const [r, g, b] = rgb(s).map((v) => {
              v /= 255;
              return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const tab = document.querySelector('.exr-sidebar .sidebar-tab-trigger[data-state="active"]');
          const style = getComputedStyle(tab);
          const [a, b] = [lum(style.color), lum(style.backgroundColor)].sort((x, y) => y - x);
          return (a + 0.05) / (b + 0.05);
        });
        expect(contrast >= 3, `active sidebar tab contrast ${contrast.toFixed(2)}`);
        await p.keyboard.press("Escape");

        // An edit made while a save is still writing must be saved too.
        const ids = await p.evaluate(async () => {
          const w = window.scratchy.workspace,
            s = w.active,
            api = s.ctrl.api,
            write = w.store.save;
          w.store.save = async (...args) => {
            await new Promise((r) => setTimeout(r, 150));
            return write.apply(w.store, args);
          };
          const rect = (id, x) => ({
            id, type: "rectangle", x, y: 100, width: 80, height: 60, angle: 0,
            strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid",
            strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [],
            frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1,
            isDeleted: false, boundElements: null, updated: Date.now(), link: null, locked: false,
          });
          try {
            api.updateScene({ elements: [rect("slow-a", 0)], captureUpdate: "IMMEDIATELY" });
            const saving = w.flush(s);
            await new Promise((r) => setTimeout(r, 40));
            api.updateScene({
              elements: [...api.getSceneElements(), rect("slow-b", 200)],
              captureUpdate: "IMMEDIATELY",
            });
            await saving;
            await w.flush(s);
          } finally {
            w.store.save = write;
          }
          return api.getSceneElements().filter((e) => !e.isDeleted).map((e) => e.id).sort().join();
        });
        expect(ids.includes("slow-a") && ids.includes("slow-b"), `editor has ${ids}`);
        await p.reload();
        await ready(p);
        await p.waitForFunction(() => window.scratchy.ctrl.api.getSceneElements().some((e) => e.id === "slow-a"));
        const reloaded = await p.evaluate(() =>
          window.scratchy.ctrl.api.getSceneElements().filter((e) => !e.isDeleted).map((e) => e.id).sort().join(),
        );
        expect(reloaded.includes("slow-b"), `the edit made during a save was lost: ${reloaded}`);

        // On a phone the top bar and Excalidraw's toolbar stay on screen, and the
        // extras trigger sits in the right rail without covering its buttons.
        // Open each size fresh, as a phone does: Excalidraw only applies its phone
        // layout on a later render when a desktop window is narrowed.
        const sizes = [];
        for (const width of [390, 360]) {
          const phone = await browser.newContext({ viewport: { width, height: 760 } }),
            pp = await phone.newPage();
          pp.on("pageerror", (error) => errors.push(error.message));
          await pp.goto(url);
          await ready(pp);
          await pp.waitForFunction(() => document.querySelector(".ws-editor:not([hidden]) .excalidraw--mobile"));
          await pp.waitForTimeout(300);
          const layout = await pp.evaluate(() => {
            const visible = (el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
            };
            const editor = document.querySelector(".ws-editor:not([hidden])");
            const controls = [
              ...document.querySelectorAll(".ws-top > *"),
              ...editor.querySelectorAll(".App-toolbar button, .App-toolbar label, .App-toolbar .ToolIcon"),
            ].filter(visible);
            const outside = controls
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return r.left < -1 || r.right > innerWidth + 1;
              })
              .map((el) => el.id || el.title || el.textContent.trim().slice(0, 20));
            const trigger = editor.querySelector(".exr-trigger-slot .sidebar-trigger").getBoundingClientRect();
            const overlaps = [...editor.querySelectorAll(".mobile-misc-tools-container button")]
              .filter(visible)
              .map((el) => el.getBoundingClientRect())
              .filter((r) => r.left < trigger.right && trigger.left < r.right && r.top < trigger.bottom && trigger.top < r.bottom);
            return {
              outside,
              overlaps: overlaps.length,
              trigger: trigger.width > 0 && trigger.right <= innerWidth + 1,
              overflow: document.documentElement.scrollWidth > innerWidth,
            };
          });
          expect(!layout.outside.length, `${width}px: offscreen ${layout.outside.join(", ")}`);
          expect(!layout.overflow, `${width}px: horizontal page overflow`);
          expect(layout.trigger && !layout.overlaps, `${width}px: extras trigger ${JSON.stringify(layout)}`);
          await pp.locator(".ws-editor:not([hidden]) .exr-trigger-slot .sidebar-trigger").click();
          await pp.locator(".exr-sidebar").waitFor();
          await phone.close();
          sizes.push(width);
        }
        return `contrast ${contrast.toFixed(1)}; phones ${sizes.join(", ")}px`;
      } finally {
        await c.close();
      }
    },
  );
  await check("Send to story: pairs, picks a story, sends the drawing as Excalidraw's SVG", async () => {
    const c = await browser.newContext();
    try {
      const p = await c.newPage();
      p.on("pageerror", (error) => errors.push(error.message));
      await p.goto(url);
      await ready(p);
      const menu = () => p.selectOption("#ws-actions", "story");
      await menu();
      await p.locator(".ws-notice").getByText("Draw something first").waitFor();
      await add("story-shape", p);
      await menu();
      const dialog = p.getByRole("dialog", { name: "Send to story" });
      const links = await dialog.locator("a").evaluateAll((as) => as.map((a) => a.href));
      const room = /^http.*\/story-studio\/\?bridge=([a-f0-9-]{36})$/.exec(links[0])?.[1];
      expect(room && links[1].endsWith(`/rumb/?bridge=${room}`), `links: ${links}`);
      expect(await dialog.getByRole("button", { name: "Add to story" }).isHidden(), "nothing is paired yet");
      // Story Studio, played by a channel in another tab of the same site.
      const other = await c.newPage();
      await other.goto(`${url}seed.html`);
      const play = (r, capabilities) =>
        other.evaluate(
          ([r, capabilities]) => {
            window.got = [];
            const ch = new BroadcastChannel(`rumb-denr-v1-${r}`);
            const id = crypto.randomUUID();
            let peer;
            ch.onmessage = ({ data: m }) => {
              if (m.side !== "denr") return;
              peer = m.id;
              if (m.capabilities) window.heard = m.capabilities;
              if (m.type === "hello") ch.postMessage({ type: "ack", side: "map", id, to: peer, capabilities });
              if (m.type !== "request") return;
              window.got.push({ action: m.action, value: m.value });
              const value = m.action === "stories" ? { list: [{ id: "story1", title: "Coast", scenes: 2 }] } : "Added “Flow” to “Coast” as scene 3.";
              ch.postMessage({ type: "reply", side: "map", id, to: peer, req: m.req, value });
            };
            window.leave = () => (ch.postMessage({ type: "bye", side: "map", id, to: peer }), ch.close());
            ch.postMessage({ type: "hello", side: "map", id, capabilities });
          },
          [r, capabilities],
        );
      await play(room, { version: 1, app: "Story Studio", actions: ["stories", "story.add"], story: true, storyTypes: ["image", "sketch"], maxImageBytes: 8388608 });
      await dialog.getByRole("status").getByText("last scene of a story in Story Studio").waitFor();
      const heard = await other.evaluate(() => window.heard);
      expect(heard.app === "scratchy" && heard.actions.length === 0, `scratchy says ${JSON.stringify(heard)}`);
      expect((await dialog.getByLabel("Story", { exact: true }).inputValue()) === "story1", "the newest story is not chosen");
      expect(await dialog.getByLabel("New story title").isHidden(), "a new title is asked for with a story chosen");
      await dialog.getByLabel("Scene title").fill("Flow");
      await dialog.getByLabel("Text beside it (Markdown)").fill("Drawn **here**.");
      await dialog.getByRole("button", { name: "Add to story" }).click();
      await dialog.waitFor({ state: "detached" });
      await p.locator(".ws-notice").getByText("Story Studio: Added “Flow”").waitFor();
      const sent = await other.evaluate(() => window.got.at(-1));
      const { src, alt, ...rest } = sent.value;
      expect(
        sent.action === "story.add" &&
          JSON.stringify(rest) === JSON.stringify({ type: "sketch", story: "story1", storyTitle: "From scratchy", title: "Flow", narrative: "Drawn **here**.", source: "scratchy" }) &&
          /^Drawing: /.test(alt),
        `sent ${JSON.stringify({ ...rest, alt })}`,
      );
      const width = await other.evaluate(async (src) => {
        const i = new Image();
        i.src = src;
        await i.decode();
        return i.naturalWidth;
      }, src);
      expect(/^data:image\/svg\+xml;base64,/.test(src) && width > 90, `the drawing sent is ${width} px wide`);
      // The dialog follows the pairing: the tab leaves, and another's link is pasted.
      await menu();
      await dialog.getByRole("button", { name: "Add to story" }).waitFor();
      await other.evaluate(() => window.leave());
      await dialog.locator("a").first().waitFor();
      // One already paired says with whom.
      const taken = "77777777-8888-9999-aaaa-bbbbbbbbbbbb";
      await other.evaluate((r) => {
        const ch = new BroadcastChannel(`rumb-denr-v1-${r}`);
        const id = crypto.randomUUID();
        ch.onmessage = ({ data: m }) => m.side === "denr" && m.type === "hello" && ch.postMessage({ type: "busy", side: "map", id, to: m.id, app: "Story Studio", peer: "DENR" });
        window.leave = () => ch.close();
      }, taken);
      await dialog.getByLabel("Or paste a pairing link").fill(`${url}?bridge=${taken}`);
      await dialog.getByLabel("Or paste a pairing link").press("Tab");
      await dialog.getByRole("status").getByText("Story Studio is paired with DENR. Disconnect DENR first.").waitFor();
      await other.evaluate(() => window.leave());
      const next = "88888888-9999-aaaa-bbbb-cccccccccccc";
      await play(next, { version: 1, parquet: true, story: true });
      await dialog.getByLabel("Or paste a pairing link").fill(`${url}?bridge=${next}`);
      await dialog.getByLabel("Or paste a pairing link").press("Tab");
      // A RUMB from before names and scene kinds takes the drawing as a picture.
      await dialog.getByRole("status").getByText("last scene of a story in RUMB").waitFor();
      await dialog.getByRole("button", { name: "Add to story" }).click();
      await dialog.waitFor({ state: "detached" });
      expect((await other.evaluate(() => window.got.at(-1).value.type)) === "image", "an older RUMB was sent a sketch scene");
      // Opened from a paired app's link, scratchy joins its room at start.
      await other.evaluate(() => window.leave());
      const linked = "99999999-aaaa-bbbb-cccc-dddddddddddd";
      await play(linked, { version: 1, app: "Story Studio", story: true });
      await p.goto(`${url}?bridge=${linked}`);
      await ready(p);
      await p.locator(".ws-notice").getByText("Story Studio connected").waitFor();
    } finally {
      await c.close();
    }
  });
  await check("Reset browser removes scratchy's data and nothing else on the origin", async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 } }),
      p = await c.newPage();
    p.on("pageerror", (error) => errors.push(error.message));
    try {
      await p.goto(url);
      await ready(p);
      await add("before-reset", p);
      await p.evaluate(async () => {
        await window.scratchy.workspace.flushAll();
        // Scratchy's own keys, and another app's data on the same origin (denr's names).
        sessionStorage.setItem("scratchy:local-r", "{}");
        localStorage.setItem("mermaid-to-excalidraw", "flowchart LR\n A --> B");
        localStorage.setItem("pocket-r-settings", "keep");
        await caches.open("pocket-r-shell-test");
        await new Promise((resolve, reject) => {
          const r = indexedDB.open("pocket-r");
          r.onupgradeneeded = () => r.result.createObjectStore("kv");
          r.onsuccess = () => (r.result.close(), resolve());
          r.onerror = () => reject(r.error);
        });
      });
      const other = await c.newPage();
      await other.goto(url);
      await ready(other);

      await p.getByRole("button", { name: "All boards", exact: true }).click();
      await p.locator("#ws-reset").click();
      const dialog = p.locator("dialog.ws-reset[open]");
      await dialog.waitFor();
      const confirm = dialog.getByRole("button", { name: "Reset", exact: true });
      expect(await confirm.isDisabled(), "Reset should wait for the typed confirmation");
      await dialog.getByLabel("Type reset to confirm").fill("reset");
      expect(await confirm.isEnabled(), "typing reset should enable Reset");
      await Promise.all([p.waitForEvent("load"), confirm.click()]);
      await ready(p);

      const after = await p.evaluate(async () => {
        const w = window.scratchy.workspace;
        const live = [...w.boards.values()].filter((b) => !b.deletedAt);
        return {
          boards: live.length,
          elements: window.scratchy.ctrl.api.getSceneElements().filter((e) => !e.isDeleted).length,
          session: sessionStorage.getItem("scratchy:local-r"),
          mermaid: localStorage.getItem("mermaid-to-excalidraw"),
          foreignKey: localStorage.getItem("pocket-r-settings"),
          foreignCache: await caches.has("pocket-r-shell-test"),
          foreignDb: (await indexedDB.databases()).some((d) => d.name === "pocket-r"),
        };
      });
      expect(after.boards === 1 && after.elements === 0, `not a fresh start: ${JSON.stringify(after)}`);
      expect(after.session === null && after.mermaid === null, `scratchy keys left: ${JSON.stringify(after)}`);
      expect(
        after.foreignKey === "keep" && after.foreignCache && after.foreignDb,
        `another app's data was removed: ${JSON.stringify(after)}`,
      );
      await other.waitForFunction(() => /reset in another window/.test(document.body.innerText), null, {
        timeout: 10000,
      });
    } finally {
      await c.close();
    }
  });
  await check("no browser page errors", async () => expect(errors.length === 0, errors.join("\n")));
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} workspace checks failed` : "all workspace checks passed");
process.exitCode = failed ? 1 : 0;
