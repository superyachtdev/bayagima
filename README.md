# Bayagima

The website for Bayagima in Ahangama, Sri Lanka: the villa, and the fourteen-bedroom hotel that is being built.

- **Villa**: guests book the whole villa here once direct booking is turned on, and on Airbnb. The two calendars are linked.
- **Hotel**: collects emails until booking is turned on. Then guests choose a room type, and pay on this site.
- **Backend**: at `/staff`, for bookings, rates, rooms and guests.

Built with Next.js and TypeScript. It runs on Cloudflare, with Cloudflare D1 as the database.

## Run it

You need Node 22 or newer. The database runs on your own computer too, with nothing to install.

```sh
npm install
cp .env.example .env.local   # then fill in the Airbnb link
npm run db:migrate
npm run dev
```

The pages also open without a database. The calendar then says that nights are not confirmed, and the email form says that it could not save.

| Command | What it does |
| --- | --- |
| `npm test` | Tests, with a throwaway copy of the database |
| `npm run lint`, `npm run typecheck` | Code checks |
| `npm run db:generate` | Writes a migration after `src/db/schema.ts` changes |
| `npm run db:migrate` | Applies migrations to the database on your computer |
| `npm run preview` | Runs the site the way Cloudflare does |

## Where to change things

| To change | Edit |
| --- | --- |
| Contact details, WhatsApp, Airbnb link and rating | `src/content/site.ts` |
| Rooms, places and "Good to know" | `src/content/villa.ts` |
| Other wording | the page itself, in `src/app/` |
| Colours, type and spacing | the variables at the top of `src/styles/site.css` |
| Photos | `src/photos/`. They all show the villa, so do not use them for the hotel |
| Film on the home page | `public/film/`, with its first frames in `src/photos/film-*.webp`. A changed film needs a new name |

## The Airbnb calendar

Set `AIRBNB_ICAL_URL` to the villa's export link from Airbnb. **Treat it like a password**: anyone who has it can see when the villa is booked. Keep it in your host's settings, never in this repository.

When someone opens the Reserve page and the last copy is more than ten minutes old, the site reads the link again (`src/lib/availability.ts`). If Airbnb cannot be read, or sends something incomplete, the last good copy stays. After a day without a good copy, the page tells guests that Airbnb has the final word. Only dates are stored, never guest details.

### The link for Airbnb

Airbnb asks for a calendar link in return. Give it the site's address followed by `/calendar/villa.ics`. It holds only nights blocked on our side, never the ones that came from Airbnb. There is no screen for blocking nights yet, so until then this does it, in the Console of `bayagima-db` under D1 in Cloudflare. The second date is the morning the villa is free again.

```sql
insert or ignore into calendar_feeds (id) values ('villa-own');
insert into calendar_blocks (feed_id, starts_on, ends_on) values ('villa-own', '2027-03-01', '2027-03-05');
```

Airbnb reads the link about every three hours.

## Putting it online

The site runs on [Cloudflare Workers](https://dash.cloudflare.com/?to=/:account/workers-and-pages), built with [OpenNext](https://opennext.js.org/cloudflare).

1. In Cloudflare, open Workers & Pages, choose Create application, then GitHub, and pick this repository.
2. Keep the name `bayagima`, which must match `wrangler.jsonc`. The build command is `npm run build` and the deploy command is `npm run deploy`.
3. Deploy. Cloudflare gives the site a `workers.dev` address.
4. Under Settings, Build, Branch control, make sure the production branch is `main`. Every change to `main` then goes out by itself, and pull requests get their own preview address.

The first deploy also creates the database, `bayagima-db`, and later ones apply new migrations. The build needs two settings for that:

1. In [My Profile, API Tokens](https://dash.cloudflare.com/profile/api-tokens), edit the token that the build uses and add the permission Account, D1, Edit. The token Cloudflare makes by itself does not have it.
2. In the Worker's Settings, under Build, set the deploy command to `npm run deploy`.

For the calendar, add `AIRBNB_ICAL_URL` in the Worker's Settings, under Variables and Secrets, as a secret.

Set `SITE_URL` there and in the build variables, but only when the site moves to its real address, because that lets search engines in.

Preview addresses of pull requests have no database, so their calendar and email form do not work.

## Hotel sign-ups

Emails are saved in the `hotel_signups` table. To read them, open `bayagima-db` under D1 in Cloudflare and run this in its Console:

```sql
select email, datetime(created_at / 1000, 'unixepoch') as signed_up from hotel_signups order by created_at;
```

## The backend

`/staff` has two halves that share only the logins. The villa is let as a whole, so it keeps its own bookings, dates and rates. The hotel has:

| Page | What it is for |
| --- | --- |
| Today | Who arrives, leaves and stays, allergies, and money still to pay |
| Calendar | Every room and night. Click an empty night to add a booking, or a booking to move, change or cancel it |
| Guests | One profile for each person, with their stays |
| Rooms | Room types, rooms and the opening date (managers) |
| Rates | Peak, off-peak and own prices, longer stays, terms (managers) |

The database starts with four sample room types and 14 sample rooms. Change them on the Rooms page. The website offers the hotel only once Stripe's keys, the opening date and the terms are in place, and "Take bookings on the website" is on. The Rooms page lists what is missing.

How it fits together:

- `booking_nights` has one row for each room and night, and the database refuses a second one. Closed rooms use the same rows, so nothing can be sold twice (`src/lib/hotel.ts`, `src/lib/bookings.ts`).
- Guests book a room type. The site picks the room that leaves the fewest odd gaps (`src/lib/rooms.ts`), and staff can move them.
- What staff do with bookings is in `src/lib/front-desk.ts`, and guest profiles are in `src/lib/guests.ts`.

## What comes next

Bills, housekeeping and orders at the pool, in the same database and backend.
