// Every view and state of the site at a phone and a laptop width: a screenshot of each, what axe
// finds in it (WCAG 2.2 AA and best practice), console errors, failed requests, sideways overflow
// and tap targets under 24 px. Pages run side by side, so a whole pass takes about a minute.
//   node scripts/walk.mjs <out dir> [base URL]     ONLY=regex  WIDTHS=375,1440  THEMES=day,night
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { execSync } from "node:child_process";
import puppeteer from "puppeteer-core";

const OUT = process.argv[2] ?? "walk";
const BASE = (process.argv[3] ?? "http://localhost:4173").replace(/\/$/, "");
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const widths = (process.env.WIDTHS ?? "375,1440").split(",");
const themes = (process.env.THEMES ?? "day").split(",");
const AT_ONCE = Number(process.env.AT_ONCE ?? 5); // more than this and Chrome itself can stall or quit
mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// axe-core: Lighthouse's copy, from the npx cache (no extra dependency for the site)
const axeFile = execSync(`ls -d ${homedir()}/.npm/_npx/*/node_modules/axe-core/axe.min.js 2>/dev/null | head -1`).toString().trim();
const axe = axeFile ? readFileSync(axeFile, "utf8") : null;

const SIZES = { 320: 640, 375: 812, 768: 1024, 1440: 900 };
// a step: [click, selector] | [type, selector, text ("\n" presses Enter)] | [scroll, y] | [key, name] | [wait, ms]
const TRIP = "/trip/?stops=bengaluru,mysuru,madikeri,goa&nights=0,2,2,2";
const VIEWS = [
  ["home", "/"],
  ["home-end", "/", ["scroll", 900]],
  ["search", "/", ["type", "#from-input", "beng"]],
  ["search-none", "/", ["type", "#from-input", "zzqqx"], ["wait", 1200]],
  ["from", "/from/bengaluru/"],
  ["from-4h", "/from/bengaluru/", ["click", "[data-act=within][data-v='240']"]],
  ["from-moods", "/from/bengaluru/?mood=hills"],
  ["from-shimla", "/from/delhi/?mood=hills"],
  ["from-fine", "/from/bengaluru/", ["click", ".fine summary"], ["scroll", 900]],
  ["from-all", "/from/bengaluru/", ["wait", 900], ["click", "[data-act=list-more]"], ["scroll", 600]],
  ["from-tiny", "/from/kalka/?trains=toy"],
  ["place", "/from/bengaluru/to/hampi/"],
  ["place-end", "/from/bengaluru/to/hampi/", ["scroll", 700]],
  ["place-when", "/from/bengaluru/to/hampi/", ["click", "[data-tab=when]"], ["scroll", 500]],
  ["place-trains", "/from/bengaluru/to/hampi/", ["click", "[data-tab=trains]"], ["scroll", 500]],
  ["place-weather", "/from/bengaluru/to/hampi/", ["click", "[data-tab=weather]"], ["wait", 1500], ["scroll", 500]],
  ["place-near", "/from/bengaluru/to/mysuru/", ["click", "[data-tab=nearby]"], ["scroll", 500]],
  ["place-plain", "/from/bengaluru/to/tumakuru/"],
  ["train", "/from/bengaluru/to/hampi/", ["click", ".tk-train"]],
  ["train-end", "/from/bengaluru/to/hampi/", ["click", ".tk-train"], ["scroll", 5000]],
  ["nodirect", "/from/bengaluru/to/amritsar/"],
  ["nodirect-end", "/from/bengaluru/to/amritsar/", ["scroll", 700]],
  ["journey", "/from/bengaluru/to/amritsar/", ["click", ".conn"]],
  ["to", "/to/varanasi/"],
  ["spot", "/to/munnar/"],
  ["spot-end", "/to/munnar/", ["scroll", 700]],
  ["spot-from", "/from/bengaluru/to/kodaikanal/"],
  ["weather", "/from/bengaluru/", ["click", "#weather-btn"], ["wait", 2500]],
  ["trip-empty", "/trip/"],
  ["trip", TRIP],
  ["trip-end", TRIP, ["scroll", 5000]],
  ["discover", "/discover/"],
  ["discover-end", "/discover/", ["scroll", 5000]],
  ["story", "/discover/konkan-railway/"],
  ["story-end", "/discover/konkan-railway/", ["scroll", 5000]],
  ["saved-empty", "/", ["click", "#saved-btn"]],
  ["saved", "/from/mumbai/to/goa/", ["click", "[data-act=save-place]"], ["click", "[data-act=save-route]"], ["click", "#saved-btn"]],
  ["about", "/", ["click", "#info-btn"]],
  ["share", "/from/bengaluru/to/hampi/", ["click", "[data-act=share]"], ["wait", 2500]],
  ["missing", "/to/nowhere-at-all/"],
  ["404", "/no-such-page/"],
];

const jobs = widths.flatMap((w) => themes.flatMap((t) => VIEWS.filter(([n]) => !ONLY || ONLY.test(n)).map((v) => ({ w, t, v }))));
const report = {};
const browser = await puppeteer.launch({ protocolTimeout: 40000, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: "new", args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });

async function run({ w, t, v: [name, path, ...steps] }) {
  const key = `${name}-${w}${t === "day" ? "" : `-${t}`}`;
  const ctx = await browser.createBrowserContext(); // its own storage: nothing carries over between views
  const page = await ctx.newPage();
  const phone = Number(w) < 1000;
  await page.setViewport({ width: Number(w), height: SIZES[w] ?? 900, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
  const errors = [];
  await page.evaluateOnNewDocument((theme) => {
    if (theme === "night") localStorage.setItem("railgaddi.theme", "night");
    localStorage.setItem("railgaddi.hinted", "1");
  }, t);
  page.on("pageerror", (e) => errors.push(`page error: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  page.on("requestfailed", (r) => r.failure()?.errorText !== "net::ERR_ABORTED" && errors.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => r.status() >= 400 && !r.url().includes("/api/") && errors.push(`HTTP ${r.status()} ${r.url()}`));
  try {
    await page.goto(BASE + path, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(() => document.getElementById("loading")?.classList.contains("done"), { timeout: 30000 });
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 8000 }).catch(() => {});
    for (const [kind, a, b] of steps) {
      if (kind === "click") {
        const ok = await page.waitForSelector(a, { timeout: 4000 }).then((el) => el.evaluate((x) => x.scrollIntoView({ block: "center" })).then(() => el.click())).then(() => true, (e) => errors.push(`couldn't click ${a}: ${e.message.slice(0, 80)}`));
        await wait(ok === true ? 600 : 0);
      } else if (kind === "type") {
        await page.click(a);
        for (const part of b.split(/(\n)/)) await (part === "\n" ? page.keyboard.press("Enter") : page.keyboard.type(part, { delay: 25 }));
        await wait(600);
      } else if (kind === "scroll") await page.evaluate((y) => document.querySelector(".panel-scroll")?.scrollTo(0, y), a);
      else if (kind === "key") await page.keyboard.press(a);
      else await wait(a);
    }
    await page.waitForNetworkIdle({ idleTime: 400, timeout: 5000 }).catch(() => {});
    await wait(500);
    await page.screenshot({ path: `${OUT}/${key}.webp`, type: "webp", quality: 80 });
    const look = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll("button, a[href], input, select, summary")) {
        const b = el.getBoundingClientRect();
        if (!b.width || !b.height || el.closest("[hidden]") || (el.tagName === "A" && getComputedStyle(el).display === "inline")) continue;
        // the hit area can be larger than what's drawn (an ::after laid over it)
        const a = getComputedStyle(el, "::after");
        const grow = (edge) => (a.content !== "none" && a.position === "absolute" ? Math.max(0, -parseFloat(a[edge]) || 0) : 0);
        const W = b.width + grow("left") + grow("right"), H = b.height + grow("top") + grow("bottom");
        if (W < 24 || H < 24) small.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} ${Math.round(W)}x${Math.round(H)} "${(el.textContent || el.ariaLabel || "").trim().slice(0, 24)}"`);
      }
      return { overflow: document.documentElement.scrollWidth - innerWidth, h1: [...document.querySelectorAll("h1")].filter((h) => h.offsetParent !== null).map((h) => h.textContent.trim()), title: document.title, small: [...new Set(small)] };
    });
    let bad = [];
    if (axe) {
      await page.evaluate(axe);
      bad = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } });
        return r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, at: x.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
      });
    }
    report[key] = { ...look, axe: bad, errors: [...new Set(errors)] };
  } catch (e) {
    report[key] = { errors: [...errors, `stopped: ${e.message}`], axe: [] };
  }
  await ctx.close().catch(() => {}); // a browser that has gone says so in the next view
}

const started = Date.now();
const queue = [...jobs];
await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) await run(queue.shift()); }));
// Chrome sometimes never answers a polite close: give it five seconds
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
browser.process()?.kill("SIGKILL");
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
// each problem once, with the views it's in
let axeNodes = 0;
const seen = new Map();
const note = (what, view) => seen.set(what, [...(seen.get(what) ?? []), view]);
for (const [k, r] of Object.entries(report).sort()) {
  axeNodes += r.axe.reduce((a, x) => a + x.nodes, 0);
  for (const e of r.errors) note(e, k);
  for (const x of r.axe) note(`axe ${x.id} (${x.impact}): ${x.at[0]}`, k);
  if (r.overflow > 0) note(`sideways overflow, ${r.overflow}px`, k);
  for (const x of r.small ?? []) note(`small target: ${x}`, k);
  if (r.h1 && r.h1.length !== 1) note(`${r.h1.length} h1`, k);
}
for (const [what, views] of seen) console.log(`${what}\n    in ${views.length}: ${views.slice(0, 5).join(", ")}${views.length > 5 ? "…" : ""}`);
console.log(`${jobs.length} views in ${Math.round((Date.now() - started) / 1000)} s; axe: ${axeNodes} nodes; errors: ${Object.values(report).reduce((a, r) => a + r.errors.length, 0)}`);
process.exit(0);
