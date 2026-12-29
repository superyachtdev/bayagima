import Link from "next/link";

type Props = {
  href: string | false;
  className?: string;
  scroll?: boolean;
  children: React.ReactNode;
};

/** A link, or only its words for someone who may not open the page. */
export const MaybeLink = ({ href, scroll, ...rest }: Props) =>
  href ? <Link href={href} scroll={scroll} prefetch={false} {...rest} /> : <span {...rest} />;
