/**
 * The program that runs inside the Google Ads account and sends us its numbers. Someone pastes it
 * there by hand, so it stays plain JavaScript and explains itself. It changes nothing in the ads.
 */
export const adsScript = (site: string, key: string) => `// Sends the numbers of this Google Ads account to the Bayagima backend.
// It only reads. It never changes the ads, the budget or anything else.
// Don't share this text: the key below belongs to your backend.
const ADDRESS = ${JSON.stringify(`${site}/google-ads`)};
const KEY = ${JSON.stringify(key)};

function main() {
  const account = AdsApp.currentAccount();
  const today = Utilities.formatDate(new Date(), account.getTimeZone(), "yyyy-MM-dd");
  // Google can count a booking up to 90 days after the click, so earlier months go along again.
  const months = [0, 1, 2, 3].map((back) => readMonth(monthBefore(today, back)));
  const answer = UrlFetchApp.fetch(ADDRESS, {
    method: "post",
    contentType: "application/json",
    headers: { "x-ads-key": KEY },
    payload: JSON.stringify({
      account: account.getName() || "",
      number: account.getCustomerId(),
      currency: account.getCurrencyCode(),
      months: months,
    }),
    muteHttpExceptions: true,
  });
  const code = answer.getResponseCode();
  if (code !== 200) throw new Error("The backend did not take the numbers (" + code + "). " + answer.getContentText().slice(0, 200));
  console.log("Done. The backend has the numbers now.");
}

function monthBefore(today, back) {
  const date = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, 1));
  return date.toISOString().slice(0, 7);
}

function readMonth(month) {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const when = "segments.date BETWEEN '" + month + "-01' AND '" + last + "'";
  const most = " ORDER BY metrics.clicks DESC, metrics.impressions DESC LIMIT 200";
  return {
    month: month,
    days: read("segments.date", "customer", when, (row) => row.segments.date),
    campaigns: read("campaign.name, campaign.status", "campaign", when + " AND metrics.impressions > 0", (row) => row.campaign.name),
    searches: read("search_term_view.search_term", "search_term_view", when + " AND metrics.impressions > 0" + most, (row) => row.searchTermView.searchTerm),
    keywords: read("ad_group_criterion.keyword.text", "keyword_view", when + " AND metrics.impressions > 0" + most, (row) => row.adGroupCriterion.keyword.text),
  };
}

function read(what, from, where, nameOf) {
  const rows = AdsApp.search(
    "SELECT " + what + ", metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value" +
    " FROM " + from + " WHERE " + where);
  const found = [];
  while (rows.hasNext()) {
    const row = rows.next();
    const m = row.metrics || {};
    found.push({
      name: String(nameOf(row)),
      shown: Number(m.impressions || 0),
      clicks: Number(m.clicks || 0),
      micros: Number(m.costMicros || 0),
      bookings: Number(m.conversions || 0),
      value: Number(m.conversionsValue || 0),
    });
  }
  return found;
}
`;
