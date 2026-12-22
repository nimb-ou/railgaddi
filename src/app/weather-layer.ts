// The weather over the map: temperature, rain or cloud, from Open-Meteo's forecast for a grid of
// points on land and the big cities. Asked for when it's switched on, once per visit.
import type { Network, Place } from "../core/network";
import { grid, indiaGrid, valueOf, type GridPoint, type WeatherMode } from "../core/weather";
import type { RailMap } from "../map/map";
import { esc } from "../ui/esc";
import { ICON } from "../ui/icons";
import { legendHtml, weatherColor, weatherLabel, weatherUnit } from "../ui/weather";

const $ = (id: string) => document.getElementById(id)!;

export class WeatherLayer {
  on = false;
  private mode: WeatherMode = "temp";
  private points: GridPoint[] | null = null;
  private cities: { place: Place; point: GridPoint }[] = [];
  private updated = "";
  private loading = false;

  constructor(
    private net: Network,
    private map: RailMap,
    private name: (p: Place) => string,
    private picked: () => (Place | null)[], // where you start and where you're looking: their labels go first
    private layout: () => void,
  ) {
    $("weather-btn").addEventListener("click", () => this.toggle());
    $("wx-card").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("button");
      if (b?.dataset.v) this.setMode(b.dataset.v as WeatherMode);
      else if (b?.id === "wx-again") this.load();
    });
  }

  private toggle() {
    this.on = !this.on;
    $("weather-btn").setAttribute("aria-pressed", String(this.on));
    $("wx-card").hidden = !this.on;
    if (!this.on) this.map.setWeather(null, weatherColor("temp"));
    else {
      this.setMode(this.mode);
      if (!this.points) this.load();
    }
    this.layout();
  }

  private load() {
    if (this.points || this.loading) return;
    this.loading = true;
    this.note();
    // the button answers first; finding the points on land takes a moment on a phone
    requestAnimationFrame(() => setTimeout(() => {
      const points = indiaGrid(1.6).filter(([lat, lon]) => this.map.onLand(lat, lon));
      const cities = [...this.net.places.values()].filter((p) => p.isCity && p.lat !== null && p.lon !== null);
      grid([...points, ...cities.map((c) => [c.lat!, c.lon!] as [number, number])])
        .then((all) => {
          this.points = all.slice(0, points.length);
          this.cities = cities.map((place, i) => ({ place, point: all[points.length + i] }));
          this.updated = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(new Date());
        })
        .catch(() => {}) // `note` says it failed: nothing arrived
        .finally(() => {
          this.loading = false;
          this.note();
          this.paint();
        });
    }));
  }

  /** What the card says under the switch: the scale and its source, or how the asking went. */
  private note() {
    const card = $("wx-card");
    card.classList.toggle("empty", !this.points);
    $("wx-note").innerHTML = this.points
      ? `${esc(weatherLabel(this.mode))} · updated ${this.updated} · <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>`
      : this.loading
        ? "Asking the clouds…"
        : `The clouds aren't answering just now. <button type="button" class="link-btn" id="wx-again">${ICON.again}Try again</button>`;
  }

  private setMode(m: WeatherMode) {
    this.mode = m;
    for (const b of $("wx-mode").querySelectorAll<HTMLElement>("button")) b.setAttribute("aria-pressed", String(b.dataset.v === m));
    $("wx-scale").innerHTML = legendHtml(m);
    this.note();
    this.paint();
  }

  paint() {
    if (!this.on || !this.points) return;
    const m = this.mode;
    const unit = weatherUnit(m);
    const picked = new Set(this.picked().filter(Boolean));
    const labels = this.cities
      .filter((c) => m === "temp" || valueOf(c.point, m) >= 5)
      .map((c) => ({ lat: c.place.lat!, lon: c.place.lon!, text: `${this.name(c.place)} ${Math.round(valueOf(c.point, m))}${unit}`, strong: picked.has(c.place) }))
      .sort((a, b) => Number(b.strong) - Number(a.strong));
    const points = this.points.map((p) => ({ lat: p.lat, lon: p.lon, v: valueOf(p, m) }));
    requestAnimationFrame(() => setTimeout(() => this.on && this.map.setWeather(points, weatherColor(m), labels))); // after the button has answered
  }
}
