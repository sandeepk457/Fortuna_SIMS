import Link from "next/link";
import React from "react";
import { House } from "lucide-react";

interface BreadcrumbProps {
  pageTitle: string;
}

const PageBreadcrumb: React.FC<BreadcrumbProps> = ({ pageTitle }) => {
  return (
    <div className="relative flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2.5 mb-6 overflow-hidden rounded-2xl border border-gray-200/80 bg-white bg-linear-to-r from-white via-white to-blue-light-50/80 py-3 pl-5 pr-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(16,24,40,0.05),0_14px_30px_-22px_rgba(0,95,153,0.55)] sm:py-3.5 sm:pl-6 sm:pr-5 dark:border-gray-800 dark:bg-gray-900 dark:from-gray-900 dark:via-gray-900 dark:to-blue-light-950/50 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_14px_30px_-22px_rgba(0,0,0,0.9)]">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-linear-to-b from-brand-500 to-blue-light-500"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-16 h-36 w-36 rounded-full bg-blue-light-500/10 blur-2xl dark:bg-blue-light-400/10"
      />
      <h2
        className="relative min-w-0 text-[1.375rem] leading-tight font-bold tracking-[-0.022em] text-gray-800 wrap-anywhere sm:text-[1.625rem] dark:text-white/90"
        x-text="pageName"
      >
        {pageTitle}
      </h2>
      <nav aria-label="Breadcrumb" className="relative min-w-0 max-w-full">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white/85 px-2.5 py-1 text-sm font-medium text-gray-500 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition-[color,background-color,border-color,box-shadow,translate]! duration-200! hover:-translate-y-px hover:border-blue-light-300 hover:bg-blue-light-50 hover:text-blue-light-600 hover:shadow-[0_8px_16px_-10px_rgba(0,95,153,0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 motion-reduce:transition-none! motion-reduce:hover:translate-y-0 dark:border-gray-800 dark:bg-white/[0.04] dark:text-gray-400 dark:hover:border-blue-light-400/40 dark:hover:bg-white/[0.08] dark:hover:text-blue-light-300"
              href="/"
            >
              <House className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Home
            </Link>
          </li>
          <li aria-hidden="true" className="text-gray-400 dark:text-gray-500">
              <svg
                className="stroke-current"
                width="17"
                height="16"
                viewBox="0 0 17 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M6.0765 12.667L10.2432 8.50033L6.0765 4.33366"
                  stroke=""
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
          </li>
          <li
            aria-current="page"
            className="min-w-0 rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-medium text-brand-700 ring-1 ring-brand-100 wrap-anywhere dark:bg-brand-500/15 dark:text-brand-200 dark:ring-brand-500/25"
          >
            {pageTitle}
          </li>
        </ol>
      </nav>
    </div>
  );
};

export default PageBreadcrumb;
