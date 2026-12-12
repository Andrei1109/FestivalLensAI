"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Feedback, Status, useAccount } from "./base";
import { PhotoGrid } from "./festival";
import type { Photo } from "./festival";
import { mutation } from "./http";
import { useSession } from "./session";
import {
  ActionForm,
  DataList,
  Display,
  field,
  InviteLink,
  scalar,
  select,
  useWork,
  WorkFrame,
} from "./workspace";
import type { Field, Row } from "./workspace";

const input = (name: string, label: string) => field(name, label, "text", true);
const time = (name: string, label: string, required = false) =>
  field(name, label, "datetime-local", required);
const nameFields = [input("name", "Denumire"), field("description", "Descriere", "textarea")];
const zones = ["FESTIVAL_BOUNDARY", "STAGE", "EXTERNAL"];
const lifecycle = ["DRAFT", "PUBLISHED", "ACTIVE", "ENDED", "ARCHIVED"];
const sections = [
  ["overview", "Privire de ansamblu"],
  ["settings", "Configurare"],
  ["zones", "Zone"],
  ["program", "Program"],
  ["team", "Echipă"],
  ["partners", "Branduri"],
  ["photos", "Fotografii"],
  ["moderation", "Moderare"],
  ["gallery", "Galerie"],
  ["challenges", "Provocări"],
  ["submissions", "Participări"],
  ["activity", "Activitate"],
];
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel stack">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function Finder({ admin }: { admin: boolean }) {
  const account = useAccount();
  return (
    <div className="stack">
      <Feedback error={account.error} />
      {admin && account.data?.isPlatformAdmin && (
        <Section title="Adaugă un festival">
          <ActionForm
            path="/festivals"
            title="Creează festivalul"
            fields={[
              ...nameFields,
              input("slug", "Cod public"),
              input("timezone", "Fus orar IANA"),
              time("startsAt", "Început (ora locală a browserului)", true),
              time("endsAt", "Final (ora locală a browserului)", true),
              input("organizerUserId", "ID-ul contului organizatorului"),
            ]}
          />
        </Section>
      )}
      {admin && account.data && !account.data.isPlatformAdmin && (
        <Feedback>Este necesar accesul de administrator al platformei.</Feedback>
      )}
      <DataList
        path="/festivals"
        render={(row) => (
          <>
            <h2>{scalar(row.name)}</h2>
            <Display row={row} keys={["status", "timezone", "startsAt", "endsAt"]} />
            <div className="actions">
              <Link className="button outline small" href={`/organizer/festivals/${scalar(row.id)}`}>
                Deschide spațiul
              </Link>
              <Link href={`/f/${scalar(row.slug)}`}>Pagină publică</Link>
            </div>
          </>
        )}
      />
    </div>
  );
}
function QR({ base }: { base: string }) {
  const { call } = useSession();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<unknown>(null);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return (
    <Section title="QR de intrare">
      <button
        className="button"
        onClick={() => {
          setError(null);
          void call<Blob>(`${base}/qr?format=png`)
            .then((blob) => {
              setUrl(URL.createObjectURL(blob));
            })
            .catch(setError);
        }}
      >
        Generează codul QR
      </button>
      {url && (
        <>
          <img src={url} alt="Cod QR pentru intrarea în festival" width="220" height="220" />
          <a className="link" href={url} download="festival-qr.png">
            Descarcă QR
          </a>
        </>
      )}
      <Feedback error={error} />
    </Section>
  );
}
function Setup({ base }: { base: string }) {
  const item = useWork<Row>(base);
  const info = item.data;
  return (
    <div className="stack">
      <Feedback error={item.error}>{item.isPending ? "Se încarcă festivalul…" : null}</Feedback>
      {info && (
        <div className="split">
          <Section title="Detalii festival">
            <Display
              row={info}
              keys={[
                "name",
                "slug",
                "description",
                "timezone",
                "startsAt",
                "endsAt",
                "uploadOpensAt",
                "uploadClosesAt",
                "status",
              ]}
            />
            <ActionForm
              path={base}
              method="PATCH"
              title="Salvează modificările"
              fields={[
                field("name", "Nume"),
                field("description", "Descriere", "textarea"),
                field("timezone", "Fus orar IANA"),
                time("startsAt", "Început"),
                time("endsAt", "Final"),
                time("uploadOpensAt", "Deschide încărcarea"),
                time("uploadClosesAt", "Închide încărcarea"),
              ]}
            />
          </Section>
          <div className="stack">
            <QR base={base} />
            <Section title="Starea festivalului">
              <ActionForm
                path={`${base}/status`}
                title="Schimbă starea"
                fields={[select("status", "Stare", lifecycle)]}
              />
              <ActionForm path={`${base}/publish`} title="Publică" confirmText="Publici festivalul?" />
              <ActionForm path={`${base}/archive`} title="Arhivează" confirmText="Arhivezi festivalul?" />
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
function Zones({ base }: { base: string }) {
  const geometry = field("geometry", "Geometrie GeoJSON", "geometry", true);
  return (
    <div className="stack">
      <Section title="Adaugă o zonă">
        <p>
          Delimitează evenimentul cu zona FESTIVAL_BOUNDARY înainte de publicarea provocărilor. Include în
          contur și zonele apropiate în care accepți participări.
        </p>
        <ActionForm
          path={`${base}/zones`}
          title="Creează zona"
          fields={[input("name", "Denumire"), select("kind", "Tip de zonă", zones), geometry]}
        />
      </Section>
      <DataList
        path={`${base}/zones`}
        render={(row) => (
          <>
            <h2>{scalar(row.name)}</h2>
            <Display row={row} keys={["id", "kind", "status"]} />
            <details>
              <summary>Editează zona</summary>
              <ActionForm
                path={`${base}/zones/${scalar(row.id)}`}
                method="PATCH"
                title="Salvează zona"
                fields={[
                  field("name", "Denumire"),
                  { ...geometry, initial: JSON.stringify(row.geometry ?? {}, null, 2) },
                ]}
              />
              <ActionForm
                path={`${base}/zones/${scalar(row.id)}`}
                method="DELETE"
                title="Arhivează zona"
                confirmText="Arhivezi această zonă?"
              />
            </details>
          </>
        )}
      />
    </div>
  );
}
function Program({ base }: { base: string }) {
  const [tab, setTab] = useState("stages");
  const stage = [...nameFields, field("zoneId", "ID zonă")];
  const artist = [input("name", "Numele artistului"), field("bio", "Biografie", "textarea")];
  const performance = [
    input("stageId", "ID scenă"),
    input("artistId", "ID artist"),
    time("startsAt", "Început", true),
    time("endsAt", "Final", true),
    field("allowOutsideFestivalWindow", "Permite program în afara ferestrei festivalului", "checkbox"),
  ];
  const config: Record<string, { title: string; fields: Field[]; update: Field[] }> = {
    stages: {
      title: "Scene",
      fields: stage,
      update: [
        field("name", "Denumire"),
        field("description", "Descriere", "textarea"),
        field("zoneId", "ID zonă"),
      ],
    },
    artists: {
      title: "Artiști",
      fields: artist,
      update: [field("name", "Nume"), field("bio", "Biografie", "textarea")],
    },
    performances: {
      title: "Spectacole",
      fields: performance,
      update: [field("stageId", "ID scenă"), time("startsAt", "Început"), time("endsAt", "Final")],
    },
  };
  const active = config[tab];
  if (!active) return null;
  const path = `${base}/${tab}`;
  return (
    <div className="stack">
      <div className="actions">
        {Object.entries(config).map(([id, item]) => (
          <button
            key={id}
            className={`button ${id === tab ? "" : "outline"}`}
            aria-pressed={id === tab}
            onClick={() => {
              setTab(id);
            }}
          >
            {item.title}
          </button>
        ))}
      </div>
      <Section title={`Adaugă · ${active.title}`}>
        <ActionForm key={tab} path={path} title="Adaugă" fields={active.fields} />
      </Section>
      <DataList
        path={path}
        render={(row) => {
          const id = scalar(row.id ?? row.artistId ?? row.performanceId);
          return (
            <>
              <Display
                row={row}
                keys={[
                  "name",
                  "artistName",
                  "id",
                  "artistId",
                  "stageId",
                  "startsAt",
                  "endsAt",
                  "status",
                  "archivedAt",
                ]}
              />
              <details>
                <summary>Modifică</summary>
                <ActionForm path={`${path}/${id}`} method="PATCH" title="Salvează" fields={active.update} />
                <ActionForm
                  path={`${path}/${id}`}
                  method="PATCH"
                  title={
                    tab === "stages" ? "Arhivează" : tab === "artists" ? "Revocă" : "Anulează spectacolul"
                  }
                  fixed={
                    tab === "stages"
                      ? { archived: true }
                      : { status: tab === "artists" ? "REVOKED" : "CANCELLED" }
                  }
                  confirmText="Confirmi schimbarea stării?"
                />
              </details>
            </>
          );
        }}
      />
    </div>
  );
}
function Team({ base }: { base: string }) {
  return (
    <div className="stack">
      <Section title="Invită un organizator sau artist">
        <ActionForm
          path={`${base}/invitations`}
          title="Creează invitația"
          fields={[
            field("email", "E-mail", "email", true),
            select("role", "Rol", ["ORGANIZER", "ARTIST"]),
            field("artistId", "ID artist, dacă este cazul"),
          ]}
          output={(row) => <InviteLink row={row} />}
        />
      </Section>
      <Section title="Invitații">
        <DataList
          path={`${base}/invitations`}
          render={(row) => (
            <>
              <Display row={row} keys={["email", "role", "status", "expiresAt"]} />
              <ActionForm
                path={`${base}/invitations/${scalar(row.invitationId ?? row.id)}`}
                method="DELETE"
                title="Revocă invitația"
                confirmText="Revoci invitația?"
              />
            </>
          )}
        />
      </Section>
      <Section title="Membri">
        <DataList
          path={`${base}/members`}
          render={(row) => (
            <>
              <Display row={row} keys={["displayName", "email", "role", "status", "userId"]} />
              <ActionForm
                path={`${base}/members/${scalar(row.memberId ?? row.membershipId ?? row.id)}`}
                method="DELETE"
                title="Elimină membrul"
                confirmText="Elimini membrul din festival?"
              />
            </>
          )}
        />
      </Section>
    </div>
  );
}
function Partners({ base }: { base: string }) {
  return (
    <div className="stack">
      <Section title="Adaugă un brand">
        <ActionForm
          path={`${base}/brands`}
          title="Adaugă brandul"
          fields={[...nameFields, input("slug", "Cod brand"), field("websiteUrl", "Site HTTPS")]}
        />
      </Section>
      <DataList
        path={`${base}/brands`}
        render={(row) => {
          const id = scalar(row.brandId ?? row.id);
          const path = `${base}/brands/${id}`;
          return (
            <>
              <Display row={row} keys={["name", "slug", "status", "festivalStatus", "brandId"]} />
              <div className="actions">
                <Link href={`/brand/${id}`}>Spațiu brand →</Link>
              </div>
              <details>
                <summary>Acces și zone</summary>
                <ActionForm
                  path={`${path}/status`}
                  method="PUT"
                  title="Salvează starea"
                  fields={[select("status", "Stare", ["ACTIVE", "INACTIVE", "REVOKED"])]}
                />
                <DataList
                  path={`${path}/zones`}
                  render={(zone) => <Display row={zone} keys={["id", "zoneId", "name", "kind"]} />}
                />
                <ActionForm
                  path={`${path}/zones`}
                  method="PUT"
                  title="Înlocuiește lista de zone"
                  fields={[field("zoneIds", "ID-uri zone separate prin spațiu", "list")]}
                  fixed={{ zoneIds: [] }}
                  confirmText="Înlocuiești lista completă de zone?"
                />
              </details>
            </>
          );
        }}
      />
    </div>
  );
}
function Photos({ id, section }: { id: string; section: string }) {
  const { call, identity } = useSession();
  const [page, setPage] = useState<string | null>(null);
  const festival = useWork<{ slug: string }>(`/festivals/${id}`, Boolean(identity));
  const base = `/organizer/festivals/${id}`;
  const source =
    section === "gallery"
      ? `/festivals/${id}/gallery`
      : `${base}/${section === "moderation" ? "moderation" : "photos"}`;
  const path = page ? `${source}?cursor=${encodeURIComponent(page)}` : source;
  const data = useWork<{ items: Photo[]; nextCursor?: string | null }>(path, Boolean(identity));
  return (
    <>
      {festival.data?.slug && (
        <Link className="button" href={`/f/${festival.data.slug}/upload`}>
          Încarcă fotografii
        </Link>
      )}
      <Feedback error={data.error ?? festival.error}>
        {data.isPending ? "Se încarcă fotografiile…" : null}
      </Feedback>
      {data.data?.items.length === 0 && <Feedback>Nu există fotografii în această vizualizare.</Feedback>}
      <PhotoGrid
        items={data.data?.items ?? []}
        download={async (photoId) => {
          const result = await call<{ url: string }>(
            `/festivals/${id}/photos/${photoId}/download`,
            mutation("POST"),
          );
          location.assign(result.url);
        }}
        action={(item) => (
          <details>
            <summary>Acțiuni de moderare</summary>
            {(item.moderationStatus === "PENDING_REVIEW" || item.moderationStatus === "PENDING") &&
              (["approve", "reject"] as const).map((action) => (
                <ActionForm
                  key={action}
                  path={`${base}/photos/${item.photoId}/${action}`}
                  title={action === "approve" ? "Aprobă" : "Respinge"}
                  fields={[field("reason", "Motiv", "textarea")]}
                  confirmText="Confirmi decizia de moderare?"
                />
              ))}
            {item.moderationStatus === "APPROVED" && (
              <>
                <ActionForm
                  path={`${base}/photos/${item.photoId}/hide`}
                  title="Ascunde"
                  fields={[field("reason", "Motiv", "textarea")]}
                  confirmText="Ascunzi fotografia?"
                />
                <ActionForm
                  path={`${base}/photos/${item.photoId}/discovery`}
                  method="PUT"
                  title="Înlocuiește regulile de vizibilitate"
                  fields={[
                    field("eligible", "Eligibilă pentru căutare", "checkbox"),
                    field(
                      "publicMatching",
                      "Permite potriviri fără cont pentru participanții festivalului",
                      "checkbox",
                    ),
                    field(
                      "allowDownload",
                      "Permite descărcarea potrivirilor pentru lista de acces",
                      "checkbox",
                    ),
                    field("rightsConfirmed", "Confirm drepturile pentru această fotografie", "checkbox"),
                    field("audience", "Identificatori user:… sau guest:…", "list"),
                  ]}
                  fixed={{ audience: [] }}
                  confirmText="Înlocuiești lista de acces pentru căutare?"
                />
              </>
            )}
          </details>
        )}
      />
      {data.data?.nextCursor && (
        <button
          className="button outline"
          onClick={() => {
            setPage(data.data.nextCursor ?? null);
          }}
        >
          Pagina următoare
        </button>
      )}
    </>
  );
}
function Overview({ base }: { base: string }) {
  const item = useWork<Row & { photos: Record<string, number>; uploaders: Row; members: Row }>(
    `${base}/stats/overview`,
  );
  const [range, setRange] = useState({ from: "", to: "" });
  const hasRange = Boolean(range.from && range.to && range.from < range.to);
  const path = hasRange
    ? `${base}/stats/photos?bucket=day&from=${encodeURIComponent(new Date(range.from).toISOString())}&to=${encodeURIComponent(new Date(range.to).toISOString())}`
    : `${base}/stats/photos`;
  const series = useWork<{ uploads: { t: string; count: number }[]; reasonCodes: Row }>(path, hasRange);
  const maxUploads = Math.max(1, ...(series.data?.uploads.map((row) => row.count) ?? []));
  return (
    <div className="stack">
      <Feedback error={item.error} />
      {item.data && (
        <Section title="Indicatori festival">
          <div className="metric-grid">
            {(
              [
                ["total", "Fotografii"],
                ["pendingReview", "În moderare"],
                ["approved", "Aprobate"],
                ["rejected", "Respinse"],
              ] as const
            ).map(([key, label]) => (
              <article className="metric" key={key}>
                <p className="eyebrow">{label}</p>
                <p className="show-number">{item.data.photos[key] ?? 0}</p>
              </article>
            ))}
          </div>
          <Display
            row={item.data}
            keys={["stages", "artists", "performances", "artistMatchedPhotos", "generatedAt"]}
          />
          <Display row={item.data.uploaders} keys={["accounts", "guests"]} />
        </Section>
      )}
      <Section title="Fotografii pe zile">
        <div className="actions">
          <label className="field">
            De la
            <input
              type="date"
              value={range.from}
              onChange={(event) => {
                setRange({ ...range, from: event.target.value });
              }}
            />
          </label>
          <label className="field">
            Până la
            <input
              type="date"
              value={range.to}
              onChange={(event) => {
                setRange({ ...range, to: event.target.value });
              }}
            />
          </label>
        </div>
        <Feedback error={series.error}>{hasRange && series.isPending ? "Se încarcă datele…" : null}</Feedback>
        {!hasRange && <p className="muted">Alege un interval pentru a vedea numărul încărcărilor pe zi.</p>}
        {series.data && (
          <>
            {series.data.uploads.length ? (
              <div className="daily-chart" role="group" aria-label="Încărcări pe zi">
                {series.data.uploads.map((point) => (
                  <div className="daily-chart-row" key={point.t}>
                    <time dateTime={point.t}>
                      {new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeZone: "UTC" }).format(
                        new Date(point.t),
                      )}
                    </time>
                    <meter min={0} max={maxUploads} value={point.count} aria-label="Număr fotografii" />
                    <strong>{point.count}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <Feedback>Nu s-au încărcat fotografii în interval.</Feedback>
            )}
            <Display row={series.data.reasonCodes} keys={Object.keys(series.data.reasonCodes)} />
          </>
        )}
      </Section>
      <Link className="button outline work-action" href={`${base}/activity`}>
        Activitate →
      </Link>
    </div>
  );
}
export function OrganizerScreen({ sections: current, admin }: { sections: string[]; admin: boolean }) {
  const id = current[0] === "festivals" ? current[1] : undefined;
  const key = current[2] ?? "overview";
  if (current.length > 3 || (id && !sections.some(([slug]) => slug === key)))
    return <Feedback>Secțiunea nu există.</Feedback>;
  if (!id || admin)
    return (
      <WorkFrame title={admin ? "Administrare" : "Festivaluri"}>
        <Finder admin={admin} />
      </WorkFrame>
    );
  const base = `/festivals/${id}`;
  const staff = `/organizer/festivals/${id}`;
  const links = sections.map(([slug, label]) => ({
    label: label ?? slug ?? "Festival",
    href: `${staff}/${slug}`,
  }));
  return (
    <WorkFrame
      title={sections.find(([slug]) => slug === key)?.[1] ?? "Festival"}
      parent={{ label: "Festivaluri", href: "/organizer" }}
      links={links}
      current={`${staff}/${key}`}
    >
      <div className="stack">
        {key === "settings" ? (
          <Setup base={base} />
        ) : key === "zones" ? (
          <Zones base={base} />
        ) : key === "program" ? (
          <Program base={base} />
        ) : key === "team" ? (
          <Team base={base} />
        ) : key === "partners" ? (
          <Partners base={base} />
        ) : ["photos", "gallery", "moderation"].includes(key) ? (
          <Photos key={key} id={id} section={key} />
        ) : key === "activity" ? (
          <DataList
            path={`${staff}/activity`}
            paginated
            render={(row) => (
              <Display row={row} keys={["action", "actorType", "resourceType", "occurredAt"]} />
            )}
          />
        ) : key === "challenges" ? (
          <DataList
            path={`${base}/challenges`}
            render={(row) => (
              <>
                <h2>{scalar(row.title)}</h2>
                <Status value={scalar(row.status)} />
                <Link href={`/brand/${scalar(row.brandId)}/challenges/${scalar(row.id ?? row.challengeId)}`}>
                  Deschide provocarea
                </Link>
              </>
            )}
          />
        ) : key === "submissions" ? (
          <DataList
            path={`${staff}/submissions`}
            paginated
            render={(row) => (
              <>
                <Display
                  row={row}
                  keys={[
                    "challengeId",
                    "validationStatus",
                    "processingStatus",
                    "rewardStatus",
                    "submittedAt",
                  ]}
                />
                {row.validationStatus === "MANUAL_REVIEW" && (
                  <ActionForm
                    path={`${staff}/submissions/${scalar(row.submissionId)}/review`}
                    title="Trimite decizia"
                    fields={[
                      select("decision", "Decizie", ["APPROVED", "REJECTED"]),
                      field("reason", "Motiv", "textarea"),
                    ]}
                  />
                )}
              </>
            )}
          />
        ) : (
          <Overview base={staff} />
        )}
      </div>
    </WorkFrame>
  );
}
