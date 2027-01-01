import type { Metadata } from "next";
import Link from "next/link";
import { correct, saveLanguages, saveTags } from "./actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { TranslateSite } from "@/components/staff/translate-site";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { countWords, findWords } from "@/lib/translations";
import { LANGUAGES } from "@/lib/words";
import { isFirst } from "@/lib/place";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Languages and ads" };

/** The website in other languages, and counting what ads bring. */
export default async function WebsitePage({ searchParams }: PageProps<"/staff/settings/website">) {
  const who = await requireStaff("settings");
  if (!isFirst()) redirect("/staff/today");
  const { language, q } = await searchParams;
  const db = getDb();
  const s = await readSettings(db);
  const codes = Object.keys(LANGUAGES);
  const here = typeof language === "string" && codes.includes(language) ? language : null;
  const search = typeof q === "string" ? q.slice(0, 100) : "";
  const [counts, words] = await Promise.all([
    countWords(db, codes),
    here ? findWords(db, here, search) : [],
  ]);
  return (
    <>
      <Bar who={who} here="/staff/settings" />
      <main>
        <Head title="Languages and ads" about="For the website. Both are off until you turn them on.">
          <Link href="/staff/settings" className="as-button plain">
            Settings
          </Link>
        </Head>
        <section className="card">
          <h2>Languages</h2>
          <p>
            The AI translates the website, and someone who speaks the language should read it before
            you turn it on. Guests then choose it at the top. The terms, the privacy policy and our
            emails stay in English.
          </p>
          <Tabs
            label="Language"
            tabs={codes.map((code) => ({
              name: LANGUAGES[code].name,
              href: `/staff/settings/website?language=${code}`,
              here: code === here,
              count: counts.get(code),
            }))}
          />
          {here && (
            <>
              <TranslateSite key={here} language={here} name={LANGUAGES[here].name} />
              {(words.length > 0 || search) && (
                <form className="row">
                  <input type="hidden" name="language" value={here} />
                  <label>
                    Find a text to correct
                    <input name="q" type="search" defaultValue={search} maxLength={100} />
                  </label>
                  <button className="plain">Find</button>
                </form>
              )}
              {words.map((w) => (
                <ResultForm key={w.source} action={correct} className="row">
                  <input type="hidden" name="language" value={here} />
                  <input type="hidden" name="source" value={w.source} />
                  <label className="wide">
                    {w.source}
                    <textarea name="text" rows={w.text.length > 90 ? 3 : 1} maxLength={3000} defaultValue={w.text} lang={here} />
                  </label>
                  <button className="plain small">Save</button>
                </ResultForm>
              ))}
              {words.length === 60 && <p>These are the first 60. Search to find others.</p>}
            </>
          )}
          <ResultForm action={saveLanguages}>
            <h3>Guests can choose</h3>
            <div className="turns">
              {codes
                .filter((code) => counts.get(code) || s.languages.includes(code))
                .map((code) => (
                  <label className="tick" key={code}>
                    <input type="checkbox" name="language" value={code} defaultChecked={s.languages.includes(code)} />
                    {LANGUAGES[code].name}
                  </label>
                ))}
            </div>
            {counts.size === 0 ? <p>Translate a language first.</p> : <button>Save</button>}
          </ResultForm>
        </section>
        <section className="card">
          <h2>What ads bring</h2>
          <p>
            Counts visits, and which ones end in a booking. It stays off for visitors from the UK, the
            EU, Norway, Iceland, Liechtenstein and Switzerland, where we would have to ask first.
          </p>
          <ResultForm action={saveTags} className="row">
            <label>
              Google’s id, from Analytics or Ads
              <input name="googleTag" maxLength={2000} placeholder="AW-123456789" defaultValue={s.googleTag} autoComplete="off" />
            </label>
            <label>
              Google Ads label, to count bookings. You can paste the whole snippet
              <input name="adsLabel" maxLength={2000} placeholder="AbC-D_efG" defaultValue={s.adsLabel} autoComplete="off" />
            </label>
            <label>
              Meta’s pixel id, for Facebook and Instagram. Visits only, not bookings
              <input name="metaPixel" maxLength={30} inputMode="numeric" defaultValue={s.metaPixel} autoComplete="off" />
            </label>
            <button>Save</button>
          </ResultForm>
        </section>
      </main>
    </>
  );
}
