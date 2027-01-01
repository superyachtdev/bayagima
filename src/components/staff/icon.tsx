/** Line icons for the backend, drawn on a square of 24. */
const SHAPES = {
  today: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",
  calendar: "M4 5h16v16H4zM4 10h16M8 2.5v5M16 2.5v5",
  bookings: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h3",
  guests:
    "M9 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2.5 20.5c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M16 4a4 4 0 0 1 0 7.5M18 14.8c2.2.9 3.5 3 3.5 5.7",
  housekeeping: "M4 20.5h16M6.5 20.5v-6h11v6M9 14.5V9h6v5.5M12 9V3",
  repairs:
    "M14.5 6.5a4.5 4.5 0 0 1 5.8-3.8l-2.8 2.8 1 2 2 1 2.3-2.3a4.5 4.5 0 0 1-6 5.3L8 20.3a2.5 2.5 0 0 1-3.8-3.8L13.5 8",
  orders: "M4 17h16M5 17a7 7 0 0 1 14 0M12 10V7.5M10 7.5h4M3 20.5h18",
  drink: "M5 4h14l-1.5 16.5h-11zM5.6 9.5h12.8M14 4l1.5-2.5",
  trash: "M4 6.5h16M9 6.5V4h6v2.5M6 6.5 7 21h10l1-14.5M10 10.5v6.5M14 10.5v6.5",
  bell: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4M12 5V3",
  note: "M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5zM13.5 7l3.5 3.5",
  stock: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9M7.8 5.2l8.5 4.6",
  rooms:
    "M3 19.5v-14M3 16h18v3.5M21 16v-2.5a3 3 0 0 0-3-3h-8V16M6.5 12.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6",
  rates: "M3.5 12.5V4h8.5l8.5 8.5-8.5 8.5zM8 8.5h.01",
  discounts:
    "M6 18 18 6M7.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M16.5 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5",
  emails: "M3 5h18v14H3zM3.5 6l8.5 7 8.5-7",
  close: "M20.5 14A8.5 8.5 0 1 1 10 3.5 7 7 0 0 0 20.5 14",
  reports: "M4 4v16h16M8.5 16v-4M12.5 16V8M16.5 16v-6",
  ads: "M4 9.5v5h4l9 4.5V5L8 9.5zM8 14.5V20h3v-4M20 10v4",
  register:
    "M4 4h16v16H4zM9 11.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 16c0-1.7 1.3-2.8 3-2.8s3 1.1 3 2.8M15 9h2.5M15 13h2.5",
  settings:
    "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5",
  villa: "M3 21h18M5 21V10l7-5 7 5v11M9.5 21v-6h5v6",
  dates: "M4 5h16v16H4zM4 10h16M8 2.5v5M16 2.5v5M9.5 13.5l5 5M14.5 13.5l-5 5",
  roster: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3.5 2",
  team: "M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.5c0-3.7 3.3-6 7.5-6s7.5 2.3 7.5 6",
  groups: "M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6zM9 12l2.2 2.2L15.3 10",
  logins: "M8 15.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9M12.5 11H21.5v4M17.5 11v3",
  search: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14M15.7 15.7 21 21",
  check: "M4.5 12.5 10 18 19.5 7",
  plus: "M12 5v14M5 12h14",
  menu: "M4 6.5h16M4 12h16M4 17.5h16",
  leave: "M14 4h6v16h-6M10 8l-4 4 4 4M6 12h9",
  back: "M14.5 5.5 8 12l6.5 6.5",
  down: "M5.5 9.5 12 16l6.5-6.5",
  next: "M9.5 5.5 16 12l-6.5 6.5",
  x: "M6 6l12 12M18 6 6 18",
  print: "M7 9V3.5h10V9M7 17H4V9h16v8h-3M7 14h10v6.5H7z",
  arrive: "M10 4H4v16h6M20 12H9M13 8l-4 4 4 4",
  depart: "M14 4h6v16h-6M4 12h11M11 8l4 4-4 4",
  money: "M3 6.5h18v11H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6.5 12h.01M17.5 12h.01",
} as const;

export type IconName = keyof typeof SHAPES;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={SHAPES[name]} />
    </svg>
  );
}
