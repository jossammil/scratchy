// R in this browser: webR, started on the first Run. Each chunk
// is evaluated in the global environment (so chunks share objects, as in
// Quarto) and its printed output, messages and plots are captured.
export const WEBR_VERSION = "0.6.1";
/**
 * Where webR can come from, best first. denr is published beside scratchy, on
 * the same origin, and keeps its copy of R for offline use; its folder name
 * carries the version, so one that exists is the right one. Elsewhere, and
 * when denr has moved to another version, webR's own CDN serves it.
 */
export const webrSources = (page = location.href) => [
  new URL(`../denr/webr-${WEBR_VERSION}/`, page).href,
  `https://webr.r-wasm.org/v${WEBR_VERSION}/`,
];
const START_TIMEOUT = 120000;

async function bitmapToPng(bitmap) {
  const canvas =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const blob = canvas.convertToBlob
    ? await canvas.convertToBlob({ type: "image/png" })
    : await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const dataURL = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { dataURL, width: canvas.width, height: canvas.height };
}

export class WebRRuntime {
  constructor({ sources = webrSources(), load = (url) => import(/* @vite-ignore */ url) } = {}) {
    this.sources = sources;
    this.load = load;
    this.webR = null;
    this.starting = null;
    this.label = "R in this browser (webR)";
  }
  get started() {
    return Boolean(this.webR);
  }
  start() {
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const { baseUrl, WebR, ChannelType } = await this.find();
      const webR = new WebR({
        baseUrl,
        // The site is not cross-origin isolated, so no SharedArrayBuffer.
        channelType: ChannelType.PostMessage,
        interactive: false,
        RArgs: ["--quiet"],
      });
      let timer;
      await Promise.race([
        webR.init(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("R is taking too long to start. Check your connection, then try again.")),
            START_TIMEOUT,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      this.webR = webR;
      return this;
    })();
    this.starting.catch(() => {
      this.starting = null;
    });
    return this.starting;
  }
  /** webR's module from the first source that has it, and that source's address. */
  async find() {
    let failure;
    for (const baseUrl of this.sources) {
      try {
        const { WebR, ChannelType } = await this.load(`${baseUrl}webr.mjs`);
        return { baseUrl, WebR, ChannelType };
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }
  /** Runs R code. Returns { text, error, images: [{ dataURL, width, height }] }. */
  async run(code) {
    await this.start();
    const shelter = await new this.webR.Shelter();
    try {
      let captured;
      try {
        captured = await shelter.captureR(code, {
          withAutoprint: true,
          captureStreams: true,
          captureConditions: false,
          captureGraphics: { width: 960, height: 600 },
        });
      } catch (e) {
        return { text: "", error: String(e?.message || e).replace(/^Error:\s*/, ""), images: [] };
      }
      const text = captured.output
        .filter((o) => o.type === "stdout" || o.type === "stderr")
        .map((o) => o.data)
        .join("\n");
      const images = [];
      for (const bitmap of captured.images || []) images.push(await bitmapToPng(bitmap));
      return { text, error: null, images };
    } finally {
      await shelter.purge();
    }
  }
  close() {
    this.webR?.close();
    this.webR = null;
    this.starting = null;
  }
}
