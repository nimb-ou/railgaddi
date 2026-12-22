// A short message at the foot of the screen, with something to do about it when there is.
export interface Action {
  label: string;
  run: () => void;
}

let timer = 0;

export function hideToast() {
  document.getElementById("toast")!.hidden = true;
}

export function toast(text: string, ms = 3200, action?: Action) {
  const t = document.getElementById("toast")!;
  t.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    b.addEventListener("click", () => {
      hideToast();
      action.run();
    });
    t.append(b);
    ms = Math.max(ms, 6000); // time to read it, reach it and press it
  }
  t.hidden = false;
  t.style.animation = "none";
  void t.offsetWidth; // restart the animation
  t.style.animation = "";
  clearTimeout(timer);
  timer = window.setTimeout(hideToast, ms);
}
