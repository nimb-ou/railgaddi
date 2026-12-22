// Works on the train, too: a service worker keeps the app, the whole timetable and every photo
// you've seen, so it still works when the signal drops. New versions wait for a reload.
import { registerSW } from "virtual:pwa-register";
import { whenIdle } from "../app/idle";
import { toast } from "../app/toast";

export function registerOffline() {
  if (import.meta.env.DEV || !("serviceWorker" in navigator)) return;
  // the offline copy is a few megabytes: fetch it once the page and its photos are in, so on a
  // slow connection it never competes with what you're looking at
  const start = () => {
    const update = registerSW({
      immediate: true,
      // no "ready to work offline" message: it arrives while you're busy searching, and it's said
      // when it matters, the moment the signal drops (below)
      onNeedRefresh() {
        toast("A newer version is ready", 12000, { label: "Reload", run: () => update(true) });
      },
    });
  };
  const later = () => setTimeout(() => whenIdle(start, 10000), 4000);
  if (document.readyState === "complete") later();
  else window.addEventListener("load", later, { once: true });
  window.addEventListener("offline", () => toast("You're offline. Railgaddi still works: the timetable and places you've opened are kept.", 5000));
  window.addEventListener("online", () => toast("Back online", 1800));
}
