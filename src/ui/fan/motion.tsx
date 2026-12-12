"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import logo from "./intro-logo.json";

const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Browsers can disable storage independently of motion preferences.
function seen(key: string) {
  try {
    return Boolean(sessionStorage.getItem(key));
  } catch {
    return true;
  }
}
function remember(key: string) {
  try {
    sessionStorage.setItem(key, "seen");
  } catch {
    // A storage quota should never block navigation or reward display.
  }
}

const names: Record<string, string> = {
  menu: "Menu",
  gallery: "Gallery",
  photos: "Gallery",
  upload: "Upload",
  rewards: "Rewards",
  challenges: "Challenges",
  "find-photos": "Privacy",
  selfie: "Selfie",
  privacy: "Privacy",
  notify: "Notify me",
  snap: "Camera",
  age: "Age check",
  join: "Log in",
  check: "AI check",
  artist: "Artist",
  favorites: "Favorites",
  pick: "Pick photos",
};

function destination(path: string) {
  const parts = path.split("/");
  const section = parts[3];
  if (parts[1] === "artist") return names[parts.at(-1) ?? ""] ?? "Artist";
  if (parts[1] !== "f" || !section) return "";
  if (section === "gallery" && parts[4]) return "Photo";
  if (section === "challenges" && parts[4]) return names[parts[5] ?? ""] ?? "Challenge";
  return names[parts.at(-1) ?? ""] ?? "";
}

// Let Next handle the navigation immediately. Camera and picker actions retain
// their original user gesture, and the previous route can release its tracks.
export function FanMotion() {
  const path = usePathname();
  const [wipe, setWipe] = useState<{ title: string; line: string } | null>(null);
  const forward = useRef(false);
  const pending = useRef<number | undefined>(undefined);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    function press(event: MouseEvent) {
      if (reduce() || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        return;
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>(".fan a,.fan button") : null;
      if (!target || target.matches(":disabled")) return;
      const big = target.offsetWidth >= 100;
      target.animate(
        [1, big ? 0.92 : 0.82, big ? 1.03 : 1.18, 1].map((scale) => ({ scale: String(scale) })),
        { duration: 380, easing: "ease-out" },
      );
      if (event.detail) {
        const ripple = document.createElement("i");
        ripple.className = "fan-ripple";
        ripple.style.left = `${event.clientX}px`;
        ripple.style.top = `${event.clientY}px`;
        document.body.append(ripple);
        window.setTimeout(() => {
          ripple.remove();
        }, 520);
      }
      if (
        target instanceof HTMLAnchorElement &&
        target.origin === location.origin &&
        !target.download &&
        target.pathname !== location.pathname
      ) {
        window.clearTimeout(pending.current);
        pending.current = window.setTimeout(() => {
          setWaiting(true);
        }, 450);
        forward.current = !target.matches('[aria-label^="Back"],[aria-label^="Close"],.fan-title-link');
      }
    }
    function back() {
      forward.current = false;
      setWipe(null);
    }
    document.addEventListener("click", press, true);
    window.addEventListener("popstate", back);
    return () => {
      window.clearTimeout(pending.current);
      document.removeEventListener("click", press, true);
      window.removeEventListener("popstate", back);
    };
  }, []);
  useEffect(() => {
    window.clearTimeout(pending.current);
    setWaiting(false);
    const title = destination(path);
    const show = forward.current && title && !reduce();
    forward.current = false;
    if (!show) {
      setWipe(null);
      return;
    }
    const line = document.querySelector(".fan-tape b")?.textContent || "FestivalLens AI";
    setWipe({ title, line });
    const timer = window.setTimeout(() => {
      setWipe(null);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [path]);
  if (waiting)
    return (
      <div className="fan-route-wait" role="status">
        Loading…
      </div>
    );
  if (!wipe) return null;
  return (
    <div key={path} className="fan-wipe" aria-hidden="true">
      <div className="motion-bands">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="motion-band" style={{ animationDelay: `${i * 16}ms, ${760 + i * 16}ms` }}>
            <div style={{ animationDuration: `${5 + (i % 3)}s` }}>
              {Array.from({ length: 12 }, (_, j) => (
                <span key={j}>
                  {wipe.line} <b>✦</b>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="motion-shout">
        <strong>{wipe.title}</strong>
      </div>
    </div>
  );
}

export function Intro() {
  const intro = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = intro.current;
    if (!button) return;
    if (reduce() || seen("festivallens.intro")) {
      button.hidden = true;
      return;
    }
    const home = button.closest<HTMLElement>(".fan-screen");
    home?.classList.add("intro-playing");
    button.hidden = false;
    const finish = () => {
      button.hidden = true;
      home?.classList.remove("intro-playing");
      remember("festivallens.intro");
    };
    const timer = window.setTimeout(() => {
      button.hidden = true;
      remember("festivallens.intro");
    }, 3650);
    button.addEventListener("click", finish);
    return () => {
      window.clearTimeout(timer);
      button.removeEventListener("click", finish);
      home?.classList.remove("intro-playing");
    };
  }, []);
  return (
    <button type="button" ref={intro} hidden className="fan-intro" aria-label="Skip introduction">
      <span>
        <svg viewBox="0 0 1080 585" aria-hidden="true">
          <path className="intro-word" d={logo.word} fillRule="evenodd" />
          {logo.corners.map((d, i) => (
            <path
              key={i}
              className="intro-corner"
              d={d}
              style={{ transformOrigin: `${i % 2 ? 0 : 100}% ${i < 2 ? 100 : 0}%` }}
            />
          ))}
        </svg>
        <strong>Find yourself in the crowd.</strong>
      </span>
    </button>
  );
}

export function Celebration({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || reduce()) return;
    const key = `festivallens.celebrated.${id}`;
    if (seen(key)) return;
    const timer = window.setTimeout(() => {
      remember(key);
      node.hidden = false;
      const w = node.clientWidth,
        h = node.clientHeight;
      const colors = ["#ff4db3", "#f7f72b", "#151515", "#ff4db3", "#f7f72b"];
      for (let i = 0; i < 130; i++) {
        const piece = document.createElement(i % 7 ? "i" : "b");
        node.append(piece);
        if (i % 7) piece.style.background = colors[i % 5] ?? "";
        else {
          piece.textContent = "✦";
          piece.style.color = colors[i % 2] ?? "";
        }
        const x = w / 2 + (Math.random() - 0.5) * 60,
          dx = (Math.random() - 0.5) * w * 1.2,
          up = 140 + Math.random() * h * 0.42,
          spin = (Math.random() - 0.5) * 1400;
        piece.animate(
          [
            { transform: `translate(${x}px,${h * 0.55}px)` },
            {
              transform: `translate(${x + dx * 0.6}px,${h * 0.55 - up}px) rotate(${spin / 2}deg)`,
              offset: 0.38,
            },
            { transform: `translate(${x + dx}px,${h + 40}px) rotate(${spin}deg)` },
          ],
          {
            duration: 1700 + Math.random() * 900,
            delay: Math.random() * 180,
            easing: "cubic-bezier(.25,.6,.5,1)",
            fill: "both",
          },
        );
      }
    }, 900);
    const clear = window.setTimeout(() => {
      node.hidden = true;
      node.replaceChildren();
    }, 3900);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clear);
      node.replaceChildren();
    };
  }, [id]);
  return <div className="fan-confetti" hidden ref={ref} aria-hidden="true" />;
}
