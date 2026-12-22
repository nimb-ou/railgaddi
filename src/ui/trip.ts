// The trip planner: stops in order, the nights at each, and between them the train that runs
// that day (with the others to choose from), the road where a place has no station, the dates,
// and the weather on the day you're there when it's within the forecast.
import { fmtKm, fmtMins, fmtTime, plural } from "../core/format";
import type { Photo } from "../core/places";
import { rideKey, type PlannedLeg, type Ride } from "../core/tripplan";
import { esc } from "./esc";
import { ICON } from "./icons";
import { thumb } from "./panel";
import { photoUrl } from "./photos";

export interface TripStopView {
  name: string;
  note: string; // "Karnataka" or "no station · via Kodaikanal Road"
  nights: number;
  arrive: string | null; // "Sat 11 Oct, 07:10"
  leave: string | null;
  weather: string; // a line of weather for the days there, or ""
}

export interface TripView {
  date: string; // YYYY-MM-DD
  today: string;
  stops: TripStopView[];
  legs: PlannedLeg[];
  dayOf: (mins: number) => string; // "Sat 11 Oct"
  name: (p: import("../core/network").Place) => string;
  total: { days: number; trainMins: number; km: number } | null;
  saved: boolean;
  past: boolean; // the first day has gone by (an old link)
  search: string; // the "add a stop" box
  starts: { name: string; slug: string; photo: Photo | null }[]; // nothing planned yet: likely places to set off from
  ready: { title: string; note: string; photo: Photo | null }[]; // and trips to begin with
}

function rideLine(r: Ride) {
  if (r.kind === "direct") {
    const l = r.leg;
    return `<b>${esc(l.train.no)} ${esc(l.train.name)}</b>`;
  }
  const [a, b] = r.conn.legs;
  return `<b>${esc(a.train.no)} then ${esc(b.train.no)}</b> <span>(change at ${esc(r.conn.via.name)})</span>`;
}

const rideMins = (r: Ride) => (r.kind === "direct" ? r.leg.dur : r.conn.total);
const rideDep = (r: Ride) => (r.kind === "direct" ? r.leg.dep : r.conn.legs[0].dep);

/** A stretch by road: why, and the train there is instead. */
function roadHtml(v: TripView, leg: PlannedLeg, i: number) {
  const { km, mins } = leg.road!;
  const train = leg.ride ? leg.times[0] : null;
  const why = !leg.rail
    ? "These two are close: no train needed."
    : !leg.ride
      ? "No train links these two, even with one change."
      : "Quicker than going round by train.";
  return `<div class="hop none"><div class="hop-card">
    <b>By road</b>
    <div class="hop-when"><span>${v.dayOf(leg.depart)} · about ${fmtKm(km)} km by bus or taxi</span><b>${fmtMins(mins)}</b></div>
    <div class="road">${why}</div>
    ${train ? `<button class="link-btn" type="button" data-act="trip-pick" data-leg="${i}" data-pick="${rideKey(leg.options[0])}">Take the train anyway, ${fmtMins(wholeWay(leg, train))} →</button>` : ""}
  </div></div>`;
}

/** Door to door by a train, with the road at either end. */
const wholeWay = (leg: PlannedLeg, t: { depart: number; arrive: number }) =>
  t.arrive - t.depart + (leg.roadBefore ? leg.roadBefore.road.mins + 30 : 0) + (leg.roadAfter ? leg.roadAfter.road.mins + 20 : 0);

function hopHtml(v: TripView, leg: PlannedLeg, i: number) {
  if (leg.byRoad && leg.road) return roadHtml(v, leg, i);
  if (!leg.rail) return "";
  const road = [
    leg.roadBefore ? `Road to ${esc(v.name(leg.roadBefore.place))}: about ${fmtMins(leg.roadBefore.road.mins)} (${leg.roadBefore.road.km} km)` : "",
    leg.roadAfter ? `Then road from ${esc(v.name(leg.roadAfter.place))}: about ${fmtMins(leg.roadAfter.road.mins)} (${leg.roadAfter.road.km} km)` : "",
  ].filter(Boolean);
  if (!leg.ride) {
    return `<div class="hop none"><div class="hop-card"><b>No train from ${esc(v.name(leg.rail.a))} to ${esc(v.name(leg.rail.b))}, even with one change</b>
      <div class="road">Not in our timetable, on any day of the week. Try a stop in between, or go by road.</div></div></div>`;
  }
  const chosen = leg.ride;
  const tm = leg.times[leg.chosen];
  const day = (m: number) => Math.floor(m / 1440);
  const sameDay = leg.times.every((x) => day(x.depart) === day(tm.depart));
  const others = leg.options.length > 1
    ? `<details><summary>${plural(leg.options.length - 1, "other train")}${sameDay ? " that day" : ""}</summary>${leg.options
        .map((r, k) => `<button class="alt" type="button" data-act="trip-pick" data-leg="${i}" data-pick="${rideKey(r)}" aria-pressed="${r === chosen}">${sameDay ? "" : `${v.dayOf(leg.times[k].depart)}, `}${fmtTime(rideDep(r))} · ${rideLine(r)} · ${fmtMins(rideMins(r))}</button>`)
        .join("")}</details>`
    : "";
  // no train the day you meant to leave: say so, rather than quietly adding a night
  const setOff = tm.depart - (leg.roadBefore ? leg.roadBefore.road.mins + 30 : 0);
  const later = day(setOff) - day(leg.ready);
  const wait = later > 0
    ? `<div class="road wait">No train that day from ${esc(v.name(leg.rail.a))}: this is the first, ${later === 1 ? "a day" : `${later} days`} later.</div>`
    : "";
  return `<div class="hop"><div class="hop-card">
    ${rideLine(chosen)}
    <div class="hop-when"><span>${v.dayOf(tm.depart)}, ${fmtTime(tm.depart % 1440)} → ${Math.floor(tm.arrive / 1440) > Math.floor(tm.depart / 1440) ? `${v.dayOf(tm.arrive)}, ` : ""}${fmtTime(tm.arrive % 1440)}</span><b>${fmtMins(tm.arrive - tm.depart)}</b></div>
    ${wait}
    ${road.map((r) => `<div class="road">${r}</div>`).join("")}
    ${others}
    ${leg.road && (leg.roadBefore || leg.roadAfter || chosen.kind === "change") ? `<button class="link-btn" type="button" data-act="trip-pick" data-leg="${i}" data-pick="road">Or go by road, about ${fmtMins(leg.road.mins)}</button>` : ""}
    <button class="link-btn" type="button" data-act="trip-train" data-leg="${i}">See the stops →</button>
  </div></div>`;
}

export function tripHtml(v: TripView) {
  const n = v.stops.length;
  const stops = v.stops
    .map((s, i) => {
      const when = i === 0 ? (s.leave ? `Leave ${s.leave}` : "Start") : s.arrive ? `Arrive ${s.arrive}` : "";
      const card = `<li class="stop-card">
        <span class="stop-n">${i + 1}</span>
        <div>
          <b>${esc(s.name)}</b>
          <small>${esc(s.note)}${when ? ` · ${esc(when)}` : ""}</small>
          ${s.weather ? `<small>${s.weather}</small>` : ""}
          ${i > 0 && i < n - 1 ? `<span class="nights" role="group" aria-label="Nights at ${esc(s.name)}">
            <button type="button" data-act="trip-nights" data-i="${i}" data-d="-1" aria-label="One night fewer">−</button>
            <span>${s.nights === 0 ? "Passing through" : plural(s.nights, "night")}</span>
            <button type="button" data-act="trip-nights" data-i="${i}" data-d="1" aria-label="One night more">+</button>
          </span>` : ""}
        </div>
        <span class="stop-tools">
          ${i > 0 ? `<button type="button" data-act="trip-move" data-i="${i}" data-d="-1" aria-label="Move ${esc(s.name)} earlier" title="Earlier">${ICON.up}</button>` : ""}
          ${i < n - 1 ? `<button type="button" data-act="trip-move" data-i="${i}" data-d="1" aria-label="Move ${esc(s.name)} later" title="Later">${ICON.down}</button>` : ""}
          <button type="button" data-act="trip-remove" data-i="${i}" aria-label="Remove ${esc(s.name)}" title="Remove">${ICON.x}</button>
        </span>
      </li>`;
      return card + (i < v.legs.length ? `<li>${hopHtml(v, v.legs[i], i)}</li>` : "");
    })
    .join("");
  const empty = !n
    ? `<section class="trip-start" aria-labelledby="starts-h">
        <h2 class="lbl" id="starts-h">Set off from</h2>
        <div class="chips popular">${v.starts.map((x) => `<button class="pill" type="button" data-act="trip-idea" data-slug="${esc(x.slug)}">${x.photo ? `<img src="${esc(photoUrl(x.photo, 120))}" alt="" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" />` : "<i></i>"}${esc(x.name)}</button>`).join("")}</div>
      </section>
      <section class="trip-start" aria-labelledby="ready-h">
        <h2 class="lbl" id="ready-h">Or begin with one of these, and change what you like</h2>
        <ul class="ready">${v.ready.map((r, i) => `<li><button type="button" data-act="trip-ready" data-i="${i}">${thumb(r.photo, r.title, true)}<span><b>${esc(r.title)}</b><small>${esc(r.note)}</small></span></button></li>`).join("")}</ul>
      </section>`
    : n === 1
      ? `<p class="trip-empty">Now add the first place you want to go.</p>`
      : "";
  return `<div class="panel-scroll"><div class="trip">
    <h1 id="panel-title" tabindex="-1">Plan a trip</h1>
    <p class="lede">Add your stops in order and the nights at each. We find the train that runs that day, and the road where there's no station.</p>
    <label class="trip-date">Leaving on <input type="date" id="trip-date" value="${esc(v.date)}" min="${esc(v.today)}" /></label>
    ${v.past ? `<p class="trip-past">That day has gone by. Pick a new one to plan it again.</p>` : ""}
    <ol class="stops">${stops}</ol>
    ${n ? `${empty}<div class="add-stop">${v.search}</div>` : `<div class="add-stop">${v.search}</div>${empty}`}
    ${v.total ? `<dl class="trip-sum">
      <div><dt>Days</dt><dd>${v.total.days}</dd></div>
      <div><dt>On trains</dt><dd>${fmtMins(v.total.trainMins)}</dd></div>
      <div><dt>Distance</dt><dd>${fmtKm(v.total.km)} km</dd></div>
    </dl>
    <div class="trip-actions">
      <button class="btn primary" type="button" data-act="trip-save" aria-pressed="${v.saved}">${ICON.bookmark}${v.saved ? "Saved" : "Save trip"}</button>
      <button class="btn" type="button" data-act="share">${ICON.share}Share</button>
      <button class="btn" type="button" data-act="trip-clear">Start again</button>
    </div>
    <p class="fine-print">Times from the timetable; running days where known, otherwise assumed daily. Check live times on <a href="https://enquiry.indianrail.gov.in/mntes/" target="_blank" rel="noopener">NTES</a> and book on <a href="https://www.irctc.co.in/nget/train-search" target="_blank" rel="noopener">IRCTC</a>.</p>` : ""}
  </div></div>`;
}
