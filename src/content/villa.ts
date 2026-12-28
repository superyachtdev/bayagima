import type { StaticImageData } from "next/image";
import dining from "@/photos/dining-room.webp";
import pavilion from "@/photos/pavilion-daybed.webp";
import frangipani from "@/photos/frangipani.webp";
import living from "@/photos/living-room.webp";
import loungers from "@/photos/pool-loungers.webp";
import rose from "@/photos/rose-bedroom.webp";
import suite from "@/photos/suite-blue-bed-and-screen.webp";
import twin from "@/photos/twin-room.webp";
import white from "@/photos/white-bedroom.webp";

/** `focus` is the part of the photo to keep in view when it is cropped. */
type Photo = { photo: StaticImageData; focus: string };

export type Place = Photo & { name: string; text: string };

export const places: Place[] = [
  {
    name: "Garden",
    text: "A walled garden with frangipani trees. Monkeys often pass through.",
    photo: frangipani,
    focus: "66% 50%",
  },
  {
    name: "Pool",
    text: "22 metres long, with sun loungers and umbrellas. It’s only for you and your group.",
    photo: loungers,
    focus: "30% 50%",
  },
  {
    name: "Pavilion",
    text: "Open on all sides, with the pool around it. A good place to read or nap in the shade.",
    photo: pavilion,
    focus: "50% 50%",
  },
  {
    name: "Living room",
    text: "High ceilings, comfortable sofas and a small courtyard next to it.",
    photo: living,
    focus: "62% 50%",
  },
  {
    name: "Dining room",
    text: "One long table inside, and another outside on the veranda.",
    photo: dining,
    focus: "50% 50%",
  },
];

/** `short` is for the list on the home page. */
export type Room = Photo & { name: string; bed: string; short: string; text: string; alt: string };

export const rooms: Room[] = [
  {
    name: "The Suite",
    bed: "King bed",
    short: "Upstairs, with its own living room",
    text: "The largest room, and the only one upstairs. It has its own living room and an outdoor shower.",
    alt: "Upstairs suite with a netted four-poster and a carved timber screen",
    photo: suite,
    focus: "45% 50%",
  },
  {
    name: "Three Deluxe rooms",
    bed: "King bed in each",
    short: "Each with a patio and outdoor shower",
    text: "On the ground floor. Each has a sitting area, a walk-in closet, a private patio and an outdoor shower.",
    alt: "Deluxe room with rose armchairs and a netted four-poster",
    photo: rose,
    focus: "22% 50%",
  },
  {
    name: "Queen room",
    bed: "Queen bed",
    short: "Ground floor",
    text: "On the ground floor, with a four-poster bed.",
    alt: "Symmetrical white bedroom with a carved chest at the foot of the bed",
    photo: white,
    focus: "50% 50%",
  },
  {
    name: "Twin room",
    bed: "Two single beds",
    short: "Ground floor",
    text: "On the ground floor. A good room for children or friends sharing.",
    alt: "Two netted beds either side of a green arched window",
    photo: twin,
    focus: "50% 50%",
  },
];

/** What the price covers, for the home page. */
export const included: string[] = [
  "The whole villa, pool and garden",
  "Breakfast every day",
  "Four staff, including a chef",
  "Room cleaning and fresh pool towels",
  "Air conditioning and mosquito nets",
  "Fast Wi-Fi, indoors and out",
  "Parking",
];

export const goodToKnow: [string, string][] = [
  ["Guests", "Up to 12"],
  ["Staff", "Four, including a chef"],
  ["Breakfast", "Included every day"],
  ["Beach", "About two minutes on foot"],
  ["Children", "The pool and garden have gates you can close"],
  ["Kitchenette", "Tea, coffee, a toaster and a fridge"],
  ["Cooling", "Air conditioning"],
  ["Wi-Fi", "Fibre, indoors and out"],
  ["Power", "Backup generator"],
  ["Transport", "The staff can arrange it"],
  ["Parking", "At the villa"],
  ["Booking", "Through Airbnb"],
];
