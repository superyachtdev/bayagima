import Link from "next/link";
import { Arcade } from "@/components/arcade";
import { Film } from "@/components/film";
import { HotelArches, Picture } from "@/components/pictures";
import { Reveal } from "@/components/reveal";
import { site, villa } from "@/content/site";
import { included, rooms } from "@/content/villa";
import coast from "@/photos/coast.webp";
import filmTall from "@/photos/film-tall.webp";
import filmWide from "@/photos/film-wide.webp";
import veranda from "@/photos/garden-veranda.webp";
import walkway from "@/photos/pavilion-walkway.webp";
import suite from "@/photos/suite-blue-wide.webp";

export default function Home() {
  return (
    <main>
      <section className="open">
        <Film
          film="/film/villa-5"
          wide={filmWide}
          tall={filmTall}
          alt="The villa from above: the long green pool, the clay tile roof and the garden"
        />
        <div className="open__row in">
          <h1>A private villa in Ahangama</h1>
          <div className="open__side">
            <p>
              Bayagima is a beautifully restored colonial villa on the south coast of Sri Lanka,
              with six bedrooms, a 22-metre pool, your own personal staff including a chef. The
              beach is just two minutes’ walk away.
            </p>
            <div className="acts">
              <Link href="/reserve" className="go">
                Check availability
              </Link>
              <Link href="/villa" className="ln">
                See the villa
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="story">
        <Picture
          photo={walkway}
          alt="Covered walkway with white columns leading to the pavilion"
          sizes="(max-width: 900px) 100vw, 80vw"
        />
        <Reveal className="story__page">
          <h2>The house</h2>
          <p>
            Bayagima is a walawwa, the local name for a large villa that usually belonged to the
            head of the village. The restoration of Bayagima has kept its lovely colonial character
            and added modern comforts.
          </p>
          <p>
            You book the whole villa, so the house, pool and garden are all yours for the stay. It
            sleeps up to 12, which suits families and large groups of friends.
          </p>
        </Reveal>
      </section>

      <section className="walk">
        <div className="in">
          <h2>Around the villa</h2>
          <Arcade />
        </div>
      </section>

      <section className="sleep in">
        <div>
          <h2>Six bedrooms</h2>
          <dl>
            {rooms.map((room) => (
              <div key={room.name}>
                <dt>{room.name}</dt>
                <dd>
                  {room.bed}
                  <span>{room.short}</span>
                </dd>
              </div>
            ))}
          </dl>
          <Link href="/villa#rooms" className="ln">
            See the bedrooms
          </Link>
        </div>
        <Picture
          photo={suite}
          alt="The Suite, with a four-poster bed, green doors and a sitting area"
          sizes="(max-width: 900px) 140vw, 65vw"
          focus="60% 50%"
        />
      </section>

      <section className="eat in">
        <Picture
          photo={veranda}
          alt="The veranda, with a long dining table beside the garden"
          sizes="(max-width: 900px) 160vw, 100vw"
          focus="35% 50%"
        />
        <div className="eat__row">
          <div>
            <h2>Food and staff</h2>
            <p>
              Four staff look after the villa, and one of them is the chef. Breakfast is included
              every day. For lunch there is an à la carte menu, and in the evening the chef can cook
              a three-course dinner, a barbecue or a buffet.
            </p>
            <p>There is also a small kitchenette with a fridge, a toaster, tea and coffee.</p>
          </div>
          <div>
            <h3>Included in your stay</h3>
            <ul>
              {included.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="shore">
        <Picture photo={coast} alt="The coast at Ahangama from above" sizes="(max-width: 900px) 170vw, 100vw" />
        <div className="shore__row in">
          <h2>The beach and Ahangama</h2>
          <div>
            <p>
              The famous secret beach is at the bottom of our road. It has lovely white sand, and a
              breakwater that shelters the bay, so it’s a good place to swim for both kids and
              adults.
            </p>
            <p>
              Ahangama town is very close by. If you want to go further afield, the staff can
              arrange transport.
            </p>
            <a className="ln" href={site.map} target="_blank" rel="noopener">
              Open in Google Maps
            </a>
          </div>
        </div>
      </section>

      <section className="said in">
        <div>
          <div className="said__no">{villa.rating.score}</div>
          <p>out of 5, from {villa.rating.reviews} reviews on Airbnb</p>
        </div>
        <Reveal>
          <blockquote>
            “The villa is so big and luxe. The staff were so friendly and helpful.”
          </blockquote>
          <p>Sophia, who stayed at the villa</p>
          <a className="ln" href={villa.airbnb} target="_blank" rel="noopener">
            Read the reviews on Airbnb
          </a>
        </Reveal>
      </section>

      <section className="now">
        <div className="now__in in">
          <h2>Book the villa</h2>
          <p>Choose your dates to see if they’re free, then book your stay.</p>
          <Link href="/reserve" className="go">
            Check availability
          </Link>
        </div>
      </section>

      <section className="next">
        <div className="in">
          <div className="next__row">
            <h2>We’re also building a hotel</h2>
            <div>
              <p>
                It will have 14 bedrooms, and you’ll be able to book it here, directly with us. Leave
                your email and we’ll let you know when it opens.
              </p>
              <Link href="/hotel" className="go go--pale">
                Let me know
              </Link>
            </div>
          </div>
          <HotelArches />
        </div>
      </section>
    </main>
  );
}
