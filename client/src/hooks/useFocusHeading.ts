import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

export function useFocusHeading<T extends HTMLElement = HTMLHeadingElement>() {
  const headingRef = useRef<T | null>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    const el = headingRef.current;
    if (el) {
      el.focus({ preventScroll: true });
    }
  }, [pathname]);

  return headingRef;
}
