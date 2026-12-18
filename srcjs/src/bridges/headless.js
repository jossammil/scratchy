// Helpers R drives through chromote (R/chrome.R): Mermaid and TeX conversion and
// exports made by Excalidraw itself.
import { parseScene } from "../core/mount.jsx";
import { exportScene } from "../core/export.js";
import { diagramFromMermaid } from "../core/diagram/mermaid.js";
import { mathToScene } from "../core/math.js";

window.scratchyHeadless = {
  // Tagged like the editor's own diagrams, so a drawing made in R can be
  // edited both ways when it is opened in scratchy.
  async mermaid(code, fontSize) {
    const s = await diagramFromMermaid(code, { fontSize });
    return JSON.stringify({ type: "excalidraw", version: 2, source: "scratchy",
                            elements: s.elements, appState: {}, files: s.files });
  },
  async math(tex, display, fontSize, color) {
    const s = await mathToScene(tex, { display, fontSize, color });
    return JSON.stringify({ type: "excalidraw", version: 2, source: "scratchy",
                            elements: s.elements, appState: {}, files: s.files });
  },
  async export(sceneJson, opts) {
    return exportScene(parseScene(sceneJson), opts);
  },
};
