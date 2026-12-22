// The side panel (bottom sheet on phones): a place, or one train's stops. Pure templates:
// the controller (app/app.ts) owns state and handles the [data-act] clicks.
import { dayWord, daysLabel, fmtKm, fmtMins, fmtTime, plural, shiftDays } from "../core/format";
import type { Network, NewerTrain, Place, Train } from "../core/network";
import type { ArticleDetail, GuideView, Photo } from "../core/places";
import { titleOf } from "../core/slugs";
import { bySoonest, CHANGE_ACROSS_TOWN, CHANGE_SAME_STATION, overnight, waitFor, type Connection, type Leg } from "../core/trips";
import { esc } from "./esc";
import { retryHtml, START_FIELD } from "./field";
import { ICON } from "./icons";
import { coverWidth, credit, photoSrcset, photoUrl } from "./photos";
import { waysHtml, type WayView } from "./spot";

export { esc };
const FAST = new Set(["Raj", "Shtb", "Drnt", "JShtb", "GR", "SF", "VB", "AB"]);
const LOCAL = new Set(["Pass", "MEMU", "DEMU"]);
/** The tag's colour: premium and superfast trains, local ones, and the hill railways' toy trains. */
const tagClass = (t: Train) => (t.type === "Toy" ? "toy" : LOCAL.has(t.type) ? "local" : FAST.has(t.type) ? "fast" : "");

/** The hill railways, told apart by a station only they have. */
const HERITAGE: [string, string, boolean][] = [
  ["DJ", "Darjeeling Himalayan Railway", true],
  ["SML", "Kalka–Shimla Railway", true],
  ["UAM", "Nilgiri Mountain Railway", true],
  ["ONR", "Nilgiri Mountain Railway", true],
  ["JDNX", "Kangra Valley Railway", false],
  ["BJPL", "Kangra Valley Railway", false],
  ["MAE", "Matheran Hill Railway", false],
];
/** A landmark's description that only says what kind of thing it is and which country it's in. */
const BLAND = /^(an? )?(building|temple|hindu temple|lake|museum|fort|palace|cathedral|church|mosque|park|garden|waterfall|beach|hill|monument|tomb|dam|bridge|river|island|village|town|city)\b[^,.;]* in (india|[a-z]+,? india)\b/i;
const wv = (t: string) => `https://en.wikivoyage.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;

/** "every day", "every day except Tue", "on Mon, Wed, Fri" */
export function leavesOn(mask: number) {
  if (mask === 127) return "every day";
  const label = daysLabel(mask);
  return label.startsWith("Except") ? label.replace("Except", "every day except") : `on ${label}`;
}

/** Days a train leaves this halt (its origin's running days, moved on by the days it's been travelling). */
export function daysAt(t: Train, halt: number) {
  return daysLabel(shiftDays(t.days, Math.floor(t.dep[halt] / 1440)));
}

export function scriptLine(p: Place) {
  return [p.hi, p.local].filter((s, i, a) => s && a.indexOf(s) === i).join("  ·  ");
}

/** A photo that fades in when loaded, sized for the slot it sits in. */
export function img(p: Photo, sizes: string, min: number, max: number, alt = "", eager = false) {
  // the cover goes first; everything else waits its turn on a slow connection
  return `<img src="${esc(photoUrl(p, min))}" srcset="${esc(photoSrcset(p, min, max))}" sizes="${sizes}" alt="${esc(alt)}"
    ${eager ? 'fetchpriority="high"' : 'loading="lazy" fetchpriority="low"'} decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" />`;
}

/**
 * A list row's picture: the place's photo, else its initial on a soft tint (a place with a guide
 * but no photo yet), else a plain stop.
 */
export function thumb(photo: Photo | null, title: string, guide: boolean) {
  if (photo) return `<span class="arch sm">${img(photo, `${coverWidth(photo, 44, 52)}px`, 120, 500)}</span>`;
  if (!guide) return `<i class="stop-dot" aria-hidden="true"></i>`;
  return `<span class="arch sm" aria-hidden="true"><i class="ph">${esc(title.charAt(0))}</i></span>`;
}

/** The cover is a 200×236 arch (132×156 on phones); a wide photo is cropped to its middle. */
function coverSizes(p: Photo) {
  return `(max-width: 720px) ${coverWidth(p, 132, 156)}px, ${coverWidth(p, 200, 236)}px`;
}

/** A place's photo in the jharokha, or the arch alone with its initial. */
export function archCover(photo: Photo | null, title: string, key = photo?.t ?? "") {
  return photo
    ? `<figure class="pl-cover"><span class="arch shot" data-key="${esc(key)}">${img(photo, coverSizes(photo), 250, 1280, "", true)}</span></figure>`
    : `<figure class="pl-cover bare"><span class="arch" aria-hidden="true"><i class="ph">${esc(title.charAt(0))}</i></span></figure>`;
}

/** Something is on its way. */
const SHIMMER = `<span class="shimmer" aria-hidden="true"></span>`;
const clock = (mins: number) => `<span class="clock-time">${fmtTime(mins)}</span>`;

export interface PlaceView {
  net: Network;
  place: Place;
  gv: GuideView | null;
  detail: { detail: ArticleDetail; photos: Map<string, Photo> } | "loading" | "error" | null;
  origin: Place | null;
  legs: Leg[]; // every train from the origin to this place
  passes: (l: Leg) => boolean;
  now: number; // minutes into the week, India time
  showAllTrains: boolean;
  activeSight: number;
  nearby: { title: string; href: string | null; photo: Photo | null }[];
  newer: NewerTrain[]; // trains between origin and here that we know of but have no times for
  /** Where you can come from, when no start is picked or the picked one has no direct train. */
  getHere: GetHere | null;
  /** The weather there, now and this week (rendered by ui/weather). */
  weather: string;
  /** Which of the deeper sections is open (sights, trains, ...); the first there is when unset. */
  tab: PlaceTab | null;
  /** Where the back button goes: "From Bengaluru", or "Home". */
  back: string;
  /** When to go: the year's usual weather (rendered by ui/when), or "". */
  when: string;
  /** The forecast for the day you'd get in, `inMins` from now, as a line, or "" if not known. */
  arrivalWeather: (inMins: number) => string;
  /** Ways with one change from where you start (when there's no direct train, or they're much quicker). */
  changes: Connection[];
  /** No direct train: a train to a main-line station near here, then the road (Darjeeling via New Jalpaiguri). */
  roadWays: WayView[];
  name: (p: Place) => string;
  saved: { place: boolean; route: boolean };
  fact: string; // a "Did you know?" note about this place, if there is one
}

export type PlaceTab = "sights" | "when" | "trains" | "changes" | "weather" | "nearby";

export interface GetHereItem {
  id: string;
  title: string;
  state: string;
  mins: number;
  trains: number;
  href: string;
  photo: Photo | null;
  guide: boolean;
}

export interface GetHere {
  items: GetHereItem[];
  total: number;
  showAll: boolean;
  blockedFrom: string | null; // the picked start, when it has no direct train here
  choosing: boolean; // asked to change the start, though it has direct trains
}

function getHereHtml(g: GetHere, title: string, afterChanges = false) {
  const head = g.choosing ? "So, where do you start?" : g.blockedFrom ? (afterChanges ? "Or start somewhere else" : `No direct train from ${esc(g.blockedFrom)}`) : `Getting to ${esc(title)} by train`;
  const lede = g.total
    ? g.choosing || afterChanges
      ? `Direct trains come here from ${plural(g.total, "place")}.`
      : `${g.blockedFrom ? "Good news: direct trains" : "Direct trains"} come here from ${plural(g.total, "place")}. Where are you starting from?`
    : "No direct train comes here in our timetable.";
  return `<section class="get-here" aria-labelledby="gh-h">
    <div class="section-head"><h2 id="gh-h">${head}</h2></div>
    <p class="gh-lede">${lede}</p>
    ${g.total ? `${START_FIELD}
    <ol class="dest-list gh-list">${g.items
      .map(
        (it) => `<li><a href="${esc(it.href)}" data-act="from" data-id="${esc(it.id)}">
          ${thumb(it.photo, it.title, it.guide)}
          <span class="dl-name"><b>${esc(it.title)}</b><small>${esc(it.state)}</small></span>
          <span class="dl-time"><b>${fmtMins(it.mins)}</b><small>${plural(it.trains, "train")}</small></span>
        </a></li>`,
      )
      .join("")}</ol>
    ${!g.showAll && g.total > g.items.length ? `<button class="link-btn show-all" type="button" data-act="gh-all">Show all ${g.total}</button>` : ""}` : ""}
    ${g.blockedFrom && !g.choosing ? `<button class="link-btn gh-here" type="button" data-act="from-here">Or start from ${esc(title)} and see where it takes you →</button>` : ""}
  </section>`;
}

/** Where a place is (escaped HTML): its state, its station or stations, how high it is. */
export function placeWhere(net: Network, place: Place, gv: GuideView | null) {
  const codes = place.stations.map((s) => net.stations[s].code);
  const state = `${esc(place.state || "")}${place.state ? " · " : ""}`;
  const at = gv?.featured
    ? `${state}nearest station <b>${esc(titleOf(place, null))}</b> (${esc(codes[0])})`
    : codes.length === 1
      ? `${state}${esc(net.stations[place.stations[0]].name)} (${esc(codes[0])})`
      : `${state}${codes.length} stations (${esc(codes.slice(0, 4).join(", "))}${codes.length > 4 ? "…" : ""})`;
  const up = gv?.entry.e !== undefined && gv.entry.e >= 600 ? ` · ${gv.entry.e.toLocaleString("en-IN")} m up` : "";
  return at + up;
}

export function placeHtml(v: PlaceView) {
  const { net, place, gv, origin } = v;
  // the place's own photo; a Wikivoyage banner is a very wide strip and the arch's crop of it
  // would lose the subject, so it's the last resort
  const cover = gv?.icon ?? gv?.banner ?? null;
  const used: Photo[] = cover ? [cover] : [];
  const title = titleOf(place, gv);
  const where = placeWhere(net, place, gv);
  const script = gv?.featured ? "" : scriptLine(place);

  // ---- the ride, on a ticket
  let ticket = "";
  const legs = bySoonest(v.legs, v.now);
  if (origin && legs.length) {
    const fastest = Math.min(...legs.map((l) => l.dur));
    // a long ride: the night train, so you sleep through it; otherwise the next one that fits
    const night = fastest >= 300 ? legs.find((l) => v.passes(l) && overnight(l)) : undefined;
    const pick = night ?? legs.find(v.passes) ?? legs[0];
    const km = legs.reduce((a, b) => (b.dur < a.dur ? b : a)).km; // the fastest train's own way: the 8h 25m and the km go together
    const wait = waitFor(pick, v.now);
    const when = dayWord(v.now, wait);
    const getIn = v.arrivalWeather(wait + pick.dur);
    const plusDay = Math.floor(pick.train.arr[pick.to] / 1440) - Math.floor(pick.train.dep[pick.from] / 1440);
    const trains = new Set(legs.map((l) => l.train)).size;
    ticket = `<div class="ticket">
      <div class="tk tk-a">
        <div><span class="l">${esc(titleOf(origin, null))} → ${esc(title)}</span><span class="n">${fmtMins(fastest)}</span><span class="s">fastest of ${plural(trains, "direct train")}</span></div>
        <div class="r"><span class="l">By rail</span><span class="n">${fmtKm(km)}</span><span class="s">km</span></div>
      </div>
      <div class="tk">
        <button class="tk-train" type="button" data-act="leg" data-i="${legs.indexOf(pick)}">
          <span class="l">${night ? `The night train, ${when === "today" ? "tonight" : when === "tomorrow" ? "tomorrow night" : `${when} night`}` : `Next train, ${when}`}</span>
          <b>${esc(pick.train.no)} ${esc(pick.train.name)}</b>
          <span class="when">${clock(pick.dep)} → ${clock(pick.train.arr[pick.to])}${plusDay > 0 ? ` <small class="muted">${plusDay > 1 ? `${plusDay} days later` : "next day"}</small>` : ""}<small class="muted"> · ${fmtMins(pick.dur)}</small></span>
          ${getIn ? `<span class="tk-wx">The day you get in: ${getIn}</span>` : ""}
          <span class="go">See its stops →</span>
        </button>
        <span class="tk-side">
          <button class="tk-save" type="button" data-act="save-route" aria-pressed="${v.saved.route}" aria-label="${v.saved.route ? "Saved: remove this route" : "Save this route"}" title="${v.saved.route ? "Saved route" : "Save this route"}">${ICON.bookmark}</button>
          <button class="tk-change" type="button" data-act="change-from">Change start</button>
        </span>
      </div>
    </div>`;
  }

  // ---- what it's like
  let intro = "";
  let sights = "";
  if (!gv) {
    intro = `<p class="intro muted">No travel guide for this stop yet. Small station, big surprise, maybe?</p>`;
  } else if (v.detail === "loading") {
    intro = `<div class="skeleton" role="status">${SHIMMER}<span>Opening the guide, one moment…</span></div>`;
  } else if (v.detail === "error") {
    intro = retryHtml("This place's guide didn't arrive. Check your connection?", "guide-again");
  } else if (v.detail) {
    const { detail, photos } = v.detail;
    if (detail.x) intro = `<p class="intro">${esc(detail.x)}</p>`;
    const withImg = detail.sights.map((s, i) => ({ s, i, ph: s.img ? photos.get(s.img) : undefined })).filter((x) => x.ph);
    const rest = detail.sights.filter((s) => !(s.img && photos.get(s.img)));
    const onMap = detail.sights.filter((s) => s.ll).length;
    if (withImg.length || rest.length) {
      sights = `<section aria-labelledby="sights-h">
        <div class="section-head"><h2 id="sights-h">What to see</h2>${onMap >= 2 ? `<button class="link-btn" type="button" data-act="sights-map">Show on the map</button>` : ""}</div>
        ${withImg.length ? `<div class="sight-grid">${withImg
          .map(({ s, i, ph }) => {
            used.push(ph!);
            return `<button class="sight ${i === v.activeSight ? "active" : ""}" type="button" data-act="sight" data-i="${i}" id="sight-${i}" aria-pressed="${i === v.activeSight}">
              <span class="frame">${img(ph!, `${coverWidth(ph!, 172, 129)}px`, 250, 500, "")}</span>
              <b>${esc(s.n.replace(/'$/, ""))}${s.k === "do" ? `<i class="kind">Do</i>` : ""}</b>
              ${s.d && !BLAND.test(s.d) ? `<span>${esc(s.d)}</span>` : ""}
            </button>`;
          })
          .join("")}</div>` : ""}
        ${rest.length ? `<p class="more-sights">${withImg.length ? "Also worth a look: " : ""}${rest.slice(0, 6).map((s) => `<b>${esc(s.n)}</b>`).join(", ")}</p>` : ""}
      </section>`;
    }
  }

  // ---- trains
  let trains = "";
  if (origin && legs.length) {
    const multi = origin.stations.length > 1;
    const multiTo = v.place.stations.length > 1;
    const short = (i: number) => esc(net.stations[i].name.replace(/\s+(Junction|Jn\.?)$/i, ""));
    // a city with several stations: which one the train leaves from (and gets in to)
    const ends = (t: Train, l: Leg) =>
      multi && multiTo ? ` · ${short(t.st[l.from])} → ${short(t.st[l.to])}` : multi ? ` · from ${short(t.st[l.from])}` : multiTo ? ` · to ${short(t.st[l.to])}` : "";
    const matching = legs.filter(v.passes);
    const shown = v.showAllTrains ? legs : (matching.length ? matching : legs).slice(0, 6);
    trains = `<section class="trains" aria-labelledby="trains-h">
      <div class="section-head"><h2 id="trains-h">Every train from ${esc(titleOf(origin, null))}</h2><span class="count">soonest first</span></div>
      <div class="tt-head" aria-hidden="true"><span>Leaves</span><span>Train</span><span>Gets in</span></div>
      ${shown
        .map((l) => {
          const t = l.train;
          const plusDay = Math.floor((l.dep + l.dur) / 1440);
          return `<button class="row ${v.passes(l) ? "" : "off"}" type="button" data-act="leg" data-i="${legs.indexOf(l)}">
            <span class="dep">${fmtTime(l.dep)}</span>
            <span><span class="tname">${esc(t.name)}</span>
              <span class="sub">${esc(t.no)}<span class="tag ${tagClass(t)}">${esc(t.typeLabel)}</span>${ends(t, l)}${t.days ? ` · <span class="days">${daysAt(t, l.from)}</span>` : ""}</span></span>
            <span class="arr">${fmtTime(t.arr[l.to])}${plusDay ? `<sup>+${plusDay}</sup>` : ""}<small>${fmtMins(l.dur)}</small></span>
          </button>`;
        })
        .join("")}
      ${!v.showAllTrains && shown.length < legs.length ? `<button class="link-btn show-all" type="button" data-act="all-trains">Show all ${legs.length} trains</button>` : ""}
    </section>`;
  }
  if (origin && v.newer.length) {
    trains += `<section class="newer" aria-labelledby="newer-h">
      <div class="section-head"><h2 id="newer-h">Also running</h2></div>
      <ul>${v.newer
        .map((n) => {
          const facts = [daysLabel(n.days) || (n.perWeek ? (n.perWeek === 7 ? "Daily" : `${n.perWeek} days a week`) : ""), n.minutes ? fmtMins(n.minutes) : "", n.km ? `${fmtKm(n.km)} km` : ""].filter(Boolean);
          const page = n.src.startsWith("wikipedia:") ? `https://en.wikipedia.org/wiki/${encodeURIComponent(n.src.slice(10).replace(/ /g, "_"))}` : null;
          const name = page ? `<a href="${esc(page)}" target="_blank" rel="noopener">${esc(n.name)}</a>` : esc(n.name);
          return `<li><b>${name}</b><span>${esc(n.numbers)}${facts.length ? ` · ${facts.join(" · ")}` : ""}</span></li>`;
        })
        .join("")}</ul>
      <p>These run too, but we don't have their stops and times yet, so they aren't on the map. See times on <a href="https://enquiry.indianrail.gov.in/mntes/" target="_blank" rel="noopener">NTES</a>. Details from Wikipedia (CC BY-SA 4.0).</p>
    </section>`;
  }

  const nearby = v.nearby.length
    ? `<section aria-labelledby="near-h"><div class="section-head"><h2 id="near-h">Close by</h2></div><div class="nearby">${v.nearby
        .map((n) => {
          const face = n.photo ? img(n.photo, "24px", 120, 120) : "<i></i>";
          return n.href
            ? `<a class="pill" href="${esc(n.href)}" data-act="nav">${face}${esc(n.title)}</a>`
            : `<a class="pill" href="${wv(n.title)}" target="_blank" rel="noopener">${face}${esc(n.title)} ↗</a>`;
        })
        .join("")}</div></section>`
    : "";

  // ---- the deep end: one section at a time, behind pills
  const changes = origin && legs.length && v.changes.length ? changesHtml(v.changes, titleOf(origin, null), title, true, v.name) : "";
  const tabs: [PlaceTab, string, string][] = [];
  if (sights || (gv && v.detail === "loading")) tabs.push(["sights", "What to see", sights || `<div class="skeleton">${SHIMMER}</div>`]);
  if (v.when) tabs.push(["when", "When to go", v.when]);
  if (trains) tabs.push(["trains", `All ${new Set(legs.map((l) => l.train)).size} trains`, trains]);
  if (changes) tabs.push(["changes", "Quicker with a change", changes]);
  if (v.weather) tabs.push(["weather", "Weather", v.weather]);
  if (nearby) tabs.push(["nearby", "Close by", nearby]);
  const active = tabs.find(([k]) => k === v.tab) ?? tabs[0];
  const deep = tabs.length
    ? `<div class="pills" role="tablist" aria-label="More about ${esc(title)}">${tabs
        .map(([k, label]) => `<button type="button" role="tab" data-act="tab" data-tab="${k}" id="tab-${k}" aria-controls="tab-body" aria-selected="${k === active[0]}" tabindex="${k === active[0] ? 0 : -1}">${label}</button>`)
        .join("")}</div>
      <div class="tab-body" id="tab-body" role="tabpanel" aria-labelledby="tab-${active[0]}">${active[2]}</div>`
    : "";

  const tools = `<span class="top-tools">
      <button class="round save-place" type="button" data-act="save-place" aria-pressed="${v.saved.place}" aria-label="${v.saved.place ? `On your bucket list: remove ${esc(title)}` : `Add ${esc(title)} to your bucket list`}" title="${v.saved.place ? "On your bucket list" : "Add to bucket list"}">${ICON.heart}</button>
      <button class="round" type="button" data-act="share" aria-label="Share ${esc(title)}" title="Share">${ICON.share}</button>
    </span>`;

  return `<div class="panel-scroll">
    <div class="top-bar"><button class="back" type="button" data-act="close">← ${esc(v.back)}</button>${tools}</div>
    ${archCover(cover, title)}
    <div class="pl-name">
      ${script ? `<span class="script">${esc(script)}</span>` : ""}
      <h1 class="name" id="panel-title" tabindex="-1">${esc(title)}</h1>
      <p class="where">${where}</p>
    </div>
    ${ticket}
    ${v.roadWays.length ? `<section aria-labelledby="road-h">
      <div class="section-head"><h2 id="road-h">No direct train from ${esc(titleOf(origin!, null))}</h2></div>
      <p class="gh-lede">Don't worry: most people take a train to a main-line station near ${esc(title)}, then a taxi or bus. Quickest first; road times are estimates.</p>
      ${waysHtml(v.roadWays, true)}
    </section>` : ""}
    ${origin && !legs.length ? changesHtml(v.changes, titleOf(origin, null), title, false, v.name) : ""}
    ${v.getHere ? getHereHtml(v.getHere, title, v.changes.length > 0 || v.roadWays.length > 0) : ""}
    ${intro}
    ${v.fact}
    ${deep}
    ${creditsHtml(gv, used)}
  </div>`;
}

function creditsHtml(gv: GuideView | null, used: Photo[]) {
  if (!gv) return "";
  const uniq = [...new Set(used)];
  const wd = `<a href="https://www.wikidata.org/" target="_blank" rel="noopener">Wikidata</a>`;
  const text =
    gv.entry.src === "wd"
      ? `Landmarks near the station from ${wd} (CC0).`
      : `Text: <a href="${wv(gv.title)}" target="_blank" rel="noopener">Wikivoyage</a>, CC BY-SA 4.0. Landmarks: ${wd} (CC0).`;
  return `<footer class="credits-foot">
    ${text}
    ${uniq.length ? `<details><summary>Photo credits (${uniq.length})</summary><ul>${uniq
      .map((p) => `<li><a href="${esc(p.page)}" target="_blank" rel="noopener">${esc(credit(p))}</a></li>`)
      .join("")}</ul></details>` : ""}
  </footer>`;
}

/** A prefilled GitHub issue: corrections come in as reviewable reports, like OpenStreetMap notes. */
function reportUrl(t: Train) {
  const q = new URLSearchParams({ template: "correction.yml", title: `Train ${t.no}: `, train: `${t.no} ${t.name}` });
  return `https://github.com/nimb-ou/railgaddi/issues/new?${q}`;
}

/** A train's heading: its number, its name, where it runs (and in Hindi, where known). The h1 above says it to screen readers. */
function titleBlock(no: string, name: string, route: string, routeHi = "") {
  return `<div class="tr-title" aria-hidden="true">
    ${no ? `<span class="tr-no">${esc(no)}</span>` : ""}
    <b>${esc(name)}</b>
    <small>${esc(route)}${routeHi ? ` · <span class="tr-hi" lang="hi">${esc(routeHi)}</span>` : ""}</small>
  </div>`;
}

const titled = (station: string) => station.replace(/\s+(Junction|Jn\.?)$/i, "");

/** Your ride on this train, on a ticket: from and to on one line, the two times on the next. */
function rideTicket(r: { from: string; to: string; dep: number; arr: number; days: number; mins: number; km: number; near: string }) {
  const later = r.days > 1 ? `${r.days} days later` : r.days ? "next day" : "";
  return `<dl class="tr-ride">
    <div><dt>Leaves <b>${esc(titled(r.from))}</b></dt><dd>${clock(r.dep)}</dd></div>
    <div><dt>Gets to <b>${esc(titled(r.to))}</b>${r.near ? `, for ${esc(r.near)}` : ""}</dt><dd>${clock(r.arr)}${later ? ` <small>${later}</small>` : ""}</dd></div>
    <div class="tr-sum"><dt class="vh">The ride</dt><dd>${fmtMins(r.mins)} · ${fmtKm(r.km)} km</dd></div>
  </dl>`;
}

export interface StopsOpen {
  before: boolean; // the stops before you board, folded away until asked for
  after: boolean;
}

const WEEK = ["M", "T", "W", "T", "F", "S", "S"];
const WEEK_FULL = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

/** The seven days as a timetable prints them, the running ones inked. */
function weekHtml(mask: number) {
  return `<ol class="week" aria-hidden="true">${WEEK.map((d, i) => `<li class="${(mask >> i) & 1 ? "on" : ""}" title="${WEEK_FULL[i]}">${d}</li>`).join("")}</ol>`;
}

interface LineOpts {
  open?: StopsOpen; // folds around the ride (a whole train)
  only?: boolean; // just the ride (a journey's legs)
  top?: boolean; // the line starts here (nothing above the first row)
  bottom?: boolean; // the line ends here
}

/**
 * The rows of a line diagram for one train: its halts, long runs given room, day changes, and
 * the stops outside your ride folded away (or left out, for a journey's legs).
 */
function lineRows(net: Network, leg: Leg, o: LineOpts): string[] {
  const t = leg.train;
  const n = t.st.length;
  const st = (j: number) => net.stations[t.st[j]];
  const time = (j: number) => (t.dep[j] >= 0 ? t.dep[j] : t.arr[j]);
  const est = (j: number) => (t.approx[j] ? "~" : "");
  const rows: string[] = [];
  const lo = o.only ? leg.from : 0;
  const hi = o.only ? leg.to : n - 1;
  // the line between two rows is your ride from boarding up to getting off
  const ride = (j: number) => j >= leg.from && j < leg.to;
  const stop = (j: number) => {
    const s = st(j);
    const end = j === leg.from || j === leg.to;
    const dwell = t.arr[j] >= 0 && t.dep[j] >= 0 ? t.dep[j] - t.arr[j] : 0;
    const major = end || j === 0 || j === n - 1 || dwell >= 5 || s.halts >= 90;
    const main = j === leg.to || t.dep[j] < 0 ? t.arr[j] : t.dep[j];
    const first = j === lo && o.top !== false;
    const last = j === hi && o.bottom !== false;
    const cls = ["stop", major ? "major" : "minor", ride(j - 1) || (o.only && j === lo && !first) ? "in" : "", ride(j) || (o.only && j === hi && !last) ? "out" : "",
      first ? "first" : "", last ? "last" : "", j === leg.from ? "board-at" : "", j === leg.to ? "alight-at" : "", j < leg.from || j > leg.to ? "off" : ""].filter(Boolean).join(" ");
    const note = j === leg.from ? "Hop on" : j === leg.to ? "Hop off" : dwell >= 5 ? `${dwell}m halt` : "";
    return `<li class="${cls}"${j === leg.from && !o.only ? ' id="boarding"' : ""}>
      <span class="t"><b>${est(j)}${fmtTime(main)}</b>${note ? `<small>${note}</small>` : ""}</span>
      <span class="node" aria-hidden="true"></span>
      <span class="nm">${end ? `<span class="plate">${esc(s.name)}</span>` : esc(s.name)}<code>${esc(s.code)}</code></span>
    </li>`;
  };
  const gap = (j: number) => {
    // the run from halt j to j+1: long ones get room and a label, like a time map
    const mins = t.arr[j + 1] - t.dep[j];
    const km = t.dist[j + 1] - t.dist[j];
    const day = Math.floor(time(j + 1) / 1440) !== Math.floor(time(j) / 1440) ? Math.floor(time(j + 1) / 1440) + 1 : 0;
    const cls = ride(j) ? "ride" : "";
    if (mins >= 40) {
      const h = Math.round(Math.min(64, 10 + mins * 0.14));
      rows.push(`<li class="run ${cls}" style="--h:${h}px" aria-hidden="true"><span>${fmtMins(mins)}${km > 0 ? ` · ${fmtKm(km)} km` : ""}</span></li>`);
    }
    // a journey counts days from when you set off, not from when this train did
    if (day && !o.only) rows.push(`<li class="dayrow ${cls}"><span>Day ${day}</span></li>`);
  };
  const fold = (side: "before" | "after", count: number, at: string) =>
    rows.push(`<li class="more"><button type="button" data-act="stops" data-side="${side}" aria-expanded="false" aria-label="${plural(count, side === "before" ? "earlier stop" : "later stop")}, ${side} ${esc(at)}">${plural(count, side === "before" ? "earlier stop" : "later stop")}</button></li>`);

  const open = o.open ?? { before: false, after: false };
  const foldBefore = !o.only && !open.before && leg.from > 2;
  const foldAfter = !o.only && !open.after && n - 1 - leg.to > 2;
  for (let j = lo; j <= hi; j++) {
    if (foldBefore && j > 0 && j < leg.from) {
      if (j === 1) fold("before", leg.from - 1, st(leg.from).name);
      continue;
    }
    if (foldAfter && j > leg.to && j < n - 1) {
      if (j === leg.to + 1) fold("after", n - 2 - leg.to, st(leg.to).name);
      continue;
    }
    rows.push(stop(j));
    const next = foldBefore && j === 0 ? -1 : foldAfter && j === leg.to ? -1 : j + 1;
    if (next > 0 && next <= hi) gap(j);
  }
  return rows;
}

/**
 * One train, as the route diagram printed inside a coach: a line with every halt on it. Your
 * ride is the thick stretch; long runs without a stop take more room, so the rhythm of the
 * journey shows; the stops before you board and after you get off fold away.
 */
export function trainHtml(net: Network, leg: Leg, destTitle: string, open: StopsOpen = { before: false, after: false }, backTo = destTitle) {
  const t = leg.train;
  const n = t.st.length;
  const st = (j: number) => net.stations[t.st[j]];
  const rows = lineRows(net, leg, { open });
  const from = st(leg.from);
  const origin = st(0);
  const terminus = st(n - 1);
  const hiRoute = origin.hi && terminus.hi ? `${origin.hi} → ${terminus.hi}` : "";
  const plusDay = Math.floor(t.arr[leg.to] / 1440) - Math.floor(t.dep[leg.from] / 1440);
  const codes = new Set(Array.from(t.st, (s) => net.stations[s].code));
  const line = t.type === "Toy" ? HERITAGE.find(([c]) => codes.has(c)) : undefined;
  const heritage = line
    ? `<p class="tr-heritage"><b>${esc(line[1])}</b>: ${line[2] ? "one of the Mountain Railways of India, a UNESCO World Heritage Site. " : ""}A narrow little line into the hills, slow and gorgeous. Book early: seats are few.</p>`
    : "";
  const runs = shiftDays(t.days, Math.floor(t.dep[leg.from] / 1440));
  return `<div class="panel-scroll">
    <div class="top-bar">
      <button class="back" type="button" data-act="back">← ${esc(backTo)}</button>
      <button class="round" type="button" data-act="close" aria-label="Close">${ICON.close}</button>
    </div>
    <header class="tr-head">
      <h1 id="panel-title" class="vh" tabindex="-1">${esc(t.no)} ${esc(t.name)}</h1>
      ${titleBlock(t.no, t.name, `${origin.name} → ${terminus.name}`, hiRoute)}
      <p class="tr-kind"><span class="tag ${tagClass(t)}">${esc(t.typeLabel)}</span>${n - 2 > 0 ? `${plural(n - 2, "stop")} between ${esc(origin.name)} and ${esc(terminus.name)}` : ""}</p>
      ${rideTicket({ from: from.name, to: st(leg.to).name, dep: t.dep[leg.from], arr: t.arr[leg.to], days: plusDay, mins: leg.dur, km: leg.km, near: titled(st(leg.to).name) === destTitle ? "" : destTitle })}
      ${t.source.includes("2017") ? `<p class="tr-old"><b>Times from 2017.</b> The 2026 timetable doesn't print this train${/doesn't list/.test(t.source) ? ": it may have changed number or stopped running" : ", so they may have moved"}. Check on NTES first.</p>` : ""}
      ${heritage}
      <div class="tr-days">${t.days ? `${runs === 127 ? "" : weekHtml(runs)}<span>Leaves ${esc(from.name)} <b>${leavesOn(runs)}</b></span>` : `<span>Running days not known: check before you go</span>`}</div>
    </header>
    <ol class="line" aria-label="Stops" tabindex="-1">${rows.join("")}</ol>
    ${t.approx.some((x) => x) ? `<p class="est-note">~ Estimated: a small stop the official timetable doesn't print, placed between its neighbours using the older timetable.</p>` : ""}
    <div class="tr-next">
      <a class="btn primary" href="https://www.irctc.co.in/nget/train-search" target="_blank" rel="noopener">Book on IRCTC ↗</a>
      <a class="btn" href="https://enquiry.indianrail.gov.in/mntes/" target="_blank" rel="noopener">Live status on NTES ↗</a>
    </div>
    <p class="tr-src">Times from ${esc(t.source)}. Trains do run late: check live times on NTES before you travel. Railgaddi doesn't sell tickets. <a href="${esc(reportUrl(t))}" target="_blank" rel="noopener">Report a mistake</a></p>
  </div>`;
}

// ---------------------------------------------------------------- journeys with one change

const dayOf = (m: number) => Math.floor(m / 1440);

/** "Leaves 20:00 daily", "Leaves 12:45 on Mon" */
function whenLeaves(c: Connection) {
  return `Leaves ${fmtTime(c.legs[0].dep)} ${leavesOn(c.days)}`;
}

/** The two rides and the wait, as a strip: widths by time. */
function journeyStrip(c: Connection) {
  const [a, b] = c.legs;
  const w = (m: number) => (m / c.total).toFixed(3);
  return `<span class="jstrip" aria-hidden="true"><i class="ride" style="--w:${w(a.dur)}"></i><i class="wait" style="--w:${w(c.wait)}"></i><i class="ride" style="--w:${w(b.dur)}"></i></span>`;
}

/**
 * The quickest ways with one change, for a place no train reaches directly from where you start
 * (or, collapsed, when a change is much quicker than the direct trains).
 */
export function changesHtml(list: Connection[], fromTitle: string, title: string, direct: boolean, name: (p: Place) => string) {
  if (!list.length) return "";
  const items = list
    .map((c, i) => {
      const [a, b] = c.legs;
      const arrive = a.dep + c.total;
      const later = dayOf(arrive);
      return `<li><button class="conn" type="button" data-act="journey" data-i="${i}">
        <span class="conn-top"><b>via ${esc(name(c.via))}</b><span class="conn-total">${fmtMins(c.total)}</span></span>
        ${journeyStrip(c)}
        <span class="conn-trains"><span>${esc(a.train.no)} ${esc(a.train.name)}</span><em>change, ${fmtMins(c.wait)}${c.crossTown ? ", to another station" : ""}</em><span>${esc(b.train.no)} ${esc(b.train.name)}</span></span>
        <span class="conn-when">${whenLeaves(c)} · arrives ${fmtTime(arrive)}${later ? `, day ${later + 1}` : ""}${c.known ? "" : " · running days partly unknown"}</span>
      </button></li>`;
    })
    .join("");
  const lede = direct
    ? `A change can be quicker than the direct trains from ${esc(fromTitle)}:`
    : `No train runs straight from ${esc(fromTitle)} to ${esc(title)}. The quickest ways with one change of train:`;
  return `<section class="changes" aria-labelledby="ch-h">
    <div class="section-head"><h2 id="ch-h">${direct ? "Quicker with a change" : "With one change"}</h2></div>
    <p class="gh-lede">${lede}</p>
    <ol class="conn-list">${items}</ol>
    <p class="fine-print">We only suggest changes with at least ${CHANGE_SAME_STATION} minutes between trains, or ${CHANGE_ACROSS_TOWN / 60} hours when the next train leaves from another station in the city. Long-distance trains often run late: allow more if you can, and book both trains.</p>
  </section>`;
}

/** One journey with a change: both trains on one line, the change between them. */
export function journeyHtml(net: Network, c: Connection, fromTitle: string, destTitle: string, via: string, saved: boolean | null = false, backTo = destTitle) {
  const [a, b] = c.legs;
  const arrive = a.dep + c.total;
  const later = dayOf(arrive);
  const legHead = (l: Leg, k: number) =>
    `<li class="leg-head"><button type="button" data-act="journey-train" data-k="${k}"><b>${esc(l.train.no)}</b><span>${esc(l.train.name)}</span><i aria-hidden="true">›</i></button></li>`;
  const x = net.stations[a.train.st[a.to]];
  const y = net.stations[b.train.st[b.from]];
  const change = `<li class="change">
      <span class="t"><b>${fmtMins(c.wait)}</b><small>wait</small></span>
      <span class="node" aria-hidden="true"></span>
      <span class="nm"><b>Change at ${esc(via)}</b>${c.crossTown ? `<small>Arrive at ${esc(x.name)}, leave from ${esc(y.name)}: allow time to cross the city</small>` : `<small>Same station, ${esc(x.name)}</small>`}</span>
    </li>`;
  const rows = [
    legHead(a, 0),
    ...lineRows(net, a, { only: true, top: true, bottom: false }),
    change,
    legHead(b, 1),
    ...lineRows(net, b, { only: true, top: false, bottom: true }),
  ];
  const known = c.known ? "" : `<p class="tr-src">One of these trains' running days isn't known: check both before you plan.</p>`;
  return `<div class="panel-scroll">
    <div class="top-bar">
      <button class="back" type="button" data-act="back">← ${esc(backTo)}</button>
      <span class="top-tools">
        ${saved === null ? "" : `<button class="round save-journey" type="button" data-act="save-route" aria-pressed="${saved}" aria-label="${saved ? "Saved: remove this journey" : "Save this journey"}" title="${saved ? "Saved journey" : "Save this journey"}">${ICON.bookmark}</button>`}
        <button class="round" type="button" data-act="close" aria-label="Close">${ICON.close}</button>
      </span>
    </div>
    <header class="tr-head">
      <h1 id="panel-title" class="vh" tabindex="-1">${esc(fromTitle)} to ${esc(destTitle)}, changing at ${esc(via)}</h1>
      ${titleBlock("", `${fromTitle} → ${destTitle}`, `1 change · via ${via}`)}
      ${rideTicket({ from: fromTitle, to: destTitle, dep: a.dep, arr: arrive, days: later, mins: c.total, km: a.km + b.km, near: "" })}
      <div class="tr-days">${c.days !== 127 ? weekHtml(c.days) : ""}<span>Leaves ${esc(fromTitle)} <b>${leavesOn(c.days)}</b></span></div>
    </header>
    <ol class="line journey" aria-label="Stops" tabindex="-1">${rows.join("")}</ol>
    ${known}
    <p class="tr-src">Times from each train's timetable; they may have changed. The change allows at least ${CHANGE_SAME_STATION} minutes (${CHANGE_ACROSS_TOWN / 60} hours across a city), but long-distance trains often run late. Check live times on <a href="https://enquiry.indianrail.gov.in/mntes/" target="_blank" rel="noopener">NTES</a> and book both trains before you travel.</p>
  </div>`;
}
