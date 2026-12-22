// The unhappy paths: bad addresses, odd input, failed and missing requests, refresh, Back.
// Prints what each one shows, so a person (or a diff) can judge it.   node scripts/unhappy.mjs [base URL]
import puppeteer from "puppeteer-core";
const BASE = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: "new", args: ["--disable-renderer-backgrounding"] });
const click = async (p, s) => { await p.waitForSelector(s, { timeout: 4000 }); await p.$eval(s, (e) => e.click()); await wait(700); };
const type = async (p, s, t) => { await p.click(s); await p.keyboard.type(t, { delay: 15 }); await wait(900); };
const list = (p, s) => p.$eval(s, (u) => [...u.children].map((l) => l.innerText.replace(/\s+/g, " ")).join(" | "));
const block = (re) => async (p) => { await p.setRequestInterception(true); p.on("request", (r) => (re.test(r.url()) ? r.abort() : r.continue())); };
const search = (q) => [`search "${q}"`, "/", null, async (p) => { await type(p, "#from-input", q); return list(p, "#from-list"); }];
const CASES = [
  ["same start and end", "/from/bengaluru/to/bengaluru/"], ["unknown start", "/from/nowhereville/"],
  ["unknown train", "/from/bengaluru/to/hampi/99999/"], ["unknown story", "/discover/no-such-story/"], ["unknown path", "/abc/def/"], ["privacy", "/privacy/"],
  ["trip, past date", "/trip/?stops=bengaluru,mysuru&date=2020-01-01"], ["trip, impossible date", "/trip/?stops=bengaluru,mysuru&date=2026-99-99"],
  ["trip, same stop twice", "/trip/?stops=mysuru,mysuru"], ["trip, unknown stop", "/trip/?stops=bengaluru,atlantis,mysuru"], ["trip, near by road", "/trip/?stops=mysuru,madikeri"], ["trip, two hill towns", "/trip/?stops=munnar,kodaikanal"],
  ["hill town from its own station", "/from/mysuru/to/madikeri/"], ["island", "/from/chennai/to/port-blair/"], ["tiny filters", "/from/kalka/?trains=toy&within=120"], ["bad filter values", "/from/delhi/?within=abc&leave=x&trains=y&mood=z"],
  search("mysore"), search("SBC"), search("12628"), search("13051"), search("<b>x"), search("ooty"), search("taj mahal"), search("मुंबई"), search("new delhi"), search("   "), search("bangalore to goa"),
  ["trip, picks kept", "/trip/", null, async (p) => { await click(p, "[data-act=trip-ready][data-i='1']"); await click(p, ".hop summary"); const alt = ".hop .alt[aria-pressed=false]"; const name = await p.$eval(alt, (e) => e.innerText); await click(p, alt); const a = await p.evaluate(() => location.search); await p.reload(); await wait(1800); return `picked ${name} | ${a} | after refresh: ${await p.$eval(".hop-card b", (e) => e.innerText)}`; }],
  ["trip, a stop's train and Back", "/trip/?stops=bengaluru,amritsar&date=2027-01-05", null, async (p) => { const h = () => p.evaluate(() => `${document.querySelector("#panel h1").innerText} [${document.querySelector(".back")?.innerText ?? "no back"}]`); await click(p, "[data-act=trip-train]"); const a = await h(); await click(p, "[data-act=journey-train]"); const b = await h(); await click(p, ".back"); const c = await h(); await p.goBack(); await wait(700); return [a, b, c, await h()].join(" -> "); }],
  ["trip, saved and reopened", "/trip/?stops=mysuru,madikeri&date=2027-01-05", null, async (p) => { await click(p, "[data-act=trip-pick]"); await click(p, "[data-act=trip-save]"); await click(p, "#toast button"); const a = await p.evaluate(() => `${location.pathname} ${document.querySelector(".saved-route").innerText.replace(/\s+/g, " ")}`); await click(p, ".saved-route"); return `${a} -> ${await p.evaluate(() => `${location.search} ${document.querySelector(".hop-card b").innerText}`)}`; }],
  ["saved place that's gone", "/", null, async (p) => { await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/save/.test(k)) localStorage.removeItem(k); }); await p.goto(BASE + "/from/mumbai/to/goa/"); await wait(1800); await click(p, "[data-act=save-place]"); const n = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => localStorage[x].includes("place:goa")); localStorage[k] = localStorage[k].replaceAll("place:goa", "place:nowhere-x").replaceAll('"slug":"goa"', '"slug":"nowhere-x"'); return k; }); await p.goto(BASE + "/saved/"); await wait(1800); return `${n}: ${await p.$eval(".bucket", (e) => e.innerText.replace(/\s+/g, " "))}; links ${await p.$$eval(".bucket a", (a) => a.length)}`; }],
  ["search a pair, pick it", "/", null, async (p) => { await type(p, "#from-input", "pune to munnar"); await p.keyboard.press("Enter"); await wait(1200); return p.evaluate(() => `${location.pathname} ${document.querySelector("#panel h1").innerText}`); }],
  ["timetable fails", "/", block(/timetable/), async (p) => { await wait(1500); await click(p, "[data-act=from]"); await wait(1500); const a = await p.$eval("#toast", (t) => t.innerText.replace("\n", " / ")); p.removeAllListeners("request"); await p.setRequestInterception(false); await click(p, "#toast button"); await wait(3000); return `${a}  -> back online, tried again: ${await p.evaluate(() => location.pathname)}`; }],
  ["timetable fails, deep link", "/from/bengaluru/", block(/timetable/), async (p) => { await wait(2500); return p.evaluate(() => document.getElementById("loading").innerText + " / toast: " + document.getElementById("toast").innerText); }],
  ["weather fails", "/from/bengaluru/", block(/open-meteo/), async (p) => { await click(p, "#weather-btn"); await wait(1500); return p.evaluate(() => `card hidden: ${document.getElementById("wx-card").hidden}; pressed: ${document.getElementById("weather-btn").ariaPressed}; ${document.getElementById("wx-card").innerText.replace(/\s+/g, " ")}`); }],
  ["place guide fails", "/from/bengaluru/to/hampi/", block(/assets\/\d\d-/), async (p) => { await wait(1500); return p.evaluate(() => `${document.querySelector(".tab-body").innerText.slice(0, 80)} / skeletons ${document.querySelectorAll(".skeleton").length} / toast: ${document.getElementById("toast").innerText}`); }],
  ["photos fail", "/from/bengaluru/to/hampi/", block(/wikimedia/), async (p) => p.evaluate(() => `broken shown: ${[...document.querySelectorAll("#panel img.broken")].filter((i) => getComputedStyle(i).display !== "none" && getComputedStyle(i).opacity !== "0").length}`)],
  ["stories fail", "/", block(/discover-/), async (p) => { await click(p, "#discover-btn"); return p.$eval("#toast", (t) => t.innerText); }],
  ["Wikipedia fails", "/to/munnar/", block(/wikipedia/)],
  ["back and forward", "/", null, async (p) => { const u = []; const at = () => p.evaluate(() => `${location.pathname}${location.search} [${[...document.querySelectorAll("#panel h1, #ask h1")].find((h) => h.offsetParent)?.innerText}]`); await click(p, "[data-act=from]"); await click(p, "[data-act=within][data-v='240']"); await click(p, ".dest-list a"); await click(p, ".tk-train"); u.push(await at()); for (let i = 0; i < 4; i++) { await p.goBack(); await wait(700); u.push(await at()); } await p.goForward(); await wait(700); u.push("fwd " + (await at())); return u.join("  <  "); }],
  ["saved, then refresh", "/from/mumbai/to/goa/", null, async (p) => { await click(p, "[data-act=save-place]"); await click(p, "#saved-btn"); const a = await p.evaluate(() => location.pathname); await p.reload(); await wait(1500); return `${a} -> after refresh: ${await p.$eval("#panel h1", (h) => h.innerText)}`; }],
  ["tabs by arrow key", "/from/bengaluru/to/hampi/", null, async (p) => { await p.focus("[role=tab]"); const o = []; for (const k of ["ArrowRight", "ArrowRight", "End", "ArrowRight", "ArrowLeft", "Home"]) { await p.keyboard.press(k); await wait(300); o.push(await p.evaluate(() => `${document.activeElement.innerText}/${document.querySelector("[aria-selected=true]").innerText}`)); } return o.join(", "); }],
  ["About by keyboard", "/", null, async (p) => { await p.focus("#info-btn"); await p.keyboard.press("Enter"); await wait(300); const a = await p.evaluate(() => document.activeElement.innerText); await p.keyboard.press("Escape"); await wait(200); return `focus: ${a} -> ${await p.evaluate(() => document.activeElement.id)}`; }],
];
const todo = CASES.filter(([n]) => !ONLY || ONLY.test(n)), out = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (todo.length) {
    const [name, path, before, then] = todo.shift();
    const ctx = await browser.createBrowserContext(), p = await ctx.newPage(), errs = [];
    await p.setViewport({ width: 1280, height: 850 });
    await p.evaluateOnNewDocument(() => localStorage.setItem("railgaddi.hinted", "1"));
    p.on("pageerror", (e) => errs.push(e.message));
    let said;
    try {
      if (before) await before(p);
      await p.goto(BASE + path, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("loading")?.classList.contains("done") || document.querySelector("#loading button"), { timeout: 8000 }).catch(() => errs.push("still loading after 8 s"));
      await wait(1200);
      said = then ? await then(p) : await p.evaluate(() => `${location.pathname}${location.search} :: ${document.getElementById("toast").hidden ? "" : "toast: " + document.getElementById("toast").innerText + " :: "}${(document.getElementById("info").hidden ? document.getElementById("side") : document.getElementById("info")).innerText.replace(/\s+/g, " ").slice(0, 420)}`);
    } catch (e) { said = `STOPPED ${e.message}`; }
    out.push(`## ${name}\n${said}${errs.length ? `\n!! ${errs.join("; ")}` : ""}`);
    await ctx.close();
  }
}));
// Chrome sometimes never answers a polite close: give it five seconds
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
browser.process()?.kill("SIGKILL");
console.log(out.sort().join("\n"));
process.exit(0);
