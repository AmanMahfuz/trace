import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8 text-center">
      <h1 className="text-2xl font-bold mb-2">Page not found</h1>
      <Link href="/" className="text-sm underline">
        Return home
      </Link>
    </main>
  );
}
