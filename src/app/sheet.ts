// On phones the panel is a sheet over the map: small, half or full height. Its handle drags or taps.
const PHONE = window.matchMedia("(max-width: 720px)");
/** A phone's layout, as the stylesheet decides it (without measuring anything). */
export const narrow = () => PHONE.matches;

export class Sheet {
  private grip = document.getElementById("grip")!;

  /** `moved` runs once the sheet is on its way to a new height, so the map can make room. */
  constructor(private side: HTMLElement, private moved: () => void) {
    this.setup();
    this.makeRoomToType();
    this.keepFieldInSight();
  }

  /** Typing in a search field: the sheet at full height, the greeting out of the way and the field
   *  at the top, so its answers show above the keyboard. Afterwards the sheet goes back. */
  private makeRoomToType() {
    const b = document.body.classList;
    const typed = (el: EventTarget | null): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === "search" && this.side.contains(el);
    let wasFull = false;
    this.side.addEventListener("focusin", (e) => {
      if (!narrow() || !typed(e.target)) return;
      if (!b.contains("typing")) wasFull = b.contains("sheet-full");
      b.add("typing");
      this.expand(true);
      const scroller = e.target.closest(".panel-scroll");
      if (scroller) scroller.scrollTop += e.target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24;
    });
    const done = () => {
      if (!b.contains("typing")) return;
      b.remove("typing");
      if (!wasFull && b.contains("sheet-full")) this.expand(false);
    };
    // picked an answer: at once, so the map is drawn for the room it will have
    this.side.addEventListener("picked", done);
    // left without picking: a moment later, so that what you tapped is still under your finger
    this.side.addEventListener("focusout", () => setTimeout(() => {
      if (!typed(document.activeElement)) done();
    }, 250));
  }

  /** An iPhone pushes the page up to clear the keyboard, going by where the field was before the
   *  sheet grew: it would end up under the clock. Once both have settled, bring it back down. */
  private keepFieldInSight() {
    const vv = window.visualViewport;
    let timer = 0;
    vv?.addEventListener("resize", () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const f = document.activeElement;
        if (!narrow() || !(f instanceof HTMLInputElement) || !this.side.contains(f) || vv.scale > 1.01) return;
        const over = parseFloat(getComputedStyle(f).scrollMarginTop) - (f.getBoundingClientRect().top - vv.offsetTop);
        if (over > 1) window.scrollBy(0, -over);
      }, 360); // the sheet takes 320 ms
    });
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
