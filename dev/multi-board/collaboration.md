# Collaboration and sharing without a server: research

**Recommendation (2026-12-18).** For the next phase, build two things, in this order:

1. **Share links.** A link that holds a whole board, compressed into the URL fragment. Opening it makes a copy in the reader's workspace.
2. **A read-only HTML viewer.** A single file for a board or a slide deck.

Both work on GitHub Pages as it is, never send a drawing to anyone but the person given the link or file, and cannot conflict with anyone's work, because the reader always gets a copy. Leave **shared-folder sync** for later, as an import that reads the mirror back. Don't build **peer-to-peer** editing: it needs a server, which breaks the constraint. The **handoffs** to other apps mostly exist already; they need documenting, not building.

This was roadmap item 5. It is research only: no code was written for it.

## The constraint

scratchy's site is static files on GitHub Pages (`.github/workflows/pages.yaml`), cached by a service worker so it works offline (`srcjs/tools/build-site.mjs`). There is no backend. Everything a user makes lives in their own browser's IndexedDB, and leaves only when they export it. An option qualifies if it needs no server of ours **and** no third-party service that would see a drawing or have to stay running for scratchy to work.

## What exists today

- **No sharing code.** Excalidraw's own collaboration and share-link features aren't wired up: the editor is mounted without collaboration props (`srcjs/src/core/mount.jsx`). Nothing reads a drawing from the URL.
- **Links within one browser.** `#board=<id>&element=<id>` and `scratchy://board/<id>` open a board that is already in this browser's workspace (`workspace/links.js`, `workspace/navigator.js`). They mean nothing on another computer.
- **Revisions and conflicts.** Every board and project has a revision number. A save from a stale tab doesn't overwrite newer work:
  - a board becomes a separate "(recovered)" copy;
  - a project save is refused (`workspace/storage.js`, `save()` and `saveProject()`).

  This is fork-on-conflict, not merging, and it only sees tabs of the same browser. History keeps 50 snapshots per board, at most one every five minutes; the trash keeps items for 30 days (`workspace/model.js`).
- **Backups move whole workspaces or projects.**
  - **Workspace ZIP** (`workspace/backup.js`) and **project ZIP** (`workspace/projects/archive.js`): plain `.excalidraw` files, `project.md` and a manifest.
  - **Restoring** (`importArchive()` in `storage.js`): the archive is checked before anything is imported. Identical items are skipped. Changed items with the same ID become new items marked with `importedFromId`, and links between boards are remapped to the new IDs. This is already the safe way to bring in someone else's work.
- **The folder mirror only writes.** In Chrome and Edge, `workspace/mirror.js` writes every project and board to a folder one second after each change. It never reads the folder back and never deletes files.
- **Exports:**
  - per drawing: `.excalidraw`, SVG or PNG with the scene embedded, and Obsidian `.excalidraw.md` (already compressed with lz-string, `extras/obsidian.js`);
  - per project: PowerPoint, PDF, a Quarto ZIP, and the project ZIP.
  - **Present** is a dialog inside the app (`presentations/presenter.js`); nothing exports HTML.
- **Images.** Inside the workspace, each image is stored once, keyed by its SHA-256. Every export puts the full base64 data URL back into the file, and images are never resized.

## Options

### 1. Share links (the board in the URL fragment)

**How it works.** The board's elements, and optionally its images, are compressed with lz-string (`compressToEncodedURIComponent`, already bundled) into `https://jossammil.github.io/scratchy/#share=<data>`.
- Browsers don't send the fragment to the server, so GitHub never sees the drawing.
- Opening the link shows the board read-only, with **Keep a copy**. That button imports it the way a ZIP restore does: a new board, with `importedFromId` set when it came from this workspace.

**Sizes.** Measured with lz-string on drawings in this repository:

| Drawing | Elements | JSON | In the URL |
|---|---|---|---|
| Template (`inst/templates/kpi-card`) | 6 | 3 KB | 2 KB |
| Flowchart template, or a sequence diagram from `exc_mermaid()` | 10–11 | 7–8 KB | 5 KB |
| `dev/samples/cars` | 43 | 29 KB | 13 KB |
| Scatter plot (`dev/gallery/scatter`) | 264 | 154 KB | 42 KB |
| Faceted chart (`dev/gallery/facets`) | 409 | 243 KB | 61 KB |
| Two stickers with embedded images | 19 | 38 KB | 26 KB (8 KB without the images) |

**Limits.**
- Browsers' limits on URL length aren't well documented. Reported figures are about 2 MB for Chrome, a 1 MB standard limit in Firefox, and about 80,000 characters for Safari ([summary](https://feeds.simonwillison.net/2025/Dec/23/url-limits-investigation/)).
- Chat apps, email clients and some link previews cut or mangle long links well before those limits.
- A practical cap is about 32 KB, with a warning above that and an offer to download the file instead. That covers ordinary boards and diagrams. Large R charts and anything with photos won't fit and should go as files.
- Leaving out derivable fields (`seed`, `versionNonce`, `updated`, defaults) would shrink links further; that needs its own measurement.

**Privacy.** Anyone who has the link can read the drawing, and a link pasted into a chat app is stored by that app. Say so beside the share button.
- An optional password could encrypt the data in the fragment with Web Crypto (AES-GCM), with the password sent separately.
- Excalidraw's own share links instead upload encrypted data to its JSON server and keep the key in the fragment ([how Excalidraw does it](https://plus.excalidraw.com/blog/end-to-end-encryption)). Uploading needs a server, so that model doesn't fit here.

**Offline.** The site is cached by its service worker, so a link opens offline once scratchy has been visited before.

**Conflicts.** None: the reader always gets a copy. Sending changes back means sharing a new link; there's no merge.

**Effort.** Small to medium:
- encoding and decoding, with a version tag;
- a read-only view, which `viewModeEnabled` already covers;
- **Keep a copy** through the import path;
- a size gate.

A share link for a whole project would carry `project.md` plus its canvases, so it gets large quickly. Start with single boards.

### 2. A read-only HTML viewer

**How it works.** **Export → HTML** writes one `.html` file that shows a board, or plays a project as slides, with no network access. Two ways to build it:
- **Pre-rendered.** The file embeds each slide's SVG (already made for the Quarto export) and a few lines of script for paging. It is small, needs no Excalidraw code, and keeps working for as long as browsers display SVG. Text isn't editable, but it can be selected and searched in the SVG.
- **Live.** The file embeds the editor bundle in view mode. That's several megabytes per file, it ages with the bundle, and it adds little for readers. Not recommended.

A **Keep a copy** button could carry the scene inside the file, so a reader who has scratchy can import it.

**Privacy.** Best of all the options: the file goes only where the user sends it, and it works with the network off.

**Offline.** Fully.

**Conflicts.** None.

**Effort.** Medium: reuse the presenter's paging and keyboard handling, and the SVG export.

### 3. Shared folder sync on the mirror

**How it works.** Point the mirror at a folder that Dropbox, OneDrive, iCloud Drive or Syncthing keeps in step across people. The mirror already writes plain `.excalidraw` files and `project.md`. The missing piece is reading them back:
1. On focus, or when asked, scan the folder.
2. Compare each file's content fingerprint and revision with the workspace.
3. Import what changed elsewhere.

**Conflicts are the hard part.**
- Two people editing the same board between syncs is normal here, not rare. The sync app may also leave its own conflict copies ("board (Jo's conflicted copy).excalidraw").
- scratchy's rule, a separate copy for conflicting work, applies directly and loses nothing. With several editors, though, copies would pile up, and nobody merges them.
- Element-level merging (by element ID and `version`, as Excalidraw's own collaboration does) is possible, but it is real work, with edge cases around bound arrows, deletions and diagram tags.
- Project Markdown would need a text merge.

**Reach.** Chrome and Edge only (File System Access API), and the folder permission has to be granted again after a browser restart. Safari and Firefox users can't take part.

**Privacy.** Good: files go only to the sync service the users already chose.

**Effort.** Large for real editing together. Medium for a one-way **Import changes from folder** that makes copies on conflict.

### 4. Peer-to-peer (WebRTC)

**How it works.** Two browsers connect directly and exchange element updates.

**Why it breaks the constraint.**
- WebRTC needs signalling to exchange offers and network candidates. Without a server, people copy and paste long codes back and forth, or scan QR codes. Messaging apps can mangle those codes ([webrtcHacks](https://webrtchacks.com/the-minimum-viable-sdp/)).
- Across home and office routers it also needs STUN and often TURN servers ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity)). Those are third-party services, or ours to run.
- Both people must be online at once, and it would need the element-level merging from option 3 as well.

**Verdict.** Not with this constraint. If a backend is ever allowed, Excalidraw's own collaboration model is the one to follow, and this research should be redone.

### 5. Handoff to other apps

| Destination | Path today | Gap |
|---|---|---|
| Google Slides, Keynote, PowerPoint Online | PowerPoint export (editable text over layered drawings) | None. Google Slides and Keynote import `.pptx`; mention it in the docs. |
| Obsidian | `.excalidraw.md` export, read by the Obsidian Excalidraw plugin | None for single drawings. Projects could be exported as a vault folder (Markdown plus drawings), which the mirror's layout is close to. |
| Quarto Pub, GitHub Pages, any static host | Quarto ZIP: `slides.qmd` with SVG slides, then `quarto publish` | Document the steps. The R side could offer a helper that unpacks the ZIP and calls `quarto publish`. |
| excalidraw.com | `.excalidraw` file, opened with its Open menu | None. Diagram tags travel in `customData` but do nothing there. |

**Privacy.** As public as the destination: Quarto Pub sites are public.

**Effort.** Mostly documentation.

## Comparison

| | Privacy | Works offline | Conflicts | Browsers | Effort |
|---|---|---|---|---|---|
| Share links | Whoever has the link, plus anywhere it's pasted | After one visit | None (copies) | All | Small to medium |
| HTML viewer | Whoever has the file | Fully | None | All | Medium |
| Shared folder | The sync service | Yes | Frequent; copies, or a merge to build | Chrome, Edge | Medium (import), large (sync) |
| Peer-to-peer | Direct, but needs relay servers | No | Needs a merge | All | Large, and needs a server |
| Handoffs | The destination | Depends | None | All | Docs |

## Suggested next phase

1. **Share links for one board:**
   - read-only on open, with **Keep a copy** through the import path;
   - a 32 KB cap, offering the file instead above it;
   - images left out unless they fit, with a note when they're dropped;
   - a privacy line beside the button;
   - later, an optional password.
2. **Export → HTML** from pre-rendered SVG, for a board or a whole deck, with the scene inside for **Keep a copy**.
3. **Handoff docs:** a short page on taking scratchy decks to Google Slides, Keynote, Obsidian and Quarto Pub.
4. **Later: Import changes from folder** on the mirror, in Chrome and Edge, making copies on conflict. Element-level merging and live editing wait until a backend is on the table.
