import React from "react";
import { ExternalLink } from "lucide-react";

export default function SidebarWidget() {
  return (
    <div
      className={`
        relative isolate mx-auto mt-6 mb-10 w-full max-w-60 overflow-hidden rounded-2xl border border-brand-100 bg-white bg-linear-to-br from-brand-25 via-white to-blue-light-50 px-4 py-5 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_0_0_4px_rgba(200,16,46,0.04),0_16px_32px_-20px_rgba(200,16,46,0.5)] dark:border-brand-500/20 dark:bg-gray-900 dark:from-gray-900 dark:via-gray-950 dark:to-blue-light-950/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_0_0_4px_rgba(200,16,46,0.06),0_16px_32px_-20px_rgba(0,0,0,0.9)]`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-linear-to-r from-brand-500 via-brand-400/70 to-blue-light-500"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-12 -z-10 h-28 w-28 rounded-full bg-brand-500/15 blur-2xl"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-12 -left-10 -z-10 h-28 w-28 rounded-full bg-blue-light-500/15 blur-2xl"
      />
      <h3 className="mb-2 bg-linear-to-r from-brand-500 to-blue-light-500 bg-clip-text text-lg font-bold tracking-tight text-transparent dark:from-brand-300 dark:to-blue-light-300">
        Fortuna SIMS
      </h3>
      <p className="mb-4 text-gray-500 text-theme-sm dark:text-gray-400">
        "A Product From Fortuna Global Supply Chain Systems"
      </p>
      <a
        href="https://fortunaglobalsupplychain.com/"
        target="_blank"
        rel="nofollow"
        className="group relative flex items-center justify-center gap-2 overflow-hidden p-3 font-semibold text-white rounded-xl bg-brand-500 bg-linear-to-b from-brand-500 to-brand-600 text-theme-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_10px_20px_-10px_rgba(200,16,46,0.85)] transition-[translate,box-shadow,background-color]! duration-200! hover:-translate-y-0.5 hover:from-brand-600 hover:to-brand-700 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_14px_26px_-10px_rgba(200,16,46,0.95)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white active:translate-y-0 motion-reduce:transition-none! motion-reduce:hover:translate-y-0 dark:focus-visible:ring-offset-gray-900 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-1/2 before:-translate-x-full before:-skew-x-12 before:bg-linear-to-r before:from-transparent before:via-white/40 before:to-transparent before:transition-transform before:duration-700 hover:before:translate-x-[250%] motion-reduce:before:hidden"
      >
        Visit Website
        <ExternalLink className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0" aria-hidden="true" />
      </a>
    </div>
  );
}
