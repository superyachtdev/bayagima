import { Chat } from "@/components/chat";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { LoadAhead } from "@/components/load-ahead";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      {children}
      <Footer />
      <Chat />
      <LoadAhead />
    </>
  );
}
