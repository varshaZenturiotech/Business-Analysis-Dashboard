import { useApp } from "../../store/index.js";

// One checkbox per exclusion rule from products.json; only active while the master switch is on
export default function RuleFilters({ rules = [] }) {
  const { enabledRules, toggleRule, excludeTestData } = useApp();
  return (
    <fieldset disabled={!excludeTestData} className="space-y-2 disabled:opacity-50">
      <legend className="mb-2 text-xs font-medium text-slate-400">Exclusion rules</legend>
      {rules.map((r) => (
        <label key={r.id} title={r.description} className="flex cursor-pointer items-start gap-2 text-sm text-slate-300">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-800 accent-indigo-500" checked={(enabledRules || []).includes(r.id)} onChange={() => toggleRule(r.id)} />
          {r.label}
        </label>
      ))}
    </fieldset>
  );
}
