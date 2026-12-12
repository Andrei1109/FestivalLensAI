"use client";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Feedback, Status, useAccount } from "./base";
import { GeometryField } from "./geometry";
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
const nameFields = [input("name", "Name"), field("description", "Description", "textarea")];
const zones = ["FESTIVAL_BOUNDARY", "STAGE", "EXTERNAL"];
const lifecycle = ["DRAFT", "PUBLISHED", "ACTIVE", "ENDED", "ARCHIVED"];
const sections = [
  ["overview", "Overview"],
  ["settings", "Festival"],
  ["partners", "Brands"],
  ["program", "Artists"],
  ["photos", "Photos"],
  ["challenges", "Challenges"],
  ["later", "Coming later"],
];
const related: Record<string, string> = {
  activity: "overview",
  zones: "settings",
  team: "settings",
  gallery: "photos",
  moderation: "photos",
  submissions: "challenges",
};
function AddDialog({ title, children }: { title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="button add-trigger"
        onClick={() => {
          setOpen(true);
          ref.current?.showModal();
        }}
      >
        {title}
      </button>
      <dialog
        aria-label={title}
        ref={ref}
        onClose={() => {
          setOpen(false);
        }}
      >
        <div className="actions">
          <h2>{title}</h2>
          <button className="button outline small" onClick={() => ref.current?.close()}>
            Close
          </button>
        </div>
        {open && children}
      </dialog>
    </>
  );
}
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
        <Section title="Add a festival">
          <ActionForm
            path="/festivals"
            title="Create festival"
            fields={[
              ...nameFields,
              input("slug", "Public code"),
              input("timezone", "IANA time zone"),
              time("startsAt", "Starts (browser time)", true),
              time("endsAt", "Ends (browser time)", true),
              input("organizerUserId", "Organizer account ID"),
            ]}
          />
        </Section>
      )}
      {admin && account.data && !account.data.isPlatformAdmin && (
        <Feedback>Platform administrator access required.</Feedback>
      )}
      <DataList
        path="/festivals"
        filter={(row) => row.status !== "ARCHIVED"}
        render={(row) => (
          <>
            <h2>{scalar(row.name)}</h2>
            <Display row={row} keys={["status", "timezone", "startsAt", "endsAt"]} />
            <div className="actions">
              <Link className="button outline small" href={`/organizer/festivals/${scalar(row.id)}`}>
                Open workspace
              </Link>
              <Link href={`/f/${scalar(row.slug)}`}>Public page</Link>
            </div>
          </>
        )}
      />
    </div>
  );
}
function QR({ base, slug }: { base: string; slug: string }) {
  const image = useWork<Blob>(`${base}/qr?format=png`);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!image.data) return;
    const src = URL.createObjectURL(image.data);
    setUrl(src);
    return () => {
      URL.revokeObjectURL(src);
    };
  }, [image.data]);
  return (
    <section className="entrance">
      <div>
        <p className="eyebrow">Entrance QR</p>
        <h3>
          <Link href={`/f/${slug}`}>/f/{slug}</Link>
        </h3>
        <Feedback error={image.error} />
        {url && (
          <a href={url} download={`${slug}.png`}>
            Download QR
          </a>
        )}
      </div>
      {url && <img src={url} width="108" height="108" alt="Festival entrance QR code" />}
    </section>
  );
}
function localTime(value: unknown) {
  const date = new Date(scalar(value));
  return Number.isNaN(date.getTime())
    ? ""
    : new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function Setup({ base }: { base: string }) {
  const item = useWork<Row>(base);
  const stages = useWork<{ items: Row[] }>(`${base}/stages`);
  const zones = useWork<{ items: Row[] }>(`${base}/zones`);
  const boundary = zones.data?.items.find((row) => row.kind === "FESTIVAL_BOUNDARY");
  const info = item.data;
  return (
    <div className="stack">
      <Feedback error={item.error ?? stages.error ?? zones.error}>
        {item.isPending ? "Loading festival…" : null}
      </Feedback>
      {info && (
        <div className="split">
          <section className="stack setup">
            <ActionForm
              path={base}
              method="PATCH"
              title="Save festival"
              fields={[
                { ...field("name", "Festival name"), initial: scalar(info.name) },
                { ...time("startsAt", "Starts"), initial: localTime(info.startsAt) },
                { ...time("endsAt", "Ends"), initial: localTime(info.endsAt) },
              ]}
            />
            <p className="eyebrow">Stages</p>
            <div className="actions">
              {stages.data?.items.map((stage) => (
                <span className="status" key={scalar(stage.id)}>
                  {scalar(stage.name)}
                </span>
              ))}
              <Link className="button small outline" href={`/organizer${base}/program?tab=stages`}>
                + Add
              </Link>
            </div>
            <QR base={base} slug={scalar(info.slug)} />
            <details className="panel">
              <summary>Upload window and details</summary>
              <Display row={info} keys={["timezone", "uploadOpensAt", "uploadClosesAt", "description"]} />
              <ActionForm
                path={base}
                method="PATCH"
                title="Update details"
                fields={[
                  field("description", "Description", "textarea"),
                  field("timezone", "IANA time zone"),
                  time("uploadOpensAt", "Uploads open"),
                  time("uploadClosesAt", "Uploads close"),
                ]}
              />
            </details>
          </section>
          <div className="stack">
            <section className="panel quiet">
              <h2>Festival zone</h2>
              {boundary && (
                <GeometryField
                  name="preview"
                  preview
                  initial={JSON.stringify(boundary.geometry ?? {})}
                  required={false}
                />
              )}
              <Link className="button" href={`/organizer${base}/zones`}>
                {boundary ? "Edit zone" : "Draw zone"}
              </Link>
            </section>
            <Section title="Festival status">
              <Status value={scalar(info.status)} />
              <ActionForm
                path={`${base}/status`}
                title="Change status"
                fields={[select("status", "Status", lifecycle)]}
                confirmText="Change festival status?"
              />
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
function Zones({ base }: { base: string }) {
  const geometry = field("geometry", "GeoJSON geometry", "geometry", true);
  return (
    <div className="stack">
      <Section title="Add zone">
        <p>
          Set the festival boundary before publishing challenges. Include nearby areas where participation is
          allowed.
        </p>
        <ActionForm
          path={`${base}/zones`}
          title="Create zone"
          fields={[input("name", "Name"), select("kind", "Zone type", zones), geometry]}
        />
      </Section>
      <DataList
        path={`${base}/zones`}
        render={(row) => (
          <>
            <h2>{scalar(row.name)}</h2>
            <Display row={row} keys={["id", "kind", "status"]} />
            <details>
              <summary>Edit zone</summary>
              <ActionForm
                path={`${base}/zones/${scalar(row.id)}`}
                method="PATCH"
                title="Save zone"
                fields={[
                  field("name", "Name"),
                  { ...geometry, initial: JSON.stringify(row.geometry ?? {}, null, 2) },
                ]}
              />
              <ActionForm
                path={`${base}/zones/${scalar(row.id)}`}
                method="DELETE"
                title="Archive zone"
                confirmText="Archive this zone?"
              />
            </details>
          </>
        )}
      />
    </div>
  );
}
function CreatePartner({ base, fields, brand = false }: { base: string; fields: Field[]; brand?: boolean }) {
  const [created, setCreated] = useState("");
  const kind = brand ? "brand" : "artist";
  if (created)
    return (
      <div className="stack">
        <Feedback>Operation complete.</Feedback>
        <ActionForm
          path={brand ? `/brands/${created}/invitations` : `${base}/invitations`}
          title="Create invitation"
          fixed={brand ? { brandRole: "OWNER" } : { role: "ARTIST", artistId: created }}
          fields={[field("email", brand ? "Work email" : "Manager email", "email", true)]}
          output={(row) => <InviteLink row={row} brand={brand} />}
        />
      </div>
    );
  return (
    <ActionForm
      path={`${base}/${kind}s`}
      title={`Add ${kind}`}
      fields={fields}
      afterSave={(row) => {
        setCreated(scalar(row.artistId ?? row.id));
      }}
    />
  );
}
function Program({ base }: { base: string }) {
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") === "stages" ? "stages" : "artists");
  const stage = [...nameFields, field("zoneId", "Zone ID")];
  const artist = [input("name", "Artist name"), field("bio", "Biography", "textarea")];
  const performance = [
    input("stageId", "Stage ID"),
    input("artistId", "Artist ID"),
    time("startsAt", "Starts", true),
    time("endsAt", "Ends", true),
    field("allowOutsideFestivalWindow", "Allow performances outside festival hours", "checkbox"),
  ];
  const config: Record<string, { title: string; fields: Field[]; update: Field[] }> = {
    stages: {
      title: "Stages",
      fields: stage,
      update: [
        field("name", "Name"),
        field("description", "Description", "textarea"),
        field("zoneId", "Zone ID"),
      ],
    },
    artists: {
      title: "Artists",
      fields: artist,
      update: [field("name", "Name"), field("bio", "Biography", "textarea")],
    },
    performances: {
      title: "Shows",
      fields: performance,
      update: [field("stageId", "Stage ID"), time("startsAt", "Starts"), time("endsAt", "Ends")],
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
      <AddDialog
        key={tab}
        title={tab === "artists" ? "Add artist" : tab === "stages" ? "Add stage" : "Add performance"}
      >
        {tab === "artists" ? (
          <CreatePartner base={base} fields={artist} />
        ) : (
          <ActionForm key={tab} path={path} title="Add" fields={active.fields} />
        )}
      </AddDialog>
      <DataList
        layout="directory"
        key={tab}
        path={path}
        render={(row) => {
          const id = scalar(row.performanceId ?? row.id ?? row.artistId);
          return (
            <>
              <Display
                row={row}
                keys={["name", "artistName", "startsAt", "endsAt", "status", "archivedAt"]}
              />
              <details>
                <summary>Edit</summary>
                <Display row={row} keys={["id", "artistId", "stageId"]} />
                <ActionForm path={`${path}/${id}`} method="PATCH" title="Save" fields={active.update} />
                <ActionForm
                  path={`${path}/${id}`}
                  method="PATCH"
                  title={tab === "stages" ? "Archive" : tab === "artists" ? "Revoke" : "Cancel show"}
                  fixed={
                    tab === "stages"
                      ? { archived: true }
                      : { status: tab === "artists" ? "REVOKED" : "CANCELLED" }
                  }
                  confirmText="Confirm this status change?"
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
      <Section title="Invite an organizer or artist">
        <ActionForm
          path={`${base}/invitations`}
          title="Create invitation"
          fields={[
            field("email", "Email", "email", true),
            select("role", "Role", ["ORGANIZER", "ARTIST"]),
            field("artistId", "Artist ID, if applicable"),
          ]}
          output={(row) => <InviteLink row={row} />}
        />
      </Section>
      <Section title="Invitations">
        <DataList
          path={`${base}/invitations`}
          render={(row) => (
            <>
              <Display row={row} keys={["email", "role", "status", "expiresAt"]} />
              <ActionForm
                path={`${base}/invitations/${scalar(row.invitationId ?? row.id)}`}
                method="DELETE"
                title="Revoke invitation"
                confirmText="Revoke this invitation?"
              />
            </>
          )}
        />
      </Section>
      <Section title="Members">
        <DataList
          path={`${base}/members`}
          render={(row) => (
            <>
              <Display row={row} keys={["displayName", "email", "role", "status", "userId"]} />
              <ActionForm
                path={`${base}/members/${scalar(row.memberId ?? row.membershipId ?? row.id)}`}
                method="DELETE"
                title="Remove member"
                confirmText="Remove this member from the festival?"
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
      <AddDialog title="Add brand">
        <CreatePartner
          brand
          base={base}
          fields={[...nameFields, input("slug", "Brand code"), field("websiteUrl", "Website (HTTPS)")]}
        />
      </AddDialog>
      <DataList
        layout="directory"
        path={`${base}/brands`}
        render={(row) => {
          const id = scalar(row.brandId ?? row.id);
          const path = `${base}/brands/${id}`;
          return (
            <>
              <Display row={row} keys={["name", "slug", "festivalStatus"]} />
              <div className="actions">
                <Link href={`/brand/${id}`}>Brand workspace →</Link>
              </div>
              <details>
                <summary>Access and zones</summary>
                <ActionForm
                  path={`${path}/status`}
                  method="PUT"
                  title="Save status"
                  fields={[select("status", "Status", ["ACTIVE", "INACTIVE", "REVOKED"])]}
                />
                <DataList
                  path={`${path}/zones`}
                  render={(zone) => <Display row={zone} keys={["id", "zoneId", "name", "kind"]} />}
                />
                <ActionForm
                  path={`${path}/zones`}
                  method="PUT"
                  title="Replace zones"
                  fields={[field("zoneIds", "Zone IDs separated by spaces", "list")]}
                  fixed={{ zoneIds: [] }}
                  confirmText="Replace the entire zone list?"
                />
              </details>
            </>
          );
        }}
      />
    </div>
  );
}
function ReviewActions({ base, photo }: { base: string; photo: Photo }) {
  const { call } = useSession();
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function decide(action: "approve" | "reject") {
    if (
      busy ||
      !confirm(action === "approve" ? "Approve this photo for the festival?" : "Reject this photo?")
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await call(`${base}/photos/${photo.photoId}/${action}`, mutation("POST", {}));
      await cache.invalidateQueries({ queryKey: ["work"] });
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="review-actions">
        <button className="button small" disabled={busy} onClick={() => void decide("reject")}>
          Reject
        </button>
        <button
          className="button small outline"
          disabled={busy || !photo.thumbnailUrl}
          onClick={() => void decide("approve")}
        >
          Keep
        </button>
      </div>
      <Feedback error={error} />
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
        <Link className="button add-trigger" href={`/f/${festival.data.slug}/upload`}>
          Upload photos
        </Link>
      )}
      <Feedback error={data.error ?? festival.error}>{data.isPending ? "Loading photos…" : null}</Feedback>
      {data.data?.items.length === 0 && <Feedback>No photos here yet.</Feedback>}
      <PhotoGrid
        items={
          section === "gallery"
            ? (data.data?.items ?? []).map((row) => ({
                ...row,
                processingStatus: "COMPLETED",
                moderationStatus: "APPROVED",
                reasonCodes: [],
              }))
            : (data.data?.items ?? [])
        }
        download={async (photoId) => {
          const result = await call<{ url: string }>(
            `/festivals/${id}/photos/${photoId}/download`,
            mutation("POST"),
          );
          location.assign(result.url);
        }}
        action={(item) =>
          item.moderationStatus === "PENDING_REVIEW" ? (
            <ReviewActions base={base} photo={item} />
          ) : item.moderationStatus === "APPROVED" || item.moderationStatus === "PENDING" ? (
            <details>
              <summary>Moderation actions</summary>
              {item.moderationStatus === "PENDING" &&
                (["approve", "reject"] as const).map((action) => (
                  <ActionForm
                    key={action}
                    path={`${base}/photos/${item.photoId}/${action}`}
                    title={action === "approve" ? "Approve" : "Reject"}
                    fields={[field("reason", "Reason", "textarea")]}
                    confirmText="Confirm this moderation decision?"
                  />
                ))}
              {item.moderationStatus === "APPROVED" && (
                <>
                  <ActionForm
                    path={`${base}/photos/${item.photoId}/hide`}
                    title="Hide"
                    fields={[field("reason", "Reason", "textarea")]}
                    confirmText="Hide this photo?"
                  />
                  <ActionForm
                    path={`${base}/photos/${item.photoId}/discovery`}
                    method="PUT"
                    title="Update visibility"
                    fields={[
                      field("eligible", "Eligible for search", "checkbox"),
                      field("publicMatching", "Allow guests to find matches at this festival", "checkbox"),
                      field("allowDownload", "Allow listed participants to download matches", "checkbox"),
                      field("rightsConfirmed", "I have the rights to this photo", "checkbox"),
                      field("audience", "User or guest identifiers (user:… or guest:…)", "list"),
                    ]}
                    fixed={{ audience: [] }}
                    confirmText="Replace access permissions for this photo?"
                  />
                </>
              )}
            </details>
          ) : null
        }
      />
      {data.data?.nextCursor && (
        <button
          className="button outline"
          onClick={() => {
            setPage(data.data.nextCursor ?? null);
          }}
        >
          Next page
        </button>
      )}
    </>
  );
}
function Tabs({ root, selected, tabs }: { root: string; selected: string; tabs: Record<string, string> }) {
  return (
    <div className="actions">
      {Object.entries(tabs).map(([id, label]) => (
        <Link
          className={`button small ${id === selected ? "" : "outline"}`}
          aria-current={id === selected ? "page" : undefined}
          key={id}
          href={`${root}/${id}`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
function Stream({ base }: { base: string }) {
  const recent = useWork<{ items: Photo[] }>(
    `${base}/photos?moderationStatus=APPROVED&limit=8`,
    true,
    () => 30000,
  );
  const queue = useWork<{ items: Photo[] }>(`${base}/moderation?limit=1`, true, () => 30000);
  const photo = queue.data?.items[0];
  return (
    <div className="overview-grid">
      <div className="panel">
        <div className="actions">
          <h3>Live photo stream</h3>
          <Link className="status status-positive" href={`${base}/photos`}>
            View all
          </Link>
        </div>
        <Feedback error={recent.error}>
          {recent.isPending
            ? "Loading photos…"
            : recent.data?.items.length === 0
              ? "No approved photos yet."
              : null}
        </Feedback>
        <div className="stream-grid">
          {recent.data?.items.map((p) =>
            p.thumbnailUrl ? (
              <img
                key={p.photoId}
                src={p.thumbnailUrl}
                alt="Approved festival photo"
                referrerPolicy="no-referrer"
              />
            ) : null,
          )}
        </div>
      </div>
      <aside className="review-card">
        <p className="eyebrow">Needs review</p>
        <Feedback error={queue.error} />
        {photo?.thumbnailUrl && (
          <img src={photo.thumbnailUrl} alt="Photo awaiting review" referrerPolicy="no-referrer" />
        )}
        <h3>
          {photo
            ? photo.reasonCodes.join(" · ").replaceAll("_", " ").toLowerCase() || "Manual review"
            : queue.isPending
              ? "Loading…"
              : queue.error
                ? "Queue unavailable"
                : "All caught up"}
        </h3>
        {photo ? (
          <ReviewActions key={photo.photoId} photo={photo} base={base} />
        ) : (
          <Link className="button" href={`${base}/moderation`}>
            Review photos
          </Link>
        )}
      </aside>
    </div>
  );
}
function Overview({ base }: { base: string }) {
  const item = useWork<Row & { photos: Record<string, number>; uploaders: Row; members: Row }>(
    `${base}/stats/overview`,
    true,
    () => 30000,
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
        <>
          <div className="metric-grid">
            {(
              [
                ["total", "Photos"],
                ["approved", "Approved"],
                ["rejected", "Rejected"],
                ["pendingReview", "Needs review"],
              ] as const
            ).map(([key, label]) => (
              <article className="metric" key={key}>
                <p className="eyebrow">{label}</p>
                <p className="show-number">{item.data.photos[key] ?? 0}</p>
              </article>
            ))}
          </div>
          <Stream base={base} />
          <Section title="Festival activity">
            <Display
              row={item.data}
              keys={["stages", "artists", "performances", "artistMatchedPhotos", "generatedAt"]}
            />
            <Display row={item.data.uploaders} keys={["accounts", "guests"]} />
          </Section>
        </>
      )}
      <Section title="Daily uploads">
        <div className="actions">
          <label className="field">
            From
            <input
              type="date"
              value={range.from}
              onChange={(event) => {
                setRange({ ...range, from: event.target.value });
              }}
            />
          </label>
          <label className="field">
            To
            <input
              type="date"
              value={range.to}
              onChange={(event) => {
                setRange({ ...range, to: event.target.value });
              }}
            />
          </label>
        </div>
        <Feedback error={series.error}>{hasRange && series.isPending ? "Loading data…" : null}</Feedback>
        {!hasRange && <p className="muted">Choose dates to see daily uploads.</p>}
        {series.data && (
          <>
            {series.data.uploads.length ? (
              <div className="daily-chart" role="group" aria-label="Uploads by day">
                {series.data.uploads.map((point) => (
                  <div className="daily-chart-row" key={point.t}>
                    <time dateTime={point.t}>
                      {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(
                        new Date(point.t),
                      )}
                    </time>
                    <meter min={0} max={maxUploads} value={point.count} aria-label="Photo count" />
                    <strong>{point.count}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <Feedback>No uploads during this period.</Feedback>
            )}
            <Display row={series.data.reasonCodes} keys={Object.keys(series.data.reasonCodes)} />
          </>
        )}
      </Section>
      <Link className="button outline work-action" href={`${base}/activity`}>
        Activity →
      </Link>
    </div>
  );
}
export function OrganizerScreen({ sections: current, admin }: { sections: string[]; admin: boolean }) {
  const id = current[0] === "festivals" ? current[1] : undefined;
  const key = current[2] ?? "overview";
  const active = Object.hasOwn(related, key) ? (related[key] ?? key) : key;
  if (current.length > 3 || (id && !sections.some(([slug]) => slug === active)))
    return <Feedback>Page not found.</Feedback>;
  if (!id || admin)
    return (
      <WorkFrame title={admin ? "Administration" : "Festivals"}>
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
      title={
        key === "activity"
          ? "Activity"
          : key === "overview"
            ? "Live overview"
            : key === "settings"
              ? "Festival setup"
              : (sections.find(([slug]) => slug === active)?.[1] ?? "Festival")
      }
      parent={{ label: "Festivals", href: "/organizer" }}
      links={links}
      current={`${staff}/${active}`}
    >
      <div className="stack">
        {active === "settings" && (
          <Tabs
            root={staff}
            selected={key}
            tabs={{ settings: "Festival setup", zones: "Zones", team: "Team" }}
          />
        )}
        {active === "photos" && (
          <Tabs
            root={staff}
            selected={key}
            tabs={{ moderation: "Flagged", gallery: "Approved", photos: "All" }}
          />
        )}
        {active === "challenges" && (
          <Tabs root={staff} selected={key} tabs={{ challenges: "Challenges", submissions: "Submissions" }} />
        )}
        {key === "later" ? (
          <div className="roadmap">
            {[
              ["Notifications", "Push alerts to fans"],
              ["Official photos", "Pro photo uploads"],
              ["Artist schedule", "Sync the line-up"],
              ["Auto approvals", "Rules for review"],
              ["Exports", "Organizer PDF and CSV"],
            ].map(([title, note]) => (
              <article key={title}>
                <span className="status status-positive">Soon</span>
                <h3>{title}</h3>
                <p>{note}</p>
              </article>
            ))}
          </div>
        ) : key === "settings" ? (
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
                  Open challenge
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
                    title="Submit decision"
                    fields={[
                      select("decision", "Decision", ["APPROVED", "REJECTED"]),
                      field("reason", "Reason", "textarea"),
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
