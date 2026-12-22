// The shared editor remains independent of the standalone workspace.
import Scratchy from "./editor/excalidraw-widget.js";
import { mountWorkspace, resetBrowser } from "./workspace/index.js";

const boot = document.getElementById("boot");
try {
  const workspace = await mountWorkspace(document.getElementById("app"), { Scratchy });
  window.scratchy = {
    workspace,
    get ctrl() {
      return workspace.active?.ctrl;
    },
    get doc() {
      return workspace.active;
    },
    version: Scratchy.version,
  };
  boot.hidden = true;
} catch (error) {
  boot.textContent = `The workspace could not start: ${String(error.message).replace(/\.$/, "")}. Your existing browser data has not been deleted. `;
  boot.className = "error";
  // The way out when the stored data itself is what fails.
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "Reset scratchy in this browser…";
  reset.onclick = async () => {
    if (!confirm("Delete every drawing, project and setting scratchy keeps in this browser? Files on your computer are not touched. This can't be undone.")) return;
    reset.disabled = true;
    await resetBrowser();
    location.replace(location.pathname);
  };
  boot.append(reset);
}
if (
  "serviceWorker" in navigator &&
  (location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname))
) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
