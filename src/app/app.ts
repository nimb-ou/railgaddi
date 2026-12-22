// The controller: owns what's picked (where you start, the open place or train, the filters, the
// trip being planned), turns that into map and panel updates, and keeps the address bar in step.
// Everything happens in one panel beside the map (a sheet on phones): search at the top, below it
// the places you can reach, a place, a train, a trip.
import { goodMonth, monthNow, MOODS, type Mood } from "../core/climate";
import { fmtMins, fmtTime, istWeekMinute, plural } from "../core/format";
import { onMainLine, type Network, type Place, type Train } from "../core/network";
import { worthwhile, type ArticleDetail, type GuideView, type Photo, type PlaceDetails } from "../core/places";
import { ICONIC, rankPlaces, sameTown } from "../core/rank";
import { titleOf, type Slugs } from "../core/slugs";
import { closestStation, nearestAirports, nearestStations, wholeRoad, type StationChoice, type Spot, type Spots } from "../core/spots";
import type { Stop } from "../core/tripplan";
import { ANY, arrivals, bySoonest, connections, departures, legPasses, newerBetween, reachable, type Connection, type Destination, type Filters, type Kind, type Leave, type Leg } from "../core/trips";
import { dayLabel, isoDay } from "../core/days";
import { forecast, type Forecast } from "../core/weather";
import type { RailMap, SightPin } from "../map/map";
import { exploreHtml, homeHtml, landingView, lensOf, POPULAR, type ExploreItem, type Lens } from "../ui/home";
import { journeyHtml, placeHtml, scriptLine, trainHtml, type GetHere, type PlaceTab, type StopsOpen } from "../ui/panel";
import { openPosterSheet } from "../ui/poster";
import { esc } from "../ui/esc";
import { savedHtml, type SavedPlace, type SavedRoute } from "../ui/saved";
import { spotHtml, type WayView } from "../ui/spot";
import { tripHtml } from "../ui/trip";
import { weatherHtml, weatherLine } from "../ui/weather";
import { whenHtml } from "../ui/when";
import spotsWeatherUrl from "../../data/spots-weather.json?url";
import { placeKey, routeKey, type PlaceSave, type RouteSave, type TripSave } from "../core/saves";
import { Saves } from "./saves";
import discoverUrl from "../../data/discover.json?url";
import { records, type Record as TimetableRecord } from "../core/numbers";
import { discoverHtml, noteHtml, placeFactHtml, recordsHtml, storyHtml, type DiscoverData, type RideView, type Story } from "../ui/discover";
import { SearchBox } from "../ui/search";
import { filtersOf, go, href, isDay, parse, type Route } from "./router";
import { whenIdle } from "./idle";
import { narrow, Sheet } from "./sheet";
import { hideToast, toast } from "./toast";
import { TripPlanner } from "./trip";
import { WeatherLayer } from "./weather-layer";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const LAST = "railgaddi.last"; // the station you started from last time (on this device only)
const journeyKey = (c: Connection) => c.legs.map((l) => l.train.no).join("-");
type Detail = { detail: ArticleDetail; photos: Map<string, Photo> };
type Summary = { text: string; photo: string | null; page: string };
type Open =
  | { kind: "place"; place: Place; showAll: boolean; sight: number; legs: Leg[]; allFrom?: boolean; choosing?: boolean; tab?: PlaceTab; month?: number }
  | { kind: "train"; place: Place; leg: Leg; stops: StopsOpen; journey?: Connection; fromTrip?: boolean }
  | { kind: "journey"; place: Place; conn: Connection; fromTrip?: boolean }
  | { kind: "spot"; spot: Spot; month?: number }
  | { kind: "saved"; deleting?: boolean }
  | { kind: "discover"; fact: number; cat: string }
  | { kind: "story"; story: Story };

export class App {
  private mode: "explore" | "trip" = "explore";
  private origin: Place | null = null;
  private dests = new Map<Place, Destination>();
  private reach = new Map<Place, Leg[]>();
  private filters: Filters = { ...ANY };
  private open: Open | null = null;
  private list = { withGuides: true, showAll: false, famous: false, mood: null as Mood | null, moodsOpen: false, good: false }; // famous: most to see first, not nearest
  private placeScroll = 0; // where the place panel was scrolled when a train was opened from it
  private trainPushed = false;
  private detailCache = new Map<string, Detail>();
  private titlePlace = new Map<string, Place>();

  private side = $("side");
  private panel = $("panel");
  private tip = $("tip");
  private fromBox: SearchBox;
  private toBox: SearchBox;
  private returnFocus: HTMLElement | null = null;
  private depCache = new Map<Place, Map<Place, Destination>>();
  private arrCache = new Map<Place, Map<Place, Destination>>();
  private changeCache = new Map<string, Connection[]>();
  readonly saves = new Saves();
  private discoverData: DiscoverData | null = null;
  private discoverLoad: Promise<DiscoverData | null> | null = null;
  private timetableRecords: TimetableRecord[] | null = null;
  private factAt = -1; // where the facts deck is, so it resumes there
  private codeIndex = new Map<string, number>();

  private weather: WeatherLayer;
  private sheet: Sheet;
  private trip: TripPlanner;
  private forecasts = new Map<string, Forecast | "loading" | "error">();
  private summaries = new Map<string, Summary | "loading" | null>();

  constructor(
    private net: Network,
    private guides: Map<Place, GuideView>,
    private slugs: Slugs,
    private details: PlaceDetails,
    private map: RailMap,
    private spots: Spots,
  ) {
    for (const [p, gv] of guides) if (!this.titlePlace.has(gv.title) || p.isCity) this.titlePlace.set(gv.title, p);
    for (const st of net.stations) this.codeIndex.set(st.code, st.i);

    this.sheet = new Sheet(this.side, () => this.layout());
    this.weather = new WeatherLayer(net, map, (p) => this.name(p), () => [this.origin, this.destination()], () => this.layout());
    this.trip = new TripPlanner({
      net,
      map,
      departuresFrom: (p) => this.departuresFrom(p),
      arrivalsTo: (p) => this.arrivalsTo(p),
      name: (p) => this.name(p),
      slugOf: (p) => slugs.of(p),
      photoOf: (p) => guides.get(p)?.icon ?? null,
      stopOf: (s) => this.stopOf(s),
      starts: () => this.likelyStarts(),
      saved: (key) => this.saves.has(key),
      dayWeather: (at, iso) => this.dayWeather(at, iso),
      showing: () => this.mode === "trip",
      redraw: () => this.renderPanel(false),
      changed: () => this.sync("replace"),
    });
    const onRoute = (from: Place, to: Place | Spot) => this.goBetween(from, to);

    const g = () => guides;
    const onTrain = (t: Train) => this.openTrainByNumber(t);
    this.fromBox = new SearchBox($("from-input"), $("from-list"), net, g, (p) => this.chooseFrom(p), {
      context: (p) => this.fromNote(p),
      suggestions: () => this.suggestFrom(),
      onTrain,
      spots: () => this.spots,
      onSpot: (s) => this.startNear(s),
      online: true,
      onRoute,
    });
    this.toBox = new SearchBox($("to-input"), $("to-list"), net, g, (p) => this.chooseTo(p), {
      context: (p) => this.toNote(p),
      suggestions: () => this.suggestTo(),
      onTrain,
      spots: () => this.spots,
      onSpot: (s) => this.openSpot(s, { push: true }),
      online: true,
      onRoute,
      empty: "No station, town or famous place by that name. Try another spelling?",
    });
    // typed before the timetable arrived: answer it now (not the names the page arrived with)
    for (const id of ["from-input", "to-input"]) {
      const input = $<HTMLInputElement>(id);
      if (input.value.trim() && input.value !== input.defaultValue) input.dispatchEvent(new Event("input"));
      input.addEventListener("focus", () => {
        input.select();
      });
      // typed something and left without picking: put back what's picked; emptied it: clear that end
      input.addEventListener("change", () => {
        if (input.value.trim()) return this.syncChrome(true);
        // no start any more: a place you're looking at stays, now with every way into it
        if (id === "from-input" && this.origin) {
          if (this.destination()) this.setOrigin(null, { push: true });
          else this.startOver(false);
        }
        else if (id === "to-input" && this.open && ("place" in this.open || this.open.kind === "spot")) this.closePanel({ push: true });
      });
    }
    $("route").addEventListener("submit", (e) => e.preventDefault());
    $("near-btn").addEventListener("click", () => this.nearMe());
    $("swap-btn").addEventListener("click", () => this.swap());
    $("trip-btn").addEventListener("click", () => {
      if (this.mode !== "trip") return this.setMode("trip", true);
      this.setMode("explore", false);
      this.sync("push");
    });
    this.greet();
    $("zoom-in").addEventListener("click", () => map.zoomBy(1.6));
    $("zoom-out").addEventListener("click", () => map.zoomBy(1 / 1.6));

    map.hooks = {
      // looking at the ways into a place: a click picks where you'd start from
      onPick: (p) => {
        if (this.mode === "trip") return this.trip.add({ kind: "place", place: p });
        if (this.target() && p !== this.target()) this.setOrigin(p, { push: true });
        else this.openPlace(p, { push: true });
      },
      onPickSight: (i) => this.pickSight(i, false),
      onHover: (p, x, y) => this.hover(p, x, y),
      onBackground: () => this.mode === "explore" && this.open && this.closePanel({ push: true }),
    };

    this.panel.addEventListener("click", (e) => this.onPanelClick(e));
    this.panel.addEventListener("change", (e) => this.onPanelChange(e));
    $("saved-btn").addEventListener("click", () => (this.open?.kind === "saved" ? this.closePanel({ push: true }) : this.openSaved({ push: true })));
    $("discover-btn").addEventListener("click", () =>
      this.open?.kind === "discover" || this.open?.kind === "story" ? this.closePanel({ push: true }) : this.openDiscover(null, { push: true }),
    );
    // Discover is small (~35 kB); fetch it once things are quiet, for the facts on places
    whenIdle(() => this.loadDiscover().then(() => {
      if (!this.open || this.open.kind === "place") this.renderPanel(false);
    }));
    this.saves.on(() => this.savesChanged());
    this.savesChanged();
    this.saves.init();
    // photos fade in once loaded; broken ones step aside (no inline handlers, CSP-friendly)
    this.panel.addEventListener("load", (e) => (e.target as HTMLElement).tagName === "IMG" && (e.target as HTMLElement).classList.add("in"), true);
    this.panel.addEventListener("error", (e) => (e.target as HTMLElement).tagName === "IMG" && (e.target as HTMLElement).classList.add("broken"), true);
    const brand = $("brand") as HTMLAnchorElement;
    brand.href = href({});
    brand.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // new tab: let the browser
      e.preventDefault();
      this.setMode("explore", false);
      this.startOver(false);
    });
    document.addEventListener("keydown", (e) => {
      // "/" to search, as on most sites
      if (e.key === "/" && !(document.activeElement as HTMLElement | null)?.matches("input, textarea, select") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (this.mode === "trip") this.panel.querySelector<HTMLInputElement>("#trip-input")?.focus();
        else (this.origin ? this.toBox : this.fromBox).focus();
        return;
      }
      // a place's tabs: the arrow keys move between them, as tabs do
      const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
      if (tab && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
        const tabs = [...tab.parentElement!.querySelectorAll<HTMLElement>('[role="tab"]')];
        const i = tabs.indexOf(tab);
        const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        e.preventDefault();
        tabs[next].click();
        return;
      }
      if (e.key !== "Escape" || (document.activeElement as HTMLElement | null)?.matches("input")) return;
      if (this.open?.kind === "train" || this.open?.kind === "journey") this.back();
      else if (this.open) this.closePanel({ push: true });
    });
    window.addEventListener("popstate", () => this.applyRoute(parse(), false));
    window.addEventListener("resize", () => this.settle());
  }

  // ---------------------------------------------------------------- the timetable arriving

  private waiting: (() => void) | null = null;

  /**
   * Run now if the timetable is here; otherwise once it is. The landing page doesn't wait for it,
   * so on a slow connection someone may pick a station first: say so, and carry on when it comes.
   */
  private whenReady(fn: () => void) {
    if (this.net.ready) return fn();
    this.waiting = fn; // the last thing asked for
    this.askAgain?.(); // it failed earlier: this is a reason to try once more
    this.askAgain = null;
    document.body.classList.add("waiting");
    toast("The train's pulling in… loading the timetable", 120000);
  }

  timetableReady() {
    document.body.classList.remove("waiting");
    this.depCache.clear();
    this.arrCache.clear();
    this.changeCache.clear();
    const fn = this.waiting;
    this.waiting = null;
    if (fn) {
      hideToast();
      fn();
    } else if (this.open?.kind === "spot") this.roadsReady(); // its stations: main-line ones, now they're known
    else if (!this.open || this.open.kind === "place") this.refresh(false);
  }

  /** The timetable didn't come: say so, with a way to ask again. */
  timetableFailed(again: () => void) {
    document.body.classList.remove("waiting");
    this.askAgain = again;
    toast("We couldn't load the timetable. Check your connection?", 120000, { label: "Try again", run: () => this.whenReady(this.waiting ?? (() => {})) });
  }
  private askAgain: (() => void) | null = null;

  /** The real roads to places without a station arrived: show them where they're on screen. */
  roadsReady() {
    if (this.open?.kind === "spot") {
      const s = this.open.spot;
      this.map.setSpot(s, this.spotWays(s, false).map((w) => ({ place: this.net.places.get(w.placeId)!, label: `${w.station} · ${fmtMins(w.roadMins)}` })));
      this.renderPanel(false);
    } else if (this.mode === "trip") {
      this.trip.replan();
      this.renderPanel(false);
    }
  }

  /** An address that only needs the stations: a place without a station, nowhere to start from. */
  spotOnly(r: Route) {
    return !r.origin && !!r.place && !this.slugs.find(r.place) && !!this.spotOf(r.place, r.at);
  }

  /** Put the app in the state an address describes (first load, back/forward). */
  applyRoute(r: Route, first: boolean) {
    if (!this.net.ready && (r.origin || (r.place && !this.spotOnly(r)) || r.trip || r.saved || r.discover !== undefined)) {
      return this.whenReady(() => this.applyRoute(r, first));
    }
    this.routed = true;
    // measure the panel (the sheet, on phones) before framing anything on the map: a shared link
    // to a place must show the place, not leave it under the sheet
    if (first) this.settle();
    if (first && !Object.keys(r).length && !/^\/(privacy\/?)?$/.test(location.pathname.slice(import.meta.env.BASE_URL.length - 1))) {
      this.notice("This page has left the platform.", "Search for a station or place below, or pick one to start.");
    }
    if (r.discover !== undefined) {
      // Discover leaves the map as it is: where you start stays where you start
      this.setMode("explore", false);
      this.openDiscover(r.discover || null, { push: false });
      return;
    }
    if (r.saved) {
      this.setMode("explore", false);
      this.openSaved({ push: false });
      return;
    }
    if (r.trip) {
      const missing = this.trip.load(r.trip);
      this.open = null; // back from one of its trains
      this.map.selectTrain(null);
      this.setMode("trip", false);
      if (missing.length) toast(`We couldn't find ${missing.map((m) => `“${m.replace(/-/g, " ")}”`).join(", ")}, so ${missing.length > 1 ? "they're" : "it's"} left out of the trip.`, 5000);
      return;
    }
    if (this.mode !== "explore") this.setMode("explore", false, false);
    this.filters = filtersOf(r);
    this.list.mood = r.mood ?? null;
    this.list.good = !!r.good;
    const origin = (r.origin && this.slugs.find(r.origin)) || null;
    const place = (r.place && this.slugs.find(r.place)) || null;
    const spot = !place && r.place ? this.spotOf(r.place, r.at) : null;
    // the address says what's open: don't carry the current place across (back, forward, links)
    if (origin !== this.origin) this.setOrigin(origin, { push: false, fly: !place && !spot, animate: true, keep: false });
    else this.refresh(false);
    const o = this.open;
    const here = !!(place && o && "place" in o && o.place === place);
    if (spot) {
      if (!(o?.kind === "spot" && o.spot === spot)) this.openSpot(spot, { push: false });
    } else if (place && place !== origin) {
      const conn = r.journey ? this.changesShown(place).find((c) => journeyKey(c) === r.journey) : undefined;
      if (here && !r.train && !r.journey && o!.kind !== "place") {
        this.showPlace(place); // browser back from a train or a journey: the place, where you left it
      } else if (here && conn && !r.train && o!.kind === "train" && o!.journey) {
        this.back({ push: false }); // back from one of a journey's trains
      } else {
        if (!here || o!.kind !== "place") this.openPlace(place, { push: false });
        if (conn) {
          this.openJourney(conn, { push: false });
          const leg = r.train ? conn.legs.find((l) => l.train.no === r.train) : undefined;
          if (leg) this.openTrain(leg, { push: false }, conn);
        } else {
          const leg = r.train && this.dests.get(place)?.legs.find((l) => l.train.no === r.train);
          if (leg) this.openTrain(leg, { push: false });
          else if (r.train || r.journey) {
            toast(`We don't have ${r.train ? `train ${r.train}` : "that journey"} on this route any more. Here's what runs now.`, 5000);
            this.sync("replace");
          }
        }
      }
    } else if (this.open) {
      this.closePanel({ push: false, refit: !first });
    }
    if (first) this.layout();
    const missing = (r.origin && !origin ? r.origin : null) ?? (r.place && !place && !spot ? r.place : null);
    if (missing) {
      // an old or mistyped link: say so, and show the address of what we could open
      const name = missing.replace(/-/g, " ");
      this.notice(`We couldn't find “${name}”.`, "It may have been renamed. Search for it below, or pick a station to start.");
      this.sync("replace");
    }
    this.syncChrome();
    this.describe();
  }

  /** Re-measure the UI around the map (after first paint, fonts, resizes); on the landing view, refit India. */
  settle() {
    this.map.resize(); // the window changed: know the new size before framing anything
    this.layout();
    if (!this.origin && !this.open && this.mode !== "trip") this.map.fitIndia(0);
  }

  // ---------------------------------------------------------------- explore or plan

  private setMode(mode: "explore" | "trip", push: boolean, render = true) {
    if (mode === "trip" && !this.net.ready) return this.whenReady(() => this.setMode(mode, push, render));
    const was = this.mode;
    this.mode = mode;
    $("trip-btn").setAttribute("aria-pressed", String(mode === "trip"));
    $("route").hidden = mode === "trip";
    document.body.classList.toggle("trip-mode", mode === "trip");
    if (mode === "trip") {
      if (was !== "trip") {
        this.open = null;
        this.map.select(null);
        this.map.selectTrain(null);
        this.map.showSights([]);
        this.map.setSpot(null);
        this.trip.begin(this.origin);
      }
      this.trip.replan();
      if (render) this.renderPanel(true);
      this.trip.fit();
    } else {
      this.map.setTrip(null);
      if (render && was === "trip") {
        this.refresh(false);
        this.renderPanel(true);
        if (this.origin) this.map.fitRoutes();
      }
    }
    this.layout();
    if (push) this.sync("push");
    this.describe();
  }

  // ---------------------------------------------------------------- where you start

  setOrigin(p: Place | null, o: { push: boolean; fly?: boolean; animate?: boolean; focusSearch?: boolean; keep?: boolean }) {
    if (p && !this.net.ready) return this.whenReady(() => this.setOrigin(p, o));
    // the place you were looking at stays open: now with the trains from where you start
    const keep = o.keep === false ? null : this.destination();
    this.origin = p;
    if (p) {
      this.remember(p);
      this.hint();
    }
    this.refresh(o.animate ?? true);
    // decide now, not in the next frame: a caller (a shared link) may open a place right after this
    const reopen = !!(keep && keep !== p);
    if (!reopen && this.open && this.open.kind !== "spot") this.closePanel({ push: false, refit: false });
    else if (!this.open) this.renderPanel(true);
    requestAnimationFrame(() => {
      this.layout();
      if (reopen) this.openPlace(keep!, { push: false });
      else if (this.open?.kind === "spot") this.openSpot(this.open.spot, { push: false });
      else if (p && o.fly !== false) this.map.flyToOrigin();
      else if (!p) this.map.fitIndia();
      if (o.focusSearch) this.fromBox.focus();
    });
    if (o.push) this.sync("push");
    this.describe();
  }

  /** The landing page's hello, by the time of day. */
  private greet() {
    const h = new Date().getHours();
    const when = h < 5 ? "Up late?" : h < 12 ? "Good morning!" : h < 17 ? "Good afternoon!" : "Good evening!";
    const hello = $("hello");
    hello.classList.remove("miss");
    hello.innerHTML = `<b>Welcome aboard!</b> ${when}`;
  }

  /** Something went wrong with the address: said where the landing page says hello, until the next pick. */
  private notice(head: string, then: string) {
    const hello = $("hello");
    hello.classList.add("miss");
    hello.innerHTML = `<b>${esc(head)}</b> ${esc(then)}`;
  }

  /** Back to the start: nothing picked. */
  private startOver(focus = true) {
    $("route").classList.remove("want-to");
    if (this.open) this.closePanel({ push: false, refit: false });
    this.setOrigin(null, { push: true, focusSearch: focus && !narrow() });
  }

  private chooseFrom(p: Place) {
    if (!this.net.ready) return this.whenReady(() => this.chooseFrom(p));
    if ($("hello").classList.contains("miss")) this.greet();
    if (this.mode === "trip") this.setMode("explore", false, false);
    if (p === this.destination()) this.closePanel({ push: false, refit: false }); // "from" the place you were looking at
    if (narrow()) this.sheet.expand(false); // typing raised it: show the map that just lit up
    this.setOrigin(p, { push: true });
  }

  private chooseTo(p: Place) {
    if (!this.net.ready) return this.whenReady(() => this.chooseTo(p));
    if (this.mode === "trip") this.setMode("explore", false, false);
    if (p === this.origin) {
      toast(`That's where you're starting from. Pick somewhere to go!`);
      return this.syncChrome(true);
    }
    this.openPlace(p, { push: true });
  }

  /** "Bangalore to Goa", typed whole into one field. */
  private goBetween(from: Place, to: Place | Spot) {
    this.goRoute({ origin: this.slugs.of(from), place: "anchor" in to ? this.slugs.of(to) : to.id });
  }

  /** "From Munnar": the best station near it. */
  private startNear(s: Spot) {
    const best = this.nearestFor(s);
    if (!best) return toast(`No station with trains near ${s.name}, sadly.`);
    toast(`${s.name} has no station, so we're starting you from ${this.name(best.place)}, about ${best.road.km} km away`, 4500);
    this.chooseFrom(best.place);
  }

  /** The station to start from for a place without one: the best main-line one near it. */
  private nearestFor(s: Spot) {
    return nearestStations(this.net, s, 1, (p) => this.mainLine(p))[0] ?? nearestStations(this.net, s, 1)[0];
  }

  /** From ⇄ To. */
  private swap() {
    const dest = this.destination();
    const o = this.origin;
    if (this.open?.kind === "spot") {
      // from a place without a station: from the station you'd take the road to, back to where you were
      const s = this.open.spot;
      const best = this.nearestFor(s);
      if (!best) return toast(`No station with trains near ${s.name}, sadly.`);
      toast(`${s.name} has no station, so we're starting you from ${this.name(best.place)}, about ${best.road.km} km away`, 4500);
      this.closePanel({ push: false, refit: false });
      this.setOrigin(best.place, { push: !o || o === best.place, keep: false });
      if (o && o !== best.place) this.openPlace(o, { push: true });
      return;
    }
    if (o && dest) {
      this.setOrigin(dest, { push: false, keep: false });
      this.openPlace(o, { push: true });
    } else if (o) {
      this.setOrigin(null, { push: false, keep: false });
      this.openPlace(o, { push: true });
    } else if (dest) {
      this.closePanel({ push: false, refit: false });
      this.setOrigin(dest, { push: true });
    }
  }

  /** The place whose ways in the map shows: open, with no start picked. */
  private target(): Place | null {
    return this.origin ? null : this.destination();
  }

  /** The place you're looking at, with or without a start. */
  private destination(): Place | null {
    return this.open && "place" in this.open ? this.open.place : null;
  }

  private departuresFrom(p: Place) {
    let d = this.depCache.get(p);
    if (!d) this.depCache.set(p, (d = departures(this.net, p)));
    if (this.depCache.size > 8) this.depCache.delete(this.depCache.keys().next().value!);
    return d;
  }

  private arrivalsTo(p: Place) {
    let d = this.arrCache.get(p);
    if (!d) this.arrCache.set(p, (d = arrivals(this.net, p)));
    if (this.arrCache.size > 8) this.arrCache.delete(this.arrCache.keys().next().value!);
    return d;
  }

  private name(p: Place) {
    return titleOf(p, this.guides.get(p));
  }

  /** Ways from where you start to `dest` with one change (cached per pair). */
  private changesFor(dest: Place, from = this.origin): Connection[] {
    if (!from || dest === from) return [];
    const key = `${from.id}>${dest.id}`;
    let c = this.changeCache.get(key);
    if (!c) {
      c = connections(this.departuresFrom(from), this.arrivalsTo(dest), from, dest);
      this.changeCache.set(key, c);
      if (this.changeCache.size > 30) this.changeCache.delete(this.changeCache.keys().next().value!);
    }
    return c;
  }

  /** Changes worth showing on a place: all when there's no direct train, else only much quicker ones. */
  private changesShown(dest: Place): Connection[] {
    const direct = this.dests.get(dest);
    if (!direct) return this.changesFor(dest);
    // a change only beats a direct train on long rides (and working it out takes a moment)
    if (direct.fastest < 360) return [];
    const all = this.changesFor(dest);
    const cutoff = direct.fastest * 0.8 - 60;
    return all.filter((c) => c.total < cutoff).slice(0, 3);
  }

  /** In a "from" field: how you'd get from there to where you're looking. */
  private fromNote(p: Place) {
    const dest = this.destination();
    const d = dest && this.arrivalsTo(dest).get(p);
    if (!d) return null;
    return { note: `${fmtMins(d.fastest)} to ${this.name(dest!)} · ${plural(new Set(d.legs.map((l) => l.train)).size, "direct train")}`, boost: 10 };
  }

  /** In a "to" field: how long it takes from where you start. */
  private toNote(p: Place) {
    const d = this.origin && this.departuresFrom(this.origin).get(p);
    if (!d) return null;
    return { note: `${fmtMins(d.fastest)} from ${titleOf(this.origin!, null)}`, boost: 10 };
  }

  private suggestFrom(): Place[] {
    const dest = this.destination();
    if (dest) return this.fromPlaces(dest).slice(0, 6).map((d) => d.place);
    return this.likelyStarts();
  }

  /** Where you'd set off from: where you did last time, then the biggest cities. */
  private likelyStarts(): Place[] {
    const last = this.lastOrigin();
    return [...(last ? [last] : []), ...POPULAR.map((id) => this.net.places.get(id)!).filter((p) => p && p !== last)].slice(0, 6);
  }

  private suggestTo(): Place[] {
    if (!this.origin) return [];
    return rankPlaces(this.guides, this.reach, this.origin, this.net).slice(0, 6).map((c) => c.place);
  }

  /** Places with a direct train to `dest`: cities first, then the rest, each quickest first. */
  private fromPlaces(dest: Place) {
    return [...this.arrivalsTo(dest).values()].sort((a, b) => Number(b.place.isCity) - Number(a.place.isCity) || a.fastest - b.fastest);
  }

  private getHere(dest: Place, showAll: boolean, choosing = false): GetHere | null {
    if (this.origin && this.dests.has(dest) && !choosing) return null; // the trains are right there
    const all = this.fromPlaces(dest);
    const home = this.guides.get(dest)?.title;
    const items = (showAll ? all : all.slice(0, 8)).map((d) => {
      const gv = this.guides.get(d.place);
      return {
        id: d.place.id,
        title: this.name(d.place),
        state: d.place.state,
        mins: d.fastest,
        trains: new Set(d.legs.map((l) => l.train)).size,
        href: href({ origin: this.slugs.of(d.place), place: this.slugs.of(dest) }),
        photo: gv && gv.title !== home ? gv.icon : null,
        guide: worthwhile(gv) && gv.title !== home,
      };
    });
    return { items, total: all.length, showAll, blockedFrom: this.origin ? titleOf(this.origin, null) : null, choosing };
  }

  private remember(p: Place) {
    try {
      localStorage.setItem(LAST, p.id);
    } catch {
      /* private browsing: fine */
    }
  }

  private lastOrigin(): Place | null {
    try {
      const id = localStorage.getItem(LAST);
      return (id && this.net.places.get(id)) || null;
    } catch {
      return null;
    }
  }

  /** A place worth the ride, within the filters: famous ones more likely, never the same twice running. */
  private surprise() {
    const home = this.origin ? this.guides.get(this.origin)?.title : undefined;
    const pool = [...this.reach.keys()]
      .map((p) => ({ p, gv: this.guides.get(p) }))
      .filter(({ p, gv }) => worthwhile(gv) && gv.icon && gv.title !== home && p !== this.destination() && !sameTown(this.origin, p, this.net) && this.fits(p));
    if (!pool.length) return toast("Nothing to surprise you with this close. Try a longer ride!");
    const weight = (x: (typeof pool)[number]) => Math.sqrt(1 + x.gv!.entry.appeal);
    let r = Math.random() * pool.reduce((a, x) => a + weight(x), 0);
    const pick = pool.find((x) => (r -= weight(x)) <= 0) ?? pool[0];
    this.openPlace(pick.p, { push: true });
  }

  /** Start from the station nearest you (the position never leaves this device). */
  private nearMe() {
    if (!navigator.geolocation) {
      toast("This browser won't share where you are. Type your station instead?");
      return;
    }
    const btn = $("near-btn");
    btn.classList.add("busy");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.classList.remove("busy");
        const { latitude: lat, longitude: lon } = pos.coords;
        const km = (p: Place) => {
          const dy = (p.lat! - lat) * 111;
          const dx = (p.lon! - lon) * 111 * Math.cos((lat * Math.PI) / 180);
          return Math.hypot(dx, dy);
        };
        const near = [...this.net.places.values()].filter((p) => p.halts && p.lat !== null).map((p) => ({ p, d: km(p) }));
        // within 25 km, the station most trains stop at; otherwise simply the closest
        const close = near.filter((x) => x.d < 25).sort((a, b) => b.p.halts - a.p.halts);
        const pick = close[0] ?? near.sort((a, b) => a.d - b.d)[0];
        if (!pick || pick.d > 150) {
          toast("No station within 150 km of you in our timetable. Type one in?");
          return;
        }
        toast(`Found you! Starting from ${this.name(pick.p)}, ${Math.round(pick.d)} km away`);
        this.map.setYou({ lat, lon });
        this.chooseFrom(pick.p);
      },
      () => {
        btn.classList.remove("busy");
        toast("Couldn't find you just now. Type your station instead?");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  }

  /** The fields and buttons around the panel: what they show follows what's picked. */
  private syncChrome(force = false) {
    const from = $<HTMLInputElement>("from-input");
    const to = $<HTMLInputElement>("to-input");
    const o = this.open;
    const destName = o?.kind === "spot" ? o.spot.name : this.destination() ? this.name(this.destination()!) : "";
    if (force || document.activeElement !== from) from.value = this.origin ? titleOf(this.origin, null) : "";
    if (force || document.activeElement !== to) to.value = destName;
    $("near-btn").hidden = !!this.origin;
    document.body.classList.toggle("to-mode", !!this.target());
    $("discover-btn").setAttribute("aria-pressed", String(o?.kind === "discover" || o?.kind === "story"));
    $("saved-btn").setAttribute("aria-pressed", String(o?.kind === "saved"));
  }

  private setFilters(f: Filters, settled: boolean) {
    this.filters = f;
    this.refresh(true);
    if (settled) {
      this.map.fitRoutes();
      this.sync("replace");
    }
  }

  /**
   * Recompute what the map shows: the places reachable from where you start (under the filters),
   * or, with only a destination open, the places with a direct train to it.
   */
  private refresh(animate: boolean, render = true) {
    const now = istWeekMinute();
    const target = this.target();
    const hub = this.origin ?? target;
    this.dests = this.origin ? this.departuresFrom(this.origin) : target ? this.arrivalsTo(target) : new Map();
    const { trains, byPlace } = reachable(this.dests, this.origin ? this.filters : ANY, now);
    this.reach = byPlace;
    this.reachTrains = trains.size;
    const reach = [...byPlace].map(([place, legs]) => ({ place, mins: Math.min(...legs.map((l) => l.dur)) }));
    this.map.setOrigin(hub, trains, reach, animate, !this.origin && !!target);
    const ranked = rankPlaces(this.guides, hub ? byPlace : null, hub, this.net);
    this.map.setCandidates(this.origin ? [...ranked.filter((c) => this.fits(c.place)), ...this.hillPhotos()] : ranked);
    this.syncChrome();
    if (render && this.mode === "explore" && (!this.open || this.open.kind === "place")) this.renderPanel(false);
    this.weather.paint();
  }
  private reachTrains = 0;

  /** A place passes the mood and the "good this month" lens (always, with neither on). */
  private fits(p: Place) {
    const { mood, good } = this.list;
    if (!mood && !good) return true;
    const gv = this.guides.get(p);
    if (good && !goodMonth(gv?.entry.w, monthNow())) return false;
    if (mood === "city") return p.isCity || (!!gv && this.titlePlace.get(gv.title)?.isCity === true);
    if (mood) return !!gv && ((gv.entry.m ?? 0) & MOODS[mood].bit) !== 0;
    return true;
  }

  /** The route geometry arrived: redraw lines along the track. */
  networkDetailed() {
    this.map.refreshNetwork();
    this.refresh(false);
    if (this.mode === "trip") this.trip.draw();
  }

  // ---------------------------------------------------------------- the panel

  openPlace(p: Place, o: { push: boolean }) {
    if (!this.net.ready) return this.whenReady(() => this.openPlace(p, o));
    if (p === this.origin) return;
    if (this.mode === "trip") this.setMode("explore", false, false);
    if (!this.open) this.returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    this.tip.hidden = true;
    const before = this.target();
    this.open = { kind: "place", place: p, showAll: false, sight: -1, legs: [] };
    this.map.setSpot(null);
    this.map.select(p);
    this.map.selectTrain(null);
    this.map.showSights([]);
    this.map.setSelectedTitle(this.name(p));
    this.map.hintJourney(this.origin && !this.dests.has(p) ? this.changesFor(p)[0]?.legs ?? [] : []);
    // no start picked: the map turns to show every way into this place
    if (!this.origin) this.refresh(before !== p, false);
    this.renderPanel(true);
    this.syncChrome();
    if (narrow()) this.sheet.expand(false); // half the screen for the place, half for the map
    if (this.origin) this.map.focusOn(p);
    else requestAnimationFrame(() => this.map.fitCore());
    if (o.push) this.sync("push");
    this.describe();
  }

  private openTrain(leg: Leg, o: { push: boolean }, journey?: Connection, fromTrip = false) {
    if (!fromTrip && (!this.open || !("place" in this.open))) return;
    if (this.open?.kind === "place") this.placeScroll = this.panel.querySelector(".panel-scroll")?.scrollTop ?? 0;
    this.trainPushed = o.push;
    const place = fromTrip && !journey ? this.net.placeOf[leg.train.st[leg.to]] : (this.open as { place: Place }).place;
    this.open = { kind: "train", place, leg, stops: { before: false, after: false }, journey, fromTrip };
    this.map.selectTrain(leg);
    this.map.showSights([]);
    this.renderPanel(true);
    this.map.focusLeg(leg);
    if (o.push) this.sync("push");
    this.describe();
  }

  /** One journey with a change: both trains, the change between them, drawn on the map. */
  private openJourney(conn: Connection, o: { push: boolean }, fromTrip = false) {
    if (!fromTrip && (!this.open || !("place" in this.open))) return;
    if (this.open?.kind === "place") this.placeScroll = this.panel.querySelector(".panel-scroll")?.scrollTop ?? 0;
    this.trainPushed = o.push;
    const last = conn.legs[1];
    const place = fromTrip ? this.net.placeOf[last.train.st[last.to]] : (this.open as { place: Place }).place;
    this.open = { kind: "journey", place, conn, fromTrip };
    this.map.selectJourney(conn.legs);
    this.map.showSights([]);
    this.renderPanel(true);
    this.map.focusLeg(conn.legs);
    if (o.push) this.sync("push");
    this.describe();
  }

  private back(o = { push: true }) {
    if (this.open?.kind !== "train" && this.open?.kind !== "journey") return;
    if (o.push && this.trainPushed) {
      history.back(); // we came from the place: step back rather than stacking another entry
      return;
    }
    if (this.open.kind === "train" && this.open.journey) {
      this.open = { kind: "journey", place: this.open.place, conn: this.open.journey, fromTrip: this.open.fromTrip };
      this.trainPushed = !!this.open.fromTrip; // the journey has a step of its own; its trains, from a trip, don't
      this.map.selectJourney(this.open.conn.legs);
      this.renderPanel(true);
      this.map.focusLeg(this.open.conn.legs);
      if (o.push) this.sync("push");
      this.describe();
      return;
    }
    if (this.open.fromTrip) {
      this.open = null;
      this.map.selectTrain(null);
      this.setMode("trip", false);
      return;
    }
    this.showPlace(this.open.place);
    if (o.push) this.sync("push");
  }

  /** Back to a place's own view from one of its trains or journeys, scrolled where you left it. */
  private showPlace(place: Place) {
    this.map.selectTrain(null);
    this.open = { kind: "place", place, showAll: false, sight: -1, legs: [] };
    this.renderPanel(true, this.placeScroll);
    this.placeScroll = 0;
    this.map.focusOn(place);
    this.describe();
  }

  // ---------------------------------------------------------------- places without a station

  /** A place without a station from an address: our list, or one found online (its position rides along). */
  private spotOf(slug: string, at?: string): Spot | null {
    const s = this.spots.find(slug);
    if (s) return s;
    if (!at) return null;
    const [lat, lon] = at.split(",").map(Number);
    const name = slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return this.spots.adopt({ id: "", name, state: "", lat, lon, pop: 0, popShown: false, aka: [], local: "", roads: null, fromSearch: true }, (x) => !!this.slugs.find(x));
  }

  private stopOf(slug: string): Stop | null {
    const p = this.slugs.find(slug);
    if (p) return { kind: "place", place: p };
    const [name, at] = slug.split("@");
    const s = this.spotOf(name, at?.replace("_", ","));
    return s ? { kind: "spot", spot: s } : null;
  }

  /** A place found online gets an address of its own for this visit. */
  private keep(s: Spot) {
    return s.fromSearch && !s.id ? this.spots.adopt(s, (x) => !!this.slugs.find(x)) : s;
  }

  openSpot(spot: Spot, o: { push: boolean }) {
    if (this.mode === "trip") return this.trip.add({ kind: "spot", spot: this.keep(spot) });
    const s = this.keep(spot);
    if (!this.open) this.returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    this.open = { kind: "spot", spot: s };
    this.map.select(null);
    this.map.selectTrain(null);
    this.map.showSights([]);
    this.map.hintJourney([]);
    // the ways with a change take a moment to work out: show the direct ones first
    const ways = this.spotWays(s, false);
    this.spotQuick = s;
    this.map.setSpot(s, ways.map((w) => ({ place: this.net.places.get(w.placeId)!, label: `${w.station} · ${fmtMins(w.roadMins)}` })));
    if (narrow()) this.sheet.expand(false);
    this.map.focusPoints([s], ways.map((w) => this.net.places.get(w.placeId)!).filter(Boolean), 16);
    this.loadSummary(s);
    this.renderPanel(true);
    if (this.origin) {
      whenIdle(() => {
        if (this.spotQuick !== s) return;
        this.spotQuick = null;
        if (this.open?.kind === "spot" && this.open.spot === s) this.renderPanel(false);
      }, 400);
    } else this.spotQuick = null;
    this.syncChrome();
    if (o.push) this.sync("push");
    this.describe();
  }

  private spotQuick: Spot | null = null; // a place without a station just opened: its ways with a change come next

  /** The stations to take a train to for a place without one; from where you start, the whole way, quickest first. */
  private spotWays(s: { lat: number; lon: number; roads?: Spot["roads"] }, withChanges = true, accept?: (p: Place) => boolean): WayView[] {
    const origin = this.origin;
    // a hill railway's halts (Joginder Nagar for Kasol) aren't where anyone changes to the road:
    // main-line stations, unless there are none
    const main = nearestStations(this.net, s, 4, accept ?? ((p) => this.mainLine(p)));
    const ways = (main.length ? main : nearestStations(this.net, s, 4, accept)).map((c): WayView => {
      let train: WayView["train"] = null;
      if (origin && origin !== c.place) {
        const d = this.departuresFrom(origin).get(c.place);
        if (d) train = { mins: d.fastest, trains: new Set(d.legs.map((l) => l.train)).size };
        else if (withChanges || this.changeCache.has(`${origin.id}>${c.place.id}`)) {
          const best = this.changesFor(c.place, origin)[0];
          if (best) train = { mins: best.total, trains: 0, change: this.name(best.via) };
        }
      } else if (origin === c.place) train = { mins: 0, trains: 0 };
      return {
        station: titleOf(c.place, null), // the name on the ticket: Angamali, not Kalady
        code: this.net.stations[c.place.anchor].code,
        placeId: c.place.id,
        href: href({ origin: origin ? this.slugs.of(origin) : undefined, place: this.slugs.of(c.place) }),
        roadKm: c.road.km,
        roadMins: c.road.mins,
        train,
        total: origin ? (train ? train.mins + (train.mins ? 30 : 0) + c.road.mins : null) : null,
      };
    });
    if (origin) ways.sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity));
    return origin ? ways.filter((w) => w.total !== null).concat(ways.filter((w) => w.total === null)) : ways;
  }

  /** The nearest station by road to a place without one. */
  private nearestTo(s: Spot) {
    const c = closestStation(this.net, s, (p) => this.mainLine(p)) ?? closestStation(this.net, s, undefined, 2);
    return c && { station: titleOf(c.place, null), km: c.road.km };
  }

  /** Does any train other than a hill railway's toy train stop here? */
  private mainLine(p: Place) {
    return onMainLine(this.net, p);
  }

  /**
   * No direct train from where you start (Darjeeling from Mysuru): the way most people go, a
   * train to a main-line station near it and then the road, when that beats any change of trains.
   */
  private roadWays(place: Place): WayView[] {
    if (!this.origin || place.lat === null || place.lon === null) return [];
    const ways = this.spotWays({ lat: place.lat, lon: place.lon }, true, (p) => p !== place && p.halts >= 6 && this.mainLine(p))
      .filter((w) => w.total !== null && w.train && w.train.mins > 0);
    const best = this.changesShown(place)[0]?.total ?? Infinity;
    if (!ways.length || ways[0].total! >= best) return [];
    return ways.filter((w) => w.total! <= ways[0].total! * 1.4 + 120).slice(0, 3); // not the long way round
  }

  private spotsWeather: ([string, number | null, number[], number?] | null)[] | null = null;
  private spotsWeatherAsked = false;

  /** The usual weather of a place without a station (its file is fetched the first time). */
  private spotWhen(s: Spot, month?: number) {
    if (!this.spotsWeather) {
      if (this.spotsWeatherAsked) return "";
      this.spotsWeatherAsked = true;
      fetch(spotsWeatherUrl)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((d) => {
          this.spotsWeather = d;
          if (this.open?.kind === "spot" || (!this.open && this.origin && this.list.mood === "hills")) this.renderPanel(false);
        })
        .catch(() => {
          this.spotsWeatherAsked = false; // asked for again the next time it's needed
          if (!this.open && this.list.mood === "hills") toast("Couldn't load the hill towns without a station. Check your connection?", 6000, { label: "Try again", run: () => this.renderPanel(false) });
        });
      return "";
    }
    const w = this.spotsWeather[this.spots.list.indexOf(s)];
    if (!w) return "";
    const now = monthNow();
    return whenHtml(w[0], w[2], "est", month ?? now, now, s.name, w[1] ?? undefined);
  }

  /** A short description and a photo, from Wikipedia (only the place's name is sent). */
  private loadSummary(s: Spot) {
    if (this.summaries.has(s.id)) return;
    this.summaries.set(s.id, "loading");
    const done = (v: Summary | null) => {
      this.summaries.set(s.id, v);
      if (this.open?.kind === "spot" && this.open.spot === s) this.renderPanel(false);
      else if (!this.open && this.origin && this.list.mood === "hills" && v?.photo) this.redrawSoon(); // its photo, in the list
    };
    const q = `${s.name} ${s.state.replace("Keralam", "Kerala")}`.trim(); // its articles still say Kerala
    fetch(`https://en.wikipedia.org/w/rest.php/v1/search/page?${new URLSearchParams({ q, limit: "3" })}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d: { pages?: { key: string; title: string }[] } | null) => {
        // the article named for the place (not a list, not a district of the same name first)
        const first = s.name.toLowerCase().split(/[\s(]/)[0];
        const page = d?.pages?.find((p) => p.title.toLowerCase().includes(first));
        if (!page) return done(null);
        const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.key)}`);
        if (!r.ok) return done(null);
        const sum = (await r.json()) as { extract?: string; thumbnail?: { source: string }; originalimage?: { source: string; width: number }; content_urls?: { desktop: { page: string } }; type?: string };
        if (sum.type === "disambiguation" || !sum.extract) return done(null);
        // Wikimedia serves thumbnails in a few standard widths only: 960 is sharp in the panel
        const photo = sum.thumbnail?.source ? sum.thumbnail.source.replace(/\/\d+px-/, "/960px-") : null;
        done({ text: sum.extract, photo: photo && sum.originalimage && sum.originalimage.width <= 960 ? sum.originalimage.source : photo, page: sum.content_urls?.desktop.page ?? `https://en.wikipedia.org/wiki/${page.key}` });
      })
      .catch(() => done(null));
  }

  // ---------------------------------------------------------------- saved, discover

  /** Saved: the bucket list, routes and trips, and the account that keeps them. */
  private openSaved(o: { push: boolean }) {
    if (!this.net.ready) return this.whenReady(() => this.openSaved(o));
    if (this.mode === "trip") this.setMode("explore", false, false);
    if (!this.open) this.returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    this.open = { kind: "saved" };
    this.map.select(null);
    this.map.selectTrain(null);
    this.map.showSights([]);
    this.map.setSpot(null);
    this.renderPanel(true);
    this.syncChrome();
    if (o.push) this.sync("push");
    this.describe();
  }

  private savedView() {
    const places: SavedPlace[] = this.saves.live("place").map((s) => {
      const d = s.data as PlaceSave;
      const p = this.slugs.find(d.slug);
      const spot = p ? null : this.spots.find(d.slug);
      const gv = p ? this.guides.get(p) : undefined;
      const reach = p && this.origin ? this.departuresFrom(this.origin).get(p) : undefined;
      return {
        key: s.key,
        slug: d.slug,
        title: p ? this.name(p) : d.title,
        state: p?.state ?? d.state ?? "",
        photo: gv?.icon ?? null,
        href: p || spot ? href({ origin: this.origin ? this.slugs.of(this.origin) : undefined, place: d.slug }) : null,
        note: reach ? `${fmtMins(reach.fastest)} from ${titleOf(this.origin!, null)}` : spot ? "No station: see the ways there" : "",
      };
    });
    const routes: SavedRoute[] = this.saves.live("route").map((s) => {
      const d = s.data as RouteSave;
      const a = this.slugs.find(d.from);
      const b = this.slugs.find(d.to);
      const direct = a && b ? this.departuresFrom(a).get(b) : undefined;
      const note = d.journey
        ? `With one change · trains ${d.journey.replace("-", " and ")}`
        : direct
          ? `${fmtMins(direct.fastest)} · ${plural(new Set(direct.legs.map((l) => l.train)).size, "direct train")}`
          : "No direct train: open for ways with a change";
      return { key: s.key, from: a ? titleOf(a, null) : d.fromTitle, to: b ? this.name(b) : d.toTitle, note, href: a && b ? href({ origin: d.from, place: d.to, journey: d.journey }) : null };
    });
    const trips: SavedRoute[] = this.saves.live("trip").map((s) => {
      const d = s.data as TripSave;
      const nights = d.nights.reduce((a, b) => a + b, 0);
      return { key: s.key, from: d.title, to: "", note: `${plural(d.stops.length, "stop")}${nights ? ` · ${plural(nights, "night")}` : ""}${d.date ? ` · from ${dayLabel(d.date)}` : ""}`, href: href({ trip: { stops: d.stops, nights: d.nights, date: d.date, picks: d.picks } }) };
    });
    const ideas = places.length || routes.length || trips.length ? [] : this.homeView().ideas;
    return { places, routes: [...trips, ...routes], account: this.saves.account, canSignIn: !!this.saves.clientId, deleting: this.open?.kind === "saved" && !!this.open.deleting, ideas };
  }

  /** The save for the route from where you start to `place` (and the journey, if it's one). */
  private routeSave(place: Place, conn?: Connection): { key: string; kind: "route"; data: RouteSave } {
    const data: RouteSave = {
      from: this.slugs.of(this.origin!),
      to: this.slugs.of(place),
      fromTitle: titleOf(this.origin!, null),
      toTitle: this.name(place),
      ...(conn ? { journey: journeyKey(conn) } : {}),
    };
    return { key: routeKey(data), kind: "route", data };
  }

  /** Saves changed (here, in another tab, or from the account): the heart's count, and the panel. */
  private savesChanged() {
    const n = this.saves.live().length;
    const count = $("saved-count");
    count.hidden = !n;
    count.textContent = n > 99 ? "99+" : String(n);
    const btn = $("saved-btn");
    btn.classList.toggle("has", n > 0);
    btn.setAttribute("aria-label", n ? `Saved: ${plural(n, "item")}` : "Saved");
    const k = this.open?.kind;
    if (k === "saved" || k === "place" || k === "journey" || k === "spot" || this.mode === "trip") this.renderPanel(false);
  }

  private loadDiscover() {
    this.discoverLoad ??= fetch(discoverUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<DiscoverData>;
      })
      .then((d) => (this.discoverData = d))
      .catch(() => {
        this.discoverLoad = null; // try again next time
        return null;
      });
    return this.discoverLoad;
  }

  /** Discover (journeys, facts, records), or one journey's story. */
  private async openDiscover(slug: string | null, o: { push: boolean }) {
    if (!this.net.ready) return this.whenReady(() => this.openDiscover(slug, o));
    const d = await this.loadDiscover();
    if (!d) return toast("Couldn't load the stories. Check your connection?", 6000, { label: "Try again", run: () => this.openDiscover(slug, o) });
    if (this.mode === "trip") this.setMode("explore", false, false);
    if (!this.open) this.returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const story = slug ? d.stories.find((s) => s.slug === slug) : undefined;
    if (slug && !story) toast("That story isn't here any more.");
    // a fact at random, unless the page arrived with one drawn in: don't change it under someone's eyes
    if (this.factAt < 0) this.factAt = this.panel.hasAttribute("data-drawn") ? 0 : Math.floor(Math.random() * d.facts.length);
    const cat = this.open?.kind === "discover" ? this.open.cat : "All";
    this.open = story ? { kind: "story", story } : { kind: "discover", fact: this.factAt, cat };
    this.map.select(null);
    this.map.selectTrain(null);
    this.map.showSights([]);
    this.map.setSpot(null);
    this.renderPanel(true);
    this.syncChrome();
    if (o.push) this.sync("push");
    this.describe();
  }

  private placeOfCode(code: string) {
    const i = this.codeIndex.get(code);
    return i === undefined ? null : this.net.placeOf[i];
  }

  /** A story's rides, resolved to places and how long they take. */
  private rideViews(s: Story): RideView[] {
    return s.rides.flatMap((r, i) => {
      const a = this.placeOfCode(r.from);
      const b = this.placeOfCode(r.to);
      if (!a || !b) return [];
      const d = this.departuresFrom(a).get(b);
      const legs = r.train ? d?.legs.filter((l) => l.train.no === r.train) : d?.legs;
      const note = legs?.length
        ? r.train
          ? `${legs[0].train.no} ${legs[0].train.name} · ${fmtMins(legs[0].dur)}`
          : `${fmtMins(Math.min(...legs.map((l) => l.dur)))} · ${plural(new Set(legs.map((l) => l.train)).size, "direct train")}`
        : "With one change";
      return [{ label: r.label, note, i, href: href({ origin: this.slugs.of(a), place: this.slugs.of(b), train: legs?.length && r.train ? r.train : undefined }) }];
    });
  }

  /** The facts about a set of stations (a place, a story's rides). */
  private factsAt(codes: string[], max: number) {
    const want = new Set(codes);
    return (this.discoverData?.facts ?? []).filter((f) => f.stations?.some((c) => want.has(c))).slice(0, max);
  }

  /** Discover's fact, changed in place: drawing the whole panel again re-decodes every story's photo. */
  private swapFact(o: { fact: number; cat: string }) {
    const d = this.discoverData;
    const fig = this.panel.querySelector<HTMLElement>('section[aria-labelledby="facts-h"] .note');
    if (!d || !fig) return this.renderPanel(false);
    const facts = o.cat === "All" ? d.facts : d.facts.filter((f) => f.cat === o.cat);
    const f = facts[((o.fact % facts.length) + facts.length) % facts.length];
    // the figure stays (it's the live region that announces the new fact); its inside changes
    const t = document.createElement("template");
    t.innerHTML = noteHtml(f, d.facts.indexOf(f) + 1, d.facts.length, true);
    fig.innerHTML = t.content.firstElementChild!.innerHTML;
  }

  private placeFact(p: Place) {
    const f = this.factsAt(p.stations.map((s) => this.net.stations[s].code), 1)[0];
    return f ? placeFactHtml(f, this.discoverData!.facts.indexOf(f) + 1, this.discoverData!.facts.length) : "";
  }

  /** A train found by number or name: its whole run, from its first station to its last. */
  private openTrainByNumber(t: Train) {
    const a = this.net.placeOf[t.st[0]];
    let b = this.net.placeOf[t.st[t.st.length - 1]];
    for (let j = t.st.length - 2; b === a && j > 0; j--) b = this.net.placeOf[t.st[j]]; // a round trip: its far end
    this.goRoute({ origin: this.slugs.of(a), place: this.slugs.of(b), train: t.no });
  }

  /** Follow a link inside the app to a route. */
  private goRoute(r: Route) {
    this.applyRoute({ ...r, within: this.filters.within, leave: this.filters.leave, kind: this.filters.kind }, false);
    this.sync("push");
  }

  closePanel(o: { push: boolean; refit?: boolean }) {
    const was = this.open;
    const wasTarget = this.target();
    this.open = null;
    this.map.select(null);
    this.map.selectTrain(null);
    this.map.showSights([]);
    this.map.setSpot(null);
    this.map.hintJourney([]);
    if (wasTarget) this.refresh(false, false); // leaving the ways into a place: back to the whole country
    this.renderPanel(true);
    this.syncChrome();
    if (o.refit !== false && was && ("place" in was || was.kind === "spot")) {
      if (this.origin) this.map.fitRoutes();
      else this.map.fitIndia();
    }
    // keyboard users land back where they were
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back?.isConnected && back.offsetParent !== null) back.focus({ preventScroll: true });
    if (o.push) this.sync("push");
    this.describe();
  }

  /** A place's "when to go": the month strip, with numbers once its details have arrived. */
  private whenFor(gv: GuideView | null, place: Place, month?: number) {
    const w = gv?.entry.w;
    if (!gv || !w) return "";
    const d = this.detailCache.get(gv.title)?.detail;
    const now = monthNow();
    return whenHtml(w, d?.c ?? null, d?.cs ?? "est", month ?? now, now, this.name(place), gv.entry.e);
  }

  /** The forecast for the day you'd get in, `inMins` from now, if the week's forecast is here. */
  private arrivalWeather(lat: number | null, lon: number | null, inMins: number) {
    if (lat === null || lon === null) return "";
    const f = this.forecasts.get(`${lat.toFixed(2)},${lon.toFixed(2)}`);
    if (!f || f === "loading" || f === "error") return "";
    const iso = isoDay(new Date(Date.now() + inMins * 60_000));
    const day = f.days.find((d) => d.date === iso);
    return day ? weatherLine(day) : "";
  }

  private detailFailed = new Set<string>(); // guides that didn't arrive, until asked for again
  private detailFor(gv: GuideView | null, place: Place): Detail | "loading" | "error" | null {
    if (!gv) return null;
    const hit = this.detailCache.get(gv.title);
    if (hit) return hit;
    if (this.detailFailed.has(gv.title)) return "error";
    this.details
      .get(gv.title)
      .then((d) => {
        if (!d) return;
        this.detailCache.set(gv.title, d);
        if (this.open?.kind === "place" && this.open.place === place) this.renderPanel(false);
      })
      .catch(() => {
        this.detailFailed.add(gv.title);
        if (this.open?.kind === "place" && this.open.place === place) this.renderPanel(false);
      });
    return "loading";
  }

  // ---------------------------------------------------------------- weather

  /** A place's weather for its panel: what's known now, and a fetch if nothing is. */
  private weatherAt(lat: number | null, lon: number | null, where: string, stillHere: () => boolean) {
    if (lat === null || lon === null) return "";
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const hit = this.forecasts.get(key);
    if (hit) return weatherHtml(hit, where);
    this.forecasts.set(key, "loading");
    forecast(lat, lon, 7)
      .then((f) => this.forecasts.set(key, f))
      .catch(() => this.forecasts.set(key, "error"))
      .finally(() => stillHere() && this.renderPanel(false));
    return weatherHtml("loading", where);
  }

  /** The forecast for one day at a stop of a trip, as a line; asked for (16 days of it) the first time. */
  private dayWeather(at: { lat: number; lon: number }, iso: string) {
    const key = `${at.lat.toFixed(2)},${at.lon.toFixed(2)}:16`;
    const f = this.forecasts.get(key);
    if (!f) {
      this.forecasts.set(key, "loading");
      forecast(at.lat, at.lon, 16)
        .then((x) => this.forecasts.set(key, x))
        .catch(() => this.forecasts.set(key, "error"))
        .finally(() => this.mode === "trip" && this.renderPanel(false));
      return "";
    }
    if (f === "loading" || f === "error") return "";
    const d = f.days.find((x) => x.date === iso);
    return d ? weatherLine(d) : "";
  }

  // ---------------------------------------------------------------- drawing the panel

  private renderPanel(fresh: boolean, scrollTo?: number) {
    // a link's view drawn into the page at build time stays until the address has been applied
    if (!this.routed && this.panel.hasAttribute("data-drawn")) return;
    const o = this.open;
    const scroller = () => this.panel.querySelector<HTMLElement>(".panel-scroll");
    const keep = fresh ? 0 : scroller()?.scrollTop ?? 0;
    // the same place drawn again (its guide arrived, something was saved): keep the photo that's
    // already showing, rather than loading and fading it in again
    const shot = fresh && !this.panel.hasAttribute("data-drawn") ? null : this.panel.querySelector<HTMLElement>(".shot[data-key]");
    const focused = !fresh && document.activeElement instanceof HTMLInputElement && this.panel.contains(document.activeElement) ? document.activeElement.id : "";
    // photos already on screen stay on screen when the panel is drawn again (no second fade-in)
    const shown = fresh ? null : new Set([...this.panel.querySelectorAll<HTMLImageElement>("img.in")].map((i) => i.src));
    if (this.mode === "trip" && o?.kind !== "train" && o?.kind !== "journey") {
      this.panel.dataset.view = "trip";
      this.panel.innerHTML = tripHtml(this.trip.view());
      const input = this.panel.querySelector<HTMLInputElement>("#trip-input");
      if (input) {
        new SearchBox(input, this.panel.querySelector<HTMLUListElement>("#trip-list")!, this.net, () => this.guides, (p) => this.trip.add({ kind: "place", place: p }), {
          spots: () => this.spots,
          onSpot: (s) => this.trip.add({ kind: "spot", spot: this.keep(s) }),
          online: true,
          suggestions: () => (this.trip.stops.length ? this.suggestTo() : this.likelyStarts()),
        });
      }
    } else if (!o) {
      if (this.origin) {
        this.panel.dataset.view = "explore";
        const exploreList = this.exploreItems(this.list.withGuides, this.list.famous && this.list.withGuides);
        this.panel.innerHTML = exploreHtml({
          from: titleOf(this.origin, null),
          places: this.reach.size,
          trains: this.reachTrains,
          items: exploreList,
          showAll: this.list.showAll,
          withGuides: this.list.withGuides,
          famous: this.list.famous || this.list.mood === "hills",
          kind: this.filters.kind ?? "all",
          within: this.filters.within,
          leave: this.filters.leave,
          noneLeave: !this.dests.size,
          mood: this.list.mood,
          moodsOpen: this.list.moodsOpen,
          good: this.list.good,
          month: monthNow(),
        });
        if (this.list.mood === "hills") {
          const shown = this.list.showAll ? exploreList : exploreList.slice(0, 6);
          for (const it of shown) {
            const s = !this.net.places.has(it.id) ? this.spots.list.find((x) => x.id === it.id) : undefined;
            if (s && !this.summaries.has(s.id)) this.loadSummary(s);
          }
        }
      } else {
        this.panel.dataset.view = "home";
        this.panel.innerHTML = homeHtml(this.homeView());
      }
    } else if (o.kind === "train") {
      const gv = this.guides.get(o.place) ?? null;
      const gets = this.net.placeOf[o.leg.train.st[o.leg.to]];
      this.panel.dataset.view = "train";
      this.panel.innerHTML = trainHtml(this.net, o.leg, o.fromTrip || o.journey ? titleOf(gets, null) : titleOf(o.place, gv), o.stops, o.journey ? "The journey" : o.fromTrip ? "Your trip" : undefined);
    } else if (o.kind === "journey") {
      this.panel.dataset.view = "train";
      this.panel.innerHTML = o.fromTrip
        ? journeyHtml(this.net, o.conn, titleOf(this.net.placeOf[o.conn.legs[0].train.st[o.conn.legs[0].from]], null), this.name(o.place), this.name(o.conn.via), null, "Your trip")
        : journeyHtml(this.net, o.conn, titleOf(this.origin!, null), this.name(o.place), this.name(o.conn.via), this.saves.has(this.routeSave(o.place, o.conn).key));
    } else if (o.kind === "spot") {
      this.panel.dataset.view = "spot";
      const s = o.spot;
      this.panel.innerHTML = spotHtml({
        spot: s,
        from: this.origin ? titleOf(this.origin, null) : null,
        ways: this.spotWays(s, this.spotQuick !== s),
        nearest: this.nearestTo(s),
        airports: nearestAirports(this.spots.airports, s, 2).map((a) => ({ code: a.airport.iata, name: a.airport.name, km: a.road.km, mins: a.road.mins })),
        summary: this.summaries.get(s.id) ?? null,
        weather: this.weatherAt(s.lat, s.lon, s.name, () => this.open?.kind === "spot" && this.open.spot === s),
        saved: this.saves.has(placeKey(s.id)),
        when: this.spotWhen(s, o.month),
        height: this.spotsWeather?.[this.spots.list.indexOf(s)]?.[1] ?? null,
        road: this.origin ? wholeRoad(this.net, this.origin, s) : null,
        back: this.origin ? `From ${titleOf(this.origin, null)}` : "Home",
      });
      const gh = this.panel.querySelector<HTMLInputElement>("#gh-input");
      if (gh) new SearchBox(gh, this.panel.querySelector<HTMLUListElement>("#gh-list")!, this.net, () => this.guides, (p) => this.setOrigin(p, { push: true }), { suggestions: () => this.suggestFrom() });
    } else if (o.kind === "discover") {
      this.panel.dataset.view = "discover";
      // the records (at the bottom) take a moment to work out: Discover shows first, they follow
      if (!this.timetableRecords) {
        setTimeout(() => {
          this.timetableRecords ??= records(this.net);
          const ol = this.open?.kind === "discover" ? this.panel.querySelector(".records") : null;
          if (ol) ol.innerHTML = recordsHtml(this.timetableRecords);
        }, 60);
      }
      this.panel.innerHTML = discoverHtml(this.discoverData!, { fact: o.fact, cat: o.cat, records: this.timetableRecords ?? [], storyHref: (st) => href({ discover: st.slug }) });
    } else if (o.kind === "story") {
      this.panel.dataset.view = "story";
      const codes = o.story.rides.flatMap((r) => [r.from, r.to]);
      this.panel.innerHTML = storyHtml(o.story, this.rideViews(o.story), this.factsAt(codes, 6), this.discoverData!.facts);
    } else if (o.kind === "saved") {
      this.panel.dataset.view = "saved";
      this.panel.innerHTML = savedHtml(this.savedView());
      const gsi = this.panel.querySelector<HTMLElement>("#gsi-button");
      if (gsi) this.saves.renderSignIn(gsi, document.documentElement.dataset.theme === "night", (m) => toast(m));
    } else {
      const now = istWeekMinute();
      const gv = this.guides.get(o.place) ?? null;
      const legs = this.dests.get(o.place)?.legs ?? [];
      o.legs = bySoonest(legs, now); // the panel numbers trains in this order
      this.panel.dataset.view = "place";
      const place = o.place;
      this.panel.innerHTML = placeHtml({
        net: this.net,
        place,
        gv,
        detail: this.detailFor(gv, place),
        origin: this.origin,
        legs,
        passes: (l) => legPasses(l, this.filters, now),
        now,
        showAllTrains: o.showAll,
        activeSight: o.sight,
        nearby: (gv?.nearby ?? []).map((t) => {
          const p = this.titlePlace.get(t);
          const ix = p ? this.guides.get(p) : undefined;
          return { title: t, href: p ? href({ origin: this.origin ? this.slugs.of(this.origin) : undefined, place: this.slugs.of(p) }) : null, photo: ix?.icon ?? null };
        }),
        newer: this.origin ? newerBetween(this.net, this.origin, place) : [],
        getHere: this.getHere(place, !!o.allFrom, !!o.choosing),
        changes: this.origin ? this.changesShown(place) : [],
        roadWays: this.origin && !legs.length ? this.roadWays(place) : [],
        name: (p) => this.name(p),
        saved: { place: this.saves.has(placeKey(this.slugs.of(place))), route: !!this.origin && this.saves.has(this.routeSave(place).key) },
        fact: this.placeFact(place),
        weather: this.weatherAt(gv?.entry.ll?.[0] ?? place.lat, gv?.entry.ll?.[1] ?? place.lon, this.name(place), () => this.open?.kind === "place" && this.open.place === place),
        tab: o.tab ?? null,
        back: this.origin ? `From ${titleOf(this.origin, null)}` : "Home",
        when: this.whenFor(gv, place, o.month),
        arrivalWeather: (inMins) => this.arrivalWeather(gv?.entry.ll?.[0] ?? place.lat, gv?.entry.ll?.[1] ?? place.lon, inMins),
      });
      const gh = this.panel.querySelector<HTMLInputElement>("#gh-input");
      if (gh) {
        new SearchBox(gh, this.panel.querySelector<HTMLUListElement>("#gh-list")!, this.net, () => this.guides, (p) => this.chooseFrom(p), {
          context: (p) => this.fromNote(p),
          suggestions: () => this.suggestFrom(),
        });
      }
    }
    document.body.dataset.view = this.panel.dataset.view ?? ""; // phones fold the chrome away around a place, a train
    const again = shot && this.panel.querySelector<HTMLElement>(`.shot[data-key="${CSS.escape(shot.dataset.key!)}"]`);
    if (again) again.replaceWith(shot);
    for (const im of this.panel.querySelectorAll<HTMLImageElement>("img:not(.in)")) {
      if (shown?.has(im.src) || (im.complete && im.naturalWidth > 0)) im.classList.add("in");
    }
    // the open tab stays in sight in its scrolling row
    const row = this.panel.querySelector<HTMLElement>(".pills");
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (row && tab && tab.offsetLeft + tab.offsetWidth > row.clientWidth - 30) row.scrollLeft = tab.offsetLeft - 30;
    const s = scroller();
    // a new view rises in; the landing panel the page arrived with is drawn again in place
    if (s && fresh && !this.panel.hasAttribute("data-drawn")) s.classList.add("enter");
    this.panel.removeAttribute("data-drawn");
    if (s && !fresh) s.scrollTop = keep;
    else if (s && scrollTo) s.scrollTop = scrollTo;
    // a train opens at its top: its name and times first (the stops before yours are folded
    // away, so your boarding station is just below)
    if (focused) this.panel.querySelector<HTMLInputElement>(`#${focused}`)?.focus({ preventScroll: true });
    else if (fresh && !narrow()) this.panel.querySelector<HTMLElement>("#panel-title")?.focus({ preventScroll: true });
  }

  private homeView() {
    const short = (this.discoverData?.facts ?? []).filter((f) => f.text.length <= 150);
    this.homeFact ??= short.length ? short[Math.floor(Math.random() * short.length)].text : null;
    return landingView({ net: this.net, guides: this.guides, slugOf: (p) => this.slugs.of(p), spots: this.spots, titlePlace: this.titlePlace, link: href, last: this.lastOrigin(), fact: this.homeFact });
  }
  private homeFact: string | null = null;
  private routed = false; // the page's address has been applied once

  /** The train that makes a place fit the lens: "22:30 → 06:10 · Udyan Express". */
  private lensNote(legs: Leg[]) {
    const l = legs.reduce((a, b) => (b.dur < a.dur ? b : a));
    const name = l.train.name.length > 30 ? l.train.no : l.train.name;
    return `${fmtTime(l.dep)} → ${fmtTime(l.train.arr[l.to] % 1440)} · ${name}`;
  }

  private exploreItems(withGuides: boolean, famous = false): ExploreItem[] {
    const lens: Lens = lensOf(this.filters.within, this.filters.leave);
    // your own city's guide isn't somewhere to go: its stations are listed, without its photo
    const home = this.guides.get(this.origin!)?.title;
    const rows = new Map<string, ExploreItem & { city: boolean }>();
    for (const [place, legs] of this.reach) {
      const gv = this.guides.get(place) ?? null;
      if (withGuides && (!worthwhile(gv) || gv.title === home || sameTown(this.origin, place, this.net))) continue;
      if (!this.fits(place)) continue;
      const item = {
        appeal: gv ? gv.entry.appeal + (ICONIC.includes(gv.title) ? 60 : 0) : 0,
        id: place.id,
        title: titleOf(place, gv),
        state: place.state,
        mins: Math.min(...legs.map((l) => l.dur)),
        trains: new Set(legs.map((l) => l.train)).size,
        photo: gv && gv.title !== home ? gv.icon : null,
        guide: worthwhile(gv) && gv.title !== home,
        href: href({ origin: this.slugs.of(this.origin!), place: this.slugs.of(place) }),
        city: place.isCity,
        note: lens === "overnight" || lens === "weekend" ? this.lensNote(legs) : undefined,
      };
      // with guides: one row per guide, at the city's own station if it has one, else the nearest
      const key = withGuides ? gv!.title : place.id;
      const prev = rows.get(key);
      if (!prev || (item.city && !prev.city) || (item.city === prev.city && item.mins < prev.mins)) rows.set(key, item);
    }
    const rows2: ExploreItem[] = [...rows.values()];
    if (withGuides && this.list.mood === "hills") {
      rows2.push(...this.hillTowns(new Set(rows2.map((r) => r.title))));
      famous = true;
    }
    return famous ? rows2.sort((a, b) => b.appeal - a.appeal || a.mins - b.mins) : rows2.sort((a, b) => a.mins - b.mins);
  }

  private hillNear = new Map<object, StationChoice[]>();
  private redrawing = false;

  /** Draw the panel again once, after a burst of things arriving (photos for a list). */
  private redrawSoon() {
    if (this.redrawing) return;
    this.redrawing = true;
    setTimeout(() => {
      this.redrawing = false;
      if (!this.open && this.origin) this.renderPanel(false);
    }, 250);
  }

  /** Hill towns with a station no direct train reaches (Ooty, Shimla): on the map too, when the hills are what you want. */
  private hillPhotos() {
    if (this.list.mood !== "hills") return [];
    return this.hillTowns(new Set()).flatMap((it) => {
      const place = this.net.places.get(it.id);
      return place ? [{ place, title: it.title, photo: it.photo, mins: it.mins, score: it.appeal }] : [];
    });
  }

  /** A place without a station's photo for a list row, from its Wikipedia summary (asked for once). */
  private spotThumb(s: Spot) {
    const sum = this.summaries.get(s.id);
    if (sum === undefined) return undefined;
    return sum && sum !== "loading" && sum.photo ? sum.photo.replace(/\/960px-/, "/120px-") : undefined;
  }

  /**
   * Hill towns with no station of their own (Shimla is a toy-train ride, Mussoorie and Nainital
   * none at all): the train you'd ride, within the filters, to the main-line station nearest each,
   * then the road. Their heights come with the places-without-a-station weather file.
   */
  private hillTowns(listed: Set<string>): ExploreItem[] {
    if (!this.spotsWeather) {
      this.spotWhen(this.spots.list[0]); // fetches the file, and draws the list again when it's here
      return [];
    }
    const out: ExploreItem[] = [];
    const month = monthNow();
    /** The quickest way in: a train (within the filters) to a main-line station near, then the road. */
    const wayIn = (key: object, at: { lat: number; lon: number; roads?: Spot["roads"] }, self?: Place) => {
      let near = this.hillNear.get(key);
      if (!near) this.hillNear.set(key, (near = nearestStations(this.net, at, 3, (p) => p !== self && this.mainLine(p))));
      let best: { c: StationChoice; legs: Leg[]; total: number } | null = null;
      for (const c of near) {
        const legs = this.reach.get(c.place);
        if (!legs?.length || sameTown(this.origin, c.place, this.net)) continue;
        const total = Math.min(...legs.map((l) => l.dur)) + 30 + c.road.mins;
        if (!best || total < best.total) best = { c, legs, total };
      }
      return best;
    };
    // a hill town on a toy-train line from the station (Shimla from Kalka): the toy train is the way up
    const toyLinks = (a: Place, z: Place) =>
      a.stations.some((i) => this.net.trainsAt[i].some((t) => this.net.trains[t].type === "Toy" && z.stations.some((j) => this.net.trains[t].st.includes(j))));
    const via = (b: { c: StationChoice }, to?: Place) =>
      to && toyLinks(b.c.place, to)
        ? `Train to ${titleOf(b.c.place, null)}, then the toy train, or ${fmtMins(b.c.road.mins)} by road`
        : `Train to ${titleOf(b.c.place, null)}, then ${fmtMins(b.c.road.mins)} by road`;
    // hill towns with a station no direct train reaches from here (Shimla: only the toy train from Kalka)
    for (const [p, gv] of this.guides) {
      if (!((gv.entry.m ?? 0) & MOODS.hills.bit) || this.reach.has(p) || listed.has(gv.title) || !worthwhile(gv)) continue;
      if (this.list.good && !goodMonth(gv.entry.w, month)) continue;
      const ll = gv.entry.ll ?? (p.lat !== null && p.lon !== null ? [p.lat, p.lon] : null);
      if (!ll) continue;
      const b = wayIn(p, { lat: ll[0], lon: ll[1] }, p);
      if (!b) continue;
      listed.add(gv.title);
      out.push({
        id: p.id, title: gv.title, state: p.state, mins: b.total, trains: new Set(b.legs.map((l) => l.train)).size,
        photo: gv.icon, guide: true, appeal: gv.entry.appeal + (ICONIC.includes(gv.title) ? 60 : 0),
        href: href({ origin: this.slugs.of(this.origin!), place: this.slugs.of(p) }), note: via(b, p),
      });
    }
    // and hill towns with no station at all, the ones with a travel guide of their own
    this.spots.list.forEach((s, i) => {
      const w = this.spotsWeather![i];
      if (!w || (w[1] ?? 0) < 1000 || !(w[3] || s.pop === 0) || listed.has(s.name) || listed.has(s.name.split(", ")[0])) return;
      if (this.list.good && !goodMonth(w[0], month)) return;
      const b = wayIn(s, s);
      if (!b) return;
      listed.add(s.name);
      out.push({
        id: s.id, title: s.name, state: s.state, mins: b.total, trains: new Set(b.legs.map((l) => l.train)).size,
        photo: null, guide: true, appeal: 30 + Math.log10(Math.max(10, s.pop)) * 3,
        href: href({ origin: this.slugs.of(this.origin!), place: s.id }), note: via(b), img: this.spotThumb(s),
      });
    });
    return out;
  }

  // ---------------------------------------------------------------- clicks in the panel

  private onPanelChange(e: Event) {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLSelectElement && el.dataset.sort !== undefined) {
      this.list.famous = el.value === "famous";
      this.list.showAll = false;
      this.renderPanel(false);
      this.panel.querySelector<HTMLElement>("select[data-sort]")?.focus({ preventScroll: true });
      return;
    }
    if (el instanceof HTMLSelectElement && el.dataset.f) {
      const v = el.value;
      const f = { ...this.filters };
      if (el.dataset.f === "kind") f.kind = v as Kind;
      if (el.dataset.f === "within") f.within = v === "Infinity" ? Infinity : Number(v);
      if (el.dataset.f === "leave") f.leave = v as Leave;
      this.list.showAll = false;
      this.setFilters(f, true);
      this.panel.querySelector<HTMLElement>(`select[data-f="${el.dataset.f}"]`)?.focus({ preventScroll: true });
    }
    if (el instanceof HTMLInputElement && el.id === "trip-date" && isDay(el.value)) this.trip.setDate(el.value);
  }

  private onPanelClick(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el) return;
    const o = this.open;
    const act = el.dataset.act!;
    const plainClick = !(e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0);
    if (act === "nav" || act === "goto") {
      // an in-app link: follow it without a page load, keep real hrefs for sharing and crawlers
      if (!plainClick) return;
      e.preventDefault();
      const r = parse(new URL((el as HTMLAnchorElement).href));
      if (act === "goto" || r.trip || r.discover !== undefined) return this.goRoute(r);
      const p = r.place ? this.slugs.find(r.place) : null;
      if (!p) return this.goRoute(r);
      const from = r.origin ? this.slugs.find(r.origin) : this.origin;
      if (from !== this.origin || r.journey) this.goRoute(r); // a saved route: its start, its place, its journey
      else this.openPlace(p, { push: true });
      return;
    }
    if (act === "from") {
      // "start from here" (a popular place, or one in the ways-in list)
      if (!plainClick) return;
      e.preventDefault();
      const p = this.net.places.get(el.dataset.id!);
      if (p) this.chooseFrom(p);
      return;
    }
    if (act === "way") {
      if (!plainClick) return;
      e.preventDefault();
      const p = this.net.places.get(el.dataset.id!);
      if (p && p !== this.origin) this.openPlace(p, { push: true });
      return;
    }
    if (this.trip.click(act, el.dataset)) return;
    switch (act) {
      case "guide-again": {
        const gv = o?.kind === "place" ? this.guides.get(o.place) : undefined;
        if (gv) this.detailFailed.delete(gv.title);
        this.renderPanel(false);
        break;
      }
      case "within": {
        const w = el.dataset.v === "Infinity" ? Infinity : Number(el.dataset.v);
        const leave = this.filters.leave === "overnight" || this.filters.leave === "weekend" ? "any" : this.filters.leave;
        this.list.showAll = false;
        this.setFilters({ ...this.filters, within: w, leave }, true);
        this.panel.querySelector<HTMLElement>(`[data-act="within"][data-v="${el.dataset.v}"]`)?.focus({ preventScroll: true });
        break;
      }
      case "lens": {
        const l = el.dataset.lens as Exclude<Lens, null>;
        const on = lensOf(this.filters.within, this.filters.leave) === l;
        const f: Filters = { ...this.filters };
        if (on) {
          if (l === "quick") f.within = Infinity;
          else f.leave = "any";
        } else if (l === "quick") {
          f.within = 240;
          f.leave = "any";
        } else {
          f.leave = l;
          f.within = Infinity;
        }
        this.list.showAll = false;
        this.setFilters(f, true);
        this.panel.querySelector<HTMLElement>(`[data-act="lens"][data-lens="${l}"]`)?.focus({ preventScroll: true });
        break;
      }
      case "good":
        this.list.good = !this.list.good;
        this.list.showAll = false;
        this.refresh(false);
        this.sync("replace");
        this.panel.querySelector<HTMLElement>(`[data-act="good"]`)?.focus({ preventScroll: true });
        break;
      case "moods":
        this.list.moodsOpen = !this.list.moodsOpen;
        this.renderPanel(false);
        this.panel.querySelector<HTMLElement>(`[data-act="moods"]`)?.focus({ preventScroll: true });
        break;
      case "mood": {
        const m = el.dataset.mood as Mood;
        this.list.mood = this.list.mood === m ? null : m;
        this.list.moodsOpen = false; // picked: the button says which, and the places follow at once
        this.list.showAll = false;
        this.refresh(false);
        this.sync("replace");
        this.panel.querySelector<HTMLElement>(`[data-act="moods"]`)?.focus({ preventScroll: true });
        break;
      }
      case "month":
        if (o?.kind === "place" || o?.kind === "spot") {
          o.month = Number(el.dataset.m);
          this.renderPanel(false);
          this.panel.querySelector<HTMLElement>(`[data-act="month"][data-m="${o.month}"]`)?.focus({ preventScroll: true });
        }
        break;
      case "tab":
        if (o?.kind === "place") {
          o.tab = el.dataset.tab as PlaceTab;
          this.renderPanel(false);
          this.panel.querySelector<HTMLElement>(`[data-act="tab"][data-tab="${o.tab}"]`)?.focus({ preventScroll: true });
        }
        break;
      case "near":
        this.nearMe();
        break;
      case "ask-to":
        $("route").classList.add("want-to");
        this.toBox.focus();
        break;
      case "close":
        if (o) this.closePanel({ push: true });
        break;
      case "plan":
        this.setMode("trip", true);
        break;
      case "surprise":
        this.surprise();
        break;
      case "reset":
        this.list.showAll = false;
        this.list.mood = null;
        this.list.good = false;
        this.list.withGuides = true;
        this.setFilters({ ...ANY }, true);
        break;
      case "share":
        if (o?.kind === "place") this.sharePoster(o.place);
        else this.share();
        break;
      case "fact-next":
      case "fact-prev":
        if (o?.kind === "discover") {
          o.fact += act === "fact-next" ? 1 : -1;
          this.factAt = o.fact;
          this.swapFact(o);
          this.panel.querySelector<HTMLElement>(`[data-act=${act}]`)?.focus({ preventScroll: true });
        }
        break;
      case "fact-cat":
        if (o?.kind === "discover") {
          o.cat = el.dataset.cat ?? "All";
          o.fact = 0;
          for (const b of this.panel.querySelectorAll<HTMLElement>("[data-act=fact-cat]")) b.setAttribute("aria-pressed", String(b.dataset.cat === o.cat));
          this.swapFact(o);
        }
        break;
      case "story":
      case "discover":
        if (!plainClick) return;
        e.preventDefault();
        this.openDiscover(act === "story" ? el.dataset.slug! : null, { push: true });
        break;
      case "ride":
        if (o?.kind === "story") {
          if (!plainClick) return;
          e.preventDefault();
          this.goRoute(parse(new URL((el as HTMLAnchorElement).href)));
        }
        break;
      case "record": {
        const rec = this.timetableRecords?.[Number(el.dataset.i)];
        if (rec?.train) {
          const { train, from, to } = rec.train;
          this.goRoute({ origin: this.slugs.of(this.net.placeOf[train.st[from]]), place: this.slugs.of(this.net.placeOf[train.st[to]]), train: train.no });
        } else if (rec?.place) this.goRoute({ origin: this.origin ? this.slugs.of(this.origin) : undefined, place: this.slugs.of(rec.place) });
        break;
      }
      case "save-place":
        if (o?.kind === "place") {
          const on = this.saves.toggle({ key: placeKey(this.slugs.of(o.place)), kind: "place", data: { slug: this.slugs.of(o.place), title: this.name(o.place), state: o.place.state } });
          toast(on ? `Yay! ${this.name(o.place)} is on your bucket list` : `Off the bucket list`, 2400, on ? { label: "Open Saved", run: () => this.openSaved({ push: true }) } : undefined);
        }
        break;
      case "save-spot":
        if (o?.kind === "spot") {
          const s = o.spot;
          const on = this.saves.toggle({ key: placeKey(s.id), kind: "place", data: { slug: s.id, title: s.name, state: s.state } });
          toast(on ? `Yay! ${s.name} is on your bucket list` : `Off the bucket list`, 2400, on ? { label: "Open Saved", run: () => this.openSaved({ push: true }) } : undefined);
        }
        break;
      case "save-route":
        if ((o?.kind === "place" || o?.kind === "journey") && this.origin) {
          const on = this.saves.toggle(this.routeSave(o.place, o.kind === "journey" ? o.conn : undefined));
          toast(on ? "Route saved. Off you go!" : "Route removed", 2400, on ? { label: "Open Saved", run: () => this.openSaved({ push: true }) } : undefined);
        }
        break;
      case "unsave": {
        const item = this.saves.live().find((x) => x.key === el.dataset.key);
        if (item) this.saves.toggle(item);
        break;
      }
      case "sign-out":
        this.saves.signOut().then(() => toast("Signed out. What you saved stays on this device."));
        break;
      case "delete-account":
      case "delete-no":
        if (o?.kind === "saved") {
          o.deleting = act === "delete-account";
          this.renderPanel(false);
          this.panel.querySelector<HTMLElement>(o.deleting ? '[data-act="delete-no"]' : '[data-act="delete-account"]')?.focus({ preventScroll: true });
        }
        break;
      case "delete-yes":
        if (o?.kind === "saved") o.deleting = false;
        this.saves.deleteAccount().then((ok) => toast(ok ? "Account deleted" : "Couldn't delete it just now. Try again."));
        break;
      case "journey":
        if (o?.kind === "place") {
          const c = this.changesShown(o.place)[Number(el.dataset.i)];
          if (c) this.openJourney(c, { push: true });
        }
        break;
      case "journey-train":
        if (o?.kind === "journey") this.openTrain(o.conn.legs[Number(el.dataset.k)], { push: !o.fromTrip }, o.conn, o.fromTrip);
        break;
      case "stops":
        if (o?.kind === "train") {
          const side = el.dataset.side as "before" | "after";
          o.stops[side] = true;
          this.renderPanel(false);
          this.panel.querySelector<HTMLElement>(".line")?.focus({ preventScroll: true }); // the button that had focus is gone
        }
        break;
      case "back":
        this.back();
        break;
      case "leg":
        if (o?.kind === "place") {
          const leg = o.legs[Number(el.dataset.i)];
          if (leg) this.openTrain(leg, { push: true });
        }
        break;
      case "all-trains":
        if (o?.kind === "place") {
          o.showAll = true;
          this.renderPanel(false);
        }
        break;
      case "sight":
        this.pickSight(Number(el.dataset.i), true);
        break;
      case "sights-map":
        if (o?.kind === "place") {
          o.sight = -1;
          this.showSights(o.place, -1, true);
        }
        break;
      case "change-from":
        if (o?.kind === "place") {
          o.choosing = true;
          this.renderPanel(false);
          const gh = this.panel.querySelector<HTMLElement>(".get-here");
          gh?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
          this.panel.querySelector<HTMLInputElement>("#gh-input")?.focus({ preventScroll: true });
        }
        break;
      case "gh-all":
        if (o?.kind === "place") {
          o.allFrom = true;
          this.renderPanel(false);
        }
        break;
      case "from-here":
        if (o?.kind === "place") this.setOrigin(o.place, { push: true });
        break;
      case "list-more":
        this.list.showAll = true;
        this.renderPanel(false);
        break;
      case "list-guides":
      case "list-all":
        this.list.withGuides = act === "list-guides";
        this.list.showAll = false;
        this.renderPanel(false);
        break;
      case "trip-train": {
        const ride = this.trip.plan?.legs[Number(el.dataset.leg)]?.ride;
        if (ride?.kind === "direct") this.openTrain(ride.leg, { push: true }, undefined, true);
        else if (ride) this.openJourney(ride.conn, { push: true }, true);
        break;
      }
      case "trip-save":
        if (this.trip.stops.length >= 2) {
          const on = this.saves.toggle(this.trip.save());
          toast(on ? "Trip saved. Pack your bags!" : "Trip removed", 2400, on ? { label: "Open Saved", run: () => this.openSaved({ push: true }) } : undefined);
        }
        break;
    }
  }

  private pickSight(i: number, fly: boolean) {
    if (this.open?.kind !== "place") return;
    const o = this.open;
    if (!document.getElementById(`sight-${i}`)) {
      o.tab = "sights";
      this.renderPanel(false);
    }
    o.sight = o.sight === i && fly ? -1 : i;
    for (const s of this.panel.querySelectorAll<HTMLElement>(".sight")) {
      const on = Number(s.dataset.i) === o.sight;
      s.classList.toggle("active", on);
      s.setAttribute("aria-pressed", String(on));
    }
    if (o.sight >= 0) {
      this.showSights(o.place, o.sight, fly);
      document.getElementById(`sight-${o.sight}`)?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    }
  }

  private showSights(p: Place, active: number, fly: boolean) {
    const gv = this.guides.get(p);
    const d = gv && this.detailCache.get(gv.title);
    if (!d) return;
    const pins: SightPin[] = d.detail.sights
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.ll)
      .map(({ s, i }) => ({ i, name: s.n, lat: s.ll![0], lon: s.ll![1], photo: s.img ? d.photos.get(s.img) ?? null : null }));
    if (!pins.length) return;
    this.map.showSights(pins, active);
    if (fly) this.map.focusSights(pins, pins.find((x) => x.i === active));
  }

  // ---------------------------------------------------------------- small things

  private hover(p: Place | null, x: number, y: number) {
    const gv = p ? this.guides.get(p) : undefined;
    if (gv) this.details.prefetch(gv.title);
    if (!p || narrow()) {
      this.tip.hidden = true;
      return;
    }
    const legs = this.reach.get(p);
    const target = this.target();
    const mins = legs?.length ? fmtMins(Math.min(...legs.map((l) => l.dur))) : "";
    const line = this.mode === "trip"
      ? "Click to add to your trip"
      : target && legs?.length
        ? `${mins} to ${this.name(target)} · click to start here`
        : this.origin && legs?.length
          ? `${mins} · ${plural(legs.length, "train")}`
          : p.state || "";
    this.tip.innerHTML = `<b>${esc(titleOf(p, gv))}</b><span>${esc(line)}</span>`;
    this.tip.hidden = false;
    const r = this.tip.getBoundingClientRect();
    this.tip.style.left = `${Math.min(x + 16, window.innerWidth - r.width - 8)}px`;
    this.tip.style.top = `${y + 18 + r.height > window.innerHeight ? y - r.height - 12 : y + 18}px`;
  }

  /** Sharing a place: its travel poster, with the link. */
  private sharePoster(p: Place) {
    const gv = this.guides.get(p) ?? null;
    const d = this.dests.get(p);
    const title = this.name(p);
    const line = this.origin && d
      ? `${fmtMins(d.fastest)} from ${titleOf(this.origin, null)}`
      : `direct from ${plural(this.arrivalsTo(p).size, "place")}`;
    openPosterSheet(
      {
        title,
        script: gv?.featured ? "" : scriptLine(p).split("  ·  ").pop() ?? "",
        state: p.state,
        line,
        photo: (gv?.icon && (gv.icon.w ?? 0) >= 800 ? gv.icon : gv?.banner ?? gv?.icon) ?? null,
        url: location.href,
      },
      (t) => toast(t),
    );
  }

  private async share() {
    const url = location.href;
    const title = document.title;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast("Link copied. Send it to the gang!");
    } catch (err) {
      if ((err as DOMException)?.name !== "AbortError") toast("Couldn't share from here. Copy the link from the address bar instead.");
    }
  }

  /** Theme changed: repaint what's coloured outside the canvas. */
  refreshColors() {
    this.weather.paint();
  }

  private hint() {
    const KEY = "railgaddi.hinted";
    const seen = () => {
      try {
        return !!localStorage.getItem(KEY);
      } catch {
        return false;
      }
    };
    if (seen()) return;
    setTimeout(() => {
      // only while the map is what you're looking at, and only once
      if (this.open || !this.origin || seen() || this.mode !== "explore") return;
      toast(narrow() ? "Tap a photo on the map to peek inside" : "Click a photo on the map, or a place in the list, to peek inside", 5000);
      try {
        localStorage.setItem(KEY, "1");
      } catch {
        /* then it may show again next time */
      }
    }, 2600);
  }

  private sync(mode: "push" | "replace") {
    if (this.mode === "trip") {
      // a trip's address is the trip's, with one of its trains open too: a step of its own, so Back returns to it
      const r = this.trip.route();
      if (mode === "push" && href(r) === location.pathname + location.search) history.pushState(null, "", href(r));
      else go(r, mode);
      return;
    }
    const o = this.open;
    if (o?.kind === "discover" || o?.kind === "story") {
      go({ discover: o.kind === "story" ? o.story.slug : "" }, mode);
      return;
    }
    if (o?.kind === "saved") return go({ saved: true }, mode);
    const place = o && "place" in o ? o.place : null;
    const spot = o?.kind === "spot" ? o.spot : null;
    go(
      {
        origin: this.origin ? this.slugs.of(this.origin) : undefined,
        place: place ? this.slugs.of(place) : spot ? spot.id : undefined,
        at: spot?.fromSearch ? `${spot.lat.toFixed(3)},${spot.lon.toFixed(3)}` : undefined,
        train: o?.kind === "train" ? o.leg.train.no : undefined,
        journey: o?.kind === "journey" ? journeyKey(o.conn) : o?.kind === "train" && o.journey ? journeyKey(o.journey) : undefined,
        within: this.filters.within,
        leave: this.filters.leave,
        kind: this.filters.kind,
        mood: this.origin ? this.list.mood ?? undefined : undefined,
        good: this.origin ? this.list.good || undefined : undefined,
      },
      mode,
    );
  }

  /** Title and description for the current view (tabs, history, link previews). */
  private describe() {
    const o = this.open;
    const from = this.origin ? titleOf(this.origin, null) : null;
    let title = "Railgaddi · Every place a direct train can take you";
    if (o?.kind === "saved") title = "Saved places, routes and trips · Railgaddi";
    else if (this.mode === "trip" && o?.kind !== "train" && o?.kind !== "journey") title = this.trip.stops.length ? `Trip: ${this.trip.title()} · Railgaddi` : "Plan a trip by train · Railgaddi";
    else if (o?.kind === "train") title = `${o.leg.train.no} ${o.leg.train.name} · ${fmtTime(o.leg.dep)} · Railgaddi`;
    else if (o?.kind === "discover") title = "Stories from the rails: journeys and facts from India's railways · Railgaddi";
    else if (o?.kind === "story") title = `${o.story.title} · Railgaddi`;
    else if (o?.kind === "journey") title = `${from && !o.fromTrip ? `${from} to ` : "To "}${this.name(o.place)} with one change at ${this.name(o.conn.via)} · Railgaddi`;
    else if (o?.kind === "spot") title = `${o.spot.name} by train${from ? ` from ${from}` : ""}: the nearest stations · Railgaddi`;
    else if (o?.kind === "place") {
      const name = titleOf(o.place, this.guides.get(o.place));
      title = from ? `${name} by train from ${from} · Railgaddi` : `${name} by train: direct from ${plural(this.reach.size, "station")} · Railgaddi`;
    } else if (from) title = `Trains from ${from}: ${plural(this.reach.size, "station")} without changing · Railgaddi`;
    document.title = title;
  }

  // ---------------------------------------------------------------- layout, and the sheet on phones

  private layout() {
    const rects: DOMRect[] = [this.side.getBoundingClientRect(), $("map-tools").getBoundingClientRect()];
    this.map.setSafeRects(rects.filter((r) => r.width && r.height));
    const tools = $("map-tools").getBoundingClientRect();
    if (narrow()) {
      this.map.setInsets({ top: Math.max(16, tools.bottom + 8), right: 8, bottom: window.innerHeight - this.sheet.top + 8, left: 8 });
    } else {
      const side = this.side.getBoundingClientRect();
      // the map's buttons sit top right (none showing: nothing to keep clear)
      this.map.setInsets({ top: 24, right: tools.width ? Math.max(24, window.innerWidth - tools.left + 8) : 24, bottom: 24, left: side.right + 24 });
    }
  }
}
