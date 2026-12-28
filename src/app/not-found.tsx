import Link from "next/link";

export default function NotFound() {
  return (
    <main className="lost in">
      <h1>Page not found</h1>
      <p>Sorry, we couldn’t find that page.</p>
      <Link href="/" className="go">
        Go to the home page
      </Link>
    </main>
  );
}
