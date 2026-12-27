// Cards that glide to their new place when the board of sessions changes (E32): allowed to go on, a session moves
// from "Needs you" to "At work", and one sees where it went. What flies is a copy above the lanes: the card
// itself is cut off at the edge of its lane, and React draws it anew in the other one.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const MS = 260;

/** `root` holds the cards (`[data-card]`), `air` is the empty layer over them; `signature` says which cards stand
 *  where: only when it changes they glide, not when the window or a lane is moved. */
export function useGlide(root: RefObject<HTMLElement | null>, air: RefObject<HTMLElement | null>, signature: string) {
  const places = useRef(new Map<string, DOMRect>());
  const measure = useRef(() => {
    const now = new Map<string, DOMRect>();
    root.current?.querySelectorAll<HTMLElement>("[data-card]").forEach((card) => now.set(card.dataset.card!, card.getBoundingClientRect()));
    places.current = now;
  }).current;

  useLayoutEffect(() => {
    const was = places.current;
    const layer = air.current;
    const box = root.current?.getBoundingClientRect();
    if (!layer || !box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.current!.querySelectorAll<HTMLElement>("[data-card]").forEach((card) => {
      const from = was.get(card.dataset.card!);
      const to = card.getBoundingClientRect();
      // One hidden here (a narrow window) has no place to go to; one scrolled out of sight came from nowhere
      if (!from?.width || !to.width || from.bottom < box.top || from.top > box.bottom) return;
      const [x, y] = [from.left - to.left, from.top - to.top];
      if (Math.abs(x) + Math.abs(y) < 3) return;
      const copy = card.cloneNode(true) as HTMLElement;
      copy.removeAttribute("data-card");
      copy.querySelectorAll("[data-overview-session]").forEach((e) => e.removeAttribute("data-overview-session"));
      Object.assign(copy.style, { position: "absolute", left: `${to.left - box.left}px`, top: `${to.top - box.top}px`, width: `${to.width}px`, margin: "0", listStyle: "none" });
      layer.append(copy);
      card.animate([{ opacity: 0 }, { opacity: 0 }], MS);
      const flight = copy.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: MS, easing: "ease-out" });
      flight.onfinish = flight.oncancel = () => copy.remove();
    });
  }, [signature]);
  // After every drawing, so that the next change starts from where the cards stood last
  useLayoutEffect(measure);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    el.addEventListener("scroll", measure, true);
    return () => {
      sizes.disconnect();
      el.removeEventListener("scroll", measure, true);
    };
  }, []);
}
