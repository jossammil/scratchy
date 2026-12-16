// The user's own R session, served by scratchy::scratchy_connect() on
// 127.0.0.1. R prints an address with a one-time token in the URL fragment
// (never sent to a server); the workspace keeps it for this tab only.
const KEY = "scratchy:local-r";

/** Parses "http://127.0.0.1:PORT/#token=..." (or the workspace URL's "#r=...&token=..."). */
export function parseLocalAddress(text) {
  const s = String(text || "").trim();
  let url;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  if (hash.get("r")) return parseLocalAddress(`${hash.get("r")}#token=${hash.get("token") || ""}`);
  const token = hash.get("token");
  if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(url.hostname) || url.protocol !== "http:" || !token) return null;
  return { url: `${url.protocol}//${url.host}`, token };
}

export class LocalRRuntime {
  constructor({ url, token }, fetchFn = (...a) => fetch(...a)) {
    this.url = url;
    this.token = token;
    this.fetch = fetchFn;
    this.label = `your R session (${url.replace(/^http:\/\//, "")})`;
    this.started = true;
  }
  static saved() {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) || "null");
      return v?.url && v?.token ? new LocalRRuntime(v) : null;
    } catch {
      return null;
    }
  }
  save() {
    sessionStorage.setItem(KEY, JSON.stringify({ url: this.url, token: this.token }));
  }
  static forget() {
    sessionStorage.removeItem(KEY);
  }
  async call(path, body) {
    let res;
    try {
      res = await this.fetch(`${this.url}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` },
        body: JSON.stringify(body || {}),
      });
    } catch {
      throw new Error("Could not reach your R session. Is scratchy_connect() still running?");
    }
    if (res.status === 401) throw new Error("Your R session refused the token. Connect again with the new address.");
    if (!res.ok) throw new Error(`Your R session answered ${res.status}.`);
    return res.json();
  }
  async start() {
    const info = await this.call("/info");
    this.label = `R ${info.version || ""} on this computer`.replace(/\s+/g, " ");
    return this;
  }
  /** Runs R code. Returns { text, error, images: [{ dataURL, width, height }] }. */
  async run(code) {
    const r = await this.call("/eval", { code });
    return { text: r.text || "", error: r.error || null, images: r.images || [] };
  }
}
