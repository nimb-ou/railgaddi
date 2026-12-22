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
| Lighthouse | see the end of this file |

**Corrections to `AUDIT.md`.** It says every control is at least 44 px. That is not so: the logo is 21 px
tall, the fold-outs 18 to 22, the button in a message 23. Its fact check covered seven trains and
the sources listed with each story; the rest was read, not checked.

## The five weakest parts

1. **The trip planner**: sends people the long way round, and forgets the train you picked (T1 to T4)
2. **"From" on a phone**: the places, which are the answer, start two screens down (F1, F2)
3. **Search**: no "A to B", and long train names push out the stations (Q1 to Q3)
4. **Saved**: no address, so refresh, Back and links lose it; thin (V1, V2)
5. **The share window**: its close button is in the wrong corner, its buttons read as fields (H1)

## 1. Broken, or wrong

- [ ] **T1** S1 M · `src/core/tripplan.ts:103` · Mysuru to Madikeri is planned as a 10-hour night train to Kasaragod and 3½ hours by road; it is about 120 km by road. The road is only considered when no train exists at all. Fix: weigh the road against the whole way by train; let people choose the train anyway.
- [ ] **T2** S1 S · `src/app/router.ts:47` · `/trip/?date=2026-99-99` throws "Invalid time value" and lands on the home page. Check that the date is a day that exists.
- [ ] **T3** S1 M · `src/app/app.ts` `trip.choice` · Pick another train, then refresh, share or save: the pick is gone. Put it in the address and in the save.
- [ ] **T4** S2 S · `src/app/app.ts` `trip-train` · "See the stops" of a journey with a change opens only its first train.
- [ ] **S1** S1 M · `src/ui/spot.ts` · Madikeri from Mysuru, Munnar from Kochi: the road straight from where you start isn't offered, only trains to other stations. Same cause as T1.
- [ ] **D1** S1 M · `db/stations.csv` · Old names shown as current: Mysore Jn, Shimoga Town, Allahabad Jn, Allahabad City, Allahabad Chheoki, Hoshangabad, Palghat Town, Bangalore Cantonment. Check each against a source.
- [ ] **D2** S1 M · `db/renames.csv` · One station under two codes counts as two places: Allahabad Jn (66 trains) and Prayagraj Jn (197), and about 30 that keep their old metre-gauge code (Khandwa, Ujjain, Ratlam, Gonda). Trains and changes are missed.
- [ ] **D3** S1 S · `content/discover.json` · The Vivek Express is "about 4,200 km in about 80 hours" in the text and 4,100 km in 74 h 20 m in the timetable on the same page.
- [ ] **D4** S2 S · `src/core/numbers.ts` · "Busiest station" counts trains listed, whether daily or weekly, partly from 2017. "Longest non-stop" is the longest gap between listed stops. Say what they are.
- [ ] **D5** S2 S · `src/ui/panel.ts` · Trains with no times are called "Brand new"; some have run for years.
- [ ] **D6** S2 S · `src/ui/discover.ts:151` · Every story is credited "(Wikipedia, CC BY-SA 4.0)" whatever its sources.
- [ ] **E1** S1 S · `src/app/app.ts` `detailFor` · When a place's guide can't load, "Opening the guide, one moment…" stays for good. Say so, with a way to try again.
- [ ] **E2** S1 S · `src/app/app.ts` `loadWeather` · When the weather can't load, its card stays open with an empty scale and the button switched off. Offer to try again.
- [ ] **E3** S2 S · `src/app/app.ts` `spotWhen` · A failed file means hill towns silently go missing from "Up in the hills", and it is never asked for again.
- [ ] **E4** S2 S · `src/main.ts` · "Check your connection and reload" with nothing to press.
- [ ] **E5** S2 S · `src/app/router.ts:38` · An address with a broken percent code throws.
- [ ] **E6** S2 S · `src/app/app.ts` `applyRoute` · A train that no longer runs opens its place without a word.

## 2. Makeshift

- [ ] **M1** S2 M · Icons are drawn again in seven files, the "where do you start" box in three. One icon file, one search field.
- [ ] **M2** S2 L · `src/app/app.ts` is 2,347 lines. Take out what stands alone: the trip, the weather layer, the phone sheet, messages.
- [ ] **M3** S3 S · Left over: unused parameters in `boards.ts`, the "popular" code in `ui/search.ts`, doubled comments, styles written into the markup.
- [ ] **M4** S2 S · `href="#"` for a saved place that has left the timetable: a dead link.
- [ ] **M5** S3 S · Deleting an account asks with the browser's own box.
- [ ] **M6** S2 S · No linter.
- [ ] **M7** S2 S · README says 7,865 trains, 3,461 with days; the site has 7,485 and 3,429. Other lines describe things since removed.

## 3. Page by page

- [ ] **F1** S1 M · "From" on a phone: places begin about 700 px down, under the question, six chips and a legend.
- [ ] **F2** S2 S · A link with a mood or filter gives no sign of it on a phone's first screen; with "Up in the hills" the map has no photos.
- [ ] **P1** S1 S · A place without a station: how to get there, its whole point, comes after the weather and the year's climate.
- [ ] **Q1** S1 M · Search: "bangalore to goa", as people type it, finds nothing.
- [ ] **Q2** S2 S · "beng" gives Bengaluru, three trains, and villages "from the web" (Bengi, Benga, Benga).
- [ ] **Q3** S2 S · The "nothing found" row isn't valid for screen readers (axe: critical).
- [ ] **V1** S1 S · Saved has no address.
- [ ] **V2** S2 M · Saved, empty: two grey lines. Show what it is for and somewhere to start.
- [ ] **H1** S2 S · The share window: close button bottom left, on the poster's edge.
- [ ] **R1** S2 S · A train's own ticket: departure and arrival don't line up; 402 km on the place, 405 on the train.
- [ ] **A1** S2 S · About: no close button; a wall of text.
- [ ] **W1** S3 S · Weather card: "Temperature" runs past its button.
- [ ] **N1** S3 S · Headings touch the embroidery on Trip, Saved and Discover.
- [ ] **N2** S3 S · A missing page says so twice.
- [ ] **N3** S2 S · Small targets: the logo, fold-outs, message buttons.

## 4. Missing

- [ ] **G1** S2 S · The timetable's age on a train that still has its 2017 times is only in the small print.
- [ ] **G2** S3 S · Tests for the trip's road, the address checks, search "A to B".

## Blocked on the owner

- [b] Permission for *Trains at a Glance* 2026: the letters are drafted in `docs/permissions/`; the owner sends them.
- [b] A domain, Cloudflare, and Google sign-in: need accounts and keys.
- [b] Pull request 2, the monthly timetable check: GitHub waits for the owner to approve its run.
