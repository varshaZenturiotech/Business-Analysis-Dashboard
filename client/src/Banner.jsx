import { fmt } from './api.js';

export default function Banner({ raw, included, rules, enabled }) {
  const excluded = raw - included;
  const on = rules.filter((r) => enabled.includes(r.id)).map((r) => r.label);
  return (
    <div className="banner">
      {on.length
        ? <>Showing <b>{fmt(included)}</b> of {fmt(raw)} records. Excluded <b>{fmt(excluded)}</b> ({raw ? ((excluded / raw) * 100).toFixed(1) : 0}%): {on.join(', ')}.</>
        : <>No exclusions applied. Showing all <b>{fmt(raw)}</b> records, including any internal or test data.</>}
    </div>
  );
}
