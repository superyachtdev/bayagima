import Link from "next/link";

export default function NotFound() {
  return (
    <main className="lost in">
      <h1>There is nothing at this address</h1>
      <p>The page may have moved. The house has not.</p>
      <Link href="/" className="go">
        Back to the start
      </Link>
    </main>
  );
}
