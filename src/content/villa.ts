import type { StaticImageData } from "next/image";
import dining from "@/photos/dining-room.webp";
import pavilion from "@/photos/pavilion-daybed.webp";
import house from "@/photos/pool-and-house-wide.webp";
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
    name: "The garden",
    text: "Clipped green, frangipani and a clay urn, all inside the walls. Mornings start out here.",
    photo: house,
    focus: "20% 50%",
  },
  {
    name: "The pool",
    text: "Twenty-two metres of green water, with timber loungers down one side and shade at the far end.",
    photo: loungers,
    focus: "30% 50%",
  },
  {
    name: "The pavilion",
    text: "Open on every side, with water around it and a painted daybed in the middle.",
    photo: pavilion,
    focus: "50% 50%",
  },
  {
    name: "The table",
    text: "Long enough for all twelve of you. The chef cooks to order, inside or out in the garden.",
    photo: dining,
    focus: "50% 50%",
  },
  {
    name: "The rooms",
    text: "Six, with netted beds, tall green doors and bathrooms that open to the sky.",
    photo: suite,
    focus: "45% 50%",
  },
];

export type Room = Photo & { name: string; bed: string; text: string; alt: string };

export const rooms: Room[] = [
  {
    name: "The Suite",
    bed: "King",
    text: "The whole top of the house, with a private living room, views over the pool and an outdoor bathroom among tropical plants.",
    alt: "Upstairs suite with a netted four-poster and a carved timber screen",
    photo: suite,
    focus: "45% 50%",
  },
  {
    name: "Three Deluxe rooms",
    bed: "King",
    text: "Generous rooms with a place to sit, a garden patio and an outdoor shower.",
    alt: "Deluxe room with rose armchairs and a netted four-poster",
    photo: rose,
    focus: "22% 50%",
  },
  {
    name: "The Queen",
    bed: "Queen",
    text: "White walls, tall green doors and a carved chest at the foot of the bed.",
    alt: "Symmetrical white bedroom with a carved chest at the foot of the bed",
    photo: white,
    focus: "50% 50%",
  },
  {
    name: "The Twin",
    bed: "Two singles",
    text: "Two beds beneath an arched window. Good for children or friends.",
    alt: "Two netted beds either side of a green arched window",
    photo: twin,
    focus: "50% 50%",
  },
];

export const goodToKnow: [string, string][] = [
  ["Staff", "Four, on hand every day"],
  ["Breakfast", "Included every morning"],
  ["Beach", "A short walk from the gate"],
  ["Getting about", "The staff will arrange transport"],
  ["Cooling", "Air conditioning"],
  ["Wi-Fi", "Fibre"],
  ["Power", "A generator, for when the grid rests"],
  ["Booking", "Choose dates here, finish on Airbnb"],
];
