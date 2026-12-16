import { useEffect, useRef } from "react";

// Moving the camera across a card can generate enter/leave events without
// a pointer movement. Defer hover until the pointer rests on a target.
export function useGraphHover(setHover: (id: number | null) => void) {
  const timer = useRef<number>(undefined);
  const target = useRef<{ id: number; el: Element } | null>(null);
  const moving = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function hover(id: number | null, el?: Element) {
    target.current = id !== null && el ? { id, el } : null;
    window.clearTimeout(timer.current);
    if (moving.current) return;
    timer.current = window.setTimeout(
      () => setHover(id),
      id === null ? 35 : 65,
    );
  }
  return {
    hover,
    onMoveStart: () => {
      moving.current = true;
      window.clearTimeout(timer.current);
      setHover(null);
    },
    onMoveEnd: () => {
      moving.current = false;
      const item = target.current;
      if (item?.el.matches(":hover") && item.el.isConnected)
        hover(item.id, item.el);
    },
  };
}
