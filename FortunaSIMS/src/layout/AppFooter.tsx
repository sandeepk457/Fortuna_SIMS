export default function AppFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="relative mt-auto w-full border-t border-gray-200/80 bg-white/70 bg-linear-to-b from-white/90 to-blue-light-25/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_-10px_24px_-22px_rgba(0,95,153,0.5)] dark:border-gray-800 dark:bg-gray-900/80 dark:from-gray-900/90 dark:to-gray-950/90 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-linear-to-r from-brand-500 via-brand-400/50 to-blue-light-500"
      />
      <div className="flex min-h-12 flex-col items-center justify-center gap-0.5 px-4 py-3 text-center text-xs leading-5 text-gray-500 sm:min-h-14 sm:flex-row sm:justify-between sm:gap-4 sm:py-2 sm:text-left md:px-6 2xl:px-8 dark:text-gray-400">
        <p className="min-w-0 wrap-anywhere">
          © {year} Fortuna Global Supply Chain Systems · Fortuna SIMS
        </p>
        <p className="min-w-0 font-medium text-blue-light-600 wrap-anywhere dark:text-blue-light-300">
          Supply &amp; Inventory Management System
        </p>
      </div>
    </footer>
  );
}
