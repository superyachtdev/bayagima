import { Tabs } from "./head";

/** Everything there is to do in the house apart from cleaning. */
export const JobTabs = ({ here }: { here: "repairs" | "jobs" | "found" }) => (
  <Tabs
    label="Lists"
    tabs={[
      { name: "Repairs", href: "/staff/repairs", here: here === "repairs" },
      { name: "Jobs and requests", href: "/staff/repairs/jobs", here: here === "jobs" },
      { name: "Lost property", href: "/staff/repairs/found", here: here === "found" },
    ]}
  />
);

/** A photo that only staff can open, which next/image does not know about. */
export const StaffPhoto = ({ id, alt }: { id: number; alt: string }) => (
  <a href={`/staff/photos/${id}`}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/staff/photos/${id}`} alt={alt} className="photo" loading="lazy" />
  </a>
);
