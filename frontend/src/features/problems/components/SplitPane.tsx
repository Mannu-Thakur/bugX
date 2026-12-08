import React, { useState, useRef, useEffect } from 'react';

interface SplitPaneProps {
  left?: React.ReactNode;
  right?: React.ReactNode;
  initialLeftWidthPercent?: number;
  minLeftWidthPercent?: number;
  maxLeftWidthPercent?: number;
  id?: string;
}

export const SplitPane: React.FC<SplitPaneProps> = ({
  left,
  right,
  initialLeftWidthPercent = 50,
  minLeftWidthPercent = 0,
  maxLeftWidthPercent = 100,
  id,
}) => {
  const [leftWidth, setLeftWidth] = useState(() => {
    if (id) {
      const saved = localStorage.getItem(`split_pane_width_${id}`);
      if (saved !== null) {
        const val = parseFloat(saved);
        if (!isNaN(val)) return val;
      }
    }
    return initialLeftWidthPercent;
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (id !== 'x-panel-split') return;

    const handleExpand = () => {
      setLeftWidth(initialLeftWidthPercent);
      localStorage.setItem(`split_pane_width_${id}`, String(initialLeftWidthPercent));
    };
    window.addEventListener('bugx-expand-x-panel', handleExpand);
    return () => {
      window.removeEventListener('bugx-expand-x-panel', handleExpand);
    };
  }, [id, initialLeftWidthPercent]);

  const startResize = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  useEffect(() => {
    const handleMove = (e: MouseEvent | TouchEvent) => {
      if (!isDraggingRef.current || !containerRef.current) return;

      const containerRect = containerRef.current.getBoundingClientRect();
      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      const relativeX = clientX - containerRect.left;
      let newWidthPercent = (relativeX / containerRect.width) * 100;

      if (newWidthPercent < minLeftWidthPercent) newWidthPercent = minLeftWidthPercent;
      if (newWidthPercent > maxLeftWidthPercent) newWidthPercent = maxLeftWidthPercent;

      setLeftWidth(newWidthPercent);
      if (id) {
        localStorage.setItem(`split_pane_width_${id}`, String(newWidthPercent));
      }
    };

    const handleStop = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleStop);
    window.addEventListener('touchmove', handleMove);
    window.addEventListener('touchend', handleStop);

    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleStop);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleStop);
    };
  }, [id, minLeftWidthPercent, maxLeftWidthPercent]);

  const hasLeft = left !== undefined && left !== null && left !== false;
  const hasRight = right !== undefined && right !== null && right !== false;
  const showDivider = hasLeft && hasRight;

  return (
    <div
      ref={containerRef}
      className={`flex w-full h-full bg-[#0a0a0c] ${showDivider ? 'gap-[3px]' : 'gap-0'}`}
    >
      {/* Left Pane */}
      {hasLeft && (
        <div
          className="h-full overflow-hidden rounded-xl bg-dark-panel flex flex-col"
          style={{ width: showDivider ? `${leftWidth}%` : '100%', border: 'none' }}
        >
          {left}
        </div>
      )}

      {/* Divider */}
      {showDivider && (
        <div
          onMouseDown={startResize}
          onTouchStart={startResize}
          className="w-[3px] h-full cursor-col-resize flex flex-col justify-center items-center select-none z-10 group shrink-0"
          style={{ background: '#0a0a0c' }}
        >
          <div className="w-px h-10 bg-white/[0.05] group-hover:bg-white/25 rounded-full transition-colors duration-200" />
        </div>
      )}

      {/* Right Pane */}
      {hasRight && (
        <div
          className="h-full overflow-hidden flex-1 flex flex-col"
          style={{ width: showDivider ? `${100 - leftWidth}%` : '100%' }}
        >
          {right}
        </div>
      )}
    </div>
  );
};

