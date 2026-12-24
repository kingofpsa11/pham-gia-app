import { useLayoutEffect, useRef, useState } from 'react';
import {
  LIST_PAGE_SIZE_MAX,
  LIST_PAGE_SIZE_MIN,
  LIST_ROW_HEIGHT_FALLBACK,
  estimateListPageSize,
} from '../lib/listTable';

export function useFitListPageSize(opts: {
  loading: boolean;
  visibleCount: number;
  totalCount: number;
}) {
  const [pageSize, setPageSize] = useState(estimateListPageSize);
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const pageSizeRef = useRef(pageSize);
  const fittingRef = useRef(false);
  pageSizeRef.current = pageSize;

  useLayoutEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap || opts.loading || opts.visibleCount === 0) return;

    const applyPageSize = (next: number) => {
      const clamped = Math.max(LIST_PAGE_SIZE_MIN, Math.min(LIST_PAGE_SIZE_MAX, next));
      if (clamped === pageSizeRef.current) return;
      fittingRef.current = true;
      setPageSize(clamped);
      requestAnimationFrame(() => {
        fittingRef.current = false;
      });
    };

    const fitRows = () => {
      if (fittingRef.current) return;
      const thead = wrap.querySelector('thead');
      const bodyRows = Array.from(
        wrap.querySelectorAll('tbody tr[data-list-row]'),
      ) as HTMLTableRowElement[];
      if (!thead || bodyRows.length === 0) return;

      const extraRows = Array.from(wrap.querySelectorAll('tbody tr')).filter(
        (tr) => !(tr as HTMLTableRowElement).hasAttribute('data-list-row'),
      ) as HTMLTableRowElement[];
      const extraH = extraRows.reduce((sum, tr) => sum + tr.getBoundingClientRect().height, 0);
      const avail = wrap.clientHeight - thead.getBoundingClientRect().height - extraH;
      if (avail <= 0) return;

      let used = 0;
      let fit = 0;
      let maxH = LIST_ROW_HEIGHT_FALLBACK;
      for (const tr of bodyRows) {
        const h = tr.getBoundingClientRect().height;
        maxH = Math.max(maxH, h);
        if (used + h > avail + 0.5) break;
        used += h;
        fit += 1;
      }

      const current = pageSizeRef.current;
      if (fit < bodyRows.length) {
        applyPageSize(Math.max(LIST_PAGE_SIZE_MIN, fit));
        return;
      }

      if (bodyRows.length === current && current < LIST_PAGE_SIZE_MAX && opts.totalCount > current) {
        const leftover = avail - used;
        if (leftover >= maxH + 2) {
          applyPageSize(current + Math.max(1, Math.floor(leftover / maxH)));
        }
      }
    };

    fitRows();
    const raf1 = requestAnimationFrame(() => {
      fitRows();
      requestAnimationFrame(fitRows);
    });
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled) fitRows();
    });
    const ro = new ResizeObserver(() => fitRows());
    ro.observe(wrap);
    const onResize = () => {
      applyPageSize(LIST_PAGE_SIZE_MAX);
      requestAnimationFrame(fitRows);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [opts.loading, opts.visibleCount, opts.totalCount, pageSize]);

  return { pageSize, tableWrapRef };
}
