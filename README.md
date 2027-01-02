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
| Privacy policy and booking terms | `src/app/(site)/privacy/page.tsx` and `src/app/(site)/terms/page.tsx`, with the date at the top of each. Keep the policy true: change it when the site starts to collect something new or uses another company. The owner's legal name is `owner` in `src/content/site.ts` |
| Rooms, places and "Good to know" | `src/content/villa.ts` |
| Other wording | the page itself, in `src/app/` |
| Colours, type and spacing | the variables at the top of `src/styles/site.css` |
| Photos | `src/photos/`. `scripts/make-photos.mjs` makes them ready in every size before a build, so the site never has to resize one for a visitor. They all show the villa, so do not use them for the hotel |
| Film on the home page | `public/film/`, with its first frames in `src/photos/film-*.webp`. A changed film needs a new name. Each cut (`-wide`, `-tall`) has two files in full quality, `-hevc.mp4` and `.mp4` (H.264). Pack each one with `scripts/pack-film.py`, so it can start while it loads |

## The Airbnb calendar

Set `AIRBNB_ICAL_URL` to the villa's export link from Airbnb. **Treat it like a password**: anyone who has it can see when the villa is booked. Keep it in your host's settings, never in this repository.

A timer reads the link every five minutes (`triggers` in `wrangler.jsonc`), and once more just before a booking and a payment (`src/lib/availability.ts`). If Airbnb cannot be read, or sends something incomplete, the last good copy stays, and the timer tries every quarter of an hour until it works. A calendar that is suddenly empty only counts once Airbnb has sent it for an hour. After an hour without a good copy, guests cannot book here. Villa dates in the backend shows when it was last read, and what went wrong. After a day without a good copy, the page tells guests that Airbnb has the final word. Only dates are stored, never guest details.

### The link for Airbnb

Airbnb asks for a calendar link in return. Give it the site's address followed by `/calendar/villa.ics`. It holds paid bookings and the nights blocked under Dates in the backend, never the ones that came from Airbnb.

Airbnb reads the link about every three hours, and nothing here can change that. The fast link below replaces it.

### The fast link, through Host Tools

[Host Tools](https://hosttools.com) (Pro plan) has a direct line to Airbnb. The backend stays in charge of the villa's nights, and Host Tools only passes them on. It is used for nothing else: no prices, no messages (`src/lib/host-tools.ts`).

1. Connect the villa's Airbnb account in Host Tools with full access, and leave the listing off there. Connecting changes nothing on Airbnb.
2. Save the Auth Token (Host Tools, Settings, API & Integrations) in Cloudflare as the secret `HOSTTOOLS_TOKEN`.
3. Save a copy of Airbnb's prices. Then the owner turns the link on under Villa dates.

Turning it on first checks that Host Tools knows every Airbnb booking, copies nights that were closed only on Airbnb to "Blocked by us", and sends two years of nights. Only then does it switch on the sync in Host Tools. At that moment Airbnb drops our calendar link, turns on Instant Book and ends Smart Pricing. Host Tools also sets how far ahead guests can book on Airbnb, from its own listing settings.

- Our nights leave as soon as a booking or a blocked night changes. A timer checks every five minutes, and sends everything again every half hour.
- "Sync Pricing" stays off in Host Tools, so Airbnb keeps its own prices and shortest stays. Villa dates warns if someone changes that.
- Host Tools reports Airbnb bookings to `/host-tools`, signed. We then read the bookings themselves, and still read Airbnb's own link too.
- Villa dates shows when both directions last worked, and what went wrong.
- After turning it off, add our calendar link on Airbnb again.

## Booking the villa here

Guests are sent to Airbnb until all of this is done. The Bookings page of the backend lists what is still missing.

1. In Cloudflare, open the Worker's Settings, then Variables and Secrets, and add these as secrets:
   - `OWNER_PASSWORD`: at least 16 characters. It is the password of the user `owner` at `/staff`.
   - `STRIPE_SECRET_KEY`: from Stripe, under Developers, API keys. Start with the test key.
   - `STRIPE_PUBLISHABLE_KEY`: from the same page. It starts with `pk_`, and guests' browsers get to see it. It must be of the same mode, test or live, as the secret key.
2. In Stripe, under Developers, Webhooks, add an endpoint with the site's address followed by `/stripe`. Choose the events `checkout.session.completed`, `checkout.session.expired` and `payment_intent.canceled`, and the three under [Disputed payments](#disputed-payments). Save its signing secret in Cloudflare as `STRIPE_WEBHOOK_SECRET`.
3. In the backend, under Rates, check the prices and the cancellation terms, then turn on "Take bookings on the website".

With the test key, pay with card number 4242 4242 4242 4242. For real payments, replace all three Stripe values with the live ones. Live mode needs its own webhook endpoint.

### How a booking works

1. The site reads Airbnb again, then holds the nights for about half an hour. The database has one row for each night, so it cannot sell a night twice.
2. The guest checks the price and pays on our own page (`src/components/pay-form.tsx`). Stripe draws the card fields in it, so card numbers never reach this site. Stripe approves the card but does not charge it yet.
3. The site looks at Airbnb once more. If the nights are still free, it charges the card and confirms the booking. If not, it cancels the payment.

**Double bookings with Airbnb are still possible**, because Airbnb learns about a booking here only when it next reads our link, or a little later with the fast link. The Bookings page points out any clash. Someone then has to move or refund a guest.

Guests get Stripe's receipt, and their booking page stays online.

### Paying half

Villa guests choose between paying everything and paying half, as long as they can still cancel online. With 30 days under Rates, the other half is charged 29 days before check-in. Later than that, and while no days are set, they pay in full.

- Stripe keeps the card of guests who pay half, and no others. The key in `STRIPE_SECRET_KEY` must be allowed to read and create payments, which a normal secret key is.
- Cloudflare's timer charges the other half, from midnight in Sri Lanka (`chargeSecondHalves` in `src/lib/later-payments.ts`). It asks Stripe first whether the payment is there already, so a lost answer never charges twice.
- Three days before, the guest gets an email with the amount and the last day to cancel.
- If the card is refused, the guest gets a link to pay on their booking page, and we get an email. The timer tries the card once a day, three times in all, and Villa bookings shows what is unpaid.
- The guest has two days to pay, counted from that email. After that the timer cancels the booking, keeps the first half, opens the dates and tells the guest and us. It never cancels before the email has gone out.

### When a guest cancels

Under Rates, next to the terms, managers set until how many days before check-in guests can cancel online. It is 30 for the villa and empty for the hotel, which means no cancel button. A booking keeps the terms and the days it was made with, and a booking from before this existed has no button.

- The booking page shows the exact refund first: what the guest paid, less the fee that Stripe charged for that payment and does not give back. The site reads the fee from Stripe and converts it at the rate of the same payment, because Stripe takes it in the currency of our bank account (`src/lib/guest-cancel.ts`).
- Opening a link never cancels anything. The guest presses a second button, and pressing it twice refunds once.
- After the last day, the button is greyed out and the page asks the guest to email or call.
- The dates open here at once, and on Airbnb when it next reads our calendar. The guest and we get an email.
- Managers can refund less, or tick a box to refund everything when it is our fault. Without the tick, the refund cannot be more than what the guest paid less the fee. Bookings under older terms can always be refunded in full.

Stripe takes refunds from our balance there. If that is too low, for example just after a payout, Stripe holds the refund until the balance covers it, and the refund fails after 45 days. The guest's page, Today and the villa's bookings page say so for refunds that wait or failed (`src/lib/refunds.ts`). A failed refund has to be paid in another way.

The refund itself is converted at that day's rate, so the amount in our own currency can differ a little from what came in.

### Prices

Off-peak is 1 May to 16 November every year, and the rest is peak. Managers can change both dates under Rates, for the villa and the hotel apart. Nights that they mark by hand come before the season.

The villa has two discounts under Rates: one for longer stays, and one for guests who book shortly before they arrive. A guest who qualifies for both gets the larger one.

The villa has one price per night. The staff's 10% is agreed with them and must be in that price, and guests never see it, so the villa's Rates page reminds whoever sets prices. The villa used to add the fee at checkout. That goes on, with its own line, until someone ticks the box under Rates that the prices now include it. There is no way back to a fee on top.

The hotel adds its service charge, from Settings, as its own line before payment. It is a percentage of the nights, after any discount. The invoice takes the same percentage out of the total again, so nobody pays it twice. The invoice shows a little less than the guest saw, because part of the fee is VAT.

### Booking emails

When a guest has paid, for the villa or a hotel room, the site sends them a confirmation and tells us about the booking. [Resend](https://resend.com) delivers both.

1. In Resend, under Domains, add `bayagima.com`, and copy the records it shows to wherever the domain's DNS is managed.
2. Under API Keys, make a key with "Sending access". Save it in Cloudflare as the secret `RESEND_API_KEY`.
3. If you like, set `BOOKING_EMAILS_TO` (who hears about new bookings, usually `contact@bayagima.com`) and `EMAIL_FROM` (usually `Bayagima <reservations@bayagima.com>`).

Until the domain is verified, Resend only delivers from `onboarding@resend.dev` to the address of your own Resend account. That is enough to try the notices to us.

An email that fails is noted in `booking_emails` and tried again for three days, every quarter of an hour and whenever someone opens the villa's Reserve page, a booking or the villa's bookings page. That page also lists what has not gone out. A guest who cancels online gets an email too, and so do we. Bookings that staff add themselves, and those that staff cancel, send none (`src/lib/booking-emails.ts`).

### Messages from guests

Staff read and answer everything under Inbox, Guest messages. Each way in is off until it is set up.

- **Message us on the website:** the button at the bottom right. Guests choose WhatsApp, or the chat about their booking, hotel or villa. The chat asks for the email and the reference of the booking, and locks for 15 minutes after five wrong tries (`src/lib/guest-chat.ts`). It opens the chat and nothing else of the booking. This one is always on. People without a booking can ask a question with their name and email. Those have the label "No booking" in the Inbox, and our answer also goes to them by email.
  - While someone books, a small "Do you have any questions?" opens from the button once, where it covers nothing they need.
  - Each message on the website is also sent to the addresses under Inbox, Guest messages, Setup (`src/lib/chat-notices.ts`), up to 30 a day so that booking emails always have room in Resend's free plan.
- **The booking page:** turn it on under Inbox, Guest messages, Setup. The guest sees the answer on that page, and gets it by email.
- **Our mailbox at Spacemail:** save the full address as `SPACEMAIL_USER` (usually `contact@bayagima.com`) and its password as the secret `SPACEMAIL_PASSWORD` in Cloudflare. Addresses that are only an alias of that mailbox, such as `reservations@`, come along. Another mailbox does not.
  - We look every five minutes and when someone opens Messages (`src/lib/mailbox.ts`). Folders are opened read-only, so nothing gets marked, moved or deleted, and mail programs go on as before.
  - It starts with new emails. Newsletters, automatic answers, our own notices and everything from Airbnb stay out.
  - Answers leave through Resend, and a copy goes into the mailbox's Sent folder. An answer that someone sends from a mail program shows in Messages too.
- **WhatsApp:** at Meta, make a business app with WhatsApp and add the number. Save `WHATSAPP_TOKEN` (a permanent one), `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, and `WHATSAPP_VERIFY`, which is any long word you make up. As the webhook enter the site's address followed by `/messages/whatsapp` and that word, and subscribe to `messages`. A number that is used here can't stay in the normal WhatsApp app, unless one of Meta's partners connects both.

The AI only drafts and translates. It never sees a guest's email, phone number or passport from the booking, though it does see what they wrote.

### People's own email

Under Inbox, My email, everyone who signs in can connect their own mailbox at Spacemail, with its address and password. They read, answer and write there, and their mail programs go on as before.

- Only that login sees it, and the owner's login is no exception. Logins in simple mode are shared, so they have no mailbox.
- Emails stay at Spacemail. We ask for them each time and save none (`src/lib/own-mail.ts`).
- The mailbox's password is saved locked. The key comes from `OWNER_PASSWORD`, so after changing that, everyone connects again. Someone with access to both Cloudflare and the database could unlock it.
- When a manager gives someone a new password, their mailbox comes off too.
- Emails run no scripts, and pictures from elsewhere wait for a click. Files up to 10 MB can go along, and emails over 20 MB open in a mail program only.

### Booking sites

Sites such as Booking.com are reached through [Channex](https://channex.io), under Rates, Booking sites. The villa never goes there. This part has only been tested with an imitation of Channex.

1. Ask Channex if they take a single hotel with its own system. They usually sell to software makers.
2. There, make the hotel, one room type for each of ours, and for each site its own rate for each room type. Connect the sites.
3. Save `CHANNEX_KEY` as a secret and `CHANNEX_URL` as Channex gives it, up to and including `/api/v1`. Use their test system first.
4. Copy the ids of the hotel, the rooms and the rates into Rates, Booking sites, and turn it on.

Every five minutes we take in new, changed and cancelled bookings, and send free rooms and prices that changed. Between two looks a room can still be sold twice. What the system can't do by itself shows on Today. The commission is on the site's page under Agents and companies.

### Disputed payments

In Stripe, add the events `charge.dispute.created`, `charge.dispute.updated` and `charge.dispute.closed` to the webhook. A dispute then shows on Today or the villa's bookings page, with a page of proof to save as a PDF and add to the answer in Stripe.

### The staff phone app

The backend can stand on a phone's home screen (Help and phone app in the menu). Notes are empty knocks, and the phone then asks us what is new, so no guest details pass through Google or Apple.

### Other languages and ads

Under Settings, Languages and ads. The AI translates the texts of the public pages, and staff correct them. Texts that only appear after pressing something can stay in English. There is no cookie question. The tags of Google and Meta load without asking, except for visitors from the UK, the EU, the rest of the EEA, Switzerland, or an unknown country, where a yes would be needed: `/visitors` leaves the tags out for them. Anyone can turn ad cookies off in the privacy policy, and browsers that send Global Privacy Control have them off. To count bookings in Google Ads, make a Purchase conversion with an event snippet there, and copy the id (AW-) and the label from its `send_to`. With each booking we send the price, the reference and the hashed email, for enhanced conversions. Google's script never runs on the page of a booking, because it reads the private address there. After a payment the guest passes through `/reserve/booked` for a moment, which tells Google and goes back. Keep "Automatic detection" off in the settings of the Google tag, so that Google does not look for details on the page by itself. The privacy policy lists exactly what we send. With Google Analytics instead (G-), leave the label empty and turn off "Page changes based on browser history events", because we count pages ourselves and leave out the private address of a booking.

### Google Ads in the backend

Marketing, Ads and checkout shows what the ads cost, the clicks, the searches that led to them, and the bookings that Google counts. It needs the permission `ads`, which migration 0040 gives to directors.

A script inside the Google Ads account brings the numbers (`src/lib/ads-script.ts`), so we need no access to the account and no approval for Google's API. The page shows the script, with a key in it, and the steps to put it in. Every run sends the last four months to `/google-ads`, because Google can add a booking to a click up to 90 days later, and each month replaces what we had of it (`src/lib/ads.ts`). The script only reads. If you change it, the one in Google Ads has to be replaced by hand, so `/google-ads` must go on accepting what the old one sends.

We keep only totals, never who clicked. Bookings there are Google's own count. Visitors from the UK and Europe are never in it.

### Who leaves before paying

The second tab, Checkout, shows how many visits got to each step: opened the booking page, chose dates, filled in the form, went on to payment, paid. Under it is who went on to payment and left, with the dates and the price.

- The first three steps are daily totals in `checkout_counts`, without cookies, ids or addresses, so nobody has to be asked (`src/components/count-visit.tsx`, `src/lib/checkout.ts`). Each page load counts once for each step. Someone who comes back counts again.
- The browser reports them to `/staff/count`. The cookie of a staff login only goes to addresses under `/staff`, so this is how visits of our own people stay out. Programs that say they are robots stay out too.
- Payments come from the bookings themselves, so they go back to the first booking. One person counts once a month.
- "From Google ads" means that the address had Google's ad code when the visit began. It is lost when someone reloads or opens a new tab, so the real number can be a little higher.

### Hotel emails around a stay, offers and news

Managers find these under Emails in the backend.

- **Before arrival and after check-out**: off until a manager has read the words and turned them on. "Send me a test" sends both to one address.
- **Offers**: the hotel's discount codes, which these emails can carry. See below.
- **News**: only goes to people who ticked the box while booking, or told staff so, and to the opening list below. Every email has a link to stop them. At most 60 leave in a day, because Resend's free plan sends 100 in all. Raise the limit on the same page after upgrading.

The work that nobody clicks for is in `src/lib/clock.ts`: emails that wait, and passport details to delete. Cloudflare starts it every 15 minutes through `worker.mjs` (`triggers` in `wrangler.jsonc`), and so does opening the Today page. Its links use the address where someone last opened Today, until `SITE_URL` is set.

### Discount codes

Managers make codes under Discount codes in the backend, one list for the villa and one for the hotel. A code takes a percentage off the nights, until its last day or until someone stops it. A guest gets the largest discount that fits, never two together, and the service fee is worked out after it (`src/lib/offers.ts`, `quote` in `src/lib/rates.ts`).

### Staff logins

Logins are made in the backend, under Logins. You can type a password of at least 10 characters, or leave it empty and the system makes up a long random one. The made-up kind is safer: a typed password is stored with a salt and a slow hash, but only as slow as the free Cloudflare plan allows (`ROUNDS` in `src/lib/staff.ts`; raise it on the paid plan). Changing `OWNER_PASSWORD` signs everyone out.

Everyone but the owner is in a group, and the group decides what they can see and do. The owner makes groups under Groups and ticks each permission by itself. Managers, Front desk, Housekeeping, and Kitchen and pool come ready-made, and can be changed too. A change counts from the next page someone opens.

- A group can work in **simple mode**: big buttons and one step at a time, for the front desk, service and the villa, at `/staff/simple`. It changes how things look, not what people may do. Pages without a simple version are under Other jobs. Its words are in `src/components/simple/words.ts`.
- Simple mode is in **English, Sinhala and Tamil**. Each person picks at the top of Home or while clocking in, and it is remembered for them (`team.language`) on every iPad. Clocking out goes back to English. A new word goes in `words.ts`, `words-si.ts` and `words-ta.ts`, and an answer of a form in `answers.ts`; what is missing shows in English and fails `tests/language.test.ts`. Names of rooms, dishes, ingredients and cleaning lists stay as they were typed, and so do bills, the customer iPad and the normal pages. A login with a normal view sees the language only on the simple screens (`src/lib/language.ts`). `npm run dev` only knows English, so use `npm run preview`.
- A login in simple mode opens only after someone **clocks in**: the screen asks who it is and lists the names from Manage staff (`src/app/staff/clock-in/page.tsx`). What they do is saved under their own name. Clock out, or a new day at 4:00 in Sri Lanka, brings the question back. While the list is empty, simple mode opens without asking. The times are kept in `shifts`, for the roster.
- The kitchen's page rings for new orders until someone taps "Got it". Browsers only allow sound after a tap, so it has to be turned on each time the page is opened, and the page has to stay open.
- The permissions are listed in `src/lib/permissions.ts`, with how to add one.
- Every page and action asks for its permission with `requireStaff` (`src/app/staff/session.ts`). Hiding a button is only for looks.
- Each group has its own **menu**. Where it is long, pages that are opened now and then (`rare` in `src/components/staff/menu.ts`) sit under More at the bottom, which opens a small panel beside the menu, by subject. The owner can choose for each group which pages stay in front, or which buttons in simple mode, where the rest is under Other jobs. This hides nothing for good and changes no permission.
- **Authenticator app.** The owner always needs one, and so does everyone in a group with that tick under Groups. Migration 0039 ticked it for groups with manager, director or owner in their name, and for those that can make logins or open other properties. After the password comes a code from Google Authenticator or a similar app. The first time, the person sets it up and gets ten backup codes (`src/lib/two-step.ts`). Until then `whoIs` knows nobody, so no page or action opens. That also counts for browsers that were signed in before.
  - **Lost phone:** sign in with a backup code, then set up the new phone under Authenticator app. Without codes, someone who can make logins presses Lost phone under Logins.
  - **The owner** without phone and codes gives `OWNER_PASSWORD` a new value in Cloudflare, signs in with it, and sets up the app again. The apps are locked with that password, so everyone else sets up theirs again too.
- Someone who may make logins can only hand out groups, and change people, that can do no more than they can. Only the owner changes groups.
- A group can have a **largest discount code**. Managers start at 10%. People in it can’t make, change or bring back a code above that, but they can stop one. The owner has no limit.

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

### The real address

1. Connect `bayagima.com` and `www.bayagima.com` to the Worker, under Settings, Domains & Routes, and check that the new site opens there.
2. Then add the variable `SITE_URL` in the Worker's Settings, under Variables and Secrets: `https://bayagima.com`. Never before step 1 works, because it sends every visitor to that address.

`SITE_URL` sends visitors from `www` and the `workers.dev` address to the main one, puts the main address in emails and lets search engines in. Take the variable away to undo it. Keep the `workers.dev` address switched on: Stripe's webhook (`/stripe`) and Airbnb's calendar link (`/calendar/villa.ics`) use it and are never redirected. Pages of the old site go to the matching new ones. The rules are in `src/lib/address.mjs`.

Preview addresses of pull requests have no database, so their calendar, email form, bookings and backend do not work.

## Hotel sign-ups

Emails are saved in the `hotel_signups` table. To write to them, open Emails in the backend and choose "People who asked to hear when the hotel opens". To read them, open `bayagima-db` under D1 in Cloudflare and run this in its Console:

```sql
select email, datetime(created_at / 1000, 'unixepoch') as signed_up from hotel_signups order by created_at;
```

## The backend

`/staff` has two halves that share only the logins. The villa is let as a whole, so it keeps its own bookings, dates and rates. The hotel has:

| Page | What it is for |
| --- | --- |
| Today | The day in numbers, who arrives, leaves and stays, allergies, special days, money still to pay, the rooms, and how full the next 14 nights are. It links to the desk list |
| Calendar | Every room and night. Draw over empty nights to add a booking or close the room, click a booking to see it, or drag it to another room or other dates. Draw over empty nights to keep a room on hold without a payment: it is free again by itself at the time you choose, or becomes a booking (`src/lib/holds.ts`). The search finds a booking on any date, and the filters are in the address of the page |
| Bookings | Every hotel booking, by where it stands. The search at the top of each page ends here |
| Guests | One profile for each person, with their stays, likes and special days. Merges double profiles, and exports or deletes what we know about a guest |
| Discount codes | Codes for the villa and for the hotel |
| Emails | Emails around a stay, and news to people who agreed |
| A booking | Check-in with passport details, the bill and its extras, split bills, payments, check-out, invoices |
| Housekeeping | Which rooms are dirty, clean or checked, and who cleans them. Made for a phone |
| Orders | Food and drinks. Staff order on a phone, and the kitchen and the bar see it. It goes on the room bill, or on the bill of a table for outside guests. Running tabs in simple mode lists what each room has ordered and not paid |
| Hotel stock, Villa stock | Ingredients, recipes, deliveries, waste, counts and a shopping list, for each on its own |
| Repairs | Faults, with a photo |
| Rooms | Room types, rooms and the opening date |
| Rates | Peak, off-peak and own prices, longer stays, terms |
| Close the day | The day's income and payments, compared with the cash and with Stripe |
| Reports | Rooms sold, average price, income, taxes and payments by month, with a download. Also a CSV of all income by category between two dates, hotel and villa (`src/lib/income.ts`) |
| Google Ads | What the ads cost and bring, by month. For the owner and directors |
| Guest register | Everyone written down at check-in, with a download for the authorities |
| Staff roster | The week, one row for each person. Tap a day to plan a shift, or to give it to someone else when a person is sick. Hours worked adds up clocking in and out, and managers correct it there (`src/lib/roster.ts`) |
| Staff register | Full names, positions and salaries |
| Manage staff | Who works here and their positions, for the list at clock-in. Not everyone uses an iPad: without "Clocks in on the iPad" a person is only on the roster, and their shifts there count as their hours. People who leave can be brought back. Salaries are set here, in rupees a month from a day on, and show under Reports. Only the owner and groups with that permission see them, and never a login in simple mode (`src/lib/salaries.ts`) |
| Settings | Extras and their prices, taxes, invoice details, how long to keep passport details |
| Properties | Every property, and the form to add one. Behind the logo |
| Groups | What each group of staff can see and do (only the owner) |

The database starts with four sample room types and 14 sample rooms. Change them on the Rooms page. The website offers the hotel only once Stripe's keys, the opening date and the terms are in place, and "Take bookings on the website" is on. The Rooms page lists what is missing.

Every page starts with `Bar`, which has the menu, the search and the new booking button (`src/components/staff/bar.tsx`). On a phone the menu moves to the bottom. The look is in `src/styles/staff.css`, where a booking has the same colour on the calendar and in the lists. The calendar itself is `src/components/staff/board.tsx`.


The menu, extras, taxes and invoice details are placeholders. Invoices say "Sample" until someone ticks in Settings that the accountant has confirmed them.

How it fits together:

- `booking_nights` has one row for each room and night, and the database refuses a second one. Closed rooms use the same rows, so nothing can be sold twice (`src/lib/hotel.ts`, `src/lib/bookings.ts`).
- Guests book a room type. The site picks the room that leaves the fewest odd gaps (`src/lib/rooms.ts`), and staff can move them.
- What staff do with bookings is in `src/lib/front-desk.ts`, and guest profiles are in `src/lib/guests.ts`.
- Lines on a bill and payments are only ever added. A mistake is taken off with a second line, and an invoice locks its bill until a credit note cancels it (`src/lib/bills.ts`).
- The books are in dollars. The menu is in rupees, and every bill shows both with one rate. It comes online every morning at four Sri Lanka time, from Frankfurter or else ExchangeRate-API. When both are down the last rate stays, and a big jump needs both to agree (`src/lib/exchange-rate.ts`). A payment stores its rate, so a paid bill never changes (`src/lib/rupees.ts`).
- Outside guests accept their bill on an iPad at `/outsideguest-tab` before staff take the money (`src/lib/customer-screen.ts`). Staff set the iPad up once: open that address on it, sign in and press “Use this iPad for customers”. Without an iPad, payments work as before.
- A table can split its bill, by what each person had or into equal parts, and its guests can move to another table, on their own bill or on the one there (`src/lib/split.ts`). Each bill is accepted, printed and paid by itself. A part of a line is written as two `share` lines that add up to nothing, so reports stay the same.
- An outside guest has no room. Their table is a booking with the status `walk-in`, so bills, payments and reports work the same (`src/lib/tables.ts`). The villa’s guests have a tab of the same kind, on the villa’s room type. It runs for their whole stay, is in Running tabs with the label Villa, and is paid when they leave, without the iPad. Its food and drinks count in the hotel’s books.
- Taking an order is one screen, `src/components/simple/order-steps.tsx`: the menu as tiles with photos on the left and the order on the right, or behind a button on a phone. The simple and the normal page share it. Photos are uploaded under Menu, or made there with Cloudflare’s AI (`src/lib/ai-photo.ts`), and kept in the database. Without one, a tile shows a drawing.
- Every order shows when it was ordered, ready, served, cancelled and paid, and by whom, in Sri Lanka time. `order_steps` keeps each change and nothing changes those rows (`src/lib/order-steps.ts`). Orders from before 30 December 2026 show what is known: when they were ordered, cancelled and paid.
- Every dish and drink has a recipe. An order takes its ingredients out of the hotel’s stock in the same step that puts it on the bill, and cancelling brings them back, or counts them as waste if they were made (`src/lib/stock.ts`). Low stock only warns, it never stops an order. The hotel and the villa each have their own menu, recipes and stock. The hotel’s are still examples, from `drizzle/0018_stock.sql`. The villa’s menu is the real one of December 2026, but its recipes are estimates: each says so under Recipes until someone saves it. An ingredient that nobody has counted yet gives no warnings.
- Staff only take the card machine. Cash and bank transfers from before stay readable.
- Closing a day stores its report. Whatever is added later counts for the next day, so a closed day never changes (`src/lib/day-close.ts`).

### More properties

Directors and the owner click the logo to add a property in another town or country, and to go from one to the other. It is the same staff system with nothing in it.

- Each property has a database of its own, so no page can mix them up. `wrangler.jsonc` keeps four spare ones, `DB_2` to `DB_5`, and every deploy brings all of them up to date (`scripts/migrate.mjs`). Cloudflare's free plan allows ten databases in an account.
- `worker.mjs` reads the cookie `property` and puts that property's database in the place of `DB` before the site starts (`src/lib/property.mjs`). `getDb()` is then always the right one. `npm run dev` skips `worker.mjs`, so it only knows the first property. Use `npm run preview` to see others.
- The time zone and the local money follow from the country (`src/lib/place.ts`). Functions with "SriLanka" and "rupees" in their names use those of the property. Room prices stay in dollars.
- Adding one empties its database, also of the examples that migrations put there, and copies the groups (`src/lib/properties.ts`). A later migration that adds examples or changes data runs at every property, so keep it to the first one if it should be.
- Everyone signs in on the same page. Logins made at a property only work there. Directors keep their login at the first property, and lose the others the moment they lose the permission "Add properties".
- The website, the villa, card payments on the website, emails and booking sites belong to the first property. `isFirst()` keeps them off elsewhere.
- A property can be removed until it has a booking or a guest.

### When the internet is down

The desk list at `/staff/list` has the guests in the hotel, arrivals for four days, rooms, open bills and empty lines to write on. While any backend page is open, the browser of someone who may see bookings saves a copy every half hour (`src/components/staff/save-desk-list.tsx`). When a page can't be reached, `public/staff/sw.js` shows that copy instead. Signing out deletes it. It has names and phone numbers, but no passports.

Afterwards, staff can enter stays that began up to three days ago.

`tests/rehearsal.test.ts` plays a full week with 14 rooms, including such an evening, and checks that rooms, bills, invoices and closed days add up to the cent.

## What comes next

A rehearsal with real staff, then the twenty extra rooms.
