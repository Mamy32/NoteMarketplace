import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

export interface QueryState<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  setData: (updater: (prev: T | undefined) => T | undefined) => void;
}

/** Minimal data-fetching hook: refetches whenever `key` changes, ignores stale responses. */
export function useQuery<T>(key: string | null, fetcher: () => Promise<T>): QueryState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(key !== null);
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (key === null) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    fetcherRef.current()
      .then((d) => active && setDataState(d))
      .catch((e) => active && setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', String(e?.message ?? e))))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((updater: (prev: T | undefined) => T | undefined) => setDataState((p) => updater(p)), []);
  return { data, error, loading, reload, setData };
}
