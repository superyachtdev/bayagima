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
    "Six bedrooms for twelve people, one long pool and four staff, behind garden walls in Ahangama, Sri Lanka.",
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
              Six bedrooms for twelve people, one long pool and four staff, behind garden walls in
              Ahangama.
            </p>
            <div className="acts">
              <Link href="/reserve" className="go">
                Choose your dates
              </Link>
            </div>
          </div>
        </div>
      </section>

      <nav className="tabs" aria-label="On this page">
        <div className="in">
          <a href="#house">The house</a>
          <a href="#rooms">Bedrooms</a>
          <a href="#water">Water</a>
          <a href="#table">The table</a>
          <a href="#know">Good to know</a>
        </div>
      </nav>

      <section className="sect in about">
        <span className="at" id="house" />
        <h2>High timber ceilings, polished floors, green shutters</h2>
        <Reveal>
          <p>
            Creeper covers the garden walls and frangipani grows beside the shutters. Inside, no two
            rooms are alike.
          </p>
          <p>
            The house is only taken whole, so the pool, the pavilion and the long dining table belong
            to your group for as long as you stay.
          </p>
        </Reveal>
      </section>

      <section className="sect in">
        <span className="at" id="rooms" />
        <h2>Where you will sleep</h2>
        <Rooms />
      </section>

      <section className="sect in water">
        <span className="at" id="water" />
        <header>
          <h2>Water, wherever you turn</h2>
          <p>
            Stepping stones cross the pool. Some of the baths and showers are out under the sky.
          </p>
        </header>
        <figure>
          <Picture
            photo={stones}
            alt="Stone path crossing the pool"
            sizes="(max-width: 600px) 100vw, 60vw"
          />
          <figcaption>The path across the pool</figcaption>
        </figure>
        <figure>
          <Picture
            photo={shower}
            alt="Open-air shower with an ochre wall"
            sizes="(max-width: 600px) 160vw, 930px"
          />
          <figcaption>A shower in the garden</figcaption>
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
          <h2>A chef, and a table for twelve</h2>
          <Reveal>
            <p>
              Breakfast comes with the house. Lunch, three-course dinners and barbecues in the garden
              are cooked to order, so tell the chef what you like.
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
            <h2>When would suit you?</h2>
            <p>The calendar shows which nights are free.</p>
          </div>
          <Link href="/reserve" className="go go--pale">
            Open the calendar
          </Link>
        </div>
      </section>
    </main>
  );
}
