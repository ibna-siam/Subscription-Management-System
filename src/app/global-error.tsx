"use client";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="m-0 bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-6 py-12">
          <div className="rounded-lg border border-stone-300 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
            <h1 className="m-0 text-xl font-semibold">
              Application failed to render
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              A critical rendering error interrupted the page shell. Reload the
              view to recover your session.
            </p>
            {error.digest ? (
              <p className="mt-2 font-mono text-xs text-stone-500">
                Diagnostic digest: {error.digest}
              </p>
            ) : null}
            <div className="mt-5">
              <button
                type="button"
                onClick={reset}
                className="rounded-md bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white"
              >
                Reload application
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
