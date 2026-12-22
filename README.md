# Railgaddi (रेलगाड़ी)

Chalo! Pick your station and watch every railway line you can ride from it light up across
India, as far as you're happy to sit in the train: two hours, a night, a day, or as far as the
tracks go. The best places along them rise on the map as photos in jharokha arches; open one to
see what it looks like, what to see there, the weather this week, and every train that goes. No
booking and no live running status: the timetable, and the country it opens up.

It looks like India and its railways (the painted land, a station's yellow name board, an old
railway poster's ticket, a strip of phulkari) and talks in warm, plain, slightly quirky English: see
[DESIGN.md](DESIGN.md).

- **How long will you ride?** 2h, 4h, 8h, 12h, a day or any: the lines grow out from your
  station to that far. Lenses for quick getaways, overnight trains (board after dinner, wake up
  there) and weekends (Friday night or Saturday morning).

- **Places without a station.** Munnar, Manali, Kodaikanal, Gangtok, Leh (and any town you type):
  the stations to take a train to, the road from each, the nearest airport, and from where you
  start, the whole way there, quickest first.
- **Plan a trip.** Stops in order, nights at each: the train that runs that day for every
  stretch (or the best way with one change, or the road where that is quicker), dates, the weather
  on the day you arrive, and a link to share or save it.
- **When to go, and moods.** Twelve months on every place, coloured by the usual weather, a lens
  for places that are good this month, and moods (sea and sand, up in the hills, temples and
  shrines, forts and palaces, wild and green, big city buzz), each worked out from real data.
- **Weather.** Live, from Open-Meteo: the week ahead on every place, the day you'd get in on the ticket, and a layer over the map
  for temperature, rain or cloud.
- **Every kind of train.** Express, local (passenger, MEMU, DEMU) and the hill railways' toy
  trains (Kalka–Shimla, Darjeeling, Nilgiri, Kangra Valley), with a filter for each.
- **Direct trains, and journeys with one change.** Where no train runs straight between two
  places (Bengaluru to Amritsar), the quickest ways with one change, with running days honoured
  and time to change trains.
- **Search** by city, station, code, famous place ("Hampi" finds Hosapete), train number or train
  name, or both ends at once ("bangalore to goa").
- **Saved.** A bucket list of places, saved routes and trips, on the device; sign in with Google
  to keep them everywhere ([docs/accounts.md](docs/accounts.md)).
- **Discover.** Journeys worth taking, facts about India's railways (each sourced), and records
  from the timetable.
- **Fast.** One request per data file, content-hashed and cached forever; the whole timetable is
  a binary file of about 300 kB compressed. Works offline once visited, and installs as an app.
- **Shareable.** Every view has an address (`/from/bengaluru/to/hampi/`, `/to/munnar/`,
  `/trip/?stops=bengaluru,hampi,goa`), and the build writes a real page for ~4,000 of them with
  their own title, description and photo for link previews and search engines.
- **Free to run.** Static files on a CDN, plus a small Cloudflare Worker and database for
  accounts only; no analytics, no tracking.

## Run it

Needs Node 22.12 or newer (`.nvmrc`) and, only to rebuild the data, Python 3.10+.

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # core logic against the real data
npm run check        # types, lint and tests, as CI runs them
npm run build        # dist/: the app + prerendered pages + sitemap
```

## How it's put together

```
data/                  the published data, written by pipeline/ (see ARCHITECTURE.md for formats)
pipeline/              Python, run offline: raw sources -> data/
src/
  core/                pure logic, no DOM: timetable decoding, trips, places, search, addresses
  map/map.ts           the canvas map: projection, zoom, routes, photo bubbles, weather
  ui/                  what the panel shows, as templates; search, share poster, icons, styles
  app/                 the controller (app.ts), the trip planner, weather layer, phone sheet, router, saves and sign-in
worker/                the Cloudflare Worker: static files, and the accounts API (/api/)
content/discover.json  Discover's journeys and facts, written for Railgaddi, with sources
  main.ts              boot: fetch, decode, wire up
scripts/
  prerender.ts         after `vite build`: per-view pages, sitemap.xml, robots.txt
  make-icons.mjs       app icons and the link-preview image, rendered with Chrome
  shot.mjs             screenshot any view (design review)
  walk.mjs             every view at 375 and 1440 px: screenshots, axe, console errors, small targets
  unhappy.mjs          bad addresses, odd searches, failed requests, refresh, Back
  qa.mjs               walk the site on a desktop and a phone; report console errors
  perf.mjs             time common actions (input to paint) on a phone-speed CPU, or --desktop
  smooth.mjs           frame times on this machine's GPU while you drag, zoom, scroll
  profile.mjs          CPU profile of one action (pick, tap, close, type), by function
test/                  vitest
```

[ARCHITECTURE.md](ARCHITECTURE.md) explains the data flow and file formats;
[DEPLOY.md](DEPLOY.md) covers hosting and connecting a domain.

## Data and licences

| What | Source | Licence |
|---|---|---|
| Timetable, 3,224 trains (halts, times, distances, running days) | Indian Railways, *Trains at a Glance* 2026 (Railway Board). Used on the owner's decision while permission is asked for: [docs/permissions/tag2026.md](docs/permissions/tag2026.md) | © Indian Railways |
| Timetable, the other 4,261 trains (passenger, MEMU, DEMU, toy trains and older expresses) | Indian Railways timetable on [data.gov.in](https://www.data.gov.in/catalog/indian-railways-train-time-table), Dec 2017 | GODL-India |
| Running days (the rest), trains introduced since | [Wikipedia](https://en.wikipedia.org) train articles (~1,750), checked against our end stations | CC BY-SA 4.0 |
| Train names, types, track path between halts | [datameet/railways](https://github.com/datameet/railways), Aug 2016 | CC0 |
| Station positions, names in Indian scripts | OpenStreetMap via Overpass | ODbL |
| India outline, state borders | [datameet/maps](https://github.com/datameet/maps) (Survey of India boundary) | CC0 |
| The painted relief under the map | [Natural Earth](https://www.naturalearthdata.com/) 1:10m cross-blended hypsometric tints (`pipeline/build_relief.py`) | Public domain |
| Travel guides: intro, See / Do listings | [Wikivoyage](https://en.wikivoyage.org), matched to stations via Wikidata | CC BY-SA 4.0 |
| Landmarks | [Wikidata](https://www.wikidata.org) (heritage sites, temples, forts, falls, parks…) | CC0 |
| Photos | Wikimedia Commons, hotlinked; each credit links to the file page with author and licence | per file |
| Towns without a station (2,784) | [GeoNames](https://www.geonames.org) towns of 1,000+ people more than 8 km from a served station, plus [content/spots.json](content/spots.json) | CC BY 4.0 |
| Road distances from towns without a station | [OpenStreetMap](https://www.openstreetmap.org/copyright), routed with [OSRM](https://project-osrm.org) (`pipeline/fetch_roads.py`) | ODbL |
| Airports | [OurAirports](https://ourairports.com), those with scheduled flights | public domain |
| Weather, place search for towns not in the list | [Open-Meteo](https://open-meteo.com), fetched in the browser when you look | CC BY 4.0 |
| When to go: the usual weather month by month | the IMD's station averages, as Wikivoyage guides quote them; elsewhere [NASA POWER](https://power.larc.nasa.gov/)'s 2001–2020 climatology, corrected for height (`pipeline/fetch_climate.py`, `pipeline/climate.py`) | NASA: free to use, with credit |
| Heights (hill towns), the coastline (by the sea) | SRTM 90 m via [OpenTopoData](https://www.opentopodata.org/); [Natural Earth](https://www.naturalearthdata.com/) 1:10m coastline | Public domain |
| Summaries of towns without a station | [Wikipedia](https://en.wikipedia.org), fetched in the browser when you open one | CC BY-SA 4.0 |
| Fonts | Tiro Devanagari Hindi, Hind, Rozha One, Noto Sans (Indian scripts), self-hosted via Fontsource | SIL OFL 1.1 |

### Licence

The **code** (everything in `src/`, `scripts/`, `pipeline/`, `worker/`, `test/` and the
configuration files) is open source under the [MIT licence](LICENSE): use it, change it, share it,
keeping the copyright notice.

The **data** is not covered by that licence. `data/`, `db/` and `content/` are built from the sources
in the table above and each part keeps its source's licence and credit: CC BY-SA 4.0 for text from
Wikipedia and Wikivoyage (including the Discover stories, written from Wikipedia), ODbL for
OpenStreetMap, CC BY 4.0 for GeoNames and Open-Meteo, GODL-India for the 2017 timetable. The 2026
timings from *Trains at a Glance* are © Indian Railways and used here while permission is asked
for; don't reuse them without it.

### The timetable database

The timetable lives in [`db/`](db/README.md) as plain CSV that anyone can review or correct.
The timetable and the places are the site's own files; only the weather, the search for a town not
in our list, and a town's Wikipedia summary are fetched from outside, when you ask for them. [SOURCES.md](SOURCES.md) explains every source
considered, and why the site uses the ones it does.

```bash
python3 pipeline/build_network.py              # db/ -> data/meta.json, timetable.bin, paths.bin
python3 pipeline/import_wikipedia.py raw       # running days and newer trains (monthly in CI)
python3 pipeline/import_ogd2017.py raw         # rebuild db/'s base from the 2017 sources (rarely)
python3 pipeline/fetch_osm_rail.py raw         # India's railway track from OpenStreetMap (slow, cached)
python3 pipeline/route_paths.py raw            # lines follow that track where db/ had straight stretches
```

The official 2026 timetable is read from the Railway Board's PDFs (`fetch_tag.sh`,
`import_tag.py`, which checks every train, then `merge_tag.py`, then `fix_small_stops.py`, which
re-times the estimated small stops wherever 2017's rhythm would make a stretch impossibly quick). `merge_tag.py` only writes to
`db/` once a decision to use that edition is on record in `docs/permissions/`; the 2026 one says
how to undo it if permission is refused ([docs/permission-requests.md](docs/permission-requests.md)).

### When to go, heights and moods

```bash
python3 pipeline/fetch_climate.py raw          # heights (SRTM), NASA POWER normals, the coastline -> raw/climate/ (slow, cached)
python3 pipeline/build_places.py raw --quick   # then the guides get their month by month weather, height and moods
python3 pipeline/build_spots.py                # and the places without a station their weather (data/spots-weather.json)
```

### Places without a station

```bash
pipeline/fetch_geo.sh                          # GeoNames towns and OurAirports, into raw/geo/
python3 pipeline/build_spots.py                # -> data/spots.json
python3 pipeline/fetch_roads.py                # real road distances (OSRM, 1 request a second) -> raw/roads.json
python3 pipeline/build_spots.py                # again, with the roads
```

Station states come from where the station is (datameet's state boundaries), not from the older
sources, which predate Telangana: `python3 pipeline/fix_states.py`, after any importer that
rewrites `db/stations.csv`.

### Places and photos

```bash
pipeline/fetch_raw.sh raw                      # raw sources into raw/ (git-ignored)
python3 pipeline/fetch_landmarks.py raw        # Wikidata landmarks (slow: 1 query a minute)
python3 pipeline/build_places.py raw           # -> data/places/; fetches what isn't cached
python3 pipeline/build_places.py raw --quick   # never calls an API; builds from the cache
```

Every Wikimedia response is cached in `raw/`, so re-runs only ask for what is new.

## Known limits

- **3,224 trains are on the 2026 timetable; 4,261 still have 2017 times.** The book prints
  principal halts only and about 420 of its trains couldn't be read with full confidence; those,
  and the passenger and local trains it doesn't cover, keep their 2017 times. Small stops the book
  leaves out are kept from 2017 at estimated times, marked "~". The site says where each train's
  times come from and links to NTES.
- **Running days** are known for 3,428 trains; the rest are treated as daily.
- **Trains the 2026 book doesn't list.** 102 trains of the older timetable were renumbered and
  appear under their new number, so the old copies are left out; 16 more were renumbered
  without readable 2026 times and keep their 2017 stops under the new number. 254 match nothing
  in the book (withdrawn, or rerouted too much to tell): they stay, and their page says so.
- **144 trains** known from Wikipedia are listed between their end stations but aren't on the
  map, because their halts and times aren't in either timetable.
- About 160 stations have no known position; their trains list them, but they aren't drawn.
- **Road distances** are real (OpenStreetMap, routed with OSRM) for about 1,300 places without
  a station that people look up; elsewhere they're estimated from the straight line. Times by
  road are estimates everywhere.
- **Suburban trains** (Mumbai, Kolkata, Chennai locals, Hyderabad MMTS) aren't in either
  timetable. A town whose only station has local trains says so rather than claiming it has none.

## Next

1. Indian Railways' permission for *Trains at a Glance* (drafts in
   [docs/permission-requests.md](docs/permission-requests.md)), then import it each year.
2. Read the rest of the book: about 390 trains are still only partly readable, mostly a part of
   the route the tables print under another train's column or not at all (the index says where
   the train runs; the tables stop short).
3. A detailed base map when zoomed in to a town.
4. Current times for local trains: MEMU, DEMU and passenger trains, and the toy trains, are on
   the 2017 timetable (the 2026 book leaves them out; many were renumbered in 2020). The Matheran
   toy train isn't in either timetable yet.
5. Buses to hill towns, and real road distances for the hill stations the toy trains reach
   (Darjeeling, Shimla, Ooty), which still use estimates when you go the rest of the way by road.
