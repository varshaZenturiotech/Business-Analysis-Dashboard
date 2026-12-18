import { useApp } from "../../store/index.js";

export default function ExcludeToggle() {
  const { excludeTestData, setExcludeTestData } = useApp();
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
      <button type="button" role="switch" aria-checked={excludeTestData} onClick={() => setExcludeTestData(!excludeTestData)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${excludeTestData ? "bg-indigo-500" : "bg-slate-300 dark:bg-slate-700"}`}>
        <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${excludeTestData ? "translate-x-5" : ""}`} />
      </button>
      Exclude internal / test data
    </label>
  );
}
