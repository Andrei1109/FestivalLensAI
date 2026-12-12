"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Feedback, Masthead, Status } from "./base";
import { ApiError, mutation, transfer, cursor } from "./http";
import type { PageData, SignedUpload } from "./http";
import { useParticipant } from "./festival";
import { FaceScan } from "./face-scan";

interface Search {
  searchId: string;
  status: string;
  failureReason: string | null;
  pendingPhotos?: number;
  upload: SignedUpload | null;
  uploads?: (SignedUpload & { frame: number })[];
}
export function Discovery({ id, version }: { id: string; version: string }) {
  const participant = useParticipant(id);
  const cache = useQueryClient();
  const [job, setJob] = useState<string | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const attempt = useRef("");
  const [mode, setMode] = useState<"choose" | "scan" | "file">("choose");
  const [consent, setConsent] = useState(false);
  const storagePrefix = `festivallens.search.${id}.`;
  const key = `${storagePrefix}${participant.principal ?? "none"}`;
  const base = `/festivals/${id}/face-searches`;
  useEffect(() => {
    setPage(null);
    setJob(participant.principal ? sessionStorage.getItem(key) : null);
  }, [key, participant.principal]);
  const check = useQuery({
    queryKey: ["search", id, participant.principal, job],
    queryFn: () => participant.call<Search>(`${base}/${job ?? ""}`),
    enabled: Boolean(job && participant.principal),
    refetchInterval: (query) => (query.state.data?.status === "PROCESSING" ? 2200 : false),
  });
  const results = useQuery({
    queryKey: ["search-results", id, participant.principal, job, page],
    queryFn: () =>
      participant.call<PageData<{ photoId: string; previewUrl: string | null; canDownload: boolean }>>(
        cursor(`${base}/${job ?? ""}/results`, page),
      ),
    enabled: Boolean(job && participant.principal && check.data?.status === "COMPLETED"),
  });
  const failure = check.error ?? results.error;
  useEffect(() => {
    if (job && failure instanceof ApiError && failure.status === 404) {
      sessionStorage.removeItem(key);
      cache.removeQueries({ queryKey: ["search-results", id, participant.principal, job] });
      setJob(null);
      setPage(null);
      attempt.current = "";
      setError(new Error("Căutarea nu mai este disponibilă. Poți începe o căutare nouă."));
    }
  }, [cache, failure, id, job, key, participant.principal]);

  function submit(files: File[]) {
    setBusy(true);
    setError(null);
    attempt.current ||= crypto.randomUUID();
    void participant
      .call<Search>(
        base,
        mutation(
          "POST",
          { consentAccepted: true, consentVersion: version, frames: files.length },
          attempt.current,
        ),
      )
      .then(async (result) => {
        const targets = result.uploads?.length ? result.uploads : result.upload ? [result.upload] : [];
        if (targets.length && targets.length !== files.length)
          throw new Error("Numărul de cadre nu corespunde.");
        await Promise.all(
          targets.map((target, index) => {
            const file = files[index];
            return file ? transfer(target, file) : Promise.resolve();
          }),
        );
        await participant.call(`${base}/${result.searchId}/complete`, mutation("POST"));
        return result;
      })
      .then((result) => {
        setJob(result.searchId);
        const owner = participant.getPrincipal();
        if (owner) sessionStorage.setItem(`${storagePrefix}${owner}`, result.searchId);
      })
      .catch(setError)
      .finally(() => {
        setBusy(false);
      });
  }
  return (
    <>
      <Masthead>Găsește poze</Masthead>
      <Feedback error={error ?? check.error ?? results.error} />
      {!job && mode === "scan" && (
        <FaceScan
          onDone={(frames) => {
            setMode("choose");
            submit(frames);
          }}
          onCancel={() => {
            setMode("choose");
          }}
        />
      )}
      {!job && mode !== "scan" && (
        <form
          className="form panel"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode !== "file") return;
            const file = new FormData(event.currentTarget).get("selfie");
            if (!(file instanceof File) || !file.size) return;
            submit([file]);
          }}
        >
          <label className="check">
            <input
              type="checkbox"
              required
              checked={consent}
              disabled={busy}
              onChange={(event) => {
                setConsent(event.currentTarget.checked);
              }}
            />{" "}
            Accept folosirea imaginilor feței mele pentru căutarea în fotografiile autorizate ale acestui
            festival. Imaginile se șterg după căutare.
          </label>
          {mode === "choose" && (
            <>
              <button
                type="button"
                className="button"
                disabled={busy || !consent || !participant.ready}
                onClick={() => {
                  attempt.current = "";
                  setMode("scan");
                }}
              >
                Scanează fața cu camera
              </button>
              <p className="face-scan-note">
                Îți vom cere să privești drept și să întorci capul în ambele părți, ca să te găsim și în
                pozele făcute din lateral.
              </p>
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={() => {
                  attempt.current = "";
                  setMode("file");
                }}
              >
                Nu pot folosi camera: încarc o fotografie
              </button>
            </>
          )}
          {mode === "file" && (
            <>
              <label className="field">
                Alege fotografia de referință
                <input
                  type="file"
                  name="selfie"
                  accept="image/jpeg,image/png,image/webp"
                  required
                  disabled={busy}
                  onChange={() => {
                    attempt.current = "";
                  }}
                />
              </label>
              <button className="button" disabled={busy || !consent || !participant.ready}>
                Caută în fotografii
              </button>
            </>
          )}
        </form>
      )}
      {job && (
        <section className="stack">
          <Status value={check.data?.status} />
          {check.data?.failureReason && <Feedback>{check.data.failureReason}</Feedback>}
          <button
            className="button outline"
            disabled={busy}
            onClick={() => {
              if (!confirm("Retragi consimțământul pentru căutarea curentă și ștergi rezultatele?")) return;
              setBusy(true);
              void participant
                .call(`${base}/${job}`, mutation("DELETE"))
                .then(() => {
                  sessionStorage.removeItem(key);
                  setError(null);
                  cache.removeQueries({ queryKey: ["search-results", id, participant.principal, job] });
                  setJob(null);
                  setPage(null);
                  attempt.current = "";
                })
                .catch(setError)
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            Retrage consimțământul și începe o nouă căutare
          </button>
          {Boolean(check.data?.pendingPhotos) && (
            <Feedback>
              Se mai procesează fotografii. Repetă căutarea mai târziu pentru rezultate noi.
            </Feedback>
          )}
          <div className="grid">
            {results.data?.items.map(
              (row) =>
                row.previewUrl && (
                  <article key={row.photoId}>
                    <img
                      className="media"
                      src={row.previewUrl}
                      alt="Fotografie găsită la festival"
                      referrerPolicy="no-referrer"
                    />
                    {row.canDownload ? (
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() => {
                          setBusy(true);
                          setError(null);
                          void participant
                            .call<{ url: string }>(
                              `${base}/${job}/results/${row.photoId}/download`,
                              mutation("POST"),
                            )
                            .then(({ url }) => {
                              location.assign(url);
                            })
                            .catch(setError)
                            .finally(() => {
                              setBusy(false);
                            });
                        }}
                      >
                        Descarcă fotografia
                      </button>
                    ) : (
                      <p>Doar previzualizare</p>
                    )}
                  </article>
                ),
            )}
          </div>
          {results.data?.items.length === 0 && !check.data?.pendingPhotos && (
            <Feedback>Nu s-au găsit fotografii autorizate.</Feedback>
          )}
          {results.data?.nextCursor && (
            <button
              className="button outline"
              onClick={() => {
                setPage(results.data.nextCursor ?? null);
              }}
            >
              Pagina următoare
            </button>
          )}
        </section>
      )}
    </>
  );
}
