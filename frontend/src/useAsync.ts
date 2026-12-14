import { useCallback, useEffect, useRef, useState } from "react";

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    run()
      .then((d) => { if (id === requestId.current) setData(d); })
      .catch((e: Error) => { if (id === requestId.current) setError(e); })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [run]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, loading, reload };
}
