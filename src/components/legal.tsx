import { site } from "@/content/site";

export function Email() {
  return <a href={`mailto:${site.email}`}>{site.email}</a>;
}

/** Who guests deal with. The registered name shows once it is in `src/content/site.ts`. */
export function WhoWeAre() {
  return (
    <p>
      “We” means {site.name}, {site.address}.
      {site.owner && ` ${site.name} is run by ${site.owner.name}, ${site.owner.address}.`} Email{" "}
      <Email /> or call <a href={site.phone.href}>{site.phone.label}</a>.
    </p>
  );
}
