"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

/** These filters are client-owned; updating them must not request a new server page. */
function replaceFilters(change: (params: URLSearchParams) => void) {
  const url = new URL(window.location.href);
  change(url.searchParams);
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (
    next !==
    `${window.location.pathname}${window.location.search}${window.location.hash}`
  ) {
    window.history.replaceState(null, "", next);
  }
}

/** Keep record filters shareable and restore them after detail navigation. */
export function useFinanceFilter(
  key: string,
  fallback = "",
): [string, (value: string) => void, (keys: string[]) => void] {
  const params = useSearchParams();
  const set = useCallback(
    (value: string) =>
      replaceFilters((next) => {
        if (value && value !== fallback) next.set(key, value);
        else next.delete(key);
      }),
    [key, fallback],
  );
  const reset = useCallback(
    (keys: string[]) =>
      replaceFilters((next) => {
        for (const field of keys) next.delete(field);
      }),
    [],
  );
  return [params.get(key) ?? fallback, set, reset];
}

/** Keep typing immediate, but send only the settled search to the URL and query. */
export function useFinanceSearch(
  key: string,
): [string, (value: string) => void, (keys: string[]) => void, string] {
  const [committed, commit, resetUrl] = useFinanceFilter(key);
  const [input, setInput] = useState(committed);
  const ownCommit = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (ownCommit.current === committed) {
      ownCommit.current = null;
      return;
    }
    ownCommit.current = null;
    // Back/Forward or another view changed the URL, rather than our debounce.
    setInput(committed);
  }, [committed]);

  useEffect(() => {
    if (input.trim() === committed) return;
    const path = window.location.pathname;
    timer.current = setTimeout(() => {
      // Do not let an old timer undo Back/Forward or a view change.
      if (
        window.location.pathname !== path ||
        (new URL(window.location.href).searchParams.get(key) ?? "") !==
          committed
      )
        return;
      ownCommit.current = input.trim();
      commit(input.trim());
      timer.current = null;
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [input, committed, commit, key]);

  const reset = useCallback(
    (keys: string[]) => {
      if (timer.current) clearTimeout(timer.current);
      ownCommit.current = null;
      setInput("");
      resetUrl(keys);
    },
    [resetUrl],
  );

  return [input, setInput, reset, committed.trim()];
}
