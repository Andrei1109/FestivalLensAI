"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Feedback, Frame, Masthead, Protected, Status } from "./base";
import type { DeviceLocation } from "@/shared/contracts/geo";
import { ApiError, cursor, mutation, request, transfer } from "./http";
import type { PageData, SignedUpload } from "./http";
import { useSession } from "./session";

interface Challenge {
  id: string;
  title: string;
  description: string | null;
  status: string;
  instructions: string;
  requiresAgeConfirmation: boolean;
  brand: { name: string };
  reward: { title: string; available: boolean } | null;
}
interface Submission {
  submissionId: string;
  challengeId: string;
  processingStatus: string;
  validationStatus: string;
  rewardStatus: string;
  reasonCodes: string[];
  sponsorPhotoAccess: boolean;
  rules: { ruleId: string; type: string; result: string }[];
}
interface Reward {
  allocationId: string;
  status: string;
  code: string | null;
  reward: { title: string; description: string | null; redemptionLocation: string | null };
  challenge: { title: string | null; brandName: string | null };
}

function currentLocation(): Promise<DeviceLocation> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator) || !window.isSecureContext) {
      reject(
        new Error("Localizarea nu este disponibilă în acest browser. Folosește o conexiune securizată."),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        if (coords.accuracy <= 0 || coords.accuracy > 50) {
          reject(new Error("Localizarea este imprecisă. Activează locația precisă și încearcă din nou."));
          return;
        }
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyMeters: coords.accuracy,
          observedAt: new Date(timestamp).toISOString(),
        });
      },
      (error) => {
        reject(
          new Error(
            error.code === 1
              ? "Permite accesul la locație în setările browserului pentru a participa."
              : error.code === 3
                ? "Localizarea a durat prea mult. Încearcă din nou."
                : "Locația nu este disponibilă. Verifică GPS-ul și încearcă din nou.",
          ),
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  });
}

function Entry({ challenge, slug, version }: { challenge: Challenge; slug: string; version: string }) {
  const { identity, call } = useSession();
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ key: string; sent: boolean }>({ key: "", sent: false });
  const path = `/f/${slug}/challenges/${challenge.id}`;
  if (!identity)
    return (
      <Link className="button" href={`/auth/login?next=${encodeURIComponent(path)}`}>
        Intră în cont pentru a participa
      </Link>
    );
  if (challenge.status !== "ACTIVE") return <Feedback>Provocarea nu acceptă participări acum.</Feedback>;
  return (
    <form
      className="form"
      onChange={() => {
        attempt.current = { key: "", sent: false };
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const file = values.get("photo");
        if (!(file instanceof File) || !file.size) return;
        setBusy(true);
        setError(null);
        attempt.current.key ||= crypto.randomUUID();
        void currentLocation()
          .then((location) =>
            call<{ submissionId: string; upload: SignedUpload | null }>(
              `/challenges/${challenge.id}/submissions`,
              mutation(
                "POST",
                {
                  location,
                  contentType: file.type,
                  sizeBytes: file.size,
                  termsAccepted: true,
                  termsVersion: version,
                  ageConfirmed: values.has("age"),
                  sponsorPhotoAccessConsent: values.has("sponsor"),
                },
                attempt.current.key,
              ),
            ),
          )
          .then(async (result) => {
            if (result.upload && !attempt.current.sent) {
              await transfer(result.upload, file);
              attempt.current.sent = true;
            }
            await call(`/submissions/${result.submissionId}/complete`, mutation("POST"));
            router.push(`/account/submissions/${result.submissionId}`);
          })
          .catch((cause: unknown) => {
            if (cause instanceof ApiError && cause.status === 410) attempt.current = { key: "", sent: false };
            setError(cause);
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <fieldset disabled={busy} className="panel stack">
        <legend>Participă cu o fotografie</legend>
        <p>
          La trimitere, folosim locația dispozitivului o singură dată pentru a verifica dacă ești în zona
          provocării. Nu salvăm coordonatele. Apoi verificăm fotografia.
        </p>
        <label className="field">
          Alege fotografia
          <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required />
        </label>
        <label className="check">
          <input type="checkbox" required /> Accept verificarea fotografiei pentru această provocare.
        </label>
        {challenge.requiresAgeConfirmation && (
          <label className="check">
            <input type="checkbox" name="age" required /> Confirm că îndeplinesc limita de vârstă indicată.
          </label>
        )}
        <label className="check">
          <input type="checkbox" name="sponsor" /> Permit brandului să vadă fotografia eligibilă.
        </label>
        <button className="button">{busy ? "Se trimite…" : "Trimite fotografia"}</button>
      </fieldset>
      <Feedback error={error} />
    </form>
  );
}

export function Challenges({
  slug,
  selected,
  version,
}: {
  slug: string;
  selected?: string;
  version: string;
}) {
  const [page, setPage] = useState<string | null>(null);
  const path = `/public/festivals/${encodeURIComponent(slug)}/challenges`;
  const list = useQuery({
    queryKey: ["public-challenges", slug, page, selected],
    queryFn: async () => {
      let next = page;
      const visited = new Set<string>();
      for (;;) {
        const result = await request<PageData<Challenge>>(cursor(path, next));
        if (
          !selected ||
          result.items.some((challenge) => challenge.id === selected) ||
          !result.nextCursor ||
          visited.has(result.nextCursor)
        )
          return result;
        visited.add(result.nextCursor);
        next = result.nextCursor;
      }
    },
  });
  const active = list.data?.items.find((challenge) => challenge.id === selected);
  return (
    <>
      <Masthead>{active?.title ?? "Provocări"}</Masthead>
      <Feedback error={list.error}>{list.isPending ? "Se încarcă provocările…" : null}</Feedback>
      {selected ? (
        active ? (
          <div className="challenge-detail">
            <section className="panel stack">
              <div className="challenge-meta">
                <strong>{active.brand.name}</strong>
                <Status value={active.status} />
              </div>
              {active.description && <p>{active.description}</p>}
              {active.instructions && (
                <div>
                  <h2>Ce ai de făcut</h2>
                  <p>{active.instructions}</p>
                </div>
              )}
              <Entry challenge={active} slug={slug} version={version} />
            </section>
            {active.reward && (
              <aside className="reward-ticket">
                <h2>Recompensă</h2>
                <strong>{active.reward.title}</strong>
                <p>{active.reward.available ? "Disponibilă" : "Indisponibilă"}</p>
              </aside>
            )}
          </div>
        ) : (
          !list.isPending && <Feedback>Provocarea nu este disponibilă.</Feedback>
        )
      ) : (
        <>
          <div className="grid challenge-grid">
            {list.data?.items.map((challenge) => (
              <article key={challenge.id} className="panel challenge-card">
                <div className="challenge-meta">
                  <p className="eyebrow">{challenge.brand.name}</p>
                  <Status value={challenge.status} />
                </div>
                <h2>{challenge.title}</h2>
                <p>{challenge.description}</p>
                <div className="challenge-bottom">
                  {challenge.reward && <strong>{challenge.reward.title}</strong>}
                  <Link className="button" href={`/f/${slug}/challenges/${challenge.id}`}>
                    Vezi provocarea <span aria-hidden="true">↗</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
          {list.data?.items.length === 0 && <Feedback>Nu sunt provocări disponibile.</Feedback>}
          {list.data?.nextCursor && (
            <button
              className="button outline"
              onClick={() => {
                setPage(list.data.nextCursor ?? null);
              }}
            >
              Pagina următoare
            </button>
          )}
        </>
      )}
    </>
  );
}

function SubmissionScreen({ id }: { id?: string }) {
  const { call, identity } = useSession();
  const [error, setError] = useState<unknown>(null);
  const list = useQuery({
    queryKey: ["submissions", identity],
    queryFn: () => call<PageData<Submission>>("/me/submissions"),
    enabled: !id,
  });
  const detail = useQuery({
    queryKey: ["submission", identity, id],
    queryFn: () => call<Submission>(`/submissions/${id ?? ""}`),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      query.state.data &&
      ["AWAITING_UPLOAD", "QUEUED", "PROCESSING"].includes(query.state.data.processingStatus)
        ? 2000
        : query.state.data?.validationStatus === "MANUAL_REVIEW"
          ? 15000
          : false,
  });
  const item = detail.data;
  return (
    <>
      <Masthead>{id ? "Starea participării" : "Participările mele"}</Masthead>
      <Feedback error={detail.error ?? list.error ?? error}>
        {(id ? detail : list).isPending ? "Se încarcă…" : null}
      </Feedback>
      {item && (
        <article className="panel stack">
          <div className="actions">
            <Status value={item.processingStatus} />
            <Status value={item.validationStatus} />
            <Status value={item.rewardStatus} />
          </div>
          {item.reasonCodes.map((reason) => (
            <p key={reason}>{reason.replaceAll("_", " ").toLowerCase()}</p>
          ))}
          {item.rules.length > 0 && (
            <ul>
              {item.rules.map((rule) => (
                <li key={rule.ruleId}>
                  {rule.type.replaceAll("_", " ")} · {rule.result}
                </li>
              ))}
            </ul>
          )}
          {item.sponsorPhotoAccess && (
            <button
              className="button outline"
              onClick={() => {
                if (confirm("Retragi accesul brandului la fotografie?"))
                  void call(`/submissions/${item.submissionId}/sponsor-access`, mutation("DELETE"))
                    .then(() => detail.refetch())
                    .catch(setError);
              }}
            >
              Retrage accesul brandului
            </button>
          )}
          <Link className="button" href="/account/rewards">
            Vezi recompensele
          </Link>
        </article>
      )}
      {!id && (
        <div className="rows">
          {list.data?.items.map((row) => (
            <Link className="row" key={row.submissionId} href={`/account/submissions/${row.submissionId}`}>
              <span>Participare</span>
              <Status value={row.validationStatus} />
              <Status value={row.rewardStatus} />
            </Link>
          ))}
          {list.data?.items.length === 0 && <Feedback>Nu ai participări în acest cont.</Feedback>}
        </div>
      )}
    </>
  );
}
function RewardScreen() {
  const { identity, call } = useSession();
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<unknown>(null);
  const rewards = useQuery({
    queryKey: ["rewards", identity],
    queryFn: () => call<PageData<Reward>>("/me/rewards"),
  });
  return (
    <>
      <Masthead>Recompense</Masthead>
      <Feedback error={rewards.error ?? error}>
        {feedback || (rewards.isPending ? "Se încarcă…" : null)}
      </Feedback>
      <div className="grid">
        {rewards.data?.items.map((item) => (
          <article className="reward-ticket" key={item.allocationId}>
            <p className="eyebrow">{item.challenge.brandName}</p>
            <h2>{item.reward.title}</h2>
            <Status value={item.status} />
            <p>{item.reward.description}</p>
            <p>{item.reward.redemptionLocation}</p>
            {item.code && (
              <>
                <p className="code">{item.code}</p>
                <button
                  className="button"
                  onClick={() => {
                    const code = item.code;
                    if (code)
                      void navigator.clipboard
                        .writeText(code)
                        .then(() => {
                          setFeedback("Cod copiat.");
                        })
                        .catch(setError);
                  }}
                >
                  Copiază codul
                </button>
              </>
            )}
          </article>
        ))}
      </div>
      {rewards.data?.items.length === 0 && <Feedback>Nu ai recompense în acest cont.</Feedback>}
    </>
  );
}
export function AccountArea({ area, id }: { area: "rewards" | "submissions"; id?: string }) {
  return (
    <Frame>
      <Protected>{area === "rewards" ? <RewardScreen /> : <SubmissionScreen id={id} />}</Protected>
    </Frame>
  );
}
