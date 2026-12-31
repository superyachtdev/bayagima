"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import logo from "@/photos/logo.png";

const places = [
  { href: "/villa", name: "The Villa" },
  { href: "/hotel", name: "The Hotel" },
];

/**
 * The header stays on screen between pages, so a clicked link would keep the focus and show its
 * outline at the next key press. People who press Enter on it (detail 0) keep their place.
 */
function releaseFocus(event: MouseEvent) {
  if (event.detail > 0 && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

export function Header() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  // On the home page the header is see-through while the film is behind it, then turns white.
  const home = pathname === "/";
  const [past, setPast] = useState(false);
  useEffect(() => {
    const film = home && document.querySelector(".opening--full");
    if (!film) return;
    const observer = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting), {
      rootMargin: "-88px 0px 0px 0px",
    });
    observer.observe(film);
    return () => {
      observer.disconnect();
      setPast(false);
    };
  }, [home]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const links = places.map(({ href, name }) => {
    const here = pathname === href;
    return (
      <Link
        key={href}
        href={href}
        className={here ? "is-here" : undefined}
        aria-current={here ? "page" : undefined}
        onClick={close}
      >
        {name}
      </Link>
    );
  });
  const contact = (
    <a href="#contact" onClick={close}>
      Contact
    </a>
  );

  return (
    <>
      <header className={home && !past ? "top top--over" : "top"} onClick={releaseFocus}>
        <nav className="top__places" aria-label="Main">
          {links}
          {contact}
        </nav>
        <button
          type="button"
          className="menu"
          aria-expanded={open}
          aria-controls="menu"
          onClick={() => setOpen(!open)}
        >
          {open ? "Close" : "Menu"}
        </button>
        <Link href="/" onClick={close}>
          <Image src={logo} alt="Bayagima, home" className="top__logo" sizes="140px" loading="eager" />
        </Link>
        <div className="top__end">
          {/* Empty until there is another language, see for-visitors.tsx. */}
          <div id="languages" translate="no" />
          <Link href="/reserve" className="go" onClick={close}>
            Reserve
          </Link>
        </div>
      </header>
      {open && (
        <nav className="sheet" id="menu" aria-label="Menu">
          <Link href="/" onClick={close}>
            Home
          </Link>
          {links}
          {contact}
        </nav>
      )}
    </>
  );
}
