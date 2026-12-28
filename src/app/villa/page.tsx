import type { Metadata } from "next";
import Link from "next/link";
import { Opening, Picture } from "@/components/pictures";
import { Reveal } from "@/components/reveal";
import { Rooms } from "@/components/rooms";
import { goodToKnow } from "@/content/villa";
import aerial from "@/photos/aerial-pool-and-roofs.webp";
import dining from "@/photos/dining-room.webp";
import shower from "@/photos/garden-shower.webp";
import stones from "@/photos/pool-stepping-stones.webp";
import bath from "@/photos/stone-bath.webp";

export const metadata: Metadata = {
  title: "The Villa",
  description:
    "A six-bedroom villa for up to 12 guests in Ahangama, Sri Lanka, with a 22-metre pool, four staff and breakfast included.",
};

export default function VillaPage() {
  return (
    <main>
      <section className="open in">
        <Opening
          photo={aerial}
          alt="The villa from above: clay tile roofs, the long pool and the garden"
          shape="arch"
        />
        <div className="open__row">
          <h1>The Villa</h1>
          <div className="open__side">
            <p>
              Six bedrooms for up to 12 guests, with a 22-metre pool, four staff and breakfast
              included.
            </p>
            <div className="acts">
              <Link href="/reserve" className="go">
                Check availability
              </Link>
            </div>
          </div>
        </div>
      </section>

      <nav className="tabs" aria-label="On this page">
        <div className="in">
          <a href="#house">The house</a>
          <a href="#rooms">Bedrooms</a>
          <a href="#water">Pool and bathrooms</a>
          <a href="#table">Food</a>
          <a href="#know">Good to know</a>
        </div>
      </nav>

      <section className="sect in about">
        <span className="at" id="house" />
        <h2>The house</h2>
        <Reveal>
          <p>
            The house mixes traditional Sri Lankan and colonial styles, with high timber ceilings,
            tiled roofs and green shutters. The furniture and art are inspired by Sri Lankan plants
            and animals, and every room is different.
          </p>
          <p>
            We only rent the villa as a whole, so you won’t be sharing it with other guests.
          </p>
        </Reveal>
      </section>

      <section className="sect in">
        <span className="at" id="rooms" />
        <h2>Bedrooms</h2>
        <Rooms />
      </section>

      <section className="sect in water">
        <span className="at" id="water" />
        <header>
          <h2>Pool and bathrooms</h2>
          <p>
            The pool is 22 metres long. The Suite and the three Deluxe rooms also have outdoor
            showers.
          </p>
        </header>
        <figure>
          <Picture
            photo={stones}
            alt="Stone path crossing the pool"
            sizes="(max-width: 600px) 100vw, 60vw"
          />
          <figcaption>Stepping stones across the pool</figcaption>
        </figure>
        <figure>
          <Picture
            photo={shower}
            alt="Open-air shower with an ochre wall"
            sizes="(max-width: 600px) 160vw, 930px"
          />
          <figcaption>One of the outdoor showers</figcaption>
        </figure>
        <figure>
          <Picture
            photo={bath}
            alt="Freestanding stone bath between planted courtyards"
            sizes="(max-width: 600px) 100vw, 45vw"
          />
          <figcaption>The stone bath</figcaption>
        </figure>
      </section>

      <section className="table">
        <span className="at" id="table" />
        <Picture
          photo={dining}
          alt="Long timber dining table under a patterned pendant"
          sizes="(max-width: 600px) 180vw, 100vw"
          focus="50% 60%"
        />
        <div className="in table__txt">
          <h2>Food</h2>
          <Reveal>
            <p>
              Breakfast is included every day. The chef also cooks à la carte lunches, three-course
              dinners, barbecues and buffets. You can eat in the dining room or outside on the
              veranda.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="sect in know">
        <span className="at" id="know" />
        <h2>Good to know</h2>
        <dl>
          {goodToKnow.map(([term, detail]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="ask">
        <div className="in">
          <div>
            <h2>Check availability</h2>
            <p>See which nights are free, then book on Airbnb.</p>
          </div>
          <Link href="/reserve" className="go go--pale">
            Open the calendar
          </Link>
        </div>
      </section>
    </main>
  );
}
