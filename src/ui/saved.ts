// "Your trips": the bucket list (places, as postcards) and saved routes (as tickets), and the
// account that keeps them on every device.
import type { Photo } from "../core/places";
import type { Account } from "../app/saves";
import { esc } from "./esc";
import { ICON } from "./icons";
import { img } from "./panel";
import { coverWidth } from "./photos";

export interface SavedPlace {
  key: string;
  title: string;
  state: string;
  photo: Photo | null;
  href: string | null; // null: this place isn't in the timetable any more
  slug: string;
  note: string; // "8h 40m from Bengaluru"
}

export interface SavedRoute {
  key: string;
  from: string;
  to: string;
  note: string; // "8h 40m · 5 trains", "1 change via Agra"
  href: string | null;
}

export interface SavedView {
  places: SavedPlace[];
  routes: SavedRoute[];
  account: Account | null;
  canSignIn: boolean;
  deleting: boolean; // asked to delete the account: make sure first
  ideas: { title: string; href: string; photo: Photo | null }[]; // nothing saved yet: places to begin with
}

function accountHtml(v: SavedView) {
  if (v.account) {
    return `<div class="acct">
      ${v.account.picture ? `<img class="acct-pic" src="${esc(v.account.picture)}" alt="" referrerpolicy="no-referrer" />` : `<i class="acct-pic" aria-hidden="true"></i>`}
      <div class="acct-text"><b>Signed in${v.account.name ? ` as ${esc(v.account.name)}` : ""}</b><span>Your trips are kept on every device you sign in on.</span></div>
      <div class="acct-actions">
        <button class="link-btn" type="button" data-act="sign-out">Sign out</button>
        <button class="link-btn quiet" type="button" data-act="delete-account">Delete account</button>
      </div>
      ${v.deleting ? `<div class="acct-sure" role="alertdialog" aria-labelledby="sure-t">
        <p id="sure-t">Delete your Railgaddi account and everything saved in it? This device keeps its own copy.</p>
        <button class="btn primary" type="button" data-act="delete-yes">Yes, delete it</button>
        <button class="btn" type="button" data-act="delete-no">Keep it</button>
      </div>` : ""}
    </div>`;
  }
  if (!v.canSignIn) return `<p class="acct-note">Kept on this device only: clear this browser's data and they go too.</p>`;
  return `<div class="acct">
      <div class="acct-text"><b>Keep them on every device</b><span>Sign in with Google. We keep your name and picture to show it's you, never your email, and you can delete it all any time.</span></div>
      <div class="gsi" id="gsi-button" aria-live="polite"><span class="gsi-wait">Loading Google sign-in…</span></div>
    </div>`;
}

/** A saved thing's link, or, when its station has left the timetable, the same thing without one. */
const card = (cls: string, href: string | null, inner: string) =>
  href ? `<a class="${cls}" href="${esc(href)}" data-act="nav">${inner}</a>` : `<div class="${cls} gone">${inner}</div>`;
const GONE = "Not in the timetable any more";

function emptyHtml(v: SavedView) {
  return `<p class="saved-lede">Keep the places you dream about, the routes you ride and the trips you plan. They wait here for you.</p>
    <ul class="saved-how">
      <li><i aria-hidden="true">${ICON.heart}</i><span><b>On a place</b>, the heart adds it to your bucket list</span></li>
      <li><i aria-hidden="true">${ICON.bookmark}</i><span><b>On its ticket</b>, the ribbon saves the route</span></li>
      <li><i aria-hidden="true">${ICON.plan}</i><span><b>In the planner</b>, save the whole trip</span></li>
    </ul>
    <section aria-labelledby="begin-h">
      <div class="section-head"><h2 id="begin-h">Somewhere to begin</h2></div>
      <div class="ideas">${v.ideas
        .map((i) => `<a class="idea" href="${esc(i.href)}" data-act="goto"><span class="arch">${i.photo ? img(i.photo, `${coverWidth(i.photo, 90, 108)}px`, 250, 500) : `<i class="ph">${esc(i.title.charAt(0))}</i>`}</span><b>${esc(i.title)}</b></a>`)
        .join("")}</div>
    </section>`;
}

export function savedHtml(v: SavedView) {
  const nothing = !v.places.length && !v.routes.length;
  const places = v.places.length
    ? `<section aria-labelledby="bucket-h">
      <div class="section-head"><h2 id="bucket-h">Bucket list</h2><span class="count">${v.places.length}</span></div>
      <div class="bucket">${v.places
        .map(
          (p) => `<div class="bucket-card">
            ${card("sight", p.href, `<span class="frame">${p.photo ? img(p.photo, `${coverWidth(p.photo, 184, 138)}px`, 250, 500, "") : `<i class="ph-none" aria-hidden="true">${esc(p.title.slice(0, 1))}</i>`}</span>
              <b>${esc(p.title)}</b>
              <span>${esc(p.href ? p.note || p.state : GONE)}</span>`)}
            <button class="unsave" type="button" data-act="unsave" data-key="${esc(p.key)}" aria-label="Remove ${esc(p.title)} from your bucket list">${ICON.x}</button>
          </div>`,
        )
        .join("")}</div>
    </section>`
    : "";
  const routes = v.routes.length
    ? `<section aria-labelledby="routes-h">
      <div class="section-head"><h2 id="routes-h">Trips and routes</h2><span class="count">${v.routes.length}</span></div>
      <ol class="saved-routes">${v.routes
        .map(
          (r) => `<li>
            ${card("saved-route", r.href, `<span class="sr-ends"><b>${esc(r.from)}</b>${r.to ? `<i aria-hidden="true">→</i><b>${esc(r.to)}</b>` : ""}</span>
              <span class="sr-note">${esc(r.href ? r.note : GONE)}</span>`)}
            <button class="unsave" type="button" data-act="unsave" data-key="${esc(r.key)}" aria-label="Remove ${esc(r.to ? `the route ${r.from} to ${r.to}` : r.from)}">${ICON.x}</button>
          </li>`,
        )
        .join("")}</ol>
    </section>`
    : "";
  return `<div class="panel-scroll">
    <header class="list-head">
      <h1 id="panel-title" tabindex="-1" class="saved-title">Saved</h1>
      <button class="round" type="button" data-act="close" aria-label="Close">${ICON.close}</button>
    </header>
    ${nothing ? emptyHtml(v) : places + routes}
    ${accountHtml(v)}
  </div>`;
}
