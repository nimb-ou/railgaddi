# To finish the site

Written 22 December 2026 on the branch `finish-the-site`, from every view at 375 and 1440 px
(`scripts/walk.mjs`), the unhappy paths (`scripts/unhappy.mjs`) and the code. It replaces the plan in
`AUDIT.md`, which records the round before.

`[ ]` to do · `[x]` done · `[b]` blocked on the owner · `[-]` dropped, with the reason.
Severity: **S1** wrong or broken · **S2** gets in the way · **S3** polish. Effort: S, M, L.

## Baseline, 22 December 2026

| | |
|---|---|
| Build, types | clean; 3,987 pages written |
| Tests | 62 of 62 |
| Lint | there was no linter |
| Console errors | none on any normal view; an uncaught error on a trip link with an impossible date |
| Accessibility (axe, 82 views) | 7 nodes: the "nothing found" row in search, a trip link under 24 px |
| Security | 0 known problems in what ships; 17 in development tools |
| Size | 303 kB of script (102 kB zipped), 60 kB of styles |
| Lighthouse, phone: performance | home 87, from 86, place 84, stories 87; the other three scores 100 |

**Corrections to `AUDIT.md`.** It says every control is at least 44 px. That is not so: the logo is 21 px
tall, the fold-outs 18 to 22, the button in a message 23. Its fact check covered seven trains and
the sources listed with each story; the rest was read, not checked.

## After

| | |
|---|---|
| Lighthouse, phone: performance | home 89, from 85, place 86, stories 87 to 89 (single runs differ by 2 or 3 points, so: no real change); the other three 100 |
| Accessibility (axe, 82 views; 24 more at night, 320 and 768 px) | 0 |
| Tests | 69 of 69; types and lint clean |
| Console errors | none on 82 views |
| Size | 310 kB of script (105 kB zipped), 61.5 kB of styles |

## The five weakest parts

1. **The trip planner**: sends people the long way round, and forgets the train you picked (T1 to T4)
2. **"From" on a phone**: the places, which are the answer, start two screens down (F1, F2)
3. **Search**: no "A to B", and long train names push out the stations (Q1 to Q3)
4. **Saved**: no address, so refresh, Back and links lose it; thin (V1, V2)
5. **The share window**: its close button is in the wrong corner, its buttons read as fields (H1)

## 1. Broken, or wrong

- [x] **T1** S1 M · `src/core/tripplan.ts:103` · Mysuru to Madikeri is planned as a 10-hour night train to Kasaragod and 3½ hours by road; it is about 120 km by road. The road is only considered when no train exists at all. Fix: weigh the road against the whole way by train; let people choose the train anyway. → the road is weighed against the whole way by train; either can be picked. Tested.
- [x] **T2** S1 S · `src/app/router.ts:47` · `/trip/?date=2026-99-99` throws "Invalid time value" and lands on the home page. Check that the date is a day that exists. → checked in `isDay`; tested.
- [x] **T3** S1 M · `src/app/app.ts` `trip.choice` · Pick another train, then refresh, share or save: the pick is gone. Put it in the address and in the save. → kept as train numbers in `?by=` and in the save; tested.
- [x] **T4** S2 S · `src/app/app.ts` `trip-train` · "See the stops" of a journey with a change opens only its first train. → both trains, the change between them, and Back to the trip.
- [x] **S1** S1 M · `src/ui/spot.ts` · Madikeri from Mysuru, Munnar from Kochi: the road straight from where you start isn't offered, only trains to other stations. Same cause as T1. → "Straight there by road" with the distance; 108 places had roads to the big cities looked up (OpenStreetMap, OSRM).
- [x] **D1** S1 M · `db/stations.csv` · Old names shown as current: Mysore Jn, Shimoga Town, Allahabad Jn, Allahabad City, Allahabad Chheoki, Hoshangabad, Palghat Town, Bangalore Cantonment. Check each against a source. → eight stations renamed, each with its reason in `db/station_overrides.csv`; old names and links still work. Also found: Kerala is officially Keralam since 25 August 2026. Tuticorin stays: the 2026 timetable prints it so.
- [x] **D2** S1 M · `db/renames.csv` · One station under two codes counts as two places: Allahabad Jn (66 trains) and Prayagraj Jn (197), and about 30 that keep their old metre-gauge code (Khandwa, Ujjain, Ratlam, Gonda). Trains and changes are missed. → 36 pairs in `db/same_station.csv`; tested.
- [x] **D3** S1 S · `content/discover.json` · The Vivek Express is "about 4,200 km in about 80 hours" in the text and 4,100 km in 74 h 20 m in the timetable on the same page.
- [x] **D4** S2 S · `src/core/numbers.ts` · "Busiest station" counts trains listed, whether daily or weekly, partly from 2017. "Longest non-stop" is the longest gap between listed stops. Say what they are.
- [x] **D5** S2 S · `src/ui/panel.ts` · Trains with no times are called "Brand new"; some have run for years. → now "Also running".
- [x] **D6** S2 S · `src/ui/discover.ts:151` · Every story is credited "(Wikipedia, CC BY-SA 4.0)" whatever its sources.
- [x] **E1** S1 S · `src/app/app.ts` `detailFor` · When a place's guide can't load, "Opening the guide, one moment…" stays for good. Say so, with a way to try again.
- [x] **E2** S1 S · `src/app/app.ts` `loadWeather` · When the weather can't load, its card stays open with an empty scale and the button switched off. Offer to try again.
- [x] **E3** S2 S · `src/app/app.ts` `spotWhen` · A failed file means hill towns silently go missing from "Up in the hills", and it is never asked for again.
- [x] **E4** S2 S · `src/main.ts` · "Check your connection and reload" with nothing to press.
- [x] **E5** S2 S · `src/app/router.ts:38` · An address with a broken percent code throws. → tested. The host itself refuses such an address before the app sees it.
- [x] **E6** S2 S · `src/app/app.ts` `applyRoute` · A train that no longer runs opens its place without a word.

## 2. Makeshift

- [x] **M1** S2 M · Icons are drawn again in seven files, the "where do you start" box in three. One icon file, one search field. → `src/ui/icons.ts`, `src/ui/field.ts`.
- [-] **M2** S2 L · `src/app/app.ts` is 2,347 lines. Take out what stands alone: the trip, the weather layer, the phone sheet, messages. → partly: the trip, weather layer, phone sheet, messages and dates are files of their own (2,347 lines became 2,120). What is left is one view's state and its clicks; splitting it further changes nothing for visitors and risks breaking Back, so it stops here.
- [x] **M3** S3 S · Left over: unused parameters in `boards.ts`, the "popular" code in `ui/search.ts`, doubled comments, styles written into the markup.
- [x] **M4** S2 S · `href="#"` for a saved place that has left the timetable: a dead link.
- [x] **M5** S3 S · Deleting an account asks with the browser's own box.
- [x] **M6** S2 S · No linter. → oxlint, in `npm run check` and in CI.
- [x] **M7** S2 S · README says 7,865 trains, 3,461 with days; the site has 7,485 and 3,429. Other lines describe things since removed.

## 3. Page by page

- [x] **F1** S1 M · "From" on a phone: places begin about 700 px down, under the question, six chips and a legend. → the first place is at 710 px of 812 instead of below the screen, two rows show, and the count is in the heading. Chosen over a taller sheet (hides the map) and a filter window (hides what is on).
- [x] **F2** S2 S · A link with a mood or filter gives no sign of it on a phone's first screen; with "Up in the hills" the map has no photos. → the chip that is on comes first; Ooty, Shimla and the like show on the map.
- [x] **P1** S1 S · A place without a station: how to get there, its whole point, comes after the weather and the year's climate.
- [x] **Q1** S1 M · Search: "bangalore to goa", as people type it, finds nothing.
- [x] **Q2** S2 S · "beng" gives Bengaluru, three trains, and villages "from the web" (Bengi, Benga, Benga). → one train at most when a place matches; the web is asked only when nothing begins with what you typed.
- [x] **Q3** S2 S · The "nothing found" row isn't valid for screen readers (axe: critical).
- [x] **V1** S1 S · Saved has no address. → `/saved/`
- [x] **V2** S2 M · Saved, empty: two grey lines. Show what it is for and somewhere to start.
- [x] **H1** S2 S · The share window: close button bottom left, on the poster's edge. → cause: a rule for touch areas overrode where buttons sit; it no longer can.
- [x] **R1** S2 S · A train's own ticket: departure and arrival don't line up; 402 km on the place, 405 on the train.
- [x] **A1** S2 S · About: no close button; a wall of text.
- [x] **W1** S3 S · Weather card: "Temperature" runs past its button.
- [x] **N1** S3 S · Headings touch the embroidery on Trip, Saved and Discover.
- [x] **N2** S3 S · A missing page says so twice.
- [x] **N3** S2 S · Small targets: the logo, fold-outs, message buttons. → the logo, fold-outs, message buttons, nights and arrows; month buttons are 24 px at 320 px wide.

## 4. Missing

- [x] **G1** S2 S · The timetable's age on a train that still has its 2017 times is only in the small print. → a note under the ticket.
- [x] **G2** S3 S · Tests for the trip's road, the address checks, search "A to B". → 62 tests became 69.

## Found while building

- [x] **X1** S1 · After a failed load, picking a station waited for ever. It asks again.
- [x] **X2** S1 · Back from one train of a trip's journey left the trip's journey out. Fixed.
- [x] **X3** S2 · A trip's stop found by the online search was lost from the link. Its position is kept.
- [x] **X4** S2 · Trip names covered each other on the map; weather labels covered the station board.
- [x] **X5** S2 · Facts that no longer held: Howrah's platforms, the Gatimaan's 160 km/h (130 since June 2024), the Konkan line's figures.
- [x] **X6** S3 · Known problems in development tools (none ships): 13 of 17 fixed with safe updates. The last 4 share one cause, in the offline-copy plugin, with no fixed version yet.
- [x] **X7** S1 · iPhone Safari: opening the keyboard pushed the search box under the clock, or hid all but one answer. On phones a search field now goes to the top with its answers above the keyboard, on the home page, places and trips.
- [x] **X8** S1 · Phones: after picking a station the sheet stayed at full height over the map that had just lit up. It goes back to half.
- [x] **X9** S3 · Safari's own bar stayed cream when you picked night colours.
- [x] **X10** S3 · The check scripts could hang after finishing, waiting for Chrome to close.

## Not checked

- Sign-in with Google and account deletion: they need the owner's keys. The delete question was rebuilt and never pressed for real.
- A real phone, Safari on a Mac, and Firefox. iPhone Safari was checked in Apple's simulator on 22 December (home, search, places, trips, weather, stories, saved, night); the full page walk is Chrome.
- Facts: nine of the most changeable groups were checked on 22 December; the rest rest on the September and October checks.
- About 4,260 trains keep times from 2017. The site says so on each; nobody can confirm them from an open source.

## Blocked on the owner

- [b] Permission for *Trains at a Glance* 2026: both letters (`docs/permission-requests.md`) are in the owner's Gmail drafts since 22 December; the owner sends them.
- [b] A domain, Cloudflare, and Google sign-in: need accounts and keys.
- [x] Pull request 2, the monthly timetable check: run again in December, read and merged on the owner's word. The Netaji Express now has its new number (13051/13052, since April 2026); two impossible distances from Wikipedia are left out, and the importer refuses such figures.
