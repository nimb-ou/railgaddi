// On phones the panel is a sheet over the map: small, half or full height. Its handle drags or taps.
const PHONE = window.matchMedia("(max-width: 720px)");
/** A phone's layout, as the stylesheet decides it (without measuring anything). */
export const narrow = () => PHONE.matches;

export class Sheet {
  private grip = document.getElementById("grip")!;

  /** `moved` runs once the sheet is on its way to a new height, so the map can make room. */
  constructor(private side: HTMLElement, private moved: () => void) {
    this.setup();
  }

  /** Where the sheet's top edge is going, not where it is mid-slide (heights as in style.css). */
  get top() {
    const b = document.body.classList;
    const H = window.innerHeight;
    return this.side.style.height ? this.side.getBoundingClientRect().top : b.contains("sheet-full") ? 48 : b.contains("sheet-min") ? H - 198 : H * 0.52;
  }

  expand(full: boolean) {
    document.body.classList.toggle("sheet-full", full);
    document.body.classList.remove("sheet-min");
    this.grip.setAttribute("aria-label", full ? "Show less" : "Show more");
    this.moved();
  }

  private setup() {
    const { grip, side } = this;
    const b = document.body.classList;
    grip.hidden = false;
    let startY = 0, dy = 0, dragging = false, startH = 0;
    grip.addEventListener("pointerdown", (e) => {
      if (!narrow()) return;
      dragging = true;
      startY = e.clientY;
      dy = 0;
      startH = side.getBoundingClientRect().height;
      grip.setPointerCapture(e.pointerId);
      side.style.transition = "none";
    });
    grip.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      dy = e.clientY - startY;
      side.style.height = `${Math.max(150, Math.min(window.innerHeight - 40, startH - dy))}px`;
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      side.style.transition = "";
      side.style.height = "";
      const tapped = Math.abs(dy) < 6;
      if (tapped || dy < -40) {
        // up a step: small to half, half to full (and a tap on the full sheet brings it back to half)
        if (b.contains("sheet-min")) this.expand(false);
        else this.expand(tapped ? !b.contains("sheet-full") : true);
      } else if (dy > 40) {
        if (b.contains("sheet-full")) this.expand(false);
        else {
          b.add("sheet-min");
          grip.setAttribute("aria-label", "Show more");
        }
      }
      this.moved();
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("click", (e) => {
      if (e.detail === 0) this.expand(!b.contains("sheet-full")); // keyboard
    });
  }
}
