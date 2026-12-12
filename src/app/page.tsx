import Image from "next/image";
import Link from "next/link";
import { Frame } from "@/ui/base";
import { FestivalEntry } from "@/ui/public-home";

export default function Home() {
  return (
    <Frame variant="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-copy">
          <p className="eyebrow home-category">
            <span aria-hidden="true" />
            Experiența de festival
          </p>
          <h1 id="home-title">
            Festivalul tău,
            <br />
            <em>în imagini.</em>
          </h1>
          <p className="home-intro">
            Găsește fotografiile tale cu un selfie, încarcă poze și descoperă provocările festivalului.
          </p>
          <FestivalEntry />
        </div>
        <div className="home-poster">
          <span className="viewfinder top-left" aria-hidden="true" />
          <span className="viewfinder top-right" aria-hidden="true" />
          <span className="viewfinder bottom-right" aria-hidden="true" />
          <span className="viewfinder bottom-left" aria-hidden="true" />
          <span className="poster-orbit" aria-hidden="true" />
          <span className="poster-spark" aria-hidden="true">
            ✷
          </span>
          <div className="poster-fan">
            <Image
              src="/festival/fan-cutout.webp"
              alt="Participantă la festival, în jachetă galbenă, făcând un selfie"
              fill
              sizes="(max-width: 720px) 85vw, 520px"
              preload
            />
          </div>
          <div className="poster-snapshot" aria-hidden="true">
            <Image src="/festival/friends.webp" alt="" fill sizes="220px" />
          </div>
          <span className="poster-checker checker" aria-hidden="true" />
        </div>
      </section>
      <section className="home-paths" aria-label="Cont și spațiu de lucru">
        <Link className="path-card path-fan" href="/auth/register">
          <div className="path-image">
            <Image src="/festival/confetti.webp" alt="" fill sizes="(max-width: 720px) 34vw, 210px" />
          </div>
          <div className="path-copy">
            <h2>Creează un cont</h2>
            <p>Participă la provocări și vezi recompensele tale.</p>
          </div>
          <span className="path-arrow" aria-hidden="true">
            ↗
          </span>
        </Link>
        <Link className="path-card path-work" href="/account">
          <div className="path-image">
            <Image src="/festival/stage.jpg" alt="" fill sizes="(max-width: 720px) 34vw, 210px" />
          </div>
          <div className="path-copy">
            <h2>Spațiul tău de lucru</h2>
            <p>Pentru organizatori, artiști și branduri.</p>
          </div>
          <span className="path-arrow" aria-hidden="true">
            ↗
          </span>
        </Link>
      </section>
    </Frame>
  );
}
