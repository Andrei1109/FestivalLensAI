"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAccount, Feedback } from "./base";
import { mutation } from "./http";
import { useSession } from "./session";
import { ActionForm, DataList, Display, scalar, WorkFrame } from "./workspace";

function ArtistArea({ sections }: { sections: string[] }) {
  const { call } = useSession();
  const account = useAccount();
  const search = useSearchParams();
  const [error, setError] = useState<unknown>(null);
  const current = search.get("artist") ?? account.data?.artistIds[0] ?? "";
  const suffix = current ? `?artistId=${encodeURIComponent(current)}` : "";
  const tab = sections[0];
  const performance = sections[1];
  const path =
    tab === "favorites"
      ? `/artists/me/favorites${suffix}`
      : performance
        ? `/artists/me/performances/${performance}/photos${suffix}`
        : "/artists/me/performances";
  return (
    <>
      <Feedback error={error ?? account.error} />
      {account.data?.artistIds.length === 0 && (
        <Feedback>Contul nu este asociat unui profil de artist.</Feedback>
      )}
      {Boolean(account.data?.artistIds.length) && (
        <>
          <div className="actions section">
            <Link className="button outline" href="/artist">
              Spectacole
            </Link>
            <Link className="button outline" href={`/artist/favorites?artist=${current}`}>
              Favorite
            </Link>
            {account.data?.artistIds.length !== 1 &&
              account.data?.artistIds.map((id, index) => (
                <Link
                  className={`button small ${id === current ? "" : "outline"}`}
                  key={id}
                  href={`?artist=${id}`}
                >
                  Profil {index + 1}
                </Link>
              ))}
          </div>
          <div className="section">
            <DataList
              key={path}
              path={path}
              layout={performance || tab === "favorites" ? "gallery" : "list"}
              paginated={Boolean(performance || tab === "favorites")}
              render={(row) => {
                const id = scalar(row.photoId);
                const preview = scalar(row.thumbnailUrl ?? row.previewUrl);
                return id ? (
                  <>
                    <div className="artist-photo">
                      {preview && (
                        <img
                          className="media"
                          src={preview}
                          alt="Fotografie de la spectacol"
                          referrerPolicy="no-referrer"
                          loading="lazy"
                        />
                      )}
                      <div>
                        <Display row={row} keys={["confidence", "capturedAt", "publicationStatus"]} />
                        <ActionForm
                          path={`/artists/me/favorites/${id}${suffix}`}
                          method={row.favorite || tab === "favorites" ? "DELETE" : "POST"}
                          title={
                            row.favorite || tab === "favorites"
                              ? "Elimină din favorite"
                              : "Adaugă la favorite"
                          }
                        />
                        <button
                          className="button outline small"
                          onClick={() => {
                            void call<{ url: string }>(
                              `/artists/me/photos/${id}/download${suffix}`,
                              mutation("POST"),
                            )
                              .then((value) => {
                                location.assign(value.url);
                              })
                              .catch(setError);
                          }}
                        >
                          Descarcă
                        </button>
                        {row.publishable !== false && (
                          <details>
                            <summary>Publicare</summary>
                            <ActionForm
                              path={`/artists/me/photos/${id}/publish${suffix}`}
                              title="Publică"
                              confirmText="Publici fotografia?"
                            />
                            <ActionForm
                              path={`/artists/me/photos/${id}/publish${suffix}`}
                              method="DELETE"
                              title="Retrage publicarea"
                              confirmText="Retragi această fotografie?"
                            />
                          </details>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <h2>{scalar(row.festivalName) || "Spectacol"}</h2>
                    <Display
                      row={row}
                      keys={["stageName", "startsAt", "endsAt", "matchedPhotos", "status"]}
                    />
                    <Link
                      className="button"
                      href={`/artist/performances/${scalar(row.performanceId)}?artist=${scalar(row.artistId)}`}
                    >
                      Vezi fotografiile →
                    </Link>
                  </>
                );
              }}
            />
          </div>
        </>
      )}
    </>
  );
}
export function ArtistScreen({ sections }: { sections: string[] }) {
  return (
    <WorkFrame
      title={
        sections[0] === "favorites" ? "Favorite" : sections[1] ? "Poze de la spectacol" : "Spectacolele mele"
      }
    >
      <ArtistArea sections={sections} />
    </WorkFrame>
  );
}
