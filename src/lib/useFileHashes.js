import { useEffect, useMemo, useState } from 'react';

// Only active orders participate. Reordering and page-count updates must not restart the queue.
export function useFileHashes(stacks, enabled) {
  const [results,setResults] = useState(new Map());
  const request = useMemo(() => {
    if (!enabled) return '[]';
    const paths = new Map();
    for (const s of stacks || []) {
      if (s.archived) continue;
      for (const f of s.files || []) {
        if (f.path) paths.set(f.path, JSON.stringify([f.id,f.size,f.mtime]));
      }
    }
    return JSON.stringify([...paths].sort(([a],[b])=>a.localeCompare(b)));
  }, [stacks,enabled]);
  const paths = useMemo(()=>JSON.parse(request),[request]);

  useEffect(() => {
    if (!paths.length) { setResults(new Map()); return; }
    let stopped = false, running = false, again = false;
    async function check() {
      if (running) { again = true; return; }
      running = true;
      const next = new Map();
      for (let i=0; i<paths.length && !stopped; i+=12) {
        const batch = paths.slice(i,i+12);
        let values;
        try { values = await window.cloudPrint.hashFiles(batch.map(([file])=>file)); }
        catch { /* Keep path and name checks available on read errors. */ }
        batch.forEach(([file,version],j)=>next.set(file,{version,hash:values?.[j] || null}));
        if (!stopped && i+12<paths.length) {
          const completed = [...next];
          setResults(old => new Map([...old,...completed]));
        }
      }
      if (!stopped) setResults(next);
      running = false;
      if (!stopped && again) { again = false; check(); }
    }
    const timer = setTimeout(check,100);
    window.addEventListener('focus',check);
    return () => { stopped = true; clearTimeout(timer); window.removeEventListener('focus',check); };
  }, [paths]);

  // Ignore stale results immediately when a watched file is replaced, even before its new hash arrives.
  return useMemo(()=>{
    const hashes=new Map();
    for (const [file,version] of paths) {
      const saved=results.get(file);
      if (saved?.version===version) hashes.set(file,saved.hash);
    }
    return hashes;
  },[paths,results]);
}
