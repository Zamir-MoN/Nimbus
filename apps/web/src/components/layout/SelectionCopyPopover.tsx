'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface PopoverState {
  text: string;
  x: number;
  y: number;
}

export function SelectionCopyPopover() {
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [copied, setCopied] = useState(false);

  const updateFromSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setPopover(null);
      setCopied(false);
      return;
    }

    const activeEl = document.activeElement;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
    ) {
      setPopover(null);
      return;
    }

    const text = sel.toString().trim();
    if (!text) {
      setPopover(null);
      setCopied(false);
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setPopover(null);
      return;
    }

    const x = Math.min(
      Math.max(rect.left + rect.width / 2, 70),
      window.innerWidth - 70,
    );
    const y = Math.max(rect.top - 10, 44);

    setPopover({ text, x, y });
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const handleDelayedCheck = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(updateFromSelection, 20);
    };

    document.addEventListener('mouseup', handleDelayedCheck);
    document.addEventListener('touchend', handleDelayedCheck);
    document.addEventListener('keyup', handleDelayedCheck);
    document.addEventListener('selectionchange', handleDelayedCheck);

    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('mouseup', handleDelayedCheck);
      document.removeEventListener('touchend', handleDelayedCheck);
      document.removeEventListener('keyup', handleDelayedCheck);
      document.removeEventListener('selectionchange', handleDelayedCheck);
    };
  }, [updateFromSelection]);

  if (!popover) return null;

  async function handleCopy(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!popover) return;
    try {
      await navigator.clipboard.writeText(popover.text);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        setPopover(null);
        window.getSelection()?.removeAllRanges();
      }, 750);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div
      style={{
        left: `${popover.x}px`,
        top: `${popover.y}px`,
        transform: 'translate(-50%, -100%)',
      }}
      className="fixed z-50 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-bg-elevated border border-accent-primary/40 shadow-xl text-xs text-text-primary animate-in fade-in duration-100"
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleCopy}
        className="flex items-center gap-1.5 font-medium hover:text-accent-primary"
      >
        {copied ? (
          <>
            <Check className="w-3.5 h-3.5 text-status-success" />
            <span className="text-status-success">Copied</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5 text-accent-primary" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}
