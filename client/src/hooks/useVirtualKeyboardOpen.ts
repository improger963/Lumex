import { useEffect, useState } from 'react';

function isEditableTextTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return ![
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'range',
      'file',
      'color',
    ].includes(type);
  }
  return el.isContentEditable;
}

/**
 * Tracks whether a mobile/virtual on-screen keyboard is likely open based on
 * focused text fields and `visualViewport` height compression.
 */
export function useVirtualKeyboardOpen(enabled = true): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      setKeyboardOpen(false);
      return;
    }

    let blurTimer: number | undefined;
    const vv = window.visualViewport;
    let baselineWidth = window.innerWidth;
    let baselineHeight = window.innerHeight;

    const evaluateViewportDrop = () => {
      if (!vv) return false;
      if (Math.abs(window.innerWidth - baselineWidth) > 40) {
        baselineWidth = window.innerWidth;
        baselineHeight = window.innerHeight;
      } else {
        baselineHeight = Math.max(baselineHeight, window.innerHeight);
      }
      return baselineHeight - vv.height > 140;
    };

    const updateState = () => {
      const focusedInput = isEditableTextTarget(document.activeElement);
      const viewportDropped = evaluateViewportDrop();
      setKeyboardOpen(focusedInput || viewportDropped);
    };

    const onFocusIn = (event: FocusEvent) => {
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer);
        blurTimer = undefined;
      }
      if (isEditableTextTarget(event.target)) {
        setKeyboardOpen(true);
      }
    };

    const onFocusOut = () => {
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(() => {
        blurTimer = undefined;
        updateState();
      }, 60);
    };

    const onViewportResize = () => {
      updateState();
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    vv?.addEventListener('resize', onViewportResize);

    return () => {
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer);
      }
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      vv?.removeEventListener('resize', onViewportResize);
    };
  }, [enabled]);

  return keyboardOpen;
}
