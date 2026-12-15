import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ARTICLE_BATCH,
  TOC_PAGE,
  extendForward,
  fillEarlierGaps,
  neighborWindow,
  pageSlice,
} from "../js/progressive.js";
import { REST_SHIFT, dragToShift } from "../js/elastic-pan.js";
import { panTransform } from "../js/rail.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dev/output");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const fails = [];

function assert(ok, message) {
  if (!ok) fails.push(message);
}

function unit() {
  const items = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id }));
  const first = pageSlice(items, 0, TOC_PAGE);
  assert(first.slice.length === 5 && first.nextPage === 1, "TOC first page is five titles");
  assert(pageSlice(items, 1, TOC_PAGE).slice.map((item) => item.id).join() === "f,g", "TOC second page is the remainder");
  assert(pageSlice(items, 2, TOC_PAGE).slice.length === 0, "TOC stops after the last page");

  const loaded = new Set(["a", "b"]);
  assert(extendForward(items, loaded, ARTICLE_BATCH).map((item) => item.id).join() === "c,d", "scroll appends the next batch");
  assert(neighborWindow(items, "f").map((item) => item.id).join() === "e,f,g", "a contents click loads neighbors");
  const jumped = new Set(["a", "b", "e", "f", "g"]);
  assert(fillEarlierGaps(items, jumped, ARTICLE_BATCH).map((item) => item.id).join() === "c,d", "scrolling up fills the hole");

  assert(dragToShift(80, 200, 200) < REST_SHIFT, "dragging left moves the photo left, revealing its right side");
  assert(dragToShift(320, 200, 200) > REST_SHIFT, "dragging right moves the photo right, revealing its left side");
  assert(dragToShift(200, 200, 200) === REST_SHIFT, "no drag stays centered, with both edges cropped");
  assert(panTransform(0).includes("-28.571"), `rail rest shows the right side, got ${panTransform(0)}`);
  assert(panTransform(-100) === "translateX(0.000%)", `rail end shows the left side, got ${panTransform(-100)}`);
}

function files() {
  const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  const upper = tracked.filter((file) => !["LICENSE", "README.md"].includes(file) && /[A-Z]/.test(file));
  assert(upper.length === 0, `file names must be lowercase (deploys are case-sensitive): ${upper.join(", ")}`);
  const posts = JSON.parse(fs.readFileSync(path.join(ROOT, "data/posts.json"), "utf8"));
  const site = JSON.parse(fs.readFileSync(path.join(ROOT, "data/site.json"), "utf8"));
  for (const post of posts.posts) {
    const file = path.join(ROOT, "data/posts", `${post.file || post.id}.html`);
    assert(fs.existsSync(file), `missing essay body ${post.id}`);
    const text = fs.readFileSync(file, "utf8");
    assert(!/recrods|Dybnamo|hapened|farmework|sofware/.test(text), `typos left in ${post.id}`);
  }
  for (const item of site.nav) {
    assert(fs.existsSync(path.join(ROOT, item.href)), `nav target missing: ${item.href}`);
  }
    assert(site.nav.at(-1).id === "contact", "contact is the last nav item");
    const projectEssays = {
      "radix-dex": 2,
      "m2mp": 2,
    };
    for (const [file, paragraphs] of Object.entries(projectEssays)) {
      const body = fs.readFileSync(path.join(ROOT, "data/posts", `${file}.html`), "utf8");
      assert((body.match(/<p\b/g) || []).length === paragraphs, `${file} stays at ${paragraphs} paragraph(s)`);
    }
    const experience = JSON.parse(fs.readFileSync(path.join(ROOT, "data/posts.json"), "utf8"))
      .posts.find((post) => post.id === "experience");
    const employers = JSON.parse(fs.readFileSync(path.join(ROOT, "data/employers.json"), "utf8"));
    assert(experience?.employers?.join("|") === "northern-labs|loyaltyone|ericsson", "experience lists prior employers");
    assert(employers["northern-labs"]?.highlights?.length >= 5, "Northern Labs drawer carries the engagement highlights");
    assert(employers["loyaltyone"]?.highlights?.length >= 2, "LoyaltyOne drawer carries the engagement highlights");
    assert(employers["ericsson"]?.highlights?.length >= 2, "Ericsson drawer carries the engagement highlights");
    assert(!/Coinbase Commerce and Checkout\.com\. The same stretch/.test(fs.readFileSync(path.join(ROOT, "data/posts/northern-labs-payments.html"), "utf8")), "old Northern Labs payment blurb is gone");
    assert(!/ChainTribe/.test(JSON.stringify(employers)), "employer drawers do not mention ChainTribe");
    for (const id of experience.employers) {
      assert(employers[id]?.logo && fs.existsSync(path.join(ROOT, employers[id].logo)), `employer logo missing for ${id}`);
      assert((employers[id]?.highlights || []).every((item) => item.split(/\s+/).length <= 8), `${id} highlights stay short`);
    }
  assert(!fs.existsSync(path.join(ROOT, "about.html")), "about.html should not remain; profile is the landing page");
  const css = fs.readFileSync(path.join(ROOT, "css/tokens.css"), "utf8");
  assert(!/overflow:\s*hidden/.test(css), "body scroll must not be trapped");
}

function mime(file) {
  const ext = path.extname(file);
  return {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".json": "application/json",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
  }[ext] || "application/octet-stream";
}

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
      const file = path.join(ROOT, path.normalize(rel));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404);
        res.end("missing");
        return;
      }
      res.writeHead(200, { "content-type": mime(file) });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function startChrome() {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(OUT, { recursive: true });
    const profile = path.join(OUT, "chrome-profile");
    const chrome = spawn(CHROME, [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    const timer = setTimeout(() => reject(new Error("Chrome did not open a debugging port")), 15000);
    const onData = (chunk) => {
      buf += chunk.toString();
      const match = buf.match(/127\.0\.0\.1:(\d+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve({ chrome, port: Number(match[1]) });
    };
    chrome.stderr.on("data", onData);
    chrome.stdout.on("data", onData);
    chrome.on("error", reject);
  });
}

async function openPage(debugPort, url) {
  const created = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  const page = await created.json();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", () => reject(new Error("devtools socket failed")));
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id;
    pending.set(next, { resolve, reject });
    ws.send(JSON.stringify({ id: next, method, params }));
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.reload", { ignoreCache: true });
  return {
    ws,
    send,
    close: () => ws.close(),
  };
}

async function evalValue(page, expression) {
  const result = await page.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || "page exception");
  }
  return result.result.value;
}

async function waitFor(page, expression, label) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < 8000) {
    last = await evalValue(page, `JSON.stringify((() => { try { return { ok: !!(${expression}), href: location.href, hash: location.hash }; } catch (e) { return { error: String(e) }; } })())`);
    const parsed = JSON.parse(last);
    if (parsed.ok) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`timed out waiting for ${label}: ${last}`);
}

async function shot(page, name) {
  const { data } = await page.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
}

async function browser(origin, debugPort) {
  const profile = await openPage(debugPort, `${origin}/index.html?check=1`);
  try {
    await waitFor(profile, "document.body.classList.contains('is-ready') && document.querySelectorAll('.rail-card').length === 4", "profile rail");
    assert(await evalValue(profile, "!!document.querySelector('.rail-drawer .rail-handle')") === true, "rail drawer has a left handle");
    assert(fs.existsSync(path.join(ROOT, "images/ornament/medallion.svg")), "drawer medallion ornament svg exists");
    assert(fs.existsSync(path.join(ROOT, "images/ornament/drawer-pull.svg")), "golden drawer pull svg exists");
    assert(await evalValue(profile, "!!document.querySelector('.rail-handle-pull')") === true, "drawer uses a pull handle instead of bars");
    await shot(profile, "profile-before-drag.png");
    assert(await evalValue(profile, "!document.body.innerText.includes('I design systems') && !document.getElementById('writing')") === true, "profile intro and writing are gone");
    assert(await evalValue(profile, "getComputedStyle(document.body).overflow === 'hidden'") === true, "profile does not scroll vertically");
    await evalValue(profile, `(() => {
      const stage = document.getElementById('rail-stage');
      stage?.classList.remove('is-idle-hint');
      stage?.getAnimations?.().forEach((a) => a.cancel());
      if (stage) stage.style.transform = 'translateY(-50%)';
    })()`);
    const box = JSON.parse(await evalValue(profile, `(() => {
      const handle = document.querySelector('.rail-handle').getBoundingClientRect();
      const pad = document.getElementById('image-track').getBoundingClientRect();
      return JSON.stringify({
        handle: { x: handle.left + handle.width / 2, y: handle.top + handle.height / 2 },
        pad: { x: pad.left + 24, y: pad.top + 20 }
      });
    })()`));
    const restTx = Number(await evalValue(profile, `(() => {
      const m = getComputedStyle(document.querySelector('.rail-image')).transform.match(/matrix\\([^,]+,[^,]+,[^,]+,[^,]+,\\s*([^,]+)/);
      return m ? Number(m[1]) : NaN;
    })()`));
    await profile.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.handle.x, y: box.handle.y, button: "left", clickCount: 1 });
    await profile.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.handle.x - 360, y: box.handle.y, button: "left", buttons: 1 });
    await profile.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.handle.x - 520, y: box.handle.y, button: "left", buttons: 1 });
    await new Promise((r) => setTimeout(r, 1300));
    const during = JSON.parse(await evalValue(profile, `(() => {
      const track = document.getElementById('image-track');
      const img = document.querySelector('.rail-image');
      const m = getComputedStyle(img).transform.match(/matrix\\([^,]+,[^,]+,[^,]+,[^,]+,\\s*([^,]+)/);
      return JSON.stringify({
        dragged: track.dataset.percentage,
        tx: m ? Number(m[1]) : null,
        transform: getComputedStyle(img).transform
      });
    })()`));
    assert(Number.parseFloat(during.dragged) < 0, `dragging the drawer handle should pan the rail, got ${during.dragged}`);
    assert(during.tx != null && during.tx > restTx + 4, `inner photo should slide inside the frame, rest=${restTx} now=${during.tx}`);
    assert(await evalValue(profile, "document.querySelector('[data-href=\"blog.html#heavy-processing-api-gw-ddb-part1\"] .rail-image').getAttribute('src') === 'images/rapids.png'") === true, "rapids card uses the png");
    await profile.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.handle.x - 520, y: box.handle.y, button: "left", clickCount: 1 });
    await new Promise((r) => setTimeout(r, 1300));
    assert(await evalValue(profile, "!document.querySelector('.rail-card .pan-window, .rail-handle .pan-window')") === true, "rail photos are not wrapped in elastic pan windows");
    const cardRail = JSON.parse(await evalValue(profile, `(() => {
      const cards = [...document.querySelectorAll('.rail-card')];
      const index = cards.findIndex((el) => { const r = el.getBoundingClientRect(); return r.left > 0 && r.right < innerWidth; });
      const card = cards[index].getBoundingClientRect();
      const img = cards[index].querySelector('.rail-image');
      const m = getComputedStyle(img).transform.match(/matrix\\([^,]+,[^,]+,[^,]+,[^,]+,\\s*([^,]+)/);
      return JSON.stringify({ x: card.left + card.width / 2, y: card.top + card.height / 2, tx: m ? Number(m[1]) : NaN, ratio: img.offsetWidth / img.parentElement.offsetWidth, index });
    })()`));
    assert(Math.abs(cardRail.ratio - 1.4) < 0.01, `rail photo is 140% of its card, got ${cardRail.ratio}`);
    const railAt = async (index) => JSON.parse(await evalValue(profile, `(() => {
      const m = getComputedStyle(document.querySelectorAll('.rail-image')[${index}]).transform.match(/matrix\\([^,]+,[^,]+,[^,]+,[^,]+,\\s*([^,]+)/);
      return JSON.stringify({ pct: document.getElementById('image-track').dataset.percentage, tx: m ? Number(m[1]) : NaN });
    })()`));
    assert(await evalValue(profile, "getComputedStyle(document.querySelector('.rail-card')).cursor") === "pointer", "hovering a rail photo shows the link hand");
    const beforeCard = await railAt(cardRail.index);
    await profile.send("Input.dispatchMouseEvent", { type: "mousePressed", x: cardRail.x, y: cardRail.y, button: "left", clickCount: 1 });
    await profile.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cardRail.x - 120, y: cardRail.y, button: "left", buttons: 1 });
    await new Promise((r) => setTimeout(r, 400));
    await profile.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cardRail.x, y: cardRail.y, button: "left", buttons: 1 });
    const afterCard = await railAt(cardRail.index);
    assert(afterCard.pct === beforeCard.pct, `pressing a photo should not drag the rail, before=${beforeCard.pct} now=${afterCard.pct}`);
    await profile.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: cardRail.x, y: cardRail.y, button: "left", clickCount: 1 });
    await waitFor(profile, "location.pathname.endsWith('blog.html')", "clicking a rail photo opens its blog essay");
    assert(await evalValue(profile, "location.hash") === `#${["m2mp", "dex", "heavy-processing-api-gw-ddb-part1", "experience"][cardRail.index]}`, "rail photo click opens the matching essay");
    await profile.send("Page.navigate", { url: `${origin}/index.html?check=1` });
    await waitFor(profile, "!!document.querySelector('.rail-image')", "profile reloaded after card click");
    await new Promise((r) => setTimeout(r, 500));
    const surface = JSON.parse(await evalValue(profile, `(() => {
      const pad = document.getElementById('image-track').getBoundingClientRect();
      return JSON.stringify({ x: pad.left + 24, y: pad.top + 20 });
    })()`));
    const beforePad = await railAt(0);
    await profile.send("Input.dispatchMouseEvent", { type: "mousePressed", x: surface.x + 200, y: surface.y, button: "left", clickCount: 1 });
    await profile.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: surface.x + 100, y: surface.y, button: "left", buttons: 1 });
    await profile.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: surface.x, y: surface.y, button: "left", buttons: 1 });
    await new Promise((r) => setTimeout(r, 1300));
    const afterPad = await railAt(0);
    assert(afterPad.tx > beforePad.tx + 4, `dragging the drawer surface slides the photos, before=${beforePad.tx} now=${afterPad.tx}`);
    await profile.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: surface.x, y: surface.y, button: "left", clickCount: 1 });
    await new Promise((r) => setTimeout(r, 1300));
    const pan = JSON.parse(await evalValue(profile, `(() => {
      const track = document.getElementById('image-track');
      const labels = [...document.querySelectorAll('.rail-label')].map((el) => el.textContent);
      const first = document.querySelector('.rail-card').getBoundingClientRect();
      const handle = document.querySelector('.rail-handle').getBoundingClientRect();
      return JSON.stringify({
        dragged: track.dataset.percentage,
        transform: getComputedStyle(track).transform,
        labels,
        href: document.querySelector('.rail-card').getAttribute('data-href'),
        cardLeft: first.left,
        handleLeft: handle.left
      });
    })()`));
    assert(pan.handleLeft < 200, `drawer handle should slide in from the left after drag, left=${pan.handleLeft}`);
    assert(pan.labels.join("|") === "Private Machine to Machine On-Chain Payments|Decentralized Exchange|High-Throughput, Scalable Systems|More Experience", `short card labels, got ${pan.labels.join("|")}`);
    assert(pan.href === "blog.html#m2mp", "clicking a card opens its blog essay");
    await shot(profile, "profile-after-drag.png");
    await shot(profile, "profile.png");
    await shot(profile, "work.png");
  } finally {
    profile.close();
  }

  const blog = await openPage(debugPort, `${origin}/blog.html?check=1`);
  try {
    await waitFor(blog, "window.__site && window.__site.loaded().length === 2", "first essay batch");
    assert(await evalValue(blog, "window.__site.tocCount()") === 5, "contents starts with the first five titles");
    await shot(blog, "blog.png");
    await evalValue(blog, "document.querySelector('#toc-list a[data-post=\"heavy-processing-api-gw-ddb-part2\"]').click()");
    await waitFor(blog, "window.__site.loaded().includes('m2mp')", "contents click loads neighbors");
    assert(await evalValue(blog, "document.querySelectorAll('#m2mp .post-body p').length === 2 && document.querySelector('#m2mp .post-body a[href*=\"zk-spot-shield\"]').textContent.trim() === 'read further'") === true, "m2mp essay is two paragraphs with a further link");
    await evalValue(blog, "document.querySelector('#toc-list a[data-post=\"dex\"]').click()");
    await waitFor(blog, "window.__site.loaded().includes('dex')", "dex essay loads from contents");
    assert(await evalValue(blog, "document.querySelectorAll('#dex .post-body p').length === 2 && document.querySelectorAll('#dex .videos iframe').length === 3") === true, "project essay is two paragraphs plus its videos");
    await evalValue(blog, "document.getElementById('toc-toggle').click()");
    assert(await evalValue(blog, "document.getElementById('toc-panel').hidden") === true, "contents can minimize");
  } finally {
    blog.close();
  }

  const deep = await openPage(debugPort, "about:blank");
  try {
    await deep.send("Page.navigate", { url: `${origin}/blog.html?check=1#m2mp` });
    await waitFor(deep, "location.hash === '#m2mp' && !!document.getElementById('m2mp')", "m2mp essay loaded from the profile link");
    assert(await evalValue(deep, "(() => { const L = window.__site.loaded(); return L[0] === 'm2mp' && !L.includes('heavy-processing-api-gw-ddb-part1'); })()") === true, "rail deep link loads the matched essay first without earlier notes");
    assert(await evalValue(deep, "document.getElementById('m2mp').classList.contains('is-current')") === true, "matched essay is marked current");
  } finally {
    deep.close();
  }

  const contact = await openPage(debugPort, `${origin}/contact.html?check=1`);
  try {
    await waitFor(contact, "document.body.classList.contains('is-ready') && document.getElementById('reach')", "contact");
    assert(await evalValue(contact, "document.body.innerText.includes('pprogrammingg@gmail.com')") === true, "email is on the contact page");
    assert(await evalValue(contact, "!document.body.innerText.includes('Write when the problem is real')") === true, "contact intro copy is gone");
    await evalValue(contact, "document.getElementById('cue-down').click()");
    await waitFor(contact, "!!document.getElementById('collaborate')", "contact second beat");
    await shot(contact, "contact.png");
  } finally {
    contact.close();
  }
}

unit();
files();
if (fails.length) {
  console.error(fails.join("\n"));
  process.exit(1);
}

if (!fs.existsSync(CHROME)) {
  console.log("unit and file checks passed; Chrome not available for page checks");
  process.exit(0);
}

const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}`;
let chrome;
try {
  const started = await startChrome();
  chrome = started.chrome;
  await browser(origin, started.port);
} catch (error) {
  fails.push(error.stack || error.message);
} finally {
  chrome?.kill();
  server.close();
}

if (fails.length) {
  console.error(fails.join("\n"));
  process.exit(1);
}
console.log("pages checked");
