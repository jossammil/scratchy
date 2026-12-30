// Where the website gets R from when it runs chunks in the browser.
import assert from "node:assert/strict";
import test from "node:test";
import { WebRRuntime, webrSources } from "../src/workspace/runtime/webr.js";

const page = "https://example.test/scratchy/?x=1#board=abc";
const denr = "https://example.test/denr/webr-0.6.1/";
const cdn = "https://webr.r-wasm.org/v0.6.1/";

/** A webR that starts at once; `has` lists the sources that exist. */
function fake(has) {
  const asked = [];
  const started = [];
  class WebR {
    constructor(options) {
      started.push(options.baseUrl);
    }
    async init() {}
    close() {}
  }
  const load = async (url) => {
    asked.push(url);
    if (!has.some((source) => url === `${source}webr.mjs`)) throw new TypeError(`Failed to fetch ${url}`);
    return { WebR, ChannelType: { PostMessage: 3 } };
  };
  return { asked, started, runtime: new WebRRuntime({ sources: webrSources(page), load }) };
}

test("R comes from denr beside the website when it has the same version", async () => {
  assert.deepEqual(webrSources(page), [denr, cdn]);
  const { asked, started, runtime } = fake([denr, cdn]);
  await runtime.start();
  assert.deepEqual(asked, [`${denr}webr.mjs`]);
  assert.deepEqual(started, [denr]);
});

test("without denr, R comes from webR's CDN", async () => {
  const { started, runtime } = fake([cdn]);
  await runtime.start();
  assert.deepEqual(started, [cdn]);
});

test("when neither can be reached the error is reported, and Run can try again", async () => {
  const { asked, runtime } = fake([]);
  await assert.rejects(runtime.start(), /Failed to fetch .*webr\.r-wasm\.org/);
  await assert.rejects(runtime.start());
  assert.equal(asked.length, 4);
});
