export function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export const inputCls =
  "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm placeholder:text-gray-400 " +
  "focus:border-blue-light-500 focus:outline-none focus:ring-2 focus:ring-blue-light-500/20 disabled:cursor-not-allowed disabled:bg-gray-50 " +
  "dark:border-gray-800 dark:bg-gray-950 dark:text-white/90 dark:placeholder:text-white/30 dark:disabled:bg-white/5";

export const labelCls = "mb-1.5 block text-sm font-semibold text-gray-700 dark:text-gray-200";
export const helperCls = "text-xs text-gray-500 dark:text-gray-400";
export const errorTextCls = "mt-1 text-xs font-medium text-red-600 dark:text-red-400";
export const cardCls = "rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900";

const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition active:scale-95 " +
  "disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100";

export const btnBlue = `${btnBase} bg-blue-light-500 text-white hover:bg-blue-light-600`;
export const btnRed = `${btnBase} bg-brand-500 text-white hover:bg-brand-600`;
export const btnGreen = `${btnBase} bg-emerald-600 text-white hover:bg-emerald-700`;
export const btnOutline =
  `${btnBase} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 ` +
  "dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200 dark:hover:bg-white/5";
export const linkBtn = "font-semibold hover:underline disabled:cursor-not-allowed disabled:opacity-50";

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const formatDate = (value: string | null | undefined) => {
  if (!value) return "-";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

export const formatDateTime = (value: string | null | undefined) => {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const moneyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export const formatMoney = (value: number | null | undefined) =>
  value === null || value === undefined ? "-" : moneyFormat.format(value);

export const countTypeLabel = (type: string) => (type === "Physical" ? "Physical Audit" : type === "Cycle" ? "Cycle Count" : type);

export const scopeTypeLabel = (type: string) =>
  ({ BIN: "Bin / Location", ITEM: "Item", CATEGORY: "Category", WAREHOUSE: "Whole warehouse" } as Record<string, string>)[type] || type;
