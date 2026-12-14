'use client';

import { useEffect, type RefObject } from 'react';
import gsap from 'gsap';

export function shouldAnimate(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if (document.documentElement.dataset.animations === 'false') return false;
  return true;
}

/**
 * Subtle, non-blocking page entrance animation using transform & opacity only.
 */
export function usePageEntrance(ref: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !shouldAnimate()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'transform' },
      );
    }, el);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Subtle staggered entrance for dashboard/tool cards.
 */
export function useStaggerReveal(
  containerRef: RefObject<HTMLElement | null>,
  selector = '.gsap-card',
  deps: unknown[] = [],
) {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !shouldAnimate()) return;

    const ctx = gsap.context(() => {
      const targets = container.querySelectorAll(selector);
      if (targets.length === 0) return;
      gsap.fromTo(
        targets,
        { opacity: 0, y: 8 },
        {
          opacity: 1,
          y: 0,
          duration: 0.24,
          stagger: 0.035,
          ease: 'power2.out',
          clearProps: 'transform',
        },
      );
    }, container);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
