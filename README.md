# Bayagima

The website for Bayagima in Ahangama, Sri Lanka: the villa, and the fourteen-bedroom hotel that is being built.

- **Villa**: guests pick their dates here and finish the booking on Airbnb. The calendar is copied from Airbnb.
- **Hotel**: collects emails until it opens. It will be booked and paid for directly on this site.

Built with Next.js, TypeScript and Postgres.

## Run it

You need Node 22 or newer and a Postgres database.

```sh
npm install
cp .env.example .env.local   # then fill it in
npm run db:migrate
npm run dev
```

The pages also open without a database. The calendar then says that nights are not confirmed, and the email form says that it could not save.

| Command | What it does |
| --- | --- |
| `npm test` | Tests, with a throwaway database in memory |
| `npm run lint`, `npm run typecheck` | Code checks |
| `npm run db:generate` | Writes a migration after `src/db/schema.ts` changes |
| `npm run db:migrate` | Applies migrations to `DATABASE_URL`. Vercel does this by itself |

## Where to change things

| To change | Edit |
| --- | --- |
| Contact details, WhatsApp, Airbnb link and rating | `src/content/site.ts` |
| Rooms, places and "Good to know" | `src/content/villa.ts` |
| Other wording | the page itself, in `src/app/` |
| Colours, type and spacing | the variables at the top of `src/styles/site.css` |
| Photos | `src/photos/`. They all show the villa, so do not use them for the hotel |

## The Airbnb calendar

Set `AIRBNB_ICAL_URL` to the villa's export link from Airbnb. **Treat it like a password**: anyone who has it can see when the villa is booked. Keep it in your host's settings, never in this repository.

When someone opens the Reserve page and the last copy is more than ten minutes old, the site reads the link again (`src/lib/availability.ts`). If Airbnb cannot be read, or sends something incomplete, the last good copy stays. After a day without a good copy, the page tells guests that Airbnb has the final word. Only dates are stored, never guest details.

## Putting it online

The site is set up for [Vercel](https://vercel.com/new), with a Neon Postgres database from Vercel's Storage tab. Connecting the database adds `DATABASE_URL`. Add `AIRBNB_ICAL_URL` under Settings, Environment Variables, and mark it as sensitive. New settings only apply after a redeploy.

Each production release from Vercel applies new migrations first (`vercel-build` in `package.json`). Set `SITE_URL` only when the site moves to its real address, because that lets search engines in.

## Hotel sign-ups

Emails are saved in the `hotel_signups` table:

```sql
select email, created_at from hotel_signups order by created_at;
```

## What comes next

Rooms, rates, reservations and guests for the hotel will be new tables in the same database, with Stripe taking the payments. The villa's calendar already lives there, so a later property management system can read everything in one place.
