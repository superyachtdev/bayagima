import Link from "next/link";
import { Arcade } from "@/components/arcade";
import { HotelArches, Opening, Picture } from "@/components/pictures";
import { Reveal } from "@/components/reveal";
import { villa } from "@/content/site";
import walkway from "@/photos/pavilion-walkway.webp";
import house from "@/photos/pool-and-house-wide.webp";

export default function Home() {
  return (
    <main>
      <section className="open">
        <Opening
          photo={house}
          alt="The long green pool, with the house on one side and the garden pavilion on the other"
          shape="full"
        />
        <div className="open__row in">
          <h1>A house by the sea, all of it yours</h1>
          <div className="open__side">
            <p>
              Six bedrooms, a long green pool and a chef in the kitchen. In Ahangama, on the south
              coast of Sri Lanka, a short walk from the beach.
            </p>
            <div className="acts">
              <Link href="/reserve" className="go">
                Choose your dates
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
          <h2>In the village they call it a walawwa</h2>
          <p>
            Houses like this were once home to the head of the village. This one has been restored
            with its carved fanlights, clay tile roofs and green shutters intact.
          </p>
          <p>
            It is only ever taken whole. For as long as you stay, the gate closes behind your group
            and nobody else’s.
          </p>
        </Reveal>
      </section>

      <section className="walk">
        <div className="in">
          <div className="walk__top">
            <h2>Walk through the house</h2>
            <p>Five places you will keep coming back to.</p>
          </div>
          <Arcade />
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
        </Reveal>
      </section>

      <section className="now">
        <div className="now__in in">
          <h2>
            <small>Open now</small>The Villa
          </h2>
          <p>
            Six bedrooms for up to twelve, with breakfast and four staff included. Pick your nights
            here and finish the booking on Airbnb.
          </p>
          <Link href="/reserve" className="go">
            Choose your dates
          </Link>
        </div>
      </section>

      <section className="next">
        <div className="in">
          <div className="next__row">
            <h2>
              <small>Being built</small>Then a hotel, with fourteen bedrooms
            </h2>
            <div>
              <p>
                When its doors open, every room will be reserved here, directly with us. Leave your
                email and we will write to you first.
              </p>
              <Link href="/hotel" className="go go--pale">
                Tell me when it opens
              </Link>
            </div>
          </div>
          <HotelArches />
        </div>
      </section>
    </main>
  );
}
