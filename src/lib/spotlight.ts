import type { PointerEvent } from 'react';

export const spotlightHandlers = {
  onPointerMove: (e: PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  },
  onPointerLeave: (e: PointerEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty('--spot-opacity', '0');
  },
  onPointerEnter: (e: PointerEvent<HTMLElement>) => {
    e.currentTarget.style.removeProperty('--spot-opacity');
  },
};
