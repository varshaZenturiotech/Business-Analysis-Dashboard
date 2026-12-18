export const Table = ({ head, children }) => (
  <div className="overflow-x-auto"><table className="w-full text-left text-sm">
    <thead className="border-y border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60"><tr>{head.map((h) => <th key={h} className="px-4 py-3 font-medium text-slate-600 dark:text-slate-300">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{children}</tbody></table></div>
);
export const Td = ({ bad, warn, children }) => <td className={`whitespace-nowrap px-4 py-3 ${bad ? "font-medium text-rose-500" : warn ? "font-medium text-amber-500" : ""}`}>{children}</td>;
export const Field = ({ label, children }) => <label className="text-sm font-medium text-slate-600 dark:text-slate-300">{label}<div className="mt-1">{children}</div></label>;
export const PALETTE = ["#6366F1", "#10B981", "#F59E0B", "#F43F5E", "#8B5CF6", "#64748B", "#14B8A6", "#EAB308"];
