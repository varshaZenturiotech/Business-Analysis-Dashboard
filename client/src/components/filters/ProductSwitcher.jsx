import { useApp } from "../../store/index.js";

export default function ProductSwitcher({ products = [] }) {
  const { selectedProduct, setProduct } = useApp();
  return (
    <div role="tablist" aria-label="Product" className="flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
      {products.map((p) => (
        <button key={p.id} role="tab" aria-selected={p.id === selectedProduct} onClick={() => setProduct(p.id)}
          className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${p.id === selectedProduct ? "bg-indigo-500 text-white shadow-sm" : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}>
          {p.name}
        </button>
      ))}
    </div>
  );
}
