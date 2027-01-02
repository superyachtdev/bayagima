import type { Permission } from "@/lib/permissions";

/** Short guides for staff. Each one shows only to people who can do it. */
export const GUIDES: { title: string; needs: Permission; href: string; steps: string[] }[] = [
  {
    title: "Add a booking for someone who calls",
    needs: "book",
    href: "/staff/bookings/new",
    steps: [
      "Press New booking at the top.",
      "Choose the dates and a free room. The price fills in by itself.",
      "Type the guest’s name, and their email if they want a confirmation.",
      "Choose if they pay now with a link or at the desk, then save.",
    ],
  },
  {
    title: "Check a guest in",
    needs: "check-in",
    href: "/staff/today",
    steps: [
      "Open Today and press the guest under Arrivals.",
      "Enter who is staying, with their passport details. If they checked in online, just compare them.",
      "Press Check in. The room now shows as taken.",
    ],
  },
  {
    title: "Check a guest out",
    needs: "check-in",
    href: "/staff/today",
    steps: [
      "Open the booking and look at the bill together.",
      "Take the payment on the card machine and write it down on the bill.",
      "Print the bill if they want it, then press Check out. The room goes on the cleaning list.",
    ],
  },
  {
    title: "Move a guest to another room or other dates",
    needs: "book",
    href: "/staff/calendar",
    steps: [
      "Open the calendar and drag the booking to its new place. With a finger, hold it for a moment first.",
      "To make a stay longer or shorter, pull one of its ends. With a finger, tap it first.",
      "Check the dates and the price in the card that opens, and save. If the room is taken, nothing changes.",
      "Or open the booking and find Change the dates or the room.",
      "For a move halfway through the stay, open Change rooms on the way.",
    ],
  },
  {
    title: "Answer a guest’s message",
    needs: "messages",
    href: "/staff/guests/messages",
    steps: [
      "Open Inbox, then Guest messages. The one who has waited longest is first.",
      "Write your answer, or press Suggest an answer and correct it.",
      "Press Send. It goes back the way the guest wrote to us.",
      "Guests with a booking can also write with Message us on the website. We have checked their email and reference.",
      "No booking means that someone asked a question on the website. Nobody checked who they are, so don’t tell them about any booking.",
      "To see everything we wrote to each other, open their booking and press Guest comms.",
    ],
  },
  {
    title: "Clean and check a room",
    needs: "housekeeping",
    href: "/staff/housekeeping",
    steps: [
      "Open Housekeeping. Rooms for arrivals today come first.",
      "Tick the list for the room, then mark it clean.",
      "Someone else looks at it and marks it checked.",
    ],
  },
  {
    title: "Report something broken",
    needs: "repairs",
    href: "/staff/repairs",
    steps: [
      "Open Jobs and repairs, and write what is wrong and where.",
      "Add a photo if it helps.",
      "When it is fixed, mark it as done.",
    ],
  },
  {
    title: "Take an order",
    needs: "orders",
    href: "/staff/orders",
    steps: [
      "Open Orders and press Take an order.",
      "Choose the room or the table, then tap the dishes and drinks.",
      "Send it. The kitchen and the bar see it at once, and it goes on the bill.",
      "Without internet, keep taking orders. They wait on the iPad and leave when it is back.",
    ],
  },
  {
    title: "Split a bill, or move guests to another table",
    needs: "orders",
    href: "/staff/simple/tables",
    steps: [
      "Tap the table, then Split the bill.",
      "Tap what one person had and make their bill, or choose that everyone pays the same.",
      "Tap each bill to print it and take the money. Put it all on one bill undoes the split.",
      "If they sit down somewhere else, press Move to another table. Their bill goes with them.",
    ],
  },
  {
    title: "Count the stock",
    needs: "hotel-stock",
    href: "/staff/stock/hotel",
    steps: [
      "Open Hotel stock and press Count, Waste or Delivery at the top.",
      "For a count, type what is really there. The difference is written down.",
    ],
  },
  {
    title: "Change a price",
    needs: "hotel-rates",
    href: "/staff/rates?room=hotel",
    steps: [
      "Open Rates and choose the room type.",
      "Change the usual price for the season, or mark some nights in the calendar with their own.",
      "Bookings that are already made keep their price.",
    ],
  },
  {
    title: "Close the day",
    needs: "close-day",
    href: "/staff/close",
    steps: [
      "Do this in the evening, when the last bill is paid.",
      "Open Close the day and compare the card machine’s total with ours.",
      "Write a note about any difference, then close. The day can’t change after that.",
    ],
  },
  {
    title: "When the internet is down",
    needs: "bookings",
    href: "/staff/list",
    steps: [
      "This computer keeps a copy of the desk list. Open the backend, and it shows by itself.",
      "Write new guests on paper. You can still enter their stay up to three days later.",
    ],
  },
];
