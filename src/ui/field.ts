// The search field inside the panel: "where do you start?" on a place, "add a stop" on a trip.
// The controller attaches a SearchBox to it (app/app.ts).
import { esc } from "./esc";
import { ICON } from "./icons";

export function searchField(id: string, o: { placeholder: string; label: string; list: string; icon?: "search" | "plus" }) {
  return `<div class="gh-search">
    ${ICON[o.icon ?? "search"]}
    <input id="${id}-input" type="search" enterkeyhint="go" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="${esc(o.placeholder)}" aria-label="${esc(o.label)}" />
    <ul class="suggest" id="${id}-list" aria-label="${esc(o.list)}" hidden></ul>
  </div>`;
}

export const START_FIELD = searchField("gh", { placeholder: "Your station or city", label: "Where do you start?", list: "Where you could start" });

/** Something didn't load: what, and a button to ask again. */
export function retryHtml(what: string, act: string) {
  return `<div class="retry" role="status"><p>${esc(what)}</p><button class="btn" type="button" data-act="${act}">${ICON.again}Try again</button></div>`;
}
