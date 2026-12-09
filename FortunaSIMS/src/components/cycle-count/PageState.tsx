import { btnOutline, cx } from "./ui";

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 sm:flex-row sm:items-center sm:justify-between">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className={cx(btnOutline, "py-1.5")} onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function NoticeBanner({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
      {message}
    </div>
  );
}

export function SkeletonRows({ rows, cols }: { rows: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} className="border-b border-gray-100 dark:border-gray-800">
          {Array.from({ length: cols }, (__, col) => (
            <td key={col} className="px-4 py-4">
              <div className="h-3 w-full max-w-[140px] animate-pulse rounded bg-gray-200 dark:bg-white/10" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function NoAccess({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
      {message}
    </div>
  );
}
