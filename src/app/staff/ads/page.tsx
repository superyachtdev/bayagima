import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connectAds } from "./actions";
import { Month } from "../forms";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { CopyButton } from "@/components/staff/copy-button";
import { Head } from "@/components/staff/head";
import { Icon } from "@/components/staff/icon";
import { Tile } from "@/components/staff/tile";
import { getDb } from "@/db";
import { countWebsiteBookings, isLate, lastAds, readAds, sum, type AdLine } from "@/lib/ads";
import { adsScript } from "@/lib/ads-script";
import { formatDay, formatTime, monthAt, todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { isFirst } from "@/lib/place";
import { money } from "@/lib/rates";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Google Ads" };

const whole = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 0 });
/** Google can share one booking between clicks. */
const part = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });
const clicksOf = (n: number) => `${whole(n)} ${n === 1 ? "click" : "clicks"}`;

export default async function AdsPage({ searchParams }: PageProps<"/staff/ads">) {
  const who = await requireStaff("ads");
  if (!isFirst()) redirect("/staff/today");
  const db = getDb();
  const today = todayInSriLanka();
  const month = Month.catch(today.slice(0, 7)).parse((await searchParams).month);
  const [{ adsKey, googleTag }, last, ads, booked] = await Promise.all([
    readSettings(db),
    lastAds(db),
    readAds(db, month),
    countWebsiteBookings(db, month),
  ]);
  const { name, days } = monthAt(`${month}-01`, 0);
  const beside = (offset: number) => monthAt(`${month}-01`, offset).days[0].slice(0, 7);

  return (
    <>
      <Bar who={who} here="/staff/ads" />
      <main>
        <Head title="Google Ads" about={last ? name : "What your ads cost, and what they bring."}>
          {last && (
            <span className="seg">
              <Link href={`/staff/ads?month=${beside(-1)}`} aria-label="Month before">
                <Icon name="back" />
              </Link>
              <Link href="/staff/ads">This month</Link>
              {month < today.slice(0, 7) && (
                <Link href={`/staff/ads?month=${beside(1)}`} aria-label="Month after">
                  <Icon name="next" />
                </Link>
              )}
            </span>
          )}
        </Head>
        {last && isLate(last) && (
          <p className="bad">
            Nothing has come from Google since {formatTime(last)}. In Google Ads, open Tools, Bulk
            actions, Scripts, and look at what it says next to the script.
          </p>
        )}
        {!last && <Connect adsKey={adsKey} site={await siteUrl()} />}
        {last && !ads && <p className="card none">No ads in this month.</p>}
        {ads && (
          <>
            {!googleTag && (
              <p className="warn">
                Bookings from ads are not counted yet. Google’s id is missing in Settings, under
                Languages and ads.
              </p>
            )}
            <Numbers total={sum(ads.days)} currency={ads.currency} booked={booked} />
            <Days lines={ads.days} days={days} currency={ads.currency} />
            <Lines
              title="What people searched for"
              about="The words they typed before they saw your ad. Google leaves out rare searches, so these add up to less than the total."
              first="Search"
              lines={ads.searches}
              currency={ads.currency}
            />
            <Lines
              title="Your keywords"
              about="The words you chose in Google Ads."
              first="Keyword"
              lines={ads.keywords}
              currency={ads.currency}
            />
            {ads.campaigns.length > 1 && (
              <Lines title="Campaigns" first="Campaign" lines={ads.campaigns} currency={ads.currency} />
            )}
          </>
        )}
        {last && (
          <>
            <p>
              <small>
                Last from Google: {formatTime(last)}
                {ads && `, account ${ads.number}${ads.account && ` (${ads.account})`}`}. Google itself
                can be a few hours behind, and can add a booking to an earlier day.
              </small>
            </p>
            <details>
              <summary>Connect Google Ads again</summary>
              <Connect adsKey={adsKey} site={await siteUrl()} />
            </details>
          </>
        )}
      </main>
    </>
  );
}

function Numbers({ total: t, currency, booked }: { total: AdLine; currency: string; booked: number }) {
  const say = (cents: number) => money(Math.round(cents), currency);
  const cost = t.micros / 10_000;
  return (
    <dl className="tiles">
      <Tile name="Spent" value={say(cost)}>
        {t.clicks > 0 ? `${say(cost / t.clicks)} for each click` : "no clicks yet"}
      </Tile>
      <Tile name="Clicks" value={whole(t.clicks)}>
        the ad was shown {whole(t.shown)} {t.shown === 1 ? "time" : "times"}
      </Tile>
      <Tile name="Bookings from ads" value={part(t.bookings)}>
        {t.bookings > 0 ? `${say(cost / t.bookings)} spent for each` : "as Google counts them"}
      </Tile>
      <Tile name="Worth" value={say(t.value * 100)}>
        what those guests paid
      </Tile>
      <Tile name="All website bookings" value={booked}>
        from ads or not, made in this month
      </Tile>
    </dl>
  );
}

/** Clicks on each day. The other numbers are in the table under it. */
function Days({ lines, days, currency }: { lines: AdLine[]; days: string[]; currency: string }) {
  const most = Math.max(...lines.map((l) => l.clicks), 0);
  const short = (day: string) => formatDay(day, { weekday: "short", day: "numeric", month: "short" });
  const cost = (l?: AdLine) => money(Math.round((l?.micros ?? 0) / 10_000), currency);
  return (
    <section className="card">
      <h2>Clicks each day</h2>
      <p>{most > 0 ? `The best day had ${clicksOf(most)}.` : "No clicks in this month yet."}</p>
      <div className="outlook outlook--month" aria-hidden="true">
        {days.map((day, i) => {
          const line = lines.find((l) => l.name === day);
          return (
            <span key={day} className="bar-of">
              <em>
                {short(day)}: {clicksOf(line?.clicks ?? 0)}, {cost(line)}
              </em>
              <i style={{ height: `${most > 0 ? ((line?.clicks ?? 0) / most) * 88 : 0}px` }} />
              <span>{i === 0 || (i + 1) % 5 === 0 ? i + 1 : "\u00a0"}</span>
            </span>
          );
        })}
      </div>
      <details>
        <summary>See the numbers of each day</summary>
        <Table
          first="Day"
          lines={lines.toSorted((a, b) => b.name.localeCompare(a.name)).map((l) => ({ ...l, name: short(l.name) }))}
          currency={currency}
        />
      </details>
    </section>
  );
}

type LinesProps = { title: string; about?: string; first: string; lines: AdLine[]; currency: string };

function Lines({ title, about, first, lines, currency }: LinesProps) {
  const sorted = lines.toSorted(
    (a, b) => b.bookings - a.bookings || b.clicks - a.clicks || b.shown - a.shown,
  );
  return (
    <section className="card">
      <h2>{title}</h2>
      {about && <p>{about}</p>}
      {sorted.length === 0 && <p className="none">Nothing yet.</p>}
      {sorted.length > 0 && <Table first={first} lines={sorted.slice(0, 10)} currency={currency} />}
      {sorted.length > 10 && (
        <details>
          <summary>See {sorted.length - 10} more</summary>
          <Table first={first} lines={sorted.slice(10)} currency={currency} />
        </details>
      )}
    </section>
  );
}

function Table({ first, lines, currency }: { first: string; lines: AdLine[]; currency: string }) {
  return (
    <div className="scroll">
      <table className="grid grid--cards">
        <thead>
          <tr>
            <th>{first}</th>
            <th className="num">Shown</th>
            <th className="num">Clicks</th>
            <th className="num">Spent</th>
            <th className="num">Bookings</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.name}>
              <td>{l.name}</td>
              <td className="num" data-name="Shown">
                {whole(l.shown)}
              </td>
              <td className="num" data-name="Clicks">
                {whole(l.clicks)}
              </td>
              <td className="num" data-name="Spent">
                {money(Math.round(l.micros / 10_000), currency)}
              </td>
              <td className="num" data-name="Bookings">
                {part(l.bookings)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Connect({ adsKey, site }: { adsKey: string; site: string }) {
  const script = adsScript(site, adsKey);
  return (
    <section className="card">
      <h2>Connect Google Ads</h2>
      <p>
        You put a small script in your Google Ads account, once. It sends us the numbers by itself.
        It only reads, and never changes your ads or your budget.
      </p>
      {!adsKey ? (
        <form action={connectAds}>
          <button>Make the script</button>
        </form>
      ) : (
        <>
          <ol>
            <li>
              <CopyButton text={script}>Copy the script</CopyButton>
            </li>
            <li>
              Open{" "}
              <a href="https://ads.google.com/aw/bulk/scripts/management" target="_blank" rel="noopener">
                Google Ads
              </a>{" "}
              and go to Tools, Bulk actions, Scripts.
            </li>
            <li>Press the plus button. Delete what is in the big box, and paste.</li>
            <li>Press Authorize now, and allow it with your Google account.</li>
            <li>Press Save, then Run. After a minute, open this page again to see the numbers.</li>
            <li>
              In the list of scripts, set the Frequency to Hourly, or to Daily if that is not there.
            </li>
          </ol>
          <details>
            <summary>See the script</summary>
            <pre className="script">{script}</pre>
          </details>
          <details>
            <summary>Someone else has seen the script</summary>
            <p>They could send wrong numbers here, and nothing more. Make a new one, and replace it in Google Ads.</p>
            <form action={connectAds}>
              <button className="plain">Make a new script</button>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
