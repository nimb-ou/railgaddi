/** Run when the browser has a moment, or after `timeout` at the latest (Safari has no requestIdleCallback). */
export const whenIdle = (fn: () => void, timeout = 1500) => {
  if ("requestIdleCallback" in window) window.requestIdleCallback(fn, { timeout });
  else setTimeout(fn, 50);
};
