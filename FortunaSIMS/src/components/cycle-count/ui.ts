import type { CcPlanListRow } from "@/types/cycleCount";

export function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export const inputCls =
  "min-h-10 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-[inset_0_1px_2px_rgba(16,24,40,0.06)] transition-[border-color,box-shadow] duration-200 placeholder:text-gray-400 " +
  "hover:border-blue-light-300 focus:border-blue-light-500 focus:outline-none focus:shadow-[inset_0_1px_2px_rgba(16,24,40,0.06),0_0_0_4px_rgba(0,95,153,0.16)]! disabled:cursor-not-allowed disabled:bg-gray-50 " +
  "dark:border-gray-800 dark:bg-gray-950 dark:text-white/90 dark:placeholder:text-white/30 dark:hover:border-blue-light-500/50 dark:focus:shadow-[0_0_0_4px_rgba(51,142,203,0.28)]! dark:disabled:bg-white/5";

export const labelCls = "mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200";
export const helperCls = "text-xs text-gray-500 dark:text-gray-400";
export const errorTextCls = "mt-1 text-xs font-medium text-red-600 dark:text-red-400";

const surface =
  "rounded-2xl border border-gray-200/80 bg-white bg-linear-to-b from-white to-blue-light-25/70 transition-[border-color,box-shadow] duration-300 " +
  "shadow-[0_1px_2px_rgba(16,24,40,0.05),0_14px_32px_-20px_rgba(0,95,153,0.35)] hover:border-blue-light-200/80 hover:shadow-[0_2px_4px_rgba(16,24,40,0.06),0_24px_48px_-24px_rgba(0,95,153,0.5)] " +
  "dark:border-gray-800 dark:bg-gray-900 dark:from-gray-900 dark:to-gray-950 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_16px_36px_-20px_rgba(0,0,0,0.85)] " +
  "dark:hover:border-blue-light-500/30 dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_48px_-22px_rgba(0,0,0,0.95)]";

export const brandBarCls =
  "relative before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-1 before:rounded-t-2xl " +
  "before:bg-linear-to-r before:from-brand-500 before:via-brand-500/80 before:to-blue-light-500";

export const cardCls = surface;
export const pageCls = "w-full min-w-0 space-y-4 sm:space-y-6";
export const pageCardCls = `${surface} ${brandBarCls} p-4 sm:p-6`;
export const asideCardCls = `${surface} ${brandBarCls} p-4 sm:p-5`;
export const subCardCls =
  "rounded-2xl border border-gray-200/80 bg-white/70 p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[border-color,box-shadow] duration-300 " +
  "hover:border-blue-light-200/80 hover:shadow-[0_12px_28px_-20px_rgba(0,95,153,0.45)] dark:border-gray-800 dark:bg-white/[0.02] dark:hover:border-blue-light-500/25";
export const filterBarCls =
  "rounded-2xl border border-gray-200/80 bg-white/80 p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[border-color,box-shadow] duration-300 sm:p-4 " +
  "hover:border-blue-light-200/80 hover:shadow-[0_12px_28px_-20px_rgba(0,95,153,0.45)] dark:border-gray-800 dark:bg-white/[0.02] dark:hover:border-blue-light-500/25";
export const pageTitleCls = "text-xl font-semibold text-gray-800 sm:text-2xl dark:text-white";
export const actionsCls = "flex flex-wrap items-center gap-2 max-sm:[&>*]:grow";

export const toggleRowCls =
  "flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white/70 p-3 text-sm transition-[border-color,background-color,box-shadow] duration-200 " +
  "hover:border-blue-light-300 hover:bg-blue-light-25/70 hover:shadow-[0_8px_20px_-16px_rgba(0,95,153,0.6)] sm:px-4 dark:border-gray-800 dark:bg-white/[0.02] dark:hover:border-blue-light-500/40 dark:hover:bg-white/5";
export const switchCls =
  "relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-gray-300 shadow-[inset_0_1px_2px_rgba(16,24,40,0.25)] transition-colors duration-200 " +
  "before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow-[0_1px_3px_rgba(16,24,40,0.35)] " +
  "before:transition-transform before:duration-200 checked:bg-blue-light-500 checked:before:translate-x-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 focus-visible:ring-offset-2 " +
  "disabled:cursor-not-allowed disabled:opacity-50 dark:bg-gray-700 dark:checked:bg-blue-light-500 dark:focus-visible:ring-offset-gray-900";

const motion = "transition-[color,background-color,border-color,box-shadow,translate,scale]! duration-200! ease-out!";
const sheen =
  "relative isolate overflow-hidden before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:-z-10 before:w-1/2 before:-translate-x-[160%] before:skew-x-[-20deg] " +
  "before:bg-linear-to-r before:from-transparent before:to-transparent before:transition-transform before:duration-700 before:ease-out hover:before:translate-x-[260%]";
const btnCore =
  `inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold ${motion} ${sheen} active:translate-y-0 active:scale-[0.98] ` +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900 " +
  "disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100 disabled:before:hidden";
const btnBase = `${btnCore} min-h-10 px-4 py-2`;

const gloss =
  "bg-linear-to-b text-white before:via-white/40 after:pointer-events-none after:absolute after:inset-x-0 after:top-0 after:-z-10 after:h-1/2 after:rounded-t-[inherit] " +
  "after:bg-linear-to-b after:from-white/25 after:to-white/0";
export const btnBlue =
  `${btnBase} ${gloss} bg-blue-light-500 from-blue-light-500 to-blue-light-600 hover:from-blue-light-500 hover:to-blue-light-700 ` +
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_-10px_rgba(0,95,153,0.8)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_14px_26px_-10px_rgba(0,95,153,0.95)]!";
export const btnRed =
  `${btnBase} ${gloss} bg-brand-500 from-brand-500 to-brand-600 hover:from-brand-500 hover:to-brand-700 ` +
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_-10px_rgba(200,16,46,0.8)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_14px_26px_-10px_rgba(200,16,46,0.95)]!";
export const btnGreen =
  `${btnBase} ${gloss} bg-emerald-600 from-emerald-600 to-emerald-700 hover:from-emerald-600 hover:to-emerald-800 ` +
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_-10px_rgba(5,150,105,0.8)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_14px_26px_-10px_rgba(5,150,105,0.9)]!";
export const btnOutline =
  `${btnBase} border border-gray-200 bg-white bg-linear-to-b from-white to-gray-50 text-gray-700 shadow-[inset_0_1px_0_#fff,0_1px_2px_rgba(16,24,40,0.06)] before:via-blue-light-500/15 ` +
  "hover:border-blue-light-300 hover:from-white hover:to-blue-light-25 hover:text-blue-light-700 hover:shadow-[inset_0_1px_0_#fff,0_10px_20px_-12px_rgba(0,95,153,0.5)]! " +
  "dark:border-gray-800 dark:from-gray-900 dark:to-gray-950 dark:text-gray-200 dark:shadow-none dark:hover:border-blue-light-500/50 dark:hover:to-gray-900 dark:hover:text-blue-light-300";
export const btnGhost =
  `${btnCore} min-h-9 border border-transparent px-3 py-1.5 text-gray-600 before:via-blue-light-500/15 hover:border-blue-light-200 hover:bg-blue-light-25 hover:text-blue-light-700 ` +
  "hover:shadow-[0_8px_18px_-12px_rgba(0,95,153,0.55)]! dark:text-gray-300 dark:hover:border-blue-light-500/30 dark:hover:bg-white/5 dark:hover:text-blue-light-300";
export const linkBtn =
  "-my-2.5 inline-flex min-h-10 items-center rounded-lg px-1 font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/40 " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const tabCore =
  `relative inline-flex items-center rounded-xl text-sm font-semibold ${motion} active:scale-[0.98] ` +
  "after:pointer-events-none after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:transition-transform after:duration-300 hover:after:scale-x-100 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900";
const tabOn = "bg-linear-to-b text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_-10px_var(--tab-glow)] after:bg-white/70";
const segBase = `${tabCore} min-h-9 shrink-0 snap-start whitespace-nowrap px-2.5 py-1.5`;
export const segIdleCls =
  `${segBase} text-gray-600 after:bg-blue-light-500 hover:bg-white hover:text-blue-light-700 hover:shadow-[0_6px_16px_-10px_rgba(0,95,153,0.55)]! ` +
  "dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-blue-light-300";
export const segOnCls = `${segBase} ${tabOn} bg-brand-500 from-brand-500 to-brand-600 [--tab-glow:rgba(200,16,46,0.8)]`;

export const tableWrapCls =
  "custom-scrollbar overflow-x-auto overscroll-x-contain rounded-xl border border-gray-200 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-gray-800 dark:bg-gray-900/40";
export const thCls = "whitespace-nowrap bg-linear-to-b from-white/25 via-white/5 to-transparent px-4 py-3 text-left font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]";
export const thSmCls = "whitespace-nowrap bg-linear-to-b from-white/25 via-white/5 to-transparent py-2 text-left font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]";
export const trCls =
  "group border-b border-gray-100 transition-[background-color] duration-200 even:bg-blue-light-500/[0.03] hover:bg-blue-light-500/[0.08] " +
  "[&>td:first-child]:transition-shadow [&>td:first-child]:duration-200 hover:[&>td:first-child]:shadow-[inset_3px_0_0_#005F99] " +
  "dark:border-gray-800 dark:even:bg-white/[0.02] dark:hover:bg-blue-light-500/[0.14] dark:hover:[&>td:first-child]:shadow-[inset_3px_0_0_#66aad8]";
export const stickyEndCls =
  "sticky right-0 z-[1] bg-white shadow-[-10px_0_14px_-12px_rgba(16,24,40,0.35)] group-even:bg-[linear-gradient(rgba(0,95,153,0.03),rgba(0,95,153,0.03))] " +
  "group-hover:bg-[linear-gradient(rgba(0,95,153,0.08),rgba(0,95,153,0.08))] dark:bg-gray-900 dark:group-hover:bg-[linear-gradient(rgba(0,95,153,0.14),rgba(0,95,153,0.14))]";
export const stickyEndHeadCls = "sticky right-0 z-[1] bg-inherit shadow-[-10px_0_14px_-12px_rgba(16,24,40,0.35)]";
export const barCls = "rounded-full bg-linear-to-r from-blue-light-600 via-blue-light-500 to-blue-light-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]";
export const trackCls = "w-full overflow-hidden rounded-full bg-gray-200/80 shadow-[inset_0_1px_2px_rgba(16,24,40,0.12)] dark:bg-white/10";

export const pagerCls = "mt-6 flex flex-col gap-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between";
export const pagerBtnCls =
  `inline-flex min-h-10 items-center rounded-xl border border-gray-200 bg-white px-3 font-medium shadow-[0_1px_2px_rgba(16,24,40,0.05)] ${motion} hover:border-blue-light-300 hover:bg-blue-light-25 hover:text-blue-light-700 ` +
  "disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:hover:bg-white/5 dark:hover:text-blue-light-300";
export const pagerSelectCls =
  "min-h-10 rounded-xl border border-gray-200 bg-white px-2 text-sm transition-colors hover:border-blue-light-300 dark:border-gray-700 dark:bg-gray-900";

export const dialogCls =
  "mx-4 max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 shadow-[0_24px_64px_-24px_rgba(0,95,153,0.5)] ring-1 ring-black/5 sm:p-8 dark:ring-white/10 " +
  "animate-[fortunaFadeIn_200ms_ease-out] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-1 before:rounded-t-3xl " +
  "before:bg-linear-to-r before:from-brand-500 before:via-brand-500/80 before:to-blue-light-500";

export const avatarCls =
  "inline-flex shrink-0 items-center justify-center rounded-full bg-linear-to-b from-brand-50 to-brand-100 font-bold uppercase text-brand-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] ring-1 ring-inset ring-brand-500/20 " +
  "before:content-[attr(data-initials)] dark:from-brand-500/25 dark:to-brand-500/10 dark:text-brand-200";
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("");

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

export const scopeKindLabel = (kind: string) => (kind === "WAREHOUSE" ? "Warehouse" : kind === "MIXED" ? "Mixed" : scopeTypeLabel(kind));

export const scopeSummary = (plan: Pick<CcPlanListRow, "scope_kind" | "scope_labels" | "scope_count">) => {
  if (plan.scope_kind === "WAREHOUSE") return "Full WH";
  const labels = plan.scope_labels || [];
  if (!labels.length) return "-";
  const more = plan.scope_count - labels.length;
  return more > 0 ? `${labels.join(", ")} +${more} more` : labels.join(", ");
};

export const formatPercent = (value: number | null | undefined) =>
  value === null || value === undefined ? "-" : Number(value).toFixed(2);

const qtyFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

export const formatQty = (value: number | null | undefined) =>
  value === null || value === undefined ? "-" : qtyFormat.format(Number(value));
