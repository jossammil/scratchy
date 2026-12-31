// "Send to story": adds the drawing on show to a story in RUMB or Story Studio,
// open in another tab of this browser. The picture is Excalidraw's own SVG, so
// equations, images and handwriting arrive as drawn. The protocol between the
// tabs is rumb's file, channel.js (npm run sync-bridge).
import {
  bridgeUrl,
  busyText,
  isBridgeRoom,
  openBridgeChannel,
  parseBridgeRoom,
  peerName,
  storyOptions,
  storyScenePayload,
  storyTypes,
} from "./channel.js";
import { el } from "../dom.js";

/** scratchy sends scenes and answers nothing. */
export const CAPABILITIES = Object.freeze({ app: "scratchy", actions: Object.freeze([]) });

const dataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("The drawing could not be read."));
    reader.readAsDataURL(blob);
  });

const field = (label, control) => {
  const wrap = el("label", label);
  control.setAttribute("aria-label", label);
  wrap.append(control);
  return wrap;
};
const input = (tag, id) => {
  const node = el(tag);
  node.id = id;
  if (tag === "input") node.type = "text";
  return node;
};

export class StoryBridge {
  constructor(workspace) {
    this.w = workspace;
    this.channel = null;
    this.peer = "";
    this.onChange = null;
  }
  get online() {
    return Boolean(this.channel?.connected);
  }
  /** Joins `room`, the one in this page's address, or a new one. */
  connect(room = crypto.randomUUID()) {
    if (!isBridgeRoom(room)) throw new Error("That is not a pairing link from RUMB or Story Studio.");
    if (this.channel?.room === room) return;
    this.disconnect();
    this.channel = openBridgeChannel(
      room,
      "denr",
      async () => {
        throw new Error("scratchy only sends drawings.");
      },
      (online, caps) => {
        if (online) this.peer = peerName(caps, "RUMB");
        this.w.notice = online
          ? `${this.peer} connected. Board… › Send to story adds the drawing on show.`
          : `${this.peer} disconnected.`;
        this.w.renderStatus();
        this.onChange?.();
      },
      {
        capabilities: CAPABILITIES,
        onBusy: (who) => {
          if (who) this.w.notice = busyText(who);
          this.w.renderStatus();
          this.onChange?.();
        },
      },
    );
  }
  disconnect() {
    const old = this.channel;
    this.channel = null;
    old?.close();
  }
  /** Pairs when the page was opened from a paired app's link. */
  openFromAddress(search = location.search) {
    const room = new URLSearchParams(search).get("bridge");
    if (isBridgeRoom(room)) this.connect(room);
  }

  /** The Send to story dialog, for the drawing on show. */
  open() {
    const s = this.w.active;
    if (!s) throw new Error("Open a drawing first, then send it to a story.");
    if (!s.ctrl.api.getSceneElements().some((e) => !e.isDeleted))
      throw new Error("Draw something first, then send it to a story.");
    if (!this.channel) this.connect();
    const title = this.w.boards.get(s.board.id)?.title || s.board.title;

    const dialog = el("dialog", undefined, "ws-prompt ws-story");
    const form = el("form");
    form.method = "dialog";
    const heading = el("h2", "Send to story");
    heading.id = "ws-story-heading";
    dialog.setAttribute("aria-labelledby", heading.id);
    const status = el("p");
    status.setAttribute("role", "status");

    // Before a tab is paired: ways to open or join one.
    const link = (folder, text, cls) => {
      const a = el("a", text, cls);
      a.href = bridgeUrl(folder, this.channel.room);
      a.target = "_blank";
      a.rel = "noopener";
      return a;
    };
    const links = el("div", undefined, "ws-story-links");
    const showLinks = () =>
      links.replaceChildren(
        link("story-studio", "Open Story Studio connected", "ws-primary"),
        link("rumb", "Open RUMB connected"),
      );
    showLinks();
    const paste = input("input", "ws-story-link");
    paste.placeholder = "https://…?bridge=…";
    paste.autocomplete = "off";
    paste.onchange = () => {
      const room = parseBridgeRoom(paste.value);
      if (!room) {
        status.textContent = "That is not a pairing link from RUMB or Story Studio.";
        return;
      }
      this.connect(room);
      showLinks();
      refresh();
    };
    const pairing = el("div");
    pairing.append(links, field("Or paste a pairing link from a tab that is open", paste));

    // Once paired: which story, and the scene's words.
    const story = input("select", "ws-story-pick"),
      storyTitle = input("input", "ws-story-new"),
      sceneTitle = input("input", "ws-story-title"),
      narrative = input("textarea", "ws-story-text"),
      alt = input("input", "ws-story-alt");
    narrative.rows = 3;
    sceneTitle.value = title;
    storyTitle.value = "From scratchy";
    alt.value = `Drawing: ${title}`;
    const newTitle = field("New story title", storyTitle);
    story.onchange = () => (newTitle.hidden = story.value !== "");
    const scene = el("div");
    scene.append(
      field("Story", story),
      newTitle,
      field("Scene title", sceneTitle),
      field("Text beside it (Markdown)", narrative),
      field("Description, read by screen readers", alt),
    );

    const cancel = el("button", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => dialog.close();
    const send = el("button", "Add to story", "ws-primary");
    send.type = "submit";
    const buttons = el("div", undefined, "ws-dialog-buttons");
    buttons.append(cancel, send);
    form.append(heading, status, pairing, scene, buttons);
    dialog.append(form);

    let turn = 0;
    const refresh = async () => {
      const mine = ++turn;
      pairing.hidden = this.online;
      scene.hidden = true;
      send.hidden = !this.online;
      send.disabled = true;
      if (!this.online) {
        const busy = this.channel?.busy;
        status.textContent = busy
          ? busyText(busy)
          : "Open RUMB (maps and stories) or Story Studio, then come back to this tab.";
        return;
      }
      const caps = this.channel.peerCapabilities;
      if (!storyTypes(caps).length) {
        status.textContent = `This ${this.peer} is too old to take drawings. Reload its tab.`;
        return;
      }
      status.textContent = `Reading ${this.peer}’s stories…`;
      try {
        const { list } = await this.channel.request("stories");
        if (mine !== turn) return;
        story.replaceChildren(...storyOptions(list).map(([value, text]) => new Option(text, value)));
        story.value = list.at(-1)?.id ?? "";
        story.onchange();
        scene.hidden = false;
        send.disabled = false;
        status.textContent = list.length
          ? `The drawing becomes the last scene of a story in ${this.peer}.`
          : `${this.peer} has no stories yet; this starts one.`;
      } catch (error) {
        if (mine === turn) status.textContent = error.message;
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (send.disabled || !this.online) return;
      send.disabled = true;
      status.textContent = `Sending the drawing to ${this.peer}…`;
      try {
        const caps = this.channel.peerCapabilities;
        const svg = await s.ctrl.export({ type: "svg", as: "blob" });
        const request = storyScenePayload(
          {
            // A RUMB from before sketch scenes takes the same SVG as a picture.
            type: storyTypes(caps).includes("sketch") ? "sketch" : "image",
            source: "scratchy",
            story: story.value,
            storyTitle: storyTitle.value,
            title: sceneTitle.value,
            narrative: narrative.value,
            alt: alt.value,
            src: await dataUrl(new Blob([svg], { type: "image/svg+xml" })),
          },
          caps,
        );
        const receipt = await this.channel.request("story.add", request);
        this.w.notice = `${this.peer}: ${receipt}`;
        this.w.renderStatus();
        dialog.close();
      } catch (error) {
        status.textContent = error.message;
        send.disabled = !this.online;
      }
    };
    this.onChange = refresh;
    dialog.addEventListener(
      "close",
      () => {
        turn++;
        this.onChange = null;
        dialog.remove();
      },
      { once: true },
    );
    this.w.root.append(dialog);
    dialog.showModal();
    return refresh();
  }
}
