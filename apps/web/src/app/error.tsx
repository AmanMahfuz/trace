'use client';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8 text-center">
      <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
      <p className="text-sm text-neutral-600 mb-4">{error.message}</p>
      <button
        onClick={() => reset()}
        className="px-4 py-2 rounded-md bg-black text-white text-sm font-medium"
      >
        Try again
      </button>
    </main>
  );
}
