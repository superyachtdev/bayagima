import { Icon } from "./icon";

type Props = { item: { kind: "food" | "drinks"; photo: string } };

/** The photo of a dish or drink, or a drawing if there is none. Its name is always beside it. */
export const MenuPhoto = ({ item }: Props) => (
  <span className="menu-photo">
    {item.photo ? (
      // These are small already, and next/image is set up for the photos of the website.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={item.photo} alt="" loading="lazy" decoding="async" />
    ) : (
      <Icon name={item.kind === "food" ? "orders" : "drink"} />
    )}
  </span>
);
