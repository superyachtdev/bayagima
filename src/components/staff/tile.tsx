/** One number at the top of a page, inside <dl className="tiles">. */
export function Tile({
  name,
  value,
  children,
}: {
  name: string;
  value: string | number;
  children?: React.ReactNode;
}) {
  return (
    <div className="tile">
      <dt className="tile__name">{name}</dt>
      <dd>
        <b>{value}</b>
        <small>{children}</small>
      </dd>
    </div>
  );
}
