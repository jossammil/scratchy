// Screenshots for README.md: man/figures/website.jpg and man/figures/studio.jpg.
// The other figures are drawn by data-raw/readme-figures.R.
//
// 1. Serve the website: `cd srcjs && npm run site`, then serve site-dist/
//    (for example `python3 -m http.server 8770` inside it).
// 2. Run Sketch Studio:
//    Rscript -e 'devtools::load_all(); shiny::runApp(run_sketch_studio(port = 8790, launch.browser = FALSE))'
// 3. From the package root: node data-raw/readme-screenshots.mjs
//    (SITE and STUDIO override the two addresses.)
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(new URL("../srcjs/package.json", import.meta.url));
const { chromium } = require("playwright");
const SITE = process.env.SITE || "http://127.0.0.1:8770/";
const STUDIO = process.env.STUDIO || "http://127.0.0.1:8790/";
const out = (name) => new URL(`../man/figures/${name}`, import.meta.url).pathname;
// Excalidraw's passing tips ("To move canvas, …") don't belong in a picture.
const HIDE_HINTS = ".HintViewer{display:none!important}";

const browser = await chromium.launch();
const wait = (page, ms) => page.waitForTimeout(ms);

async function shoot(page, name) {
  const png = `/tmp/${name}.png`;
  await page.addStyleTag({ content: HIDE_HINTS });
  await wait(page, 300);
  await page.screenshot({ path: png });
  // sips ships with macOS; elsewhere convert the PNG to JPEG by hand.
  // 1440 px wide keeps them sharp in the README and small in the package.
  execFileSync("sips", ["-Z", "1440", "-s", "format", "jpeg", "-s", "formatOptions", "80", png, "--out", out(name)]);
  console.log("wrote", out(name));
}

// The website: a project's slide with a two-way Mermaid flowchart, a sticky
// note and a person, beside the Slides filmstrip.
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  await page.goto(SITE);
  await page.waitForFunction(() => window.scratchy?.workspace);
  await wait(page, 1500);
  const md = [
    "---", "title: Launch plan", "---",
    "# Why now", "", "Customers asked for offline drawing.", "",
    "# How it ships", "", "```mermaid", "flowchart LR", "  Idea --> Sketch", "  Sketch --> Review",
    "  Review --> Ship", "  Review -->|changes| Sketch", "```", "",
    "## Review checklist", "", "- Works offline", "- Exports to PowerPoint", "",
    "# What we learned", "", "| Week | Boards |", "| --- | --- |", "| 1 | 12 |", "| 2 | 31 |",
  ].join("\n");
  await page.evaluate(async (md) => {
    const w = window.scratchy.workspace,
      r = await w.projects.manager.create("Launch plan", md);
    await w.switchTo(r.project.nodes[1].boardId);
  }, md);
  await wait(page, 2500);
  // Close the blank first board's tab.
  await page.getByRole("button", { name: "Close Untitled" }).click().catch(() => {});
  await wait(page, 800);
  await page.locator('.ws-editor:not([hidden]) [title^="scratchy: stickers"]').click();
  await page.locator(".exr-sidebar .sidebar-tab-trigger", { hasText: /^People/ }).click();
  await page.locator(".exr-sidebar [role=tabpanel] input").first().fill("Ada");
  await page.locator(".exr-sidebar [role=tabpanel] select").first().selectOption("smile").catch(() => {});
  await page.locator(".exr-sidebar button", { hasText: "Add person" }).click();
  await wait(page, 1500);
  await page.keyboard.press("Escape");
  await page.evaluate(async () => {
    const api = window.scratchy.ctrl.api,
      els = api.getSceneElements().filter((e) => !e.isDeleted),
      frame = els.find((e) => e.type === "frame"),
      img = els.filter((e) => e.type === "image").at(-1),
      height = (230 * img.height) / img.width;
    api.updateScene({
      elements: els.map((e) =>
        e === img
          ? { ...e, x: frame.x + frame.width - 300, y: frame.y + frame.height - height - 10, width: 230, height, frameId: frame.id }
          : e,
      ),
      captureUpdate: "IMMEDIATELY",
    });
    const x = frame.x + 620, y = frame.y + 400;
    await window.scratchy.ctrl.add({
      elements: [
        { id: "note-box", type: "rectangle", x, y, width: 300, height: 130, strokeColor: "#f08c00", backgroundColor: "#ffec99",
          fillStyle: "solid", roundness: { type: 3 }, angle: -0.04, seed: 7, version: 1, frameId: frame.id },
        { id: "note-text", type: "text", x: x + 40, y: y + 45, text: "Ship by Friday!", originalText: "Ship by Friday!",
          fontSize: 30, fontFamily: 5, strokeColor: "#e8590c", angle: -0.04, seed: 8, version: 1, frameId: frame.id, width: 220, height: 40 },
      ],
    });
    await new Promise((r) => setTimeout(r, 300));
    api.scrollToContent([frame], { fitToContent: true, viewportZoomFactor: 0.9 });
  });
  await page.locator("#sidebar-mode-slides").click();
  await wait(page, 6000); // the filmstrip's thumbnails
  await page.mouse.move(1430, 500);
  await shoot(page, "website.jpg");
  await context.close();
}

// Sketch Studio: a chalkboard scatter plot with a sticky note and a person.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  await page.goto(STUDIO);
  await page.waitForFunction(() => window.Shiny?.setInputValue && document.querySelector(".excalidraw"));
  await wait(page, 2500);
  const select = async (id, value) => {
    await page.evaluate(([id, value]) => document.getElementById(id).selectize.setValue(value), [id, value]);
    await wait(page, 1200);
  };
  const input = async (id, value, event = false) => {
    await page.evaluate(([id, value, event]) => Shiny.setInputValue(id, value, event ? { priority: "event" } : {}), [id, value, event]);
    await wait(page, 2000);
  };
  await select("type", "point");
  await select("x", "displ");
  await select("y", "hwy");
  await select("group", "drv");
  await select("preset", "chalkboard");
  await page.fill("#title", "Bigger engines, fewer miles");
  await page.press("#title", "Tab");
  await wait(page, 1500);
  await input("note_text", "Look here!");
  await input("add_note", 1, true);
  await input("peep_seed", "Ada");
  await input("add_peep", 1, true);
  // Fit everything, then make room above the zoom controls.
  await page.mouse.click(1150, 640);
  await page.keyboard.press("Shift+Digit1");
  await wait(page, 1200);
  await page.keyboard.press("Control+Minus");
  await wait(page, 600);
  await page.mouse.move(1150, 640);
  await page.mouse.wheel(0, 110);
  await wait(page, 800);
  await page.evaluate(() => {
    for (const e of document.querySelectorAll("*"))
      if (e.scrollTop > 0 && e.getBoundingClientRect().left < 400) e.scrollTop = 0;
  });
  await page.keyboard.press("Escape");
  await page.mouse.click(900, 30);
  await wait(page, 1500);
  await shoot(page, "studio.jpg");
  await context.close();
}
await browser.close();
