// Removes everything the website keeps in this browser, so the next visit
// starts as a first one.
//
// The site shares its origin (jossammil.github.io) with other apps, denr
// among them, so nothing is cleared wholesale: only scratchy's own database,
// caches, service worker and session keys. Files on the computer (saved
// drawings, ZIP backups, a mirrored folder) are never touched.

// Excalidraw's own drafts in localStorage: the Mermaid dialog's text, a
// library being published, and the AI key of its text-to-diagram dialog.
const EDITOR_KEYS = ["mermaid-to-excalidraw", "publish-library-data", "excalidraw-oai-api-key"];

/** What a reset removes, for the confirmation dialog. */
export const RESET_SUMMARY =
  "This deletes every board, project, folder, image, version and trashed item kept in this browser, " +
  "along with the sticker library, settings, the link to a mirrored folder and the offline copy of the site. " +
  "Files on your computer (saved drawings, ZIP backups and the mirrored folder itself) are not touched. " +
  "It can't be undone.";

const settle = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    // Other windows close their connection when asked; until they do, the
    // deletion waits rather than fails.
    request.onblocked = () => {};
  });

/**
 * Deletes scratchy's data from this browser. Close the workspace's own
 * database connection first. Other scratchy windows are told to stop.
 */
export async function resetBrowser({ database = "scratchy" } = {}) {
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(`${database}:workspace`);
    channel.postMessage("reset");
    channel.close();
  }
  await settle(indexedDB.deleteDatabase(database));
  if (typeof caches !== "undefined")
    for (const key of await caches.keys()) if (key.startsWith("scratchy-")) await caches.delete(key);
  if (navigator.serviceWorker) {
    const scope = new URL("./", location.href).href;
    for (const registration of await navigator.serviceWorker.getRegistrations())
      if (registration.scope === scope) await registration.unregister();
  }
  for (const storage of [sessionStorage, localStorage])
    for (const key of Object.keys(storage))
      if (key.startsWith("scratchy") || (storage === localStorage && EDITOR_KEYS.includes(key)))
        storage.removeItem(key);
}
