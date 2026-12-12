"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode, SubmitEvent } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Frame, useAccount } from "../base";
import { ApiError, cursor, formText, mutation, request } from "../http";
import type { PageData } from "../http";
import { useSession } from "../session";
import type { Tokens } from "../session";
import { BackButton, BackLink, Header } from "./kit";
import { FanScreen } from "./screens";
import { FanError, FanLoading } from "./states";

/**
 * Artist flow from Figma "Section 1": Ar1 Invite (249:2452), Ar2 Create account (249:2581),
 * Ar2b Log in (249:2709), Ar3 Your show (249:2841), Ar4 Favorites (249:3008), Ar5 Share (249:3169).
 * Deviations (no invitation preview, no Apple/Google login, no official/fan split, no direct
 * Instagram/TikTok posting) are listed in docs/ui-v2/FIGMA_SECTION1.md.
 */

const INVITE_KEY = "festivallens.invite";

/** Hamburger in the artist header: the artist area has no festival menu, so it opens the account. */
function AccountMenu() {
  return (
    <Link className="fan-round fan-round-white fan-hamburger" href="/account" aria-label="Account">
      <i />
      <i />
      <i />
    </Link>
  );
}

function ArtistScreen({
  tape,
  left,
  title,
  aside,
  children,
}: {
  tape: string;
  left?: ReactNode;
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <FanScreen>
      <Header tape={[tape]} texture="gallery" left={left} right={<AccountMenu />} />
      <section className="fan-page">
        {aside ? (
          <div className="fan-title-row">
            <h1 className="fan-title">{title}</h1>
            {aside}
          </div>
        ) : (
          <h1 className="fan-title">{title}</h1>
        )}
        {children}
      </section>
    </FanScreen>
  );
}

function problemText(error: unknown, fallback: string) {
  if (error instanceof TypeError) return "You are offline. Check your connection, then try again.";
  if (error instanceof ApiError) {
    if (error.status === 401) return "Wrong email or password.";
    if (error.status === 429) return "Too many tries. Wait a minute, then try again.";
    if (error.code === "CONFLICT") return "This email already has an account. Log in instead.";
  }
  return fallback;
}

function Hero({
  kicker,
  title,
  text,
  image,
}: {
  kicker: string;
  title: string;
  text: string;
  image: string;
}) {
  return (
    <div className="fan-artist-hero">
      <img src={image} alt="" />
      <p className="fan-artist-hero-kicker">{kicker}</p>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

/* ---------- Ar2 · Create account and Ar2b · Log in ---------- */

function AccountForm({
  mode,
  onBack,
  onSwitch,
  onDone,
}: {
  mode: "register" | "login";
  onBack?: () => void;
  onSwitch: () => void;
  onDone: () => void;
}) {
  const { save } = useSession();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const name = formText(values, "displayName").trim();
    setBusy(true);
    setProblem("");
    try {
      const answer = await request<Tokens & { status?: string }>(
        `/auth/${mode}`,
        mutation("POST", {
          email: formText(values, "email"),
          password: formText(values, "password"),
          ...(mode === "register" && name ? { displayName: name } : {}),
        }),
      );
      if (answer.status === "CONFIRMATION_PENDING") {
        setNotice("Check your email to confirm the account, then log in.");
        return;
      }
      save(answer);
      onDone();
    } catch (error) {
      setProblem(
        problemText(
          error,
          mode === "login" ? "We could not log you in." : "We could not create the account.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  const register = mode === "register";
  if (!register && problem === "Wrong email or password.")
    return (
      <FanError
        base="/"
        back="/"
        tape="LET’S TRY AGAIN"
        title="Wrong email or password"
        text="Use the email the organizer invited, then try again."
        tip="Forgot it? Ask the organizer for a new invite."
      >
        <button
          className="fan-button primary"
          onClick={() => {
            setProblem("");
          }}
        >
          Try again
        </button>
        <button className="fan-button secondary" onClick={onSwitch}>
          Create account
        </button>
      </FanError>
    );
  return (
    <ArtistScreen
      tape={register ? "ARTIST ACCOUNT" : "LOG IN AS ARTIST"}
      left={onBack ? <BackButton onClick={onBack} /> : <BackLink href="/" />}
      title={register ? "Create your account" : "Artist login"}
    >
      {register ? (
        <p className="fan-artist-sub">So fans and organizers know it is you.</p>
      ) : (
        <Hero
          kicker="ARTIST PROFILE"
          title="Welcome back"
          text="Your show photos are waiting."
          image="/ui/artist-login.webp"
        />
      )}
      <form className="fan-artist-form" onSubmit={(event) => void submit(event)}>
        {register && (
          <label className="fan-field">
            Artist name
            <input name="displayName" placeholder="Stage name" maxLength={120} autoComplete="nickname" />
          </label>
        )}
        <label className="fan-field">
          Email
          <input
            name="email"
            type="email"
            placeholder="manager@artist.com"
            autoComplete="email"
            maxLength={320}
            required
          />
        </label>
        <label className="fan-field">
          Password
          <input
            name="password"
            type="password"
            placeholder={register ? "At least 10 characters" : "Your password"}
            autoComplete={register ? "new-password" : "current-password"}
            minLength={register ? 10 : 1}
            maxLength={128}
            required
          />
        </label>
        {problem && (
          <p className="fan-form-error" role="alert">
            {problem}
          </p>
        )}
        {notice && (
          <p className="fan-note" role="status">
            {notice}
          </p>
        )}
        <div className="fan-actions">
          <button className="fan-button primary" disabled={busy}>
            {busy ? "One moment…" : register ? "Create account" : "Log in"}
          </button>
          <p className="fan-artist-foot">
            {register ? "Already have an account? " : "Use the email the organizer invited. "}
            <button type="button" onClick={onSwitch}>
              {register ? "Log in" : "Create an account"}
            </button>
          </p>
        </div>
      </form>
    </ArtistScreen>
  );
}

/* ---------- Ar1 · Invite ---------- */

interface Accepted {
  kind: string;
  role: string | null;
  brandId: string | null;
  artistId: string | null;
}

function destination(accepted: Accepted) {
  if (accepted.artistId) return `/artist?artist=${encodeURIComponent(accepted.artistId)}`;
  if (accepted.brandId) return `/brand/${accepted.brandId}`;
  return "/account";
}

export function FanInvite({ brand = false }: { brand?: boolean }) {
  const router = useRouter();
  const queries = useQueryClient();
  const { ready, identity, call } = useSession();
  const [token, setToken] = useState<string | null>(null);
  const [step, setStep] = useState<"invite" | "register" | "login">("invite");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const fromLink = new URLSearchParams(location.hash.slice(1)).get("token");
    if (fromLink) {
      sessionStorage.setItem(INVITE_KEY, fromLink);
      history.replaceState(null, "", location.pathname + location.search);
    }
    setToken(fromLink ?? sessionStorage.getItem(INVITE_KEY) ?? "");
  }, []);

  async function accept() {
    if (!token || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const accepted = await call<Accepted>("/invitations/accept", mutation("POST", { token }));
      sessionStorage.removeItem(INVITE_KEY);
      await queries.invalidateQueries({ queryKey: ["account"] });
      router.replace(destination(accepted));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 404
          ? "This invite is not valid any more, or it was sent to another email. Ask the organizer for a new one."
          : problemText(error, "We could not accept the invite. Try again."),
      );
      setBusy(false);
    }
  }

  // After the account step, accept straight away.
  useEffect(() => {
    if (pending && identity) {
      setPending(false);
      setStep("invite");
      void accept();
    }
  }, [pending, identity]);

  if (token === "")
    return (
      <FanError
        base="/"
        back="/"
        tape="ARTIST ACCESS"
        title="Open the link from your invite"
        text="The invite link carries a one-time code. Open it again from the email the organizer sent."
      >
        <Link className="fan-button primary" href="/">
          Back home
        </Link>
      </FanError>
    );
  if (brand)
    return (
      <Frame variant="auth" tape="Brand studio" badge="FestivalLens · Brand">
        <div className="auth-layout">
          <aside className="auth-art brand-art" aria-hidden="true">
            <p className="eyebrow">Brand studio</p>
            <strong>Your brand, your fans.</strong>
            <p>Create challenges and offer rewards at the festival.</p>
            <img src="/ui/console/brand.webp" alt="" />
          </aside>
          <section className="auth-content">
            <p className="eyebrow">Brand invitation</p>
            <h1>You are invited</h1>
            <p className="muted">Use the email your festival organizer invited.</p>
            {problem && (
              <p className="feedback error" role="alert">
                {problem}
              </p>
            )}
            <div className="stack section">
              {identity ? (
                <button className="button" disabled={!token || busy || !ready} onClick={() => void accept()}>
                  {busy ? "Accepting…" : "Accept invite"}
                </button>
              ) : (
                <>
                  <Link className="button" href="/auth/register?next=%2Finvite%3Frole%3Dbrand">
                    Create account
                  </Link>
                  <Link className="button outline" href="/auth/login?next=%2Finvite%3Frole%3Dbrand">
                    Log in
                  </Link>
                </>
              )}
            </div>
          </section>
        </div>
      </Frame>
    );
  if (step !== "invite")
    return (
      <AccountForm
        key={step}
        mode={step}
        onBack={() => {
          setStep("invite");
        }}
        onSwitch={() => {
          setStep(step === "login" ? "register" : "login");
        }}
        onDone={() => {
          setPending(true);
        }}
      />
    );
  return (
    <ArtistScreen tape="ARTIST ACCESS" title="You are invited">
      <Hero
        kicker="FESTIVALLENS INVITE"
        title="The festival added you"
        text="Accept to see and share your festival photos."
        image="/ui/artist-invite.webp"
      />
      <p className="fan-artist-sub">
        Use the email the invite was sent to. After you accept, you go straight to your space.
      </p>
      {problem && (
        <p className="fan-form-error" role="alert">
          {problem}
        </p>
      )}
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          disabled={!ready || token === null || busy}
          onClick={() => {
            if (identity) void accept();
            else setStep("register");
          }}
        >
          {busy ? "Accepting…" : "Accept invite"}
        </button>
      </div>
    </ArtistScreen>
  );
}

/* ---------- Ar3 · Your show, Ar4 · Favorites, Ar5 · Share ---------- */

interface Performance {
  performanceId: string;
  artistId: string;
  festivalName: string | null;
  timezone: string | null;
  stageName: string | null;
  startsAt: string;
  endsAt: string;
  matchedPhotos: number;
}
interface ShowPhoto {
  photoId: string;
  publishable: boolean;
  favorite: boolean;
  thumbnailUrl: string | null;
}
interface Favorite {
  photoId: string;
  thumbnailUrl: string | null;
}

function showTime(show: Performance) {
  const zone = show.timezone ?? undefined;
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: zone }).format(
    new Date(show.startsAt),
  );
  const time = (value: string) =>
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(
      new Date(value),
    );
  return `${day}, ${time(show.startsAt)} to ${time(show.endsAt)}`;
}

function photosLabel(count: number) {
  return `${String(count)} ${count === 1 ? "photo" : "photos"}`;
}

function usePerformances() {
  const { identity, call } = useSession();
  return useQuery({
    queryKey: ["artist-performances", identity],
    queryFn: async () => (await call<{ items: Performance[] }>("/artists/me/performances")).items,
    enabled: Boolean(identity),
  });
}

function useShowPhotos(show: Performance | undefined) {
  const { call } = useSession();
  const path = show
    ? `/artists/me/performances/${show.performanceId}/photos?artistId=${show.artistId}&limit=60`
    : "";
  return useInfiniteQuery({
    queryKey: ["artist-photos", path],
    queryFn: ({ pageParam }) => call<PageData<ShowPhoto>>(cursor(path, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? null,
    enabled: Boolean(show),
  });
}

function ShowCard({ show, href }: { show: Performance; href?: string }) {
  const body = (
    <>
      <img className="fan-shape" src="/ui/artist-show-fill.svg" alt="" />
      <img className="fan-artist-show-texture" src="/ui/artist-show-texture.svg" alt="" />
      <p className="fan-artist-show-stage">{(show.stageName ?? "Your stage").toUpperCase()}</p>
      <h2>{showTime(show)}</h2>
      <p>{photosLabel(show.matchedPhotos)} matched by stage and time.</p>
    </>
  );
  return href ? (
    <Link className="fan-artist-show" href={href}>
      {body}
    </Link>
  ) : (
    <div className="fan-artist-show">{body}</div>
  );
}

function LoggedOut({ next }: { next: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  return (
    <AccountForm
      key={mode}
      mode={mode}
      onSwitch={() => {
        setMode(mode === "login" ? "register" : "login");
      }}
      onDone={() => {
        router.replace(next);
      }}
    />
  );
}

function NotArtist() {
  return (
    <FanError
      base="/"
      back="/"
      tape="ARTIST ACCESS"
      title="This account has no artist profile"
      text="Open the invite the organizer sent, or log in with the email it was sent to."
    >
      <Link className="fan-button primary" href="/account">
        Go to my account
      </Link>
    </FanError>
  );
}

export function FanArtist({ sections }: { sections: string[] }) {
  const { ready, identity } = useSession();
  const account = useAccount();
  const search = useSearchParams();
  const performances = usePerformances();
  const [tab, id, sub] = sections;
  const requested = search.get("artist");
  const artistIds = account.data?.artistIds ?? [];
  const artistId = requested && artistIds.includes(requested) ? requested : artistIds[0];
  const here = `/artist${sections.length ? `/${sections.join("/")}` : ""}${requested ? `?artist=${requested}` : ""}`;

  if (!ready) return <FanLoading />;
  if (!identity) return <LoggedOut next={here} />;
  if (account.data && artistIds.length === 0) return <NotArtist />;
  if (performances.error || account.error)
    return (
      <FanError
        base="/"
        back="/artist"
        tape="ARTIST ACCESS"
        title="We could not load your shows"
        text={problemText(performances.error ?? account.error, "Try again in a moment.")}
      >
        <button type="button" className="fan-button primary" onClick={() => void performances.refetch()}>
          Try again
        </button>
      </FanError>
    );
  if (!performances.data || !artistId) return <FanLoading />;

  const shows = performances.data.filter((show) => show.artistId === artistId);
  if (tab === "favorites") return <ArtistShare artistId={artistId} shows={shows} />;
  const show =
    tab === "performances"
      ? shows.find((row) => row.performanceId === id)
      : shows.length === 1
        ? shows[0]
        : undefined;
  if (tab === "performances" && !show)
    return (
      <FanError
        base="/"
        back="/artist"
        tape="ARTIST ACCESS"
        title="Show not found"
        text="This show is not linked to your artist profile."
      >
        <Link className="fan-button primary" href="/artist">
          My shows
        </Link>
      </FanError>
    );
  if (show && sub === "pick") return <ArtistFavorites show={show} />;
  if (show) return <ArtistShow show={show} single={tab !== "performances"} />;
  return (
    <ArtistScreen tape="YOUR SHOWS" left={<BackLink href="/account" />} title="Your shows">
      {shows.length === 0 ? (
        <p className="fan-note">
          No show is scheduled for your profile yet. The organizer adds your stage and time.
        </p>
      ) : (
        <div className="fan-artist-shows">
          {shows.map((row) => (
            <ShowCard
              key={row.performanceId}
              show={row}
              href={`/artist/performances/${row.performanceId}?artist=${row.artistId}`}
            />
          ))}
        </div>
      )}
      <div className="fan-actions">
        <Link className="fan-button secondary" href={`/artist/favorites?artist=${artistId}`}>
          My favorites
        </Link>
      </div>
    </ArtistScreen>
  );
}

function ArtistShow({ show, single }: { show: Performance; single: boolean }) {
  const photos = useShowPhotos(show);
  const items = photos.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <ArtistScreen
      tape={`${photosLabel(show.matchedPhotos).toUpperCase()} FROM YOUR SHOW`}
      left={<BackLink href={single ? "/account" : "/artist"} />}
      title="Your show"
    >
      <ShowCard show={show} />
      <div className="fan-chips">
        <span className="fan-chip" aria-pressed="true">
          All {String(show.matchedPhotos)}
        </span>
      </div>
      {photos.isPending ? (
        <p className="fan-note" role="status">
          Loading your photos…
        </p>
      ) : items.length === 0 ? (
        <p className="fan-note">
          No approved photos from your show yet. They appear here once fans upload them and they pass the
          check.
        </p>
      ) : (
        <ul className="fan-artist-grid">
          {items.map((photo) => (
            <li key={photo.photoId}>
              {photo.thumbnailUrl && (
                <img
                  src={photo.thumbnailUrl}
                  alt="Photo from your show"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {photos.hasNextPage && (
        <button type="button" className="fan-text-more" onClick={() => void photos.fetchNextPage()}>
          Show more
        </button>
      )}
      <div className="fan-actions">
        <Link
          className="fan-button primary"
          href={`/artist/performances/${show.performanceId}/pick?artist=${show.artistId}`}
          aria-disabled={items.length === 0}
          onClick={(event) => {
            if (items.length === 0) event.preventDefault();
          }}
        >
          Pick favorites
        </Link>
      </div>
    </ArtistScreen>
  );
}

function ArtistFavorites({ show }: { show: Performance }) {
  const router = useRouter();
  const queries = useQueryClient();
  const { call } = useSession();
  const photos = useShowPhotos(show);
  const items = useMemo(() => photos.data?.pages.flatMap((page) => page.items) ?? [], [photos.data]);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [publish, setPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const selected = chosen ?? new Set(items.filter((photo) => photo.favorite).map((photo) => photo.photoId));
  const blocked = items.filter((photo) => selected.has(photo.photoId) && !photo.publishable).length;
  const scope = `?artistId=${show.artistId}`;

  function toggle(photoId: string) {
    const next = new Set(selected);
    if (next.has(photoId)) next.delete(photoId);
    else next.add(photoId);
    setChosen(next);
  }

  async function save() {
    setBusy(true);
    setProblem("");
    try {
      for (const photo of items) {
        const wanted = selected.has(photo.photoId);
        if (wanted !== photo.favorite)
          await call(`/artists/me/favorites/${photo.photoId}${scope}`, mutation(wanted ? "POST" : "DELETE"));
        if (!publish) continue;
        if (wanted && photo.publishable)
          await call(`/artists/me/photos/${photo.photoId}/publish${scope}`, mutation("POST"));
        if (!wanted && photo.publishable)
          await call(`/artists/me/photos/${photo.photoId}/publish${scope}`, mutation("DELETE")).catch(
            (error: unknown) => {
              // Not published before: nothing to take down.
              if (!(error instanceof ApiError && error.status === 404)) throw error;
            },
          );
      }
      await queries.invalidateQueries({ queryKey: ["artist-photos"] });
      await queries.invalidateQueries({ queryKey: ["artist-favorites"] });
      router.push(`/artist/favorites?artist=${show.artistId}`);
    } catch (error) {
      setProblem(problemText(error, "Some changes were not saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <ArtistScreen
      tape="CHOOSE WHAT GOES PUBLIC"
      left={<BackLink href={`/artist/performances/${show.performanceId}?artist=${show.artistId}`} />}
      title="Pick favorites"
      aside={<span className="fan-artist-count">{String(selected.size)} selected</span>}
    >
      {photos.isPending ? (
        <p className="fan-note" role="status">
          Loading your photos…
        </p>
      ) : (
        <ul className="fan-artist-grid fan-artist-pick">
          {items.map((photo, index) => {
            const on = selected.has(photo.photoId);
            return (
              <li key={photo.photoId}>
                <button
                  type="button"
                  className={on ? "selected" : undefined}
                  aria-pressed={on}
                  aria-label={`Photo ${String(index + 1)}`}
                  onClick={() => {
                    toggle(photo.photoId);
                  }}
                >
                  {photo.thumbnailUrl && (
                    <img src={photo.thumbnailUrl} alt="" referrerPolicy="no-referrer" loading="lazy" />
                  )}
                  <span className="fan-artist-tick" aria-hidden="true">
                    {on ? "✓" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {photos.hasNextPage && (
        <button type="button" className="fan-text-more" onClick={() => void photos.fetchNextPage()}>
          Show more
        </button>
      )}
      <label className="fan-artist-toggle">
        <img className="fan-shape" src="/ui/artist-toggle-fill.svg" alt="" />
        <strong>Show on festival page</strong>
        <span>
          {publish && blocked > 0
            ? `${String(blocked)} of them stay private: the fan did not allow reposts.`
            : "Only favorites become public."}
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={publish}
          onChange={(event) => {
            setPublish(event.target.checked);
          }}
        />
      </label>
      {problem && (
        <p className="fan-form-error" role="alert">
          {problem}
        </p>
      )}
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          disabled={busy || photos.isPending}
          onClick={() => void save()}
        >
          {busy ? "Saving…" : "Save favorites"}
        </button>
      </div>
    </ArtistScreen>
  );
}

async function photoFile(url: string, name: string) {
  const answer = await fetch(url, { credentials: "omit" });
  if (!answer.ok) throw new Error("download");
  const blob = await answer.blob();
  return new File([blob], name, { type: blob.type || "image/jpeg" });
}

function ArtistShare({ artistId, shows }: { artistId: string; shows: Performance[] }) {
  const { identity, call } = useSession();
  const favorites = useQuery({
    queryKey: ["artist-favorites", identity, artistId],
    queryFn: async () =>
      (await call<{ items: Favorite[] }>(`/artists/me/favorites?artistId=${artistId}`)).items,
  });
  const [current, setCurrent] = useState(0);
  const [busy, setBusy] = useState<"download" | "share" | null>(null);
  const [problem, setProblem] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const probe = new File([new Blob()], "probe.jpg", { type: "image/jpeg" });
    setCanShare(typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] }));
  }, []);

  const items = favorites.data ?? [];
  const shown = items[Math.min(current, items.length - 1)];
  const back = shows.length === 1 && shows[0] ? `/artist?artist=${artistId}` : "/artist";

  async function files() {
    const result: File[] = [];
    for (const [index, photo] of items.entries()) {
      const link = await call<{ url: string }>(
        `/artists/me/photos/${photo.photoId}/download?artistId=${artistId}`,
        mutation("POST"),
      );
      result.push(await photoFile(link.url, `festival-photo-${String(index + 1)}.jpg`));
    }
    return result;
  }
  async function download() {
    setBusy("download");
    setProblem("");
    try {
      for (const file of await files()) {
        const href = URL.createObjectURL(file);
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = file.name;
        anchor.click();
        URL.revokeObjectURL(href);
      }
    } catch (error) {
      setProblem(problemText(error, "The photos could not be downloaded. Try again."));
    } finally {
      setBusy(null);
    }
  }
  async function share() {
    setBusy("share");
    setProblem("");
    try {
      await navigator.share({ files: await files() });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setProblem(problemText(error, "The photos could not be shared. Try downloading them."));
    } finally {
      setBusy(null);
    }
  }

  if (favorites.isPending) return <FanLoading />;
  if (items.length === 0)
    return (
      <ArtistScreen tape="SHARE YOUR SHOW" left={<BackLink href={back} />} title="No favorites yet">
        <p className="fan-note">
          Pick the photos you like from your show. They show up here, ready to share.
        </p>
        <div className="fan-actions">
          <Link className="fan-button primary" href={back}>
            Back to your show
          </Link>
        </div>
      </ArtistScreen>
    );
  return (
    <ArtistScreen
      tape="SHARE YOUR SHOW"
      left={<BackLink href={back} />}
      title={`${String(items.length)} ${items.length === 1 ? "favorite" : "favorites"}`}
    >
      <div className="fan-artist-preview">
        {shown?.thumbnailUrl && (
          <img src={shown.thumbnailUrl} alt="Selected favorite" referrerPolicy="no-referrer" />
        )}
      </div>
      <ul className="fan-artist-strip">
        {items.map((photo, index) => (
          <li key={photo.photoId}>
            <button
              type="button"
              aria-pressed={index === current}
              aria-label={`Show favorite ${String(index + 1)}`}
              onClick={() => {
                setCurrent(index);
              }}
            >
              {photo.thumbnailUrl && <img src={photo.thumbnailUrl} alt="" referrerPolicy="no-referrer" />}
            </button>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="fan-form-error" role="alert">
          {problem}
        </p>
      )}
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          disabled={busy !== null}
          onClick={() => void download()}
        >
          {busy === "download" ? "Preparing…" : `Download ${photosLabel(items.length)}`}
        </button>
        {canShare && (
          <button
            type="button"
            className="fan-button pink"
            disabled={busy !== null}
            onClick={() => void share()}
          >
            {busy === "share" ? "Preparing…" : "Share to Instagram & more"}
          </button>
        )}
      </div>
    </ArtistScreen>
  );
}
