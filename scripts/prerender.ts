// After `vite build`: write a real page for every view worth finding on its own (each origin, each
// place with a guide, and the most-travelled pairs from big cities), with its own title,
// description, preview photo and canonical address, plus a sitemap. The app boots on every page as
// usual; the head is for search engines and link previews (WhatsApp, X, iMessage don't run
// scripts), and the <noscript> article is the same information as plain, linked text.
//
//   SITE_URL   public address including any sub-path (default: the GitHub Pages address)
//   SPA_404=1  also write 404.html = the app shell, for hosts without SPA fallback (GitHub Pages)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { whenLine } from "../src/core/climate";
import { daysLabel, fmtKm, fmtMins, fmtTime, plural, shiftDays } from "../src/core/format";
import { decodeNetwork, onMainLine, type MetaFile, type Place, type TrainsFile } from "../src/core/network";
import { buildGuideIndex, worthwhile, type ArticleDetail, type GuideView, type PlacesIndex } from "../src/core/places";
import { records } from "../src/core/numbers";
import { rankPlaces, sameTown } from "../src/core/rank";
import { buildSlugs, titleOf } from "../src/core/slugs";
import { Spots, closestStation, nearestAirports, nearestStations } from "../src/core/spots";
import { arrivals, departures, newerBetween, type Leg } from "../src/core/trips";
import { homeHtml, landingView } from "../src/ui/home";
import { photoUrl } from "../src/ui/photos";
import { discoverHtml, storyHtml, type DiscoverData, type RideView } from "../src/ui/discover";
import { placeWhere, scriptLine } from "../src/ui/panel";
import { originPreview, placePreview, spotPreview } from "../src/ui/preview";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const SITE = (process.env.SITE_URL ?? "https://nimb-ou.github.io/railgaddi").replace(/\/$/, "");
const PAIRS_PER_CITY = 30;

// ---------------------------------------------------------------- the data, as the app sees it
const read = (f: string) => readFileSync(join(ROOT, "data", f));
const buf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const meta = JSON.parse(read("meta.json").toString()) as MetaFile;
const net = decodeNetwork(meta, buf(read("timetable.bin")), JSON.parse(read("trains.json").toString()) as TrainsFile);
const ix = JSON.parse(read("places/index.json").toString()) as PlacesIndex;
const guides = buildGuideIndex(ix, net);
const slugs = buildSlugs(net, guides);
const spots = new Spots(JSON.parse(read("spots.json").toString()), (slug) => !!slugs.find(slug));
spots.attachRoads(JSON.parse(read("roads.json").toString()));
const details = new Map<string, ArticleDetail>();
for (const f of readdirSync(join(ROOT, "data/places")).filter((f) => /^\d\d\.json$/.test(f))) {
  const shard = JSON.parse(read(`places/${f}`).toString()) as { articles: Record<string, ArticleDetail> };
  for (const [t, a] of Object.entries(shard.articles)) details.set(t, a);
}

// ---------------------------------------------------------------- which pages
const pref = (p: Place) => Number(p.isCity) * 1e6 + p.halts;
const guidePlace = new Map<string, Place>(); // one page per guide: the city's own station, else the busiest
for (const [p, gv] of guides) {
  const prev = guidePlace.get(gv.title);
  if (!prev || pref(p) > pref(prev)) guidePlace.set(gv.title, p);
}
const placePages = new Set(guidePlace.values());
const origins = new Set([...net.places.values()].filter((p) => p.isCity || placePages.has(p)));
const destsOf = new Map([...origins].map((o) => [o, departures(net, o)]));
for (const o of origins) if (!destsOf.get(o)!.size) origins.delete(o);

const pairs = new Map<Place, Place[]>();
for (const o of origins) {
  if (!o.isCity) continue;
  const reach = new Map([...destsOf.get(o)!].map(([p, d]) => [p, d.legs]));
  pairs.set(
    o,
    rankPlaces(guides, reach)
      .slice(0, PAIRS_PER_CITY)
      .map((c) => c.place),
  );
}
const hasPair = (o: Place, p: Place) => pairs.get(o)?.includes(p) ?? false;

// ---------------------------------------------------------------- page shell
const shell = readFileSync(join(DIST, "index.html"), "utf8");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const path = (o?: Place, p?: Place) => `${o ? `/from/${slugs.of(o)}` : ""}${p ? `/to/${slugs.of(p)}` : ""}/`;
const link = (href: string, text: string) => `<a href="${esc(SITE + href)}">${esc(text)}</a>`;
const clip = (s: string, n = 158) => (s.length <= n ? s : `${s.slice(0, s.lastIndexOf(" ", n - 1))}…`);
const firstSentence = (s: string) => s.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? s;
const cover = (gv: GuideView | null | undefined) => (gv?.icon ? photoUrl(gv.icon, 1280) : null);

// the landing panel, drawn into the page: it shows (and its links work) before the scripts have run
const BASE = (process.env.BASE_PATH ?? "/").replace(/\/$/, "");
const titlePlace = new Map<string, Place>();
for (const [p, gv] of guides) if (!titlePlace.has(gv.title) || p.isCity) titlePlace.set(gv.title, p);
const landingPanel = homeHtml(
  landingView({
    net, guides, slugOf: (p) => slugs.of(p), spots, titlePlace, last: null, fact: null,
    link: (r) => (r.discover !== undefined ? `${BASE}/discover/` : `${BASE}${r.origin ? `/from/${r.origin}` : ""}${r.place ? `/to/${r.place}` : ""}/`),
  }),
);

interface Page {
  path: string;
  title: string;
  description: string;
  image?: string | null;
  imageAlt?: string;
  body: string; // the <noscript> article
  jsonld?: object;
  noindex?: boolean;
  /** The view, drawn into the panel: it shows at once, and the app takes over in place. */
  panel?: { html: string; view: string; from?: string; to?: string };
}

function render(pg: Page) {
  const url = SITE + pg.path;
  const image = pg.image ?? `${SITE}/og.jpg`;
  const head = [
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    pg.noindex ? `<meta name="robots" content="noindex" />` : "",
    pg.jsonld ? `<script type="application/ld+json">${JSON.stringify(pg.jsonld).replace(/</g, "\\u003c")}</script>` : "",
  ].join("\n    ");
  let html = shell
    // a deep link with nothing drawn waits for the timetable behind the loading screen; a page
    // with its view drawn in (and the landing page) shows it at once
    .replace('<html lang="en" data-theme="day">', pg.path === "/" || pg.panel ? "$&" : '<html lang="en" data-theme="day" data-deep>')
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(pg.title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(pg.description)}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(pg.title.replace(/ · Railgaddi$/, ""))}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(pg.description)}`)
    .replace(/(<meta property="og:image" content=")[^"]*/, `$1${esc(image)}`)
    .replace(/(<meta property="og:image:alt" content=")[^"]*/, `$1${esc(pg.imageAlt ?? "A map of India with photos of places you can reach by train")}`)
    .replace("</head>", `    ${head}\n  </head>`)
    .replace(/<noscript>[\s\S]*?<\/noscript>/, `<noscript><article class="static">${pg.body}${FOOT}</article></noscript>`);
  if (pg.path === "/") html = html.replace('<div class="side-body" id="panel"></div>', `<div class="side-body" id="panel" data-view="home" data-drawn>${landingPanel}</div>`);
  if (pg.panel) {
    const v = esc(pg.panel.view);
    html = html
      .replace('<div class="side-body" id="panel"></div>', `<div class="side-body" id="panel" data-view="${v}" data-drawn>${pg.panel.html}</div>`)
      .replace('<body data-view="home">', `<body data-view="${v}">`);
    if (pg.panel.from) html = html.replace('<input id="from-input" type="search"', `<input id="from-input" type="search" value="${esc(pg.panel.from)}"`);
    if (pg.panel.to) html = html.replace('<input id="to-input" type="search"', `<input id="to-input" type="search" value="${esc(pg.panel.to)}"`);
  }
  if (pg.image && pg.imageAlt && !pg.panel) {
    // a link to a place loads with that place in the window: its photo, its name on a board
    const small = pg.image.replace(/\/\d+px-([^/]+)$/, "/500px-$1");
    html = html
      .replace(/<b>Railgaddi<\/b>/, `<b>${esc(pg.imageAlt)}</b>`)
      .replace('<div class="load-art"></div>', `<div class="load-art"><img src="${esc(small)}" alt="" fetchpriority="high" referrerpolicy="no-referrer" /></div>`);
  }
  if (pg.image) {
    // a place photo isn't 1200×630: let platforms read its real size
    html = html.replace(/\s*<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>/, "");
  }
  const file = join(DIST, pg.path, "index.html");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

const FOOT = `<p class="static-foot">Railgaddi shows Indian Railways' timetable (Trains at a Glance 2026, and the 2017
  timetable on data.gov.in for trains it doesn't cover), with running days and newer trains from Wikipedia, travel guides from Wikivoyage and photos from Wikimedia Commons. It needs JavaScript
  for the map; check <a href="https://enquiry.indianrail.gov.in/mntes/">NTES</a> before you travel.</p>`;

const byFastest = (a: [Place, { fastest: number }], b: [Place, { fastest: number }]) => a[1].fastest - b[1].fastest;
const trainRows = (legs: Leg[]) =>
  [...legs]
    .sort((a, b) => a.dep - b.dep)
    .map((l) => {
      const days = daysLabel(shiftDays(l.train.days, Math.floor(l.train.dep[l.from] / 1440)));
      return `<tr><td>${esc(l.train.no)}</td><td>${esc(l.train.name)}</td><td>${fmtTime(l.dep)}</td><td>${fmtMins(l.dur)}</td><td>${days || "–"}</td></tr>`;
    })
    .join("");
const newerList = (a: Place, b: Place) => {
  const list = newerBetween(net, a, b);
  return list.length
    ? `<h2>Newer trains</h2><ul>${list.map((n) => `<li>${esc(n.name)} (${esc(n.numbers)})${daysLabel(n.days) ? `: ${daysLabel(n.days)}` : ""}${n.minutes ? `, ${fmtMins(n.minutes)}` : ""}</li>`).join("")}</ul>`
    : "";
};
const whenList = (gv: GuideView) => (gv.entry.w?.length === 12 ? `<h2>When to go</h2><p>${esc(whenLine(gv.entry.w))}</p>` : "");
const sightsList = (d: ArticleDetail | undefined) =>
  d?.sights.length
    ? `<h2>Places to visit</h2><ul>${d.sights.map((s) => `<li><b>${esc(s.n)}</b>${s.d ? `: ${esc(s.d)}` : ""}</li>`).join("")}</ul>`
    : "";

// ---------------------------------------------------------------- write
let count = 0;
const urls: string[] = ["/"];

// the landing page: canonical and absolute preview image
render({
  path: "/",
  title: "Railgaddi · Every place a direct train can take you",
  description: "Pick your station and see every place in India a direct train can take you: the trains, what to see, when to go, and the hill towns without a station.",
  body: `<h1>Chalo! Where can a train take you?</h1><p>Pick your station: the map lights up every place a direct train can take you, and how long the ride is. We don't sell tickets, we just help you choose.</p>
    <h2>Start from</h2><ul>${[...origins].filter((o) => o.isCity).sort((a, b) => b.halts - a.halts).map((o) => `<li>${link(path(o), titleOf(o, null))}</li>`).join("")}</ul>`,
  jsonld: { "@context": "https://schema.org", "@type": "WebSite", name: "Railgaddi", url: `${SITE}/`, inLanguage: "en-IN" },
});

for (const o of origins) {
  const from = titleOf(o, null);
  const dests = [...destsOf.get(o)!].sort(byFastest);
  const withGuide = dests.filter(([p]) => guides.has(p) && guides.get(p)!.title !== guides.get(o)?.title);
  const famous = rankPlaces(guides, new Map(dests.map(([p, d]) => [p, d.legs])))
    .slice(0, 4)
    .map((c) => c.title);
  const items = withGuide.slice(0, 120).map(([p, d]) => {
    const name = titleOf(p, guides.get(p));
    const href = hasPair(o, p) ? path(o, p) : placePages.has(p) ? path(undefined, p) : null;
    return `<li>${href ? link(href, name) : esc(name)}: ${fmtMins(d.fastest)}, ${plural(d.legs.length, "train")}</li>`;
  });
  const home = guides.get(o)?.title;
  const rows = new Map<string, { title: string; state: string; mins: number; trains: number; href: string; photo: GuideView["icon"]; guide: boolean; city: boolean }>();
  for (const [p, d] of dests) {
    const gv = guides.get(p);
    if (!worthwhile(gv) || gv.title === home || sameTown(o, p, net)) continue;
    const item = { title: titleOf(p, gv), state: p.state, mins: d.fastest, trains: new Set(d.legs.map((l) => l.train)).size, href: BASE + path(o, p), photo: gv.icon, guide: true, city: p.isCity };
    const prev = rows.get(gv.title);
    if (!prev || (item.city && !prev.city) || (item.city === prev.city && item.mins < prev.mins)) rows.set(gv.title, item);
  }
  const listed = [...rows.values()].sort((a, b) => a.mins - b.mins);
  render({
    path: path(o),
    title: `Trains from ${from}: ${plural(dests.length, "station")} without changing · Railgaddi`,
    panel: { html: originPreview({ from, places: listed.length, items: listed.slice(0, 6) }), view: "explore", from },
    description: clip(
      `${plural(dests.length, "station")} you can reach from ${from} by train without changing${famous.length ? `, including ${famous.join(", ")}` : ""}. Photos, what to see, and every direct train.`,
    ),
    image: o.isCity ? null : cover(guides.get(o)),
    body: `<h1>Trains from ${esc(from)}</h1><p>${plural(dests.length, "station")} you can reach without changing trains, nearest first.</p><ol>${items.join("")}</ol>`,
  });
  urls.push(path(o));
  count++;
}

for (const p of placePages) {
  const gv = guides.get(p)!;
  const name = titleOf(p, gv);
  const d = details.get(gv.title);
  const fromCities = [...origins]
    .filter((o) => o.isCity && o !== p && destsOf.get(o)!.has(p))
    .map((o) => [o, destsOf.get(o)!.get(p)!] as const)
    .sort((a, b) => a[1].fastest - b[1].fastest);
  const intro = d?.x ?? "";
  const ways = arrivals(net, p).size; // as the app titles this view
  render({
    path: path(undefined, p),
    title: ways ? `${name} by train: direct from ${plural(ways, "station")} · Railgaddi` : `${name} by train · Railgaddi`,
    description: clip(
      intro
        ? `Direct trains to ${name} from ${plural(ways, "station")}, ${plural(d!.sights.length, "sight")} to see, and when to go. ${firstSentence(intro)}`
        : `${name}, ${p.state}: direct trains from ${plural(ways, "station")}, what to see, and when to go.`,
    ),
    image: cover(gv),
    imageAlt: name,
    panel: {
      html: placePreview({ title: name, cover: gv.icon ?? gv.banner ?? null, script: gv.featured ? "" : scriptLine(p), where: placeWhere(net, p, gv), intro, back: { href: `${BASE}/`, label: "Home" } }),
      view: "place",
      to: name,
    },
    body: `<h1>${esc(name)}</h1><p>${esc(p.state)}${gv.featured ? ` · nearest station ${esc(titleOf(p, null))}` : ""}</p>${intro ? `<p>${esc(intro)}</p>` : ""}${whenList(gv)}${sightsList(d)}
      ${fromCities.length ? `<h2>Direct trains from</h2><ul>${fromCities.map(([o, dd]) => `<li>${hasPair(o, p) ? link(path(o, p), titleOf(o, null)) : link(path(o), titleOf(o, null))}: ${fmtMins(dd.fastest)}, ${plural(dd.legs.length, "train")}</li>`).join("")}</ul>` : ""}`,
    jsonld: {
      "@context": "https://schema.org",
      "@type": "TouristDestination",
      name,
      description: intro ? firstSentence(intro) : undefined,
      image: cover(gv) ?? undefined,
      url: SITE + path(undefined, p),
      geo: gv.entry.ll ? { "@type": "GeoCoordinates", latitude: gv.entry.ll[0], longitude: gv.entry.ll[1] } : undefined,
    },
  });
  urls.push(path(undefined, p));
  count++;
}

for (const [o, list] of pairs) {
  const from = titleOf(o, null);
  for (const p of list) {
    const gv = guides.get(p);
    const name = titleOf(p, gv);
    const dest = destsOf.get(o)!.get(p)!;
    const d = gv ? details.get(gv.title) : undefined;
    const km = dest.legs.reduce((a, b) => (b.dur < a.dur ? b : a)).km; // the fastest train's, as the ticket shows
    render({
      path: path(o, p),
      title: `${name} by train from ${from} · Railgaddi`,
      description: clip(
        `${plural(dest.legs.length, "direct train")} from ${from} to ${name}, the fastest in ${fmtMins(dest.fastest)} over ${fmtKm(km)} km. ${d?.x ? firstSentence(d.x) : ""}`.trim(),
      ),
      image: cover(gv),
      imageAlt: name,
      panel: {
        html: placePreview({
          title: name,
          cover: gv ? gv.icon ?? gv.banner ?? null : null,
          script: gv?.featured ? "" : scriptLine(p),
          where: placeWhere(net, p, gv ?? null),
          intro: d?.x ?? "",
          back: { href: BASE + path(o), label: `From ${from}` },
          ride: { from, fastest: dest.fastest, trains: new Set(dest.legs.map((l) => l.train)).size, km },
        }),
        view: "place",
        from,
        to: name,
      },
      body: `<h1>${esc(name)} by train from ${esc(from)}</h1>
        <p>${plural(dest.legs.length, "direct train")} · fastest ${fmtMins(dest.fastest)} · ${fmtKm(km)} km</p>
        <table><thead><tr><th>No.</th><th>Train</th><th>Leaves ${esc(from)}</th><th>Takes</th><th>Runs</th></tr></thead><tbody>${trainRows(dest.legs)}</tbody></table>
        ${newerList(o, p)}
        ${d?.x ? `<h2>About ${esc(name)}</h2><p>${esc(d.x)}</p>` : ""}${gv ? whenList(gv) : ""}${sightsList(d)}
        <p>${link(path(o), `Everywhere else from ${from}`)} · ${placePages.has(p) ? link(path(undefined, p), `${name} from other cities`) : ""}</p>`,
    });
    urls.push(path(o, p));
    count++;
  }
}

// ---------------------------------------------------------------- Discover: journeys and facts
const discover = JSON.parse(read("discover.json").toString()) as DiscoverData;
const codePlace = new Map(net.stations.map((st) => [st.code, net.placeOf[st.i]]));
const storyHref = (st: { slug: string }) => `${BASE}/discover/${st.slug}/`;
render({
  path: "/discover/",
  panel: { html: discoverHtml(discover, { fact: 0, cat: "All", records: records(net), storyHref }), view: "discover" },
  title: "Stories from the rails: journeys and facts from India's railways · Railgaddi",
  description: clip(`${discover.stories.length} railway journeys worth the ticket, from the Konkan coast to the Chenab bridge, and ${discover.facts.length} facts about India's trains, track and stations.`),
  body: `<h1>Stories from the rails</h1>
    <h2>Journeys worth taking</h2><ul>${discover.stories.map((st) => `<li>${link(`/discover/${st.slug}/`, st.title)}: ${esc(st.dek)}</li>`).join("")}</ul>
    <h2>Did you know?</h2><ol>${discover.facts.map((f) => `<li>${esc(f.text)} (<a href="${esc(f.source)}">source</a>)</li>`).join("")}</ol>`,
});
urls.push("/discover/");
count++;
for (const st of discover.stories) {
  const rides = st.rides.flatMap((r) => {
    const a = codePlace.get(r.from);
    const b = codePlace.get(r.to);
    return a && b ? [`<li>${link(path(a, b), r.label)}</li>`] : [];
  });
  const views: RideView[] = st.rides.flatMap((r, i) => {
    const a = codePlace.get(r.from);
    const b = codePlace.get(r.to);
    const d = a && b ? departures(net, a).get(b) : undefined;
    return a && b ? [{ label: r.label, href: BASE + path(a, b), note: d ? `${fmtMins(d.fastest)} · ${plural(new Set(d.legs.map((l) => l.train)).size, "train")}` : "", i }] : [];
  });
  const codes = new Set(st.rides.flatMap((r) => [r.from, r.to]));
  const facts = discover.facts.filter((f) => f.stations?.some((c) => codes.has(c))).slice(0, 6);
  render({
    path: `/discover/${st.slug}/`,
    panel: { html: storyHtml(st, views, facts, discover.facts), view: "story" },
    title: `${st.title} · Railgaddi`,
    description: clip(`${st.dek} ${st.body[0]}`),
    image: st.photo ? photoUrl(st.photo, 1280) : null,
    imageAlt: st.title,
    body: `<h1>${esc(st.title)}</h1><p>${esc(st.dek)}</p>${st.body.map((x) => `<p>${esc(x)}</p>`).join("")}
      ${rides.length ? `<h2>Ride it</h2><ul>${rides.join("")}</ul>` : ""}
      <p>${link("/discover/", "More journeys and facts")}</p>`,
    jsonld: { "@context": "https://schema.org", "@type": "Article", headline: st.title, description: st.dek, image: st.photo ? photoUrl(st.photo, 1280) : undefined, url: `${SITE}/discover/${st.slug}/` },
  });
  urls.push(`/discover/${st.slug}/`);
  count++;
}

// places without a station that people look for: towns of 20,000 and more, and the famous extras
for (const s of spots.list.filter((x) => x.pop >= 20000 || x.pop === 0)) {
  const main = nearestStations(net, s, 4, (p) => onMainLine(net, p));
  const ways = main.length ? main : nearestStations(net, s, 4);
  if (!ways.length) continue;
  const air = nearestAirports(spots.airports, s, 1)[0];
  const best = ways[0];
  const near = closestStation(net, s, (p) => onMainLine(net, p)) ?? ways[0];
  render({
    path: `/to/${s.id}/`,
    panel: {
      html: spotPreview({
        name: s.name,
        state: s.state,
        home: `${BASE}/`,
        badge: s.local ? `Only local trains stop at ${s.local}` : `No railway station · nearest is ${titleOf(near.place, null)}, about ${near.road.km} km by road`,
        ways: ways.map((w) => ({ name: titleOf(w.place, null), href: BASE + path(undefined, w.place), km: w.road.km, mins: w.road.mins })),
      }),
      view: "spot",
      to: s.name,
    },
    title: `${s.name} by train: the nearest stations · Railgaddi`,
    description: clip(`${s.name}, ${s.state}, has ${s.local ? "only a local station" : "no railway station"}. Quickest: a train to ${titleOf(best.place, null)}, then about ${fmtMins(best.road.mins)} by road.${ways.length > 1 ? ` Also near: ${ways.slice(1, 3).map((w) => titleOf(w.place, null)).join(", ")}.` : ""} Plus the week's weather.`),
    body: `<h1>${esc(s.name)} by train</h1><p>${esc(s.name)} (${esc(s.state)}) has ${s.local ? `only a local station (${esc(s.local)})` : "no railway station of its own"}. The stations to take a train to, and the road from each${best.road.real ? "" : " (estimated)"}:</p>
      <ol>${ways.map((w) => `<li>${link(path(undefined, w.place), titleOf(w.place, null))}: about ${w.road.km} km, ${fmtMins(w.road.mins)} by road</li>`).join("")}</ol>
      ${air ? `<p>Nearest airport: ${esc(air.airport.name)} (${esc(air.airport.iata)}), about ${air.road.km} km.</p>` : ""}`,
  });
  urls.push(`/to/${s.id}/`);
  count++;
}

render({
  path: "/trip/",
  title: "Plan a trip by train · Railgaddi",
  description: "Plan a trip with several stops: the train that runs each day, the nights at each place, the road to places without a station, and the weather when you're there.",
  body: `<h1>Plan a trip by train</h1><p>Add the places you want to go, in order, and the nights at each. Railgaddi picks the train that runs that day, the road to places without a station, and shows the weather when you're there.</p>`,
});
urls.push("/trip/");
count++;

// only this device knows what's in it: a page so a refresh or a link works, but not one to be found in a search
render({
  path: "/saved/",
  title: "Saved places, routes and trips · Railgaddi",
  description: "Your bucket list, the routes you ride and the trips you've planned, kept on this device.",
  body: `<h1>Saved</h1><p>Your bucket list, routes and trips are kept in your browser, on this device.</p>`,
  noindex: true,
});
count++;

render({
  path: "/privacy/",
  title: "Privacy · Railgaddi",
  description: "Railgaddi has no analytics, advertising or tracking. Saves stay on your device; signing in with Google keeps them on every device, without your email.",
  body: `<h1>Privacy</h1>
    <p>Railgaddi has no analytics, no advertising and no tracking.</p>
    <p>Places and routes you save are kept in your browser, on your device.</p>
    <p>If you sign in with Google to keep them on every device, Railgaddi stores your Google account ID, your first name and profile picture (to show who's signed in), and what you saved. It never receives or stores your email address. You can delete your account and everything in it at any time from Saved; signing out keeps a copy on the device you're using.</p>
    <p>"Use where I am" asks your browser for your location and uses it only on your device, to pick a station; it is never sent anywhere.</p>
    <p>The weather comes from Open-Meteo: for the places you look at, their coordinates (never yours) are sent to it. A place name you search for that isn't in Railgaddi's own list is looked up with Open-Meteo's place search, and the summary of a place without a station comes from Wikipedia; only the name is sent.</p>
    <p>Photos load from Wikimedia Commons, and Google's sign-in button from Google, under their own privacy policies.</p>
    <p>Questions: <a href="https://github.com/nimb-ou/railgaddi/issues">github.com/nimb-ou/railgaddi/issues</a>.</p>`,
});
urls.push("/privacy/");
count++;

// ---------------------------------------------------------------- sitemap, robots, 404
const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(SITE + u)}</loc><lastmod>${today}</lastmod></url>`)
    .join("\n")}\n</urlset>\n`,
);
writeFileSync(join(DIST, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
if (process.env.SPA_404 === "1") writeFileSync(join(DIST, "404.html"), shell); // the bare shell: no canonical
if (!existsSync(join(DIST, "og.jpg"))) console.warn("warning: dist/og.jpg is missing (run scripts/make-icons.mjs)");
console.log(`prerendered ${count} pages (+ landing) for ${SITE}; sitemap has ${urls.length} addresses`);
