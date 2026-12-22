// The trip being planned: its stops, the first day, and how each stretch is done. Works out the
// plan, draws it on the map, and says what the panel should show; the App owns the panel itself.
import { dayAfter, dayLabel, daysBetween, isoDay, weekday } from "../core/days";
import { fmtTime } from "../core/format";
import type { Network, Place } from "../core/network";
import type { Photo } from "../core/places";
import { tripKey, type TripSave } from "../core/saves";
import { planTrip, stopLatLon, stopName, type Plan, type PlanTools, type Stop, type TripStop } from "../core/tripplan";
import type { Leg } from "../core/trips";
import type { RailMap } from "../map/map";
import { searchField } from "../ui/field";
import type { TripStopView, TripView } from "../ui/trip";
import type { Route } from "./router";
import { toast } from "./toast";

/** Trips to start from, for an empty planner. Only the stops: the trains are worked out like any other's. */
const READY: { title: string; note: string; stops: string[]; nights: number[] }[] = [
  { title: "The Golden Triangle", note: "Delhi, Agra, Jaipur", stops: ["delhi", "agra", "jaipur", "delhi"], nights: [0, 1, 2, 0] },
  { title: "Ruins, then the beach", note: "Bengaluru, Hampi, Goa", stops: ["bengaluru", "hampi", "goa"], nights: [0, 2, 3] },
  { title: "Up to the tea hills", note: "Chennai, Madurai, Munnar, Kochi", stops: ["chennai", "madurai", "munnar", "kochi"], nights: [0, 1, 2, 1] },
];
const MOST = 12;

export interface TripHost extends PlanTools {
  net: Network;
  map: RailMap;
  name: (p: Place) => string;
  slugOf: (p: Place) => string;
  photoOf: (p: Place) => Photo | null;
  stopOf: (slug: string) => Stop | null;
  starts: () => Place[]; // likely places to set off from
  saved: (key: string) => boolean;
  /** The forecast for a day at a place, as a line, or "" (asks for it, then redraws, if it isn't here). */
  dayWeather: (at: { lat: number; lon: number }, iso: string) => string;
  showing: () => boolean;
  redraw: () => void;
  changed: () => void; // the address should follow
}

const sameStop = (a: Stop, b: Stop) => (a.kind === "place" ? b.kind === "place" && a.place === b.place : b.kind === "spot" && a.spot === b.spot);

export class TripPlanner {
  stops: TripStop[] = [];
  private date = "";
  private picks: string[] = [];
  plan: Plan | null = null;

  constructor(private host: TripHost) {}

  // ---------------------------------------------------------------- in and out of an address

  /** Set the trip from an address; says which of its stops we don't know. */
  load(r: NonNullable<Route["trip"]>): string[] {
    const missing: string[] = [];
    this.stops = r.stops.flatMap((slug, i): TripStop[] => {
      const stop = this.host.stopOf(slug);
      if (!stop) missing.push(slug);
      return stop ? [{ stop, nights: r.nights[i] ?? 0 }] : [];
    });
    this.date = r.date || this.date || this.soon();
    this.picks = missing.length ? [] : r.picks ?? []; // a stop gone: the picks no longer line up
    return missing;
  }

  route(): Route {
    return { trip: { stops: this.slugs(), nights: this.stops.map((s) => s.nights), date: this.date, picks: this.picks } };
  }

  save(): { key: string; kind: "trip"; data: TripSave } {
    const picks = this.picks.some(Boolean) ? { picks: this.stops.slice(1).map((_, i) => this.picks[i] ?? "") } : {};
    const data: TripSave = { title: this.title(), stops: this.slugs(), nights: this.stops.map((s) => s.nights), date: this.date, ...picks };
    return { key: tripKey(data), kind: "trip", data };
  }

  title() {
    return this.stops.map((s) => stopName(s.stop, this.host.name)).join(" → ");
  }

  private slugs() {
    return this.stops.map((s) => {
      if (s.stop.kind === "place") return this.host.slugOf(s.stop.place);
      const { id, fromSearch, lat, lon } = s.stop.spot;
      return fromSearch ? `${id}@${lat.toFixed(3)}_${lon.toFixed(3)}` : id; // not in our list: say where it is
    });
  }

  // ---------------------------------------------------------------- changing it

  /** Opened with nothing in it: begin from where you were looking. */
  begin(from: Place | null) {
    if (!this.stops.length && from) this.stops.push({ stop: { kind: "place", place: from }, nights: 0 });
    this.date ||= this.soon();
  }

  private soon() {
    return dayAfter(isoDay(), 7 * 1440);
  }

  add(stop: Stop) {
    const last = this.stops[this.stops.length - 1];
    if (last && sameStop(last.stop, stop)) return toast("That's already your last stop!");
    if (this.stops.length >= MOST) return toast("Twelve stops is the most a trip can take. That's a proper grand tour!");
    // a stop you stay at: two nights unless you say otherwise (the first is where you set off)
    if (this.stops.length > 1) last.nights ||= 2;
    this.stops.push({ stop, nights: this.stops.length ? 2 : 0 });
    this.update(true);
  }

  setDate(iso: string) {
    this.date = iso;
    this.update();
  }

  /** A button in the planner. Returns false when it isn't one of these. */
  click(act: string, d: DOMStringMap): boolean {
    const i = Number(d.i);
    if (act === "trip-idea") {
      const stop = this.host.stopOf(d.slug!);
      if (stop) this.add(stop);
    } else if (act === "trip-ready") {
      const r = READY[i];
      this.load({ stops: r.stops, nights: r.nights, date: this.date });
      this.update(true);
    } else if (act === "trip-nights") {
      const s = this.stops[i];
      if (!s) return true;
      s.nights = Math.max(0, Math.min(30, s.nights + Number(d.d)));
      this.update();
    } else if (act === "trip-move" || act === "trip-remove") {
      if (act === "trip-remove") this.stops.splice(i, 1);
      else {
        const j = i + Number(d.d);
        if (!this.stops[i] || !this.stops[j]) return true;
        [this.stops[i], this.stops[j]] = [this.stops[j], this.stops[i]];
      }
      if (this.stops[0]) this.stops[0].nights = 0;
      this.picks = [];
      this.update(true);
    } else if (act === "trip-pick") {
      const leg = Number(d.leg);
      this.picks = [...Array.from({ length: leg }, (_, k) => this.picks[k] ?? ""), d.pick ?? ""]; // later trains follow from it
      this.update();
    } else if (act === "trip-clear") {
      this.stops = [];
      this.picks = [];
      this.update(true);
    } else return false;
    return true;
  }

  private update(fit = false) {
    this.picks = this.picks.slice(0, Math.max(0, this.stops.length - 1));
    this.replan();
    this.host.redraw();
    if (fit) this.fit();
    this.host.changed();
  }

  // ---------------------------------------------------------------- working it out, drawing it

  replan() {
    this.plan = this.stops.length < 2 ? null : planTrip(this.host, this.stops, weekday(this.date), 6 * 60, this.picks);
    this.draw();
  }

  draw() {
    if (!this.host.showing()) return;
    const stops = this.stops.flatMap((s) => {
      const ll = stopLatLon(s.stop);
      return ll ? [{ ...ll, label: stopName(s.stop, this.host.name) }] : [];
    });
    const legs: Leg[] = [];
    const roads: { lat: number; lon: number; place: Place }[] = [];
    const links: { a: { lat: number; lon: number }; b: { lat: number; lon: number } }[] = [];
    for (const l of this.plan?.legs ?? []) {
      const a = stopLatLon(l.from), b = stopLatLon(l.to);
      if (l.byRoad || !l.ride) {
        if (a && b) links.push({ a, b });
        continue;
      }
      legs.push(...(l.ride.kind === "direct" ? [l.ride.leg] : l.ride.conn.legs));
      if (l.roadBefore && a) roads.push({ ...a, place: l.roadBefore.place });
      if (l.roadAfter && b) roads.push({ ...b, place: l.roadAfter.place });
    }
    this.host.map.setTrip(stops.length ? { stops, legs, roads, links } : null);
  }

  fit() {
    const pts = this.stops.map((s) => stopLatLon(s.stop)).filter((x) => x !== null);
    if (pts.length) requestAnimationFrame(() => this.host.map.focusPoints(pts, [], pts.length === 1 ? 7 : 9));
    else this.host.map.fitIndia();
  }

  view(): TripView {
    const { plan, host } = this;
    const today = isoDay();
    const day = (m: number) => dayLabel(dayAfter(this.date, m));
    const n = this.stops.length;
    const first = (r: (typeof READY)[number]) => {
      const s = host.stopOf(r.stops[0]);
      return s?.kind === "place" ? s.place : null;
    };
    return {
      date: this.date,
      today,
      past: this.date < today,
      stops: this.stops.map((s, i): TripStopView => {
        const ll = stopLatLon(s.stop);
        const iso = plan && i > 0 ? dayAfter(this.date, plan.arrivals[i]) : "";
        const ahead = iso ? daysBetween(today, iso) : -1;
        return {
          name: stopName(s.stop, host.name),
          note: s.stop.kind === "spot" ? "No station" : s.stop.place.state,
          nights: s.nights,
          arrive: plan && i > 0 ? `${day(plan.arrivals[i])}, ${fmtTime(plan.arrivals[i] % 1440)}` : null,
          leave: plan?.legs[0] && i === 0 ? day(plan.legs[0].depart) : null,
          weather: ll && ahead >= 0 && ahead < 16 ? host.dayWeather(ll, iso) : "", // while it's within the forecast
        };
      }),
      legs: plan?.legs ?? [],
      dayOf: day,
      name: host.name,
      total: plan ? { days: plan.days, trainMins: plan.totalTrain, km: plan.totalKm } : null,
      saved: n >= 2 && host.saved(this.save().key),
      search: searchField("trip", { icon: "plus", placeholder: n ? "Add a stop: city, station or town" : "Where do you start?", label: n ? "Add a stop" : "Where do you start?", list: "Places to add" }),
      starts: n ? [] : host.starts().map((p) => ({ name: host.name(p), slug: host.slugOf(p), photo: host.photoOf(p) })),
      ready: n ? [] : READY.map((r) => {
        // the trip's face: its furthest stop with a photo, not where you set off from
        const photos = r.stops.slice(1).map((s) => host.stopOf(s)).flatMap((s) => (s?.kind === "place" && s.place !== first(r) ? [host.photoOf(s.place)] : []));
        return { title: r.title, note: r.note, photo: photos.filter(Boolean).pop() ?? null };
      }),
    };
  }
}
