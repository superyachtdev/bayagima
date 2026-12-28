import Link from "next/link";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="lost in">
        <h1>Page not found</h1>
        <p>Sorry, we couldn’t find that page.</p>
        <Link href="/" className="go">
          Go to the home page
        </Link>
      </main>
      <Footer />
    </>
  );
}
