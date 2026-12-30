// Copies the tab-pairing protocol that rumb, denr, Story Studio and scratchy
// share from rumb, where it is edited and tested. rumb is only read.
//   npm run sync-bridge                 (rumb checked out beside scratchy)
//   RUMB_DIR=/path/to/rumb npm run sync-bridge
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const rumb = path.resolve(process.env.RUMB_DIR || path.join(here, "../../../rumb"));
const source = path.join(rumb, "src/core/bridge-channel.js");
const target = path.join(here, "../src/workspace/bridge/channel.js");
const text = await readFile(source, "utf8").catch(() => {
  console.error(`${source} not found. Set RUMB_DIR to rumb's folder.`);
  process.exit(1);
});
const same = (await readFile(target, "utf8").catch(() => "")) === text;
if (!same) await writeFile(target, text);
console.log(same ? "The bridge protocol is up to date." : "Copied rumb's src/core/bridge-channel.js. Run npm run site and the workspace checks.");
