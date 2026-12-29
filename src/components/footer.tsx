import Image from "next/image";
import Link from "next/link";
import { site } from "@/content/site";
import logo from "@/photos/logo.png";

export function Footer() {
  return (
    <footer className="end" id="contact">
      <Image src={logo} alt="" sizes="210px" />
      <address>{site.address}</address>
      <div className="end__ways">
        <a href={`mailto:${site.email}`}>{site.email}</a>
        <a href={site.phone.href}>{site.phone.label}</a>
        {site.whatsapp && (
          <a href={site.whatsapp} target="_blank" rel="noopener">
            WhatsApp
          </a>
        )}
        <a href={site.instagram} target="_blank" rel="noopener">
          Instagram
        </a>
      </div>
      <small>
        © {site.name}
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </small>
    </footer>
  );
}
