import type { Metadata } from "next";
import { AdCookies } from "@/components/for-visitors";
import { Email, WhoWeAre } from "@/components/legal";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What we know about you when you visit our website, book or stay, and what we do with it.",
};

/** Everything here must match what the site does. Change it together with the code. */
export default function PrivacyPage() {
  return (
    <main className="res in legal">
      <h1>Privacy policy</h1>
      <p>Last updated 2 January 2027.</p>
      <p>
        This is what we know about you when you use this website, book with us or stay with us, and
        what we do with it. We don’t sell your details. We count which visits and bookings come from our
        ads, and you can turn that off under Cookies.
      </p>
      <WhoWeAre />

      <h2>What we collect, and why</h2>
      <ul>
        <li>
          <strong>When you book:</strong> your name, email, phone number, dates, price and anything
          you write in the note. For the hotel, also how many guests are coming and when you expect
          to arrive, and any extras you add. We need these for your booking, and can’t take one without your name, email
          and phone number. If a travel agent, your company or a booking site books for you, they
          give us these details, and we note who it was. If you leave before you pay, we can see that
          too. If you came from one of our ads, we note that you did.
        </li>
        <li>
          <strong>When you pay:</strong> your card details go straight to Stripe, our payment
          company. We never see your card number. We get the amount, and whether the payment went
          through. If you pay half now, Stripe keeps your card so that we can charge the other half.
        </li>
        <li>
          <strong>When you check in at the hotel, or online before you come:</strong> the name, nationality, passport number,
          date of birth and home address of the people staying, for the guest records that hotels
          keep for the authorities. We may keep a photo of the signed registration card or another
          paper that belongs to your stay.
        </li>
        <li>
          <strong>While you stay at the hotel:</strong> your orders, requests and extras, for your
          bill and so that we can see to them, and when you check in and out. If you order from your
          phone at a table, we get the table, the order and your note. If
          you tell us about allergies, preferences, a birthday or an anniversary, we may note them
          to look after you, and add a few words such as “surfer” that help us remember you. You don’t have to tell us, and you can ask us to delete them at any
          time.
        </li>
        <li>
          <strong>When you ask for news:</strong> your email. We only send news and offers if you
          asked for them, and every one has a link to stop them. We see if someone opened the link to
          our website in an email.
        </li>
        <li>
          <strong>When you write or call:</strong> what you send us, on this website, by
          email, phone, WhatsApp or Instagram. If you ask a question here without a booking, we
          also need your name and email, so that we can answer. Our staff see messages in one place, next to your
          booking, with a copy of the emails we sent you about it.
        </li>
        <li>
          <strong>When you tell us how your stay was:</strong> your stars and what you wrote.
        </li>
        <li>
          <strong>When you visit this website:</strong> your IP address and basic details of your
          browser, which are needed to show the site, keep it safe and find faults. When someone tries to open
          the chat about a booking, or asks a question there, we keep a code made from their IP address for about half an hour,
          so that nobody can guess their way in or flood us with messages. We also count how many visits get to each step of a
          booking, and how many of those began with one of our ads. These are only totals for each
          day, made without cookies, and nobody can tell from them who you are.
        </li>
      </ul>
      <p>
        In legal terms, we use your details to carry out your booking, to follow the law (such as
        for tax and guest records), with your consent (for news, and for allergies or other health
        details), and for our legitimate interest in running the place well, keeping it safe and
        knowing which of our ads work.
      </p>

      <h2>Cookies</h2>
      <p>
        The site itself only uses cookies that it needs. We also use ad cookies, to see which of our
        ads bring people here. They are always off for visitors from the UK, the EU, Norway, Iceland,
        Liechtenstein and Switzerland, and when your browser asks sites not to share your data (Global
        Privacy Control). Everyone else can turn them off here, and the website works the same.
      </p>
      <AdCookies />
      <ul>
        <li>When you start a booking, one cookie remembers it for an hour.</li>
        <li>When you open the chat about your booking, one cookie keeps it open for a day. If you
          ask a question without a booking, it does so for a week.</li>
        <li>
          On the payment page, Stripe sets its own cookies to take the payment and stop fraud. See{" "}
          <a href="https://stripe.com/cookies-policy/legal" target="_blank" rel="noopener">
            Stripe’s cookie policy
          </a>
          .
        </li>
        <li>
          Your browser remembers if you turned ad cookies off, which bookings were counted, and the
          language you chose.
        </li>
        <li>
          When ad cookies are on, Google and Meta can set their own cookies and see which pages you visit, but
          never the address of your booking page. If you came from an ad, Google sees which one. When
          you book on this website, it also gets the price, the booking reference and your email in
          scrambled (hashed) form. Google compares that with its own accounts, to tell us
          whether an ad led to the booking. It doesn’t get your passport details or anything else
          about your stay, and we don’t let it use this to show you ads.
        </li>
        <li>Our staff get a cookie when they sign in.</li>
      </ul>

      <h2>Who else gets your details</h2>
      <p>Our staff see what they need for their work. These companies handle some of it for us:</p>
      <ul>
        <li>
          Cloudflare runs this website and keeps its database. Its AI can suggest an answer to a
          message or translate it. A person always reads and sends the answer.
        </li>
        <li>
          Stripe takes payments, sends receipts and checks payments for fraud. It also uses details
          for its own purposes, as{" "}
          <a href="https://stripe.com/privacy" target="_blank" rel="noopener">
            its privacy policy
          </a>{" "}
          explains.
        </li>
        <li>Resend sends our booking emails, answers and news, and tells us by email what you write on this website. Spacemail runs our mailbox.</li>
        <li>
          If you write to us on WhatsApp, Meta carries the messages. If you book on a booking site,
          Channex passes that booking on to us.
        </li>
        <li>
          Google supplies the lettering in the card form, and sees your IP address when it loads. If
          ad cookies are on, it also gets what is listed under Cookies.
        </li>
        <li>
          Airbnb and Host Tools get the dates when the villa is taken, without your name or any
          other detail of yours.
        </li>
      </ul>
      <p>
        If you book the villa on Airbnb, Airbnb’s own privacy policy covers that booking. Host
        Tools, which keeps our calendars in step, can see it too. This website only keeps the dates.
      </p>
      <p>
        We give details to the authorities, such as the police, immigration or the tax office, when
        the law says we must.
      </p>
      <p>
        We are in Sri Lanka, and some of these companies work in the United States and other
        countries. So your details may be kept outside your country, where the privacy rules can be
        different. We pass on only what is needed for your booking or the reasons above.
      </p>

      <h2>How long we keep them</h2>
      <ul>
        <li>Bookings, bills and invoices: for as long as tax and accounting rules ask for them.</li>
        <li>
          Messages, copies of our emails to you, and reviews: until you ask us to delete them, or we no longer need them. Bank
          disputes about a payment can need them as proof.
        </li>
        <li>Passport details and photos of papers: only for as long as the rules on guest records ask for them.</li>
        <li>
          Your hotel guest profile, and the details of a booking you didn’t finish: until you ask us
          to delete them, or we no longer need them.
        </li>
        <li>
          Your email for news: until you stop it. We then keep a note of that, so we don’t write to
          you again.
        </li>
      </ul>

      <h2>What you can ask for</h2>
      <p>
        You can ask to see what we have about you, get a copy, correct it, delete it, or have us
        stop using it. You can also take back your consent at any time. Email <Email /> and we’ll
        answer within a month. It’s free. We may check that it’s really you, and we’ll tell you if
        the law makes us keep something.
      </p>
      <p>
        If you’re not happy with our answer, you can complain to the{" "}
        <a href="https://www.dpa.gov.lk" target="_blank" rel="noopener">
          Data Protection Authority of Sri Lanka
        </a>{" "}
        or to the privacy authority where you live.
      </p>

      <h2>Children</h2>
      <p>
        Bookings are for adults. We only have details of children who stay with us, and we get them
        from the adults they travel with.
      </p>

      <h2>Changes</h2>
      <p>
        When we change this policy, we change the date at the top. If a change matters for a booking
        you already have, we’ll email you.
      </p>
    </main>
  );
}
