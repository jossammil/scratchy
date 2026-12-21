// Real-browser acceptance checks for workspace persistence and recovery.
import { chromium, webkit } from "playwright";
import http from "node:http";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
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
  await p.waitForFunction(() => window.scratchy?.workspace, null, { timeout: 30000 });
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
  projectId,
  canvasId,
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
  console.log(`projects engine: ${engine} ${browser.version()}`);
  await page.goto(url);
  await ready();
  await check("Markdown creates a nested project with stable framed canvases", async () => {
    const result = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        r = await w.projects.manager.create(
          "Research",
          "---\ntitle: Research\n---\n# Overview\n\nProject body.\n\n## Methods\n\nRead [the docs](https://example.com).\n\n- First\n- Second\n\n# Findings\n\nLast slide.",
        );
      await w.switchTo(r.project.nodes[0].boardId);
      return { id: r.project.id, boardId: r.project.nodes[0].boardId, nodes: r.project.nodes };
    });
    projectId = result.id;
    canvasId = result.boardId;
    expect(result.nodes.length === 3, "missing canvases");
    expect(result.nodes[1].parentId === result.nodes[0].id, "wrong hierarchy");
    const elements = await scene();
    expect(
      elements.some((e) => e.type === "frame" && e.width === 1280 && e.height === 720),
      "slide frame missing",
    );
    expect(
      (await page.locator(`[data-node-id="${result.nodes[0].id}"]`).count()) === 1,
      "explorer missing node",
    );
  });
  await check(
    "source applies retain drawing IDs, positions, styles and mounted sessions",
    async () => {
      await page.evaluate(async (id) => {
        const w = window.scratchy.workspace;
        await w.active.ctrl.add({
          elements: [
            {
              id: "retained-shape",
              type: "rectangle",
              x: 800,
              y: 420,
              width: 130,
              height: 90,
              backgroundColor: "#a5d8ff",
            },
          ],
        });
        await w.flush();
        const elements = w.active.ctrl.api.getSceneElements().map((e) =>
          e.type === "text" && e.originalText === "Project body."
            ? {
                ...e,
                x: 140,
                y: 260,
                strokeColor: "#e03131",
                version: e.version + 1,
                versionNonce: e.versionNonce + 1,
              }
            : e,
        );
        w.active.ctrl.api.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
        await new Promise(requestAnimationFrame);
        await w.flush();
        window.retainedController = w.active.ctrl;
        const p = await w.store.project(id);
        await w.projects.manager.apply(
          id,
          p.source.replace("Project body.", "Updated project body."),
        );
      }, projectId);
      const es = await scene(),
        text = es.find((e) => e.originalText === "Updated project body.");
      expect(
        text?.x === 140 && text?.y === 260 && text?.strokeColor === "#e03131",
        JSON.stringify(text),
      );
      expect(
        es.some((e) => e.id === "retained-shape"),
        "drawing removed",
      );
      expect(
        await page.evaluate(() => window.retainedController === window.scratchy.ctrl),
        "editor remounted",
      );
    },
  );
  await check(
    "canvas text and shape labels enter Markdown once; deletion and Undo stay linked",
    async () => {
      await page.evaluate(async () => {
        const w = window.scratchy.workspace;
        await w.active.ctrl.add({
          elements: [
            {
              id: "new-annotation",
              type: "text",
              x: 600,
              y: 500,
              width: 220,
              height: 36,
              text: "Canvas annotation",
              originalText: "Canvas annotation",
              fontSize: 28,
              fontFamily: 5,
            },
          ],
        });
        await w.flush();
      });
      let source = await page.evaluate(
        async (id) => (await window.scratchy.workspace.store.project(id)).source,
        projectId,
      );
      expect(source.split("Canvas annotation").length === 2, "annotation not linked exactly once");
      await page.evaluate(async () => {
        const w = window.scratchy.workspace;
        const elements = w.active.ctrl.api
          .getSceneElements()
          .map((e) =>
            e.id === "new-annotation"
              ? { ...e, isDeleted: true, version: e.version + 1, versionNonce: e.versionNonce + 1 }
              : e,
          );
        w.active.ctrl.api.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
        await new Promise(requestAnimationFrame);
        await w.flush();
      });
      source = await page.evaluate(
        async (id) => (await window.scratchy.workspace.store.project(id)).source,
        projectId,
      );
      expect(!source.includes("Canvas annotation"), "deleted text remained in source");
      await page
        .locator(".ws-editor:not([hidden]) .excalidraw")
        .click({ position: { x: 500, y: 430 } });
      await page.keyboard.press(`${process.platform === "darwin" ? "Meta" : "Control"}+z`);
      await page.waitForFunction(() =>
        window.scratchy.ctrl.api.getSceneElements().some((e) => e.id === "new-annotation"),
      );
      await page.evaluate(() => window.scratchy.workspace.flush());
      source = await page.evaluate(
        async (id) => (await window.scratchy.workspace.store.project(id)).source,
        projectId,
      );
      expect(source.split("Canvas annotation").length === 2, "Undo duplicated or lost source text");
    },
  );
  await check(
    "native text editing saves the drawing and links its text when editing finishes",
    async () => {
      await page.locator(".ws-editor:not([hidden]) .excalidraw").focus();
      await page.keyboard.press("t");
      const box = await page.locator(".ws-editor:not([hidden])").boundingBox();
      await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.65);
      const input = page.locator("textarea.excalidraw-wysiwyg");
      await input.waitFor();
      await input.fill("Native text draft");
      await page.waitForTimeout(450);
      expect(
        !(
          await page.evaluate(
            async (id) => (await window.scratchy.workspace.store.project(id)).source,
            projectId,
          )
        ).includes("Native text draft"),
        "unfinished editor text changed master source",
      );
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        async (id) =>
          (await window.scratchy.workspace.store.project(id)).source.includes("Native text draft"),
        projectId,
      );
    },
  );
  await check("title deletion hides its title and keeps the canvas", async () => {
    await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      w.active.ctrl.api.updateScene({
        elements: w.active.ctrl.api
          .getSceneElements()
          .map((e) =>
            e.customData?.scratchy?.markdown?.kind === "title"
              ? { ...e, isDeleted: true, version: e.version + 1, versionNonce: e.versionNonce + 1 }
              : e,
          ),
        captureUpdate: "IMMEDIATELY",
      });
      await new Promise(requestAnimationFrame);
      await w.flush();
    });
    const p = await page.evaluate(
      async (id) => window.scratchy.workspace.store.project(id),
      projectId,
    );
    expect(p.nodes.length === 3 && p.nodes[0].hidden, "title deletion trashed canvas");
  });
  await check(
    "master drafts survive reload and invalid YAML leaves canvases unchanged",
    async () => {
      await page.evaluate((id) => window.scratchy.workspace.projects.showMaster(id), projectId);
      await page.locator("#master-text").fill("---\ntitle: [\n---\n# Broken");
      await page.evaluate(() => window.scratchy.workspace.projects.saveDraft());
      expect(await page.locator("#master-apply").isDisabled(), "invalid draft can be applied");
      const before = await page.evaluate(
        async (id) => (await window.scratchy.workspace.store.project(id)).revision,
        projectId,
      );
      await page.reload();
      await ready();
      await page.locator("#master-text").waitFor();
      expect(
        (await page.locator("#master-text").inputValue()).includes("# Broken"),
        "draft lost on reload",
      );
      expect(
        (await page.evaluate(
          async (id) => (await window.scratchy.workspace.store.project(id)).revision,
          projectId,
        )) === before,
        "invalid source changed project",
      );
      await page.locator("#master-discard").click();
      await page.waitForFunction(() => !window.scratchy.workspace.projects.dirty);
    },
  );
  await check("draft/canvas conflicts expose both sources and retain the original", async () => {
    await page
      .locator("#master-text")
      .fill(
        (await page.locator("#master-text").inputValue()).replace(
          "Updated project body.",
          "Draft body.",
        ),
      );
    await page.evaluate(() => window.scratchy.workspace.projects.saveDraft());
    await page.evaluate(async (id) => {
      const w = window.scratchy.workspace,
        p = await w.store.project(id);
      await w.projects.manager.apply(
        id,
        p.source.replace("Updated project body.", "Concurrent source."),
        { force: true },
      );
      await w.store.draft(id, document.querySelector("#master-text").value, p.revision);
      await w.refresh();
    }, projectId);
    expect(await page.locator("#master-conflict").isVisible(), "conflict comparison missing");
    expect(
      (await page.locator("#master-current").textContent()).includes("Concurrent source."),
      "current source unavailable",
    );
    await page.locator("#master-force").click();
    await page.waitForFunction(() => !window.scratchy.workspace.projects.dirty);
    expect(
      await page.evaluate(
        async (id) =>
          (await window.scratchy.workspace.store.project(id)).source.includes("Draft body."),
        projectId,
      ),
      "chosen draft lost",
    );
    expect(
      await page.evaluate(
        async (id) =>
          (await window.scratchy.workspace.store.projectHistory(id)).some((v) =>
            v.document?.source.includes("Concurrent source."),
          ),
        projectId,
      ),
      "concurrent source not retained in history",
    );
  });
  await check(
    "source renames, nesting, duplicate sections and includes update the explorer",
    async () => {
      await page.evaluate(async (id) => {
        const w = window.scratchy.workspace,
          p = await w.store.project(id);
        await w.projects.manager.apply(id, p.source.replace("# Findings", "## Findings renamed"));
        await w.projects.manager.duplicateCanvas(id, p.nodes[0].id);
      }, projectId);
      const p = await page.evaluate(
        async (id) => window.scratchy.workspace.store.project(id),
        projectId,
      );
      expect(p.nodes.length === 6, `node count ${p.nodes.length}`);
      expect(
        p.nodes[2].parentId === p.nodes[0].id && p.nodes[2].title === "Findings renamed",
        "outline/source mismatch",
      );
      await page.evaluate(async (id) => {
        const w = window.scratchy.workspace,
          p = await w.store.project(id);
        const source = p.source.replace(
          `scratchy:node ${p.nodes[3].id}`,
          `scratchy:node ${p.nodes[3].id} excluded`,
        );
        await w.projects.manager.apply(id, source);
        await w.projects.showMaster(id);
      }, projectId);
      expect(
        await page
          .locator("#master-text")
          .inputValue()
          .then((s) => s.includes("excluded")),
        "slide exclusion lost",
      );
    },
  );
  await check("relative images commit with source and are present in portable ZIP", async () => {
    await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      const bytes = Uint8Array.from(
        atob(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=",
        ),
        (c) => c.charCodeAt(0),
      );
      await w.projects.addImage(new File([bytes], "pixel.png", { type: "image/png" }));
    });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate((id) => window.scratchy.workspace.projects.export(id, "zip"), projectId),
    ]);
    archiveBytes = await readFile(await download.path());
    const files = unzipSync(archiveBytes);
    expect(Boolean(files["project.md"]), "master missing");
    expect(
      Object.keys(files).some((p) => /assets\/.*pixel.png/.test(p)),
      "relative resource missing",
    );
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    expect(
      manifest.data.projectVersions.length === 0 && manifest.data.revisions.length === 0,
      "portable archive includes recovery history",
    );
  });
  await check(
    "project ZIP merges without sharing canvases and repeated import skips duplicates",
    async () => {
      const result = await page.evaluate(
        async (bytes) => {
          const w = window.scratchy.workspace;
          const original = [...w.projects.items].filter((p) => p.managed).length;
          const a = await w.restoreBackup(new Blob([new Uint8Array(bytes)]));
          const b = await w.restoreBackup(new Blob([new Uint8Array(bytes)]));
          return { original, count: w.projects.items.filter((p) => p.managed).length, a, b };
        },
        [...archiveBytes],
      );
      expect(result.b.added === 0 && result.count === result.original, JSON.stringify(result));
      await page.evaluate(async (id) => {
        const w = window.scratchy.workspace,
          p = await w.store.project(id);
        await w.projects.manager.apply(id, p.source.replace("Draft body.", "Newer body."));
      }, projectId);
      const merged = await page.evaluate(
        async (bytes) => {
          const w = window.scratchy.workspace,
            a = await w.restoreBackup(new Blob([new Uint8Array(bytes)])),
            b = await w.restoreBackup(new Blob([new Uint8Array(bytes)]));
          const dump = await w.store.dump(),
            projects = dump.projects.filter((p) => p.managed);
          return {
            a,
            b,
            count: projects.length,
            unique: new Set(projects.flatMap((p) => p.nodes.map((n) => n.boardId))).size,
            nodes: projects.flatMap((p) => p.nodes).length,
          };
        },
        [...archiveBytes],
      );
      expect(
        merged.a.added === 6 && merged.b.added === 0 && merged.unique === merged.nodes,
        JSON.stringify(merged),
      );
    },
  );
  await check(
    "browser slideshow uses depth-first included slides and keyboard navigation",
    async () => {
      await page.evaluate(
        (id) =>
          window.scratchy.workspace.switchTo(
            window.scratchy.workspace.projects.items.find((p) => p.id === id).nodes[0].boardId,
          ),
        projectId,
      );
      const action = page.evaluate(
        (id) => window.scratchy.workspace.projects.export(id, "present"),
        projectId,
      );
      await Promise.race([
        page.locator(".ws-presenter").waitFor(),
        page
          .getByRole("button", { name: "Continue with slide frames" })
          .waitFor()
          .then(() => page.getByRole("button", { name: "Continue with slide frames" }).click()),
      ]);
      await action;
      await page.locator(".ws-presenter img").waitFor();
      expect(
        (await page.locator(".ws-presenter nav span").textContent()).startsWith("1 / 5"),
        "included order/count wrong",
      );
      await page.keyboard.press("ArrowRight");
      expect(
        (await page.locator(".ws-presenter nav span").textContent()).includes("Methods"),
        "keyboard did not advance",
      );
      await page.waitForFunction(
        () =>
          document.querySelector(".ws-presenter img")?.alt === "Methods" &&
          document.querySelector(".ws-presenter img")?.style.visibility === "visible",
      );
      await page.screenshot({ path: `/private/tmp/scratchy-slideshow-${engine}.png` });
      await page.keyboard.press("Escape");
    },
  );
  await check("PowerPoint has editable text; PDF has fixed 16:9 pages", async () => {
    const exportFile = async (kind) => {
      const wait = page.waitForEvent("download");
      const action = page.evaluate(
        ({ id, kind }) => window.scratchy.workspace.projects.export(id, kind),
        { id: projectId, kind },
      );
      const overflow = page.getByRole("button", { name: "Continue with slide frames" });
      await Promise.race([
        overflow
          .waitFor({ timeout: 10000 })
          .then(() => overflow.click())
          .catch(() => {}),
        action,
      ]);
      const d = await wait;
      await action;
      return readFile(await d.path());
    };
    const pptx = unzipSync(await exportFile("pptx")),
      slides = Object.keys(pptx).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p));
    expect(slides.length === 5, `slides ${slides.length}`);
    expect(
      slides.some((p) => strFromU8(pptx[p]).includes("<a:t>Newer body.</a:t>")),
      "editable text not present in slide XML",
    );
    const pdf = await PDFDocument.load(await exportFile("pdf"));
    expect(pdf.getPageCount() === 5, `PDF pages ${pdf.getPageCount()}`);
    expect(
      pdf.getPage(0).getWidth() === 960 && pdf.getPage(0).getHeight() === 540,
      "wrong PDF slide size",
    );
  });
  await check(
    "stale canvas edits recover an entire project without overwriting the current source",
    async () => {
      const other = await context.newPage();
      await other.goto(url);
      await ready(other);
      await other.evaluate((id) => window.scratchy.workspace.switchTo(id), canvasId);
      await page.evaluate(async (id) => {
        const w = window.scratchy.workspace,
          p = await w.store.project(id);
        await w.projects.manager.apply(
          id,
          p.source.replace("Newer body.", "Current window source."),
        );
      }, projectId);
      await add("stale-shape", other);
      await other.evaluate(() => window.scratchy.workspace.flush());
      const result = await other.evaluate(async () => {
        const w = window.scratchy.workspace,
          p = await w.store.project(w.active.board.projectId);
        return { title: p.title, count: p.nodes.length };
      });
      expect(result.title.includes("recovered") && result.count === 6, JSON.stringify(result));
      expect(
        await page.evaluate(
          async (id) =>
            (await window.scratchy.workspace.store.project(id)).source.includes(
              "Current window source.",
            ),
          projectId,
        ),
        "current project overwritten",
      );
      await other.close();
    },
  );
  await check("project history restores outline and source; trash restores as a unit", async () => {
    const result = await page.evaluate(async (id) => {
      const w = window.scratchy.workspace,
        history = await w.store.projectHistory(id),
        version = history.find((v) => v.project.nodes.length === 3);
      await w.projects.manager.restoreVersion(id, version.id);
      const p = await w.store.project(id);
      await w.projects.manager.trashProject(id);
      const trashed = (await w.store.list()).boards
        .filter((b) => p.nodes.some((n) => n.boardId === b.id))
        .every((b) => b.deletedAt);
      await w.projects.manager.trashProject(id, true);
      return {
        count: p.nodes.length,
        trashed,
        restored: (await w.store.project(id)).deletedAt === null,
      };
    }, projectId);
    expect(result.count === 3 && result.trashed && result.restored, JSON.stringify(result));
  });
  await check("sidebar preferences and master tabs restore lazily; mobile fits", async () => {
    await page.evaluate((id) => window.scratchy.workspace.projects.showMaster(id), projectId);
    await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      w.projects.width(340);
      await w.persistLayout();
    });
    await page.reload();
    await ready();
    await page.locator("#master-text").waitFor();
    expect(
      (await page.evaluate(() => window.scratchy.workspace.projects.sidebarWidth)) === 340,
      "width lost",
    );
    expect(
      (await page.evaluate(() => window.scratchy.workspace.sessions.size)) === 1,
      "opened all canvas editors",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Toggle project explorer" }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "mobile overflow",
    );
    await page.screenshot({ path: `/private/tmp/scratchy-projects-${engine}-mobile.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Toggle project explorer" }).click();
    await page.screenshot({ path: `/private/tmp/scratchy-projects-${engine}.png` });
  });
  await check(
    "ordinary drawings link to Markdown without moving or restyling their contents",
    async () => {
      await page.evaluate(async () => {
        const w = window.scratchy.workspace;
        await w.switchTo(
          [...w.boards.values()].find((b) => b.projectId === "my-sketches" && !b.deletedAt).id,
        );
        await w.active.ctrl.add({
          elements: [
            {
              id: "legacy-label",
              type: "text",
              x: 310,
              y: 180,
              width: 178,
              height: 38,
              text: "Original label",
              originalText: "Original label",
              fontSize: 30,
              fontFamily: 2,
              strokeColor: "#e03131",
            },
          ],
        });
        await w.flush();
        window.beforeLegacy = w.active.ctrl.api.getSceneElements();
        await w.projects.manager.adoptLegacy("my-sketches");
      });
      const kept = await page.evaluate(() => {
        const now = window.scratchy.ctrl.api.getSceneElements();
        return window.beforeLegacy.every((old) => {
          const e = now.find((e) => e.id === old.id);
          return (
            e &&
            ["x", "y", "width", "height", "fontSize", "fontFamily", "strokeColor", "text"].every(
              (k) => e[k] === old[k],
            )
          );
        });
      });
      expect(kept, "legacy drawing appearance changed");
    },
  );
  await check(
    "missing images block exports, and viewport-only saves do not create project versions",
    async () => {
      const result = await page.evaluate(async (id) => {
        const w = window.scratchy.workspace,
          p = await w.store.project(id);
        await w.projects.manager.apply(id, p.source + "\n![Missing](assets/missing.png)\n");
        await w.switchTo(p.nodes.at(-1).boardId);
        let message;
        try {
          await w.projects.export(id, "pdf");
        } catch (e) {
          message = e.message;
        }
        const before = (await w.store.projectHistory(id)).length;
        w.active.ctrl.api.scrollToContent([], { animate: false });
        w.active.ctrl.api.updateScene({ appState: { zoom: { value: 1.23 } } });
        await new Promise(requestAnimationFrame);
        await w.flush();
        return { message, before, after: (await w.store.projectHistory(id)).length };
      }, projectId);
      expect(
        result.message?.includes("missing image") && result.before === result.after,
        JSON.stringify(result),
      );
    },
  );
  await check("drawing saves write one canvas and keep project history bounded", async () => {
    const result = await page.evaluate(async (id) => {
      const w = window.scratchy.workspace,
        p = await w.store.project(id);
      const revisions = async () =>
        Object.fromEntries(
          await Promise.all(
            p.nodes.map(async (n) => [n.boardId, (await w.store.board(n.boardId)).board.revision]),
          ),
        );
      const target = p.nodes[0].boardId;
      await w.switchTo(target);
      const before = await revisions(),
        versions = (await w.store.projectHistory(id)).length;
      for (let i = 0; i < 4; i++) {
        await w.active.ctrl.add({
          elements: [
            { id: `sketch-${i}`, type: "ellipse", x: 900, y: 100 + i * 60, width: 40, height: 40 },
          ],
        });
        await new Promise(requestAnimationFrame);
        await w.flush();
      }
      const after = await revisions(),
        latest = await w.store.project(id);
      return {
        nodes: p.nodes.length,
        targetAdvanced: after[target] > before[target],
        othersUnchanged: p.nodes.every(
          (n) => n.boardId === target || after[n.boardId] === before[n.boardId],
        ),
        projectRevision: [p.revision, latest.revision],
        newVersions: (await w.store.projectHistory(id)).length - versions,
        kept: (await w.store.board(target)).scene.elements.filter((e) => e.id.startsWith("sketch-"))
          .length,
      };
    }, projectId);
    expect(
      result.nodes > 1 &&
        result.targetAdvanced &&
        result.othersUnchanged &&
        result.projectRevision[0] === result.projectRevision[1] &&
        result.newVersions <= 1 &&
        result.kept === 4,
      JSON.stringify(result),
    );
  });
  await check(
    "full recovery ZIP restores projects, drafts, history and Markdown tabs in a fresh browser",
    async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.evaluate(() => window.scratchy.workspace.backup()),
      ]);
      const bytes = await readFile(await download.path());
      const c = await browser.newContext(),
        fresh = await c.newPage();
      await fresh.goto(url);
      await ready(fresh);
      const result = await fresh.evaluate(
        async (bytes) => {
          const w = window.scratchy.workspace,
            r = await w.restoreBackup(new Blob([new Uint8Array(bytes)])),
            dump = await w.store.dump();
          const repeat = await w.restoreBackup(new Blob([new Uint8Array(bytes)]));
          return {
            fresh: r.fresh,
            projects: dump.projects.filter((p) => p.managed).length,
            versions: dump.projectVersions.length,
            repeat: repeat.added,
          };
        },
        [...bytes],
      );
      expect(
        result.fresh && result.projects >= 3 && result.versions > 0 && result.repeat === 0,
        JSON.stringify(result),
      );
      await c.close();
    },
  );
  await check(
    "left-sidebar slide filmstrip, split Markdown preview, rich Markdown blocks and Quarto export work",
    async () => {
      await page.locator("#sidebar-mode-slides").click();
      await page.locator("#project-filmstrip:not([hidden]) .filmstrip-item").first().waitFor();
      const slidesCount = await page.locator("#project-filmstrip .filmstrip-item").count();
      expect(slidesCount >= 2, `expected filmstrip cards, got ${slidesCount}`);
      await page.locator("#sidebar-mode-outline").click();

      const rich = await page.evaluate(async () => {
        const w = window.scratchy.workspace;
        const md = [
          "---",
          "title: Quarto Rich Deck",
          "---",
          "# Intro",
          "",
          "> Hand-drawn callout",
          "",
          "| A | B |",
          "| --- | --- |",
          "| 1 | 2 |",
          "",
          "```mermaid",
          "flowchart LR",
          "  Start --> Done",
          "```",
        ].join("\n");
        const r = await w.projects.manager.create("Quarto Rich Deck", md);
        await w.projects.showMaster(r.project.id);
        return { id: r.project.id, boardId: r.project.nodes[0].boardId };
      });
      await page.locator("#master-clean").click();
      const cleanText = await page.locator("#master-text").inputValue();
      expect(!cleanText.includes("<!-- scratchy:"), "Clean view did not hide markers");
      await page.locator("#master-clean").click();
      await page.locator("#master-split").click();
      await page.locator("#master-slide-preview:not([hidden]) img").waitFor({ timeout: 15000 });
      await page.locator("#master-split").click();

      const [qDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.evaluate((id) => window.scratchy.workspace.projects.export(id, "quarto"), rich.id),
      ]);
      const qFiles = unzipSync(new Uint8Array(await readFile(await qDownload.path())));
      expect(Boolean(qFiles["slides.qmd"]), "missing slides.qmd");
      expect(strFromU8(qFiles["slides.qmd"]).includes("excalidraw-revealjs"), "missing format");
      await page.evaluate((id) => window.scratchy.workspace.switchTo(id), rich.boardId);
    },
  );
  await check("equations typeset on slides, re-typeset on edit and export to PowerPoint", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        { project } = await w.projects.manager.create(
          "Maths",
          "---\ntitle: Maths\n---\n# Equations\n\n$$\n\\hat\\beta = (X^\\top X)^{-1} X^\\top y\n$$\n\nThe area is $\\pi r^2$ here.\n\nIt costs $5 and $10.\n",
        );
      await w.switchTo(project.nodes[0].boardId);
      const math = () =>
        w.active.ctrl.api
          .getSceneElements()
          .filter((e) => !e.isDeleted && e.customData?.scratchy?.markdown?.kind === "math");
      const before = math();
      await w.flush();
      const saved = (await w.store.project(project.id)).source;
      await w.projects.manager.apply(project.id, saved.replace("\\hat\\beta", "\\tilde\\beta"));
      await new Promise((r) => setTimeout(r, 300));
      const after = math();
      const files = w.active.ctrl.api.getFiles();
      return {
        id: project.id,
        before: before.map((e) => [e.type, e.fileId]),
        after: after.map((e) => [e.id, e.fileId, e.customData.scratchy.math?.tex]),
        svg: after.every((e) => files[e.fileId]?.mimeType === "image/svg+xml"),
        kept: saved.includes("\\hat\\beta") && saved.includes("It costs $5 and $10."),
        text: w.active.ctrl.api.getSceneElements().some((e) => e.originalText === "It costs $5 and $10."),
      };
    });
    expect(r.before.length === 2 && r.before.every(([t]) => t === "image"), JSON.stringify(r.before));
    expect(r.kept, "saving the canvas changed or dropped equation source");
    expect(r.text, "prices were taken for math");
    expect(r.svg, "equation files are not SVG");
    expect(r.after[0][1] !== r.before[0][1] && /tilde/.test(r.after[0][2]), JSON.stringify(r.after));
    expect(r.after[1][1] === r.before[1][1], "an unchanged equation was re-typeset");
    const wait = page.waitForEvent("download");
    await page.evaluate((id) => window.scratchy.workspace.projects.export(id, "pptx"), r.id);
    const pptx = unzipSync(await readFile(await (await wait).path()));
    expect(
      Object.keys(pptx).some((k) => k.startsWith("ppt/media/")),
      "no equation image in PowerPoint",
    );
  });
  await check("R chunks run on request, keep the source clean, go stale on edit and export live", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      // A stand-in runtime: the real ones are webR (a 30 MB download) and the user's R.
      const ran = [];
      w.runner.local = {
        label: "test R",
        started: true,
        start: async () => {},
        run: async (code) => {
          ran.push(code);
          return code.includes("stop")
            ? { text: "", error: "boom", images: [] }
            : { text: "[1] 5.5", error: null, images: [{ dataURL: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", width: 960, height: 600 }] };
        },
      };
      const { project } = await w.projects.manager.create(
        "Code",
        "---\ntitle: Code\n---\n# Analysis\n\n```{r}\nmean(1:10)\n```\n\n```{r}\nstop('x')\n```\n\nEnd.\n",
      );
      await w.switchTo(project.nodes[0].boardId);
      const before = (await w.store.project(project.id)).source;
      const output = () =>
        w.active.ctrl.api
          .getSceneElements()
          .filter((e) => !e.isDeleted && e.customData?.scratchy?.markdown?.role === "output");
      const untouched = output().length;
      const bar = [...document.querySelectorAll("button")].some((b) => b.textContent === "▶ Run R");
      await w.runner.run();
      const after = (await w.store.project(project.id)).source;
      const made = output().map((e) => [e.type, e.text ?? null, e.strokeColor]);
      await w.projects.manager.apply(project.id, after.replace("mean(1:10)", "mean(1:20)"));
      await new Promise((r) => setTimeout(r, 300));
      const stale = output().map((e) => [e.customData.scratchy.markdown.blockId, e.opacity]);
      return { id: project.id, ran, bar, untouched, same: before === after, made, stale };
    });
    expect(r.bar, "no Run R button on a canvas with chunks");
    expect(r.untouched === 0, "chunks ran before Run");
    expect(r.ran.length === 2, JSON.stringify(r.ran));
    expect(r.same, "running chunks changed the Markdown source");
    expect(
      JSON.stringify(r.made) ===
        JSON.stringify([["text", "[1] 5.5", "#495057"], ["image", null, "#1e1e1e"], ["text", "Error: boom", "#c92a2a"]]),
      JSON.stringify(r.made),
    );
    const opacities = r.stale.map(([, o]) => o);
    expect(opacities.filter((o) => o === 40).length === 2 && opacities.includes(100), JSON.stringify(r.stale));
    const wait = page.waitForEvent("download");
    await page.evaluate((id) => window.scratchy.workspace.projects.export(id, "quarto"), r.id);
    const qmd = strFromU8(unzipSync(await readFile(await (await wait).path()))["slides.qmd"]);
    expect(/## Analysis: R[\s\S]*```\{r\}\nmean\(1:20\)\n```/.test(qmd), qmd);
    await page.evaluate(() => {
      window.scratchy.workspace.runner.local = null;
    });
  });
  await check("detail boards in a project become sub-headings, linked and kept on re-layout", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        { project } = await w.projects.manager.create(
          "Linked deck",
          "---\ntitle: Linked deck\n---\n# Overview\n\nIngest, model, report.\n\n# Appendix\n",
        );
      await w.switchTo(project.nodes[0].boardId);
      const s = w.active,
        text = s.ctrl.api
          .getSceneElements()
          .find((e) => e.customData?.scratchy?.markdown?.kind === "paragraph");
      s.ctrl.api.updateScene({ appState: { selectedElementIds: { [text.id]: true } } });
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
      const detail = await w.links.createDetail(s);
      const source = (await w.store.project(project.id)).source;
      const crumbs = [...document.querySelectorAll(".project-breadcrumb li")].map((li) => li.textContent);
      await w.links.back();
      // Applying the source again keeps the canvas-made link on the generated text.
      await w.projects.manager.apply(project.id, source.replace("Ingest", "Load"));
      await new Promise((r) => setTimeout(r, 300));
      const after = w.active.ctrl.api.getSceneElements().find((e) => e.id === text.id);
      return {
        title: detail.title,
        parent: detail.parentLink,
        source,
        crumbs,
        link: after.link,
        changed: after.originalText,
        detailId: detail.id,
        textId: text.id,
        overview: project.nodes[0].boardId,
      };
    });
    expect(r.title === "Ingest, model, report.", r.title);
    expect(/# Overview[\s\S]*## Ingest, model, report\.[\s\S]*# Appendix/.test(r.source), r.source);
    expect(r.parent?.boardId === r.overview && r.parent?.elementId === r.textId, JSON.stringify(r.parent));
    expect(r.crumbs.join("|") === "Linked deck|Overview|Ingest, model, report.", r.crumbs.join("|"));
    expect(r.link === `scratchy://board/${r.detailId}`, `link after re-layout: ${r.link}`);
    expect(r.changed === "Load, model, report.", r.changed);
  });
  await check("Mermaid blocks edit both ways: canvas edits rewrite the code, code edits keep the layout", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const { project } = await w.projects.manager.create(
        "Flow deck",
        "# Process\n\n```mermaid\nflowchart LR\n  A[Collect] --> B{Clean?}\n  B -->|yes| C(Report)\n```\n",
      );
      await w.switchTo(project.nodes[0].boardId);
      const api = () => w.active.ctrl.api;
      const tag = (e) => e.customData?.scratchy?.diagram;
      const node = (k) => api().getSceneElements().find((e) => tag(e)?.key === k && tag(e)?.role === "node");
      const label = (k) => api().getSceneElements().find((e) => e.containerId === node(k)?.id);
      const keys = api().getSceneElements().filter(tag).map((e) => `${tag(e).role}:${tag(e).key}`);
      // On the canvas: move A, rename C, connect a new shape to C.
      const a = node("A"), c = node("C"), cl = label("C");
      api().updateScene({
        elements: [
          ...api().getSceneElementsIncludingDeleted().map((e) =>
            e.id === a.id ? { ...e, x: e.x - 40, y: e.y + 300, version: e.version + 1 }
            : e.id === cl.id ? { ...e, text: "Publish", originalText: "Publish", version: e.version + 1 }
            : e.id === c.id ? { ...e, boundElements: [...(e.boundElements || []), { id: "e2e-arrow", type: "arrow" }], version: e.version + 1 }
            : e),
          { ...c, id: "e2e-box", x: c.x + 300, boundElements: [{ id: "e2e-box-t", type: "text" }, { id: "e2e-arrow", type: "arrow" }], customData: undefined, groupIds: [], version: 1 },
          { ...cl, id: "e2e-box-t", containerId: "e2e-box", text: "Share", originalText: "Share", customData: undefined, groupIds: [], version: 1 },
          { ...api().getSceneElements().find((e) => e.type === "arrow" && tag(e)), id: "e2e-arrow", customData: undefined, groupIds: [], label: undefined, boundElements: [],
            startBinding: { elementId: c.id, focus: 0, gap: 4 }, endBinding: { elementId: "e2e-box", focus: 0, gap: 4 }, version: 1 },
        ],
      });
      await wait(900);
      await w.flush();
      const afterCanvas = (await w.store.project(project.id)).source;
      const movedA = { x: node("A").x, y: node("A").y };
      // In the code: rename A, add D. A stays where it was moved.
      await w.projects.manager.apply(project.id, afterCanvas.replace("A[Collect]", "A[Gather]").replace(/(```\n?)$/m, "  Share --> D[Archive]\n$1"));
      await wait(600);
      return {
        keys,
        afterCanvas,
        movedA,
        aNow: { x: node("A").x, y: node("A").y },
        aLabel: label("A")?.originalText,
        hasD: Boolean(node("D")),
        shareKept: node("Share")?.id === "e2e-box",
      };
    });
    expect(["node:A", "node:B", "node:C", "edge:A->B#1", "edge:B->C#1"].every((k) => r.keys.includes(k)), r.keys.join(" "));
    expect(/C\(Publish\)/.test(r.afterCanvas), `rename not written: ${r.afterCanvas}`);
    expect(/C --> Share\(Share\)/.test(r.afterCanvas), `new step not written: ${r.afterCanvas}`);
    expect(r.aNow.x === r.movedA.x && r.aNow.y === r.movedA.y, `A moved by a code edit: ${JSON.stringify(r)}`);
    expect(r.aLabel === "Gather", r.aLabel);
    expect(r.hasD && r.shareKept, JSON.stringify(r));
  });
  await check("the Markdown template picker inserts a cycle that lays out as a circle on the canvas", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace;
      const { project } = await w.projects.manager.create("Cycle deck", "# Loop\n\nHow we work.\n");
      await w.switchTo(project.nodes[0].boardId);
      w.projects.insertSnippet({ mermaid: "x" }); // a template object inserts its Markdown
      const typed = document.getElementById("master-text").value;
      const picker = document.getElementById("master-template");
      return { typed: typed.includes("```mermaid\nx\n```"), options: [...picker.options].map((o) => o.value), projectId: project.id };
    });
    expect(r.typed, "insertSnippet with a template object");
    expect(r.options.join(",") === ",process,cycle,swimlanes,decision,timeline,org,mindmap,class,er,state,table", r.options.join(","));
    const nodes = await page.evaluate(async (projectId) => {
      const w = window.scratchy.workspace,
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const p = await w.store.project(projectId);
      const cycle = "```mermaid\nflowchart LR\n    %% scratchy-layout: cycle\n    Plan --> Do\n    Do --> Check\n    Check --> Act\n    Act --> Plan\n```";
      await w.projects.manager.apply(projectId, p.source.replace("How we work.", `How we work.\n\n${cycle}`));
      await wait(800);
      return w.active.ctrl.api.getSceneElements()
        .filter((e) => e.customData?.scratchy?.diagram?.role === "node")
        .map((e) => [e.customData.scratchy.diagram.key, e.x + e.width / 2, e.y + e.height / 2]);
    }, r.projectId);
    const at = Object.fromEntries(nodes.map(([k, x, y]) => [k, { x, y }]));
    expect(nodes.length === 4, JSON.stringify(nodes));
    expect(Math.abs(at.Plan.x - at.Check.x) < 2 && at.Plan.y < at.Do.y && at.Check.y > at.Do.y, JSON.stringify(at));
    expect(Math.abs(at.Do.y - at.Act.y) < 2 && at.Do.x > at.Plan.x && at.Act.x < at.Plan.x, JSON.stringify(at));
  });
  await check("a step added with the + handle joins a project's Mermaid block and survives re-layout", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const { project } = await w.projects.manager.create("Steps deck", "# Flow\n\n```mermaid\nflowchart LR\n  A[Ask] --> B[Answer]\n```\n");
      await w.switchTo(project.nodes[0].boardId);
      const c = w.active.ctrl;
      const b = c.api.getSceneElements().find((e) => e.customData?.scratchy?.diagram?.key === "B" && e.type !== "text");
      const added = await c.addStep({ fromId: b.id, kind: "terminal" });
      await wait(900);
      await w.flush();
      const source = (await w.store.project(project.id)).source;
      // Re-apply the source with an unrelated edit: the added step stays, same element.
      await w.projects.manager.apply(project.id, source.replace("# Flow", "# Flow chart"));
      await wait(500);
      const still = w.active.ctrl.api.getSceneElements().find((e) => e.id === added.elementId && !e.isDeleted);
      return { source, key: added.key, still: Boolean(still), binding: still?.customData?.scratchy?.markdown?.kind };
    });
    expect(/B --> Start\(\[Start\]\)/.test(r.source), r.source);
    expect(r.still, "the added step was dropped on re-layout");
    expect(r.binding === "mermaid", `binding ${r.binding}`);
  });
  await check("a sequence diagram on a slide is native shapes; reordering a message rewrites the Markdown", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const seq = "```mermaid\nsequenceDiagram\n    Ann->>Ben: Ask\n    Ben-->>Ann: Answer\n```";
      const { project } = await w.projects.manager.create("Talk deck", `# Talk\n\n${seq}\n`);
      await w.switchTo(project.nodes[0].boardId);
      await wait(300);
      const c = w.active.ctrl;
      const els = () => c.api.getSceneElements().filter((e) => e.customData?.scratchy?.diagram);
      const at = (k) => els().find((e) => e.customData.scratchy.diagram.key === k);
      const ask = at("Ann->Ben#1"), answer = at("Ben->Ann#1");
      const frameId = at("Ann").frameId;
      // Drag "Ask" below "Answer".
      c.api.updateScene({ elements: c.api.getSceneElementsIncludingDeleted().map((e) => (e.id === ask.id ? { ...e, y: answer.y + 15, version: e.version + 1 } : e)) });
      await wait(1200);
      await w.flush();
      const source = (await w.store.project(project.id)).source;
      // Re-apply with an unrelated edit: the same elements come back, laid out in the new order.
      await w.projects.manager.apply(project.id, source.replace("# Talk", "# Small talk"));
      await wait(600);
      const after = { ask: at("Ann->Ben#1"), answer: at("Ben->Ann#1"), life: at("life:Ann") };
      return {
        source,
        images: els().filter((e) => e.type === "image").length,
        inFrame: Boolean(frameId) && els().every((e) => e.frameId === frameId),
        sameIds: after.ask?.id === ask.id && after.answer?.id === answer.id,
        order: after.answer.y < after.ask.y,
        aligned: Math.abs(after.ask.x - after.life.x) < 1,
      };
    });
    expect(/Ben-->>Ann: Answer\n\s+Ann->>Ben: Ask/.test(r.source), r.source);
    expect(r.images === 0 && r.inFrame, `drawn natively in the slide: ${JSON.stringify(r)}`);
    expect(r.sameIds && r.order && r.aligned, JSON.stringify(r));
  });
  await check("a mind map on a slide is native shapes; connecting a topic to a new parent rewrites the Markdown", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const mm = "```mermaid\nmindmap\n  root((Trip))\n    Book\n      Hotel\n    Pack\n```";
      const { project } = await w.projects.manager.create("Trip deck", `# Trip\n\n${mm}\n`);
      await w.switchTo(project.nodes[0].boardId);
      await wait(300);
      const c = w.active.ctrl;
      const els = () => c.api.getSceneElements().filter((e) => e.customData?.scratchy?.diagram);
      const at = (role, k) => els().find((e) => e.customData.scratchy.diagram.role === role && e.customData.scratchy.diagram.key === k);
      const hotel = at("node", "Hotel"), pack = at("node", "Pack");
      const frameId = at("node", "root").frameId;
      // Hotel's connector now starts at Pack.
      const edge = at("edge", "Hotel");
      c.api.updateScene({
        elements: c.api.getSceneElementsIncludingDeleted().map((e) =>
          e.id === edge.id ? { ...e, startBinding: { ...e.startBinding, elementId: pack.id }, version: e.version + 1 } : e,
        ),
      });
      await wait(1200);
      await w.flush();
      const source = (await w.store.project(project.id)).source;
      await w.projects.manager.apply(project.id, source.replace("# Trip", "# Road trip"));
      // Wait for the slide to be drawn again (a fixed pause was too short on a
      // slow runner). Hotel then sits beyond Pack, on Pack's side of the
      // central topic (the left, as Pack is the second of two branches).
      const mid = (e) => e.x + e.width / 2;
      const beyondPack = () => {
        const h = at("node", "Hotel"), p = at("node", "Pack"), r = at("node", "root");
        if (!h || !p || !r) return false;
        const side = Math.sign(mid(p) - mid(r));
        return side !== 0 && Math.sign(mid(h) - mid(r)) === side && Math.abs(mid(h) - mid(r)) > Math.abs(mid(p) - mid(r)) + p.width / 2;
      };
      const placed = () => at("edge", "Hotel")?.startBinding?.elementId === pack.id && beyondPack();
      for (const end = Date.now() + 5000; Date.now() < end && !placed(); ) await wait(100);
      const after = { hotel: at("node", "Hotel"), pack: at("node", "Pack"), edge: at("edge", "Hotel") };
      return {
        source,
        images: els().filter((e) => e.type === "image").length,
        inFrame: Boolean(frameId) && els().every((e) => e.frameId === frameId),
        sameIds: after.hotel?.id === hotel.id && after.pack?.id === pack.id,
        underPack: placed(),
        at: Object.fromEntries(["root", "Pack", "Hotel"].map((k) => [k, Math.round(mid(at("node", k)))])),
      };
    });
    expect(/Pack\n\s+Hotel\n```/.test(r.source) && /Book\n\s+Pack/.test(r.source), r.source);
    expect(r.images === 0 && r.inFrame, `drawn natively in the slide: ${JSON.stringify(r)}`);
    expect(r.sameIds && r.underPack, JSON.stringify(r));
  });
  await check("a state diagram on a slide is native shapes; renaming a state on the canvas rewrites the Markdown", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const sd = "```mermaid\nstateDiagram-v2\n  [*] --> Draft\n  Draft --> Live : publish\n  Live --> [*]\n```";
      const { project } = await w.projects.manager.create("Flow deck", `# Flow\n\n${sd}\n`);
      await w.switchTo(project.nodes[0].boardId);
      await wait(300);
      const c = w.active.ctrl;
      const els = () => c.api.getSceneElements().filter((e) => e.customData?.scratchy?.diagram);
      const at = (role, k) => els().find((e) => e.customData.scratchy.diagram.role === role && e.customData.scratchy.diagram.key === k);
      const live = at("node", "Live");
      const text = els().find((e) => e.containerId === live.id);
      c.api.updateScene({
        elements: c.api.getSceneElementsIncludingDeleted().map((e) =>
          e.id === text.id ? { ...e, text: "Published", originalText: "Published", version: e.version + 1 } : e,
        ),
      });
      await wait(1200);
      await w.flush();
      const source = (await w.store.project(project.id)).source;
      await w.projects.manager.apply(project.id, source.replace("# Flow", "# Release flow"));
      await wait(600);
      return {
        source,
        images: els().filter((e) => e.type === "image").length,
        start: at("node", "[*]")?.type,
        sameId: at("node", "Live")?.id === live.id,
      };
    });
    expect(/Live --> \[\*\]\n\s+Live : Published\n```/.test(r.source), r.source);
    expect(r.images === 0 && r.start === "ellipse" && r.sameId, JSON.stringify(r));
  });
  await check("a slide opens fitted to its frame the first time, and its thumbnail follows edits", async () => {
    const r = await page.evaluate(async () => {
      const w = window.scratchy.workspace,
        res = await w.projects.manager.create("Fit Check", "# One\n\nFirst.\n\n# Two\n\nSecond.");
      const node = res.project.nodes[1];
      await w.switchTo(node.boardId);
      return { boardId: node.boardId, nodeId: node.id };
    });
    // A new slide used to open at 100% zoom with its frame cut off.
    await page.waitForFunction(
      () => {
        const api = window.scratchy.ctrl.api,
          a = api.getAppState(),
          f = api.getSceneElements().find((e) => e.type === "frame" && !e.isDeleted);
        if (!f) return false;
        const z = a.zoom.value,
          left = (f.x + a.scrollX) * z,
          top = (f.y + a.scrollY) * z;
        return left >= 0 && top >= 0 && left + f.width * z <= a.width && top + f.height * z <= a.height;
      },
      null,
      { timeout: 10000 },
    );
    // Playwright's WebKit is like a private Safari window: IndexedDB can't
    // store Blobs there, so no thumbnail is ever saved.
    if (engine === "webkit") return "fitted; thumbnails not checked in WebKit";
    await page.locator("#sidebar-mode-slides").click();
    const img = page.locator(`#project-filmstrip .filmstrip-item[data-node-id="${r.nodeId}"] img`);
    await page.waitForFunction(
      (id) => window.scratchy.workspace.boards.get(id)?.thumbnail,
      r.boardId,
      { timeout: 15000 },
    );
    await img.waitFor();
    const before = await page.evaluate((id) => window.scratchy.workspace.boards.get(id).thumbnailAt ?? 0, r.boardId);
    const src = await img.getAttribute("src");
    // A thumbnail made after an edit used to stay in the database until a reload.
    await add("thumbnail-shape");
    await page.waitForFunction(
      ([id, before]) => (window.scratchy.workspace.boards.get(id)?.thumbnailAt ?? 0) > before,
      [r.boardId, before],
      { timeout: 15000 },
    );
    await page.waitForFunction(
      ([selector, src]) => document.querySelector(selector)?.getAttribute("src") !== src,
      [`#project-filmstrip .filmstrip-item[data-node-id="${r.nodeId}"] img`, src],
      { timeout: 5000 },
    );
    await page.locator("#sidebar-mode-outline").click();
  });
  await check("no browser page errors", () => expect(!errors.length, errors.join("\n")));
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} project checks failed` : "all project checks passed");
process.exitCode = failed ? 1 : 0;
