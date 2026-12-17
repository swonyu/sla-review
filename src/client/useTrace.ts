import { useEffect, useRef, useState } from 'react';

export function useTrace(data: object) {
  const [selected, select] = useState<string | null>(null);
  // Browser Back closes the detail before leaving the comparison. Only the view
  // marker enters history. File selections and IDs live in this component.
  const lastId = useRef<string | null>(null);
  useEffect(() => {
    // A later Forward must never reuse the last selection on a different pair.
    lastId.current = null;
    function onTravel(event: PopStateEvent) {
      select(event.state?.slaTrace ? lastId.current : null);
    }
    window.addEventListener('popstate', onTravel);
    return () => window.removeEventListener('popstate', onTravel);
  }, [data]);

  function open(id: string) {
    try {
      history.pushState({ slaTrace: true }, '');
      lastId.current = id;
    } catch {
      // An embedded browser can restrict history. Escape and Close still work.
      lastId.current = null;
    }
    select(id);
  }

  function close() {
    if (lastId.current && history.state?.slaTrace) history.back();
    else select(null);
  }

  return { selected, open, close };
}
