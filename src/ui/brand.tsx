"use client";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Feedback, Status, useAccount } from "./base";
import { formText, mutation, transfer } from "./http";
import type { PageData, SignedUpload } from "./http";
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
import { FanStaff } from "./fan/staff";
import type { Row } from "./workspace";

const input = (name: string, label: string) => field(name, label, "text", true);
const tabs = [
  ["overview", "Dashboard"],
  ["challenges", "Challenges"],
  ["photos", "Photos"],
  ["redeem", "Redeem"],
  ["reports", "Reports"],
  ["assets", "Assets"],
  ["settings", "Settings"],
];
const challengeFields = [
  input("title", "Title"),
  input("slug", "Public code"),
  field("description", "Description", "textarea", true),
  field("instructions", "Instructions", "textarea"),
  field("startsAt", "Starts (browser time)", "datetime-local", true),
  field("endsAt", "Ends (browser time)", "datetime-local", true),
  field("maxWinners", "Maximum winners", "number"),
  field("maxAttemptsPerUser", "Attempts per participant", "number"),
  field("maxRewardsPerUser", "Rewards per participant", "number"),
  field("requiresAgeConfirmation", "Age confirmation", "checkbox"),
];
const states = ["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "ENDED", "ARCHIVED"];
const panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="panel stack">
    <h2>{title}</h2>
    {children}
  </section>
);
const Panel = panel;
function Profile({ id, manage }: { id: string; manage: boolean }) {
  const base = `/brands/${id}`;
  const details = useWork<Row>(base);
  return (
    <div className="stack">
      <Feedback error={details.error} />
      {details.data && (
        <Panel title="Brand profile">
          <Display row={details.data} keys={["name", "slug", "description", "websiteUrl", "status"]} />
          {manage && (
            <ActionForm
              path={base}
              method="PATCH"
              title="Save profile"
              fields={[
                field("name", "Name"),
                field("description", "Description", "textarea"),
                field("websiteUrl", "Website (HTTPS)"),
                field("logoAssetId", "Logo asset ID"),
              ]}
            />
          )}
        </Panel>
      )}
      {manage && (
        <>
          <Panel title="Invite a member">
            <ActionForm
              path={`${base}/invitations`}
              title="Create invitation"
              fields={[
                field("email", "Email", "email", true),
                select("brandRole", "Role", ["OWNER", "MANAGER", "STAFF"]),
              ]}
              output={(row) => <InviteLink row={row} brand />}
            />
          </Panel>
          <Panel title="Brand team">
            <DataList
              path={`${base}/members`}
              render={(row) => (
                <>
                  <Display row={row} keys={["displayName", "role", "status", "userId"]} />
                  <ActionForm
                    path={`${base}/members/${scalar(row.memberId ?? row.id)}`}
                    method="DELETE"
                    title="Remove member"
                    confirmText="Remove this member’s access?"
                  />
                </>
              )}
            />
          </Panel>
        </>
      )}
    </div>
  );
}
function Assets({ id, manage }: { id: string; manage: boolean }) {
  const { call } = useSession();
  const cache = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const path = `/brands/${id}/assets`;
  return (
    <div className="stack">
      {manage && (
        <Panel title="Upload an asset">
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              const file = data.get("file");
              if (!(file instanceof File) || !file.size) return;
              setBusy(true);
              setError(null);
              setNotice("");
              void call<{ assetId: string; upload: SignedUpload }>(
                path,
                mutation("POST", {
                  kind: data.get("kind"),
                  label: formText(data, "label").trim() || undefined,
                  contentType: file.type,
                  sizeBytes: file.size,
                }),
              )
                .then(async (result) => {
                  await transfer(result.upload, file);
                  await call(`${path}/${result.assetId}/complete`, mutation("POST"));
                  await cache.invalidateQueries({ queryKey: ["work"] });
                  setNotice("Asset verified.");
                  form.reset();
                })
                .catch(setError)
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            <label className="field">
              Type
              <select name="kind">
                <option>LOGO</option>
                <option>PRODUCT_REFERENCE</option>
                <option>BOOTH_REFERENCE</option>
                <option>CHALLENGE_REFERENCE</option>
              </select>
            </label>
            <label className="field">
              Label
              <input name="label" />
            </label>
            <label className="field">
              Photo
              <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
            </label>
            <button className="button" disabled={busy}>
              {busy ? "Checking…" : "Upload asset"}
            </button>
            <Feedback error={error}>{notice}</Feedback>
          </form>
        </Panel>
      )}
      <DataList
        path={path}
        render={(row) => (
          <>
            <Display row={row} keys={["label", "kind", "status", "assetId", "id"]} />
            {manage && (
              <ActionForm
                path={`${path}/${scalar(row.assetId ?? row.id)}`}
                method="DELETE"
                title="Delete asset"
                confirmText="Delete this asset?"
              />
            )}
          </>
        )}
      />
    </div>
  );
}
function DailyChart({ days }: { days: Row[] }) {
  const max = Math.max(1, ...days.map((row) => Number(row.submissions)));
  return (
    <div className="brand-chart" role="group" aria-label="Photos per day">
      {days.map((row) => {
        const count = Number(row.submissions);
        return (
          <div key={scalar(row.day)}>
            <strong>{count}</strong>
            <span
              style={{
                height: `${(count / max) * 175}px`,
                background: count === max ? "var(--pink)" : "var(--ink)",
              }}
            />
            <small>{scalar(row.day).slice(5)}</small>
          </div>
        );
      })}
    </div>
  );
}
function ChallengeEdit({ id, manage }: { id: string; manage: boolean }) {
  const base = `/challenges/${id}`;
  const item = useWork<Row>(base);
  const [window, setWindow] = useState({ from: "", to: "" });
  const daily = useWork<{ days: Row[] }>(
    `${base}/stats/daily?from=${window.from}&to=${window.to}`,
    Boolean(window.from && window.to && window.from <= window.to),
  );
  const version = item.data?.currentVersion as Row | undefined;
  return (
    <div className="stack">
      <Feedback error={item.error}>{item.isPending ? "Loading challenge…" : null}</Feedback>
      {item.data && (
        <>
          <Panel title={scalar(item.data.title)}>
            <Display
              row={item.data}
              keys={[
                "status",
                "description",
                "instructions",
                "startsAt",
                "endsAt",
                "maxWinners",
                "gpsPolicy",
              ]}
            />
            {item.data.reward ? (
              <Display
                row={item.data.reward as Row}
                keys={["title", "totalQuantity", "allocated", "redeemed", "remaining", "redemptionLocation"]}
              />
            ) : null}
            {version && <Display row={version} keys={["version", "schemaVersion", "locked"]} />}
          </Panel>
          {manage && (
            <div className="split">
              <Panel title="Edit details">
                <ActionForm
                  path={base}
                  method="PATCH"
                  title="Save details"
                  fields={challengeFields.map((item) => ({ ...item, required: false }))}
                />
              </Panel>
              <Panel title="Publishing and rules">
                <ActionForm
                  path={`${base}/status`}
                  title="Change status"
                  fields={[select("status", "Status", states)]}
                />
                <ActionForm
                  path={`${base}/rules`}
                  method="PUT"
                  title="Save rules"
                  fields={[
                    {
                      ...field("rules", "Validation rules", "rules", true),
                      initial: version ? JSON.stringify(version.rules, null, 2) : "",
                    },
                  ]}
                />
              </Panel>
              <Panel title="Reward">
                <ActionForm
                  path={`${base}/reward`}
                  method="PUT"
                  title="Save reward"
                  fields={[
                    input("title", "Title"),
                    field("description", "Description", "textarea"),
                    field("terms", "Terms", "textarea"),
                    field("totalQuantity", "Total stock", "number", true),
                    field("redemptionLocation", "Redemption location"),
                    field("redemptionExpiresAt", "Expires", "datetime-local"),
                    field("allocationTtlHours", "Valid for (hours)", "number"),
                    field("returnExpiredToStock", "Return to stock after expiration", "checkbox"),
                  ]}
                />
              </Panel>
              <Panel title="Allocations">
                <DataList
                  path={`${base}/allocations`}
                  render={(row) => (
                    <Display row={row} keys={["status", "allocatedAt", "expiresAt", "redeemedAt"]} />
                  )}
                />
              </Panel>
            </div>
          )}
          <Panel title="Daily statistics">
            <div className="actions">
              <label className="field">
                From
                <input
                  type="date"
                  value={window.from}
                  onChange={(event) => {
                    setWindow({ ...window, from: event.target.value });
                  }}
                />
              </label>
              <label className="field">
                To
                <input
                  type="date"
                  value={window.to}
                  onChange={(event) => {
                    setWindow({ ...window, to: event.target.value });
                  }}
                />
              </label>
            </div>
            <Feedback error={daily.error} />
            {daily.data?.days.length ? <DailyChart days={daily.data.days} /> : null}
            {daily.data?.days.map((day, index) => (
              <Display key={scalar(day.day) || index} row={day} keys={Object.keys(day)} />
            ))}
          </Panel>
        </>
      )}
    </div>
  );
}
function Challenges({ id, challenge, manage }: { id: string; challenge?: string; manage: boolean }) {
  const path = `/brands/${id}/challenges`;
  const [template, setTemplate] = useState<Row | null>(null);

  return challenge ? (
    <ChallengeEdit id={challenge} manage={manage} />
  ) : (
    <div className="stack">
      {manage && (
        <Panel title="New challenge">
          <p>Participants must be inside the festival zone. Add at least one required visual rule.</p>
          <TemplatePicker onSelect={setTemplate} selected={scalar(template?.id)} />
          <ActionForm
            key={scalar(template?.id)}
            path={path}
            title="Create draft"
            fields={[
              input("festivalId", "Festival ID"),
              ...challengeFields,

              {
                ...field("rules", "Validation rules", "rules", true),
                initial: template
                  ? JSON.stringify(template.rules ?? template.defaultRules ?? [], null, 2)
                  : "",
              },
            ]}
            fixed={template?.id ? { templateId: template.id } : undefined}
          />
        </Panel>
      )}
      <DataList
        path={path}
        render={(row) => (
          <>
            <h2>{scalar(row.title)}</h2>
            <Status value={scalar(row.status)} />
            <Link
              className="button outline small"
              href={`/brand/${id}/challenges/${scalar(row.id ?? row.challengeId)}`}
            >
              Open →
            </Link>
          </>
        )}
      />
    </div>
  );
}
const templateArt: Record<string, string> = {
  product_photo: "2846",
  visit_brand_booth: "2856",
  selfie_with_logo: "2863",
  group_stage_photo: "2870",
};
function TemplatePicker({ onSelect, selected }: { onSelect: (row: Row | null) => void; selected: string }) {
  const templates = useWork<PageData<Row>>("/challenge-templates");
  return (
    <>
      <Feedback error={templates.error}>{templates.isPending ? "Loading templates…" : null}</Feedback>
      <div className="template-list" role="group" aria-label="Choose a template">
        {templates.data?.items.map((row) => {
          const id = scalar(row.id);
          const art = Object.hasOwn(templateArt, id) ? templateArt[id] : undefined;
          return (
            <button
              type="button"
              key={id}
              onClick={() => {
                onSelect(row);
              }}
              aria-pressed={selected === id}
            >
              {art && (
                <span>
                  <img src={`/ui/console/template${art}.webp`} alt="" />
                  <img src={`/ui/console/template${art}-edgecut.svg`} alt="" />
                </span>
              )}
              <strong>{scalar(row.displayName)}</strong>
              <small>{scalar(row.description)}</small>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            onSelect(null);
          }}
          aria-pressed={!selected}
        >
          <span aria-hidden="true">+</span>
          <strong>Blank challenge</strong>
          <small>Start from zero</small>
        </button>
      </div>
    </>
  );
}
function Reports({ id }: { id: string }) {
  const path = `/brands/${id}/exports`;
  const [selected, setSelected] = useState("");
  const detail = useWork<Row>(`${path}/${selected}`, Boolean(selected), (row) =>
    row?.status === "QUEUED" || row?.status === "PROCESSING" || row?.status === "PENDING" ? 2000 : false,
  );
  return (
    <div className="stack">
      <Panel title="Export data">
        <ActionForm
          path={path}
          title="Request export"
          fields={[
            select("kind", "Format", ["REPORT_CSV", "PHOTO_ZIP"]),
            input("festivalId", "Festival ID"),
            field("challengeId", "Challenge ID (optional)"),
          ]}
        />
      </Panel>
      <DataList
        path={path}
        render={(row) => (
          <>
            <Display row={row} keys={["kind", "status", "createdAt", "expiresAt"]} />
            <button
              className="button outline small"
              onClick={() => {
                setSelected(scalar(row.exportId ?? row.id));
              }}
            >
              View export
            </button>
          </>
        )}
      />
      {selected && (
        <Panel title="Export status">
          <Feedback error={detail.error} />
          {detail.data && <Display row={detail.data} keys={["kind", "status", "expiresAt"]} />}
          <button className="button outline" onClick={() => void detail.refetch()}>
            Refresh status
          </button>
          {typeof detail.data?.downloadUrl === "string" && (
            <a className="button" href={scalar(detail.data.downloadUrl)} referrerPolicy="no-referrer">
              Download export
            </a>
          )}
        </Panel>
      )}
    </div>
  );
}
function Photos({ id }: { id: string }) {
  const [challenge, setChallenge] = useState("");
  const list = useWork<PageData<Row>>(`/brands/${id}/challenges`);
  return (
    <div className="stack">
      <Feedback error={list.error} />
      <label className="field">
        Challenge
        <select
          value={challenge}
          onChange={(event) => {
            setChallenge(event.target.value);
          }}
        >
          <option value="">Select a challenge</option>
          {list.data?.items.map((row) => (
            <option key={scalar(row.id ?? row.challengeId)} value={scalar(row.id ?? row.challengeId)}>
              {scalar(row.title)}
            </option>
          ))}
        </select>
      </label>
      {challenge && (
        <DataList
          key={challenge}
          path={`/challenges/${challenge}/sponsor-photos`}
          layout="gallery"
          paginated
          render={(row) => (
            <>
              {scalar(row.thumbnailUrl ?? row.previewUrl) && (
                <img
                  className="media"
                  src={scalar(row.thumbnailUrl ?? row.previewUrl)}
                  alt="Photo shared with this brand"
                  referrerPolicy="no-referrer"
                />
              )}
              <Display row={row} keys={["createdAt", "submittedAt"]} />
            </>
          )}
        />
      )}
    </div>
  );
}
const summaryMetrics = [
  ["challenges", "Challenges"],
  ["submissions", "Submissions"],

  ["rewardsAllocated", "Allocated rewards"],
  ["rewardsRedeemed", "Claimed rewards"],
] as const;

function Analytics({ id }: { id: string }) {
  const { data, error, isPending } = useWork<{
    totals: Record<(typeof summaryMetrics)[number][0], number>;
    challenges: Row[];
  }>(`/brands/${id}/analytics`);
  return (
    <>
      <Feedback error={error}>{isPending ? "Loading statistics…" : null}</Feedback>
      {data && (
        <div className="stack">
          <div className="metric-grid">
            {summaryMetrics.map(([key, label]) => (
              <article key={key} className="metric">
                <p className="eyebrow">{label}</p>
                <span className="show-number">{data.totals[key]}</span>
              </article>
            ))}
          </div>
          <h2>My challenges</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Challenge",
                    "Status",
                    "Participants",
                    "Photos",
                    "Approved",
                    "Approval rate",
                    "Sponsor photos",
                  ].map((key) => (
                    <th key={key}>{key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.challenges.map((row) => (
                  <tr key={scalar(row.challengeId)}>
                    <td>
                      <Link href={`/brand/${id}/challenges/${scalar(row.challengeId)}`}>
                        {scalar(row.title)}
                      </Link>
                    </td>
                    <td>
                      <Status value={scalar(row.status)} />
                    </td>
                    {["participants", "submissions", "approved", "approvalRate", "sponsorPhotos"].map(
                      (key) => (
                        <td key={key}>
                          {key === "approvalRate" && typeof row[key] === "number"
                            ? new Intl.NumberFormat("en", {
                                style: "percent",
                                maximumFractionDigits: 1,
                              }).format(row[key])
                            : scalar(row[key]) || "—"}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.challenges.length && <Feedback>No challenges yet.</Feedback>}
          </div>
        </div>
      )}
    </>
  );
}
function BrandArea({ id, tab, challenge }: { id: string; tab: string; challenge?: string }) {
  const account = useAccount();
  const brand = useWork<{ festivals: { festivalId: string }[] }>(`/brands/${id}`);
  const role = account.data?.brandRoles.find((row) => row.brandId === id)?.role;
  const manage = role === "OWNER" || role === "MANAGER";
  const organizer =
    !role &&
    Boolean(
      account.data?.isPlatformAdmin ||
      account.data?.festivalRoles.some(
        (row) =>
          row.role === "ORGANIZER" &&
          brand.data?.festivals.some((festival) => festival.festivalId === row.festivalId),
      ),
    );
  if (account.isPending || brand.isPending) return <Feedback>Checking access…</Feedback>;
  if (brand.error || account.error) return <Feedback error={brand.error ?? account.error} />;
  if (tab === "settings") return <Profile id={id} manage={manage || organizer} />;
  if (tab === "challenges") return <Challenges id={id} challenge={challenge} manage={manage} />;
  if (tab === "photos" || tab === "reports") {
    if (!manage) return <Feedback>Brand manager access required.</Feedback>;
    return tab === "photos" ? <Photos id={id} /> : <Reports id={id} />;
  }
  if (tab === "assets") return <Assets id={id} manage={manage} />;
  return <Analytics id={id} />;
}
export function BrandScreen({ sections }: { sections: string[] }) {
  const [id, tab = "overview", challenge] = sections;
  if (!id)
    return (
      <WorkFrame title="Brands">
        <DataList
          path="/brands/me"
          render={(row) => (
            <>
              <h2>{scalar(row.name ?? row.brandName)}</h2>
              <Display row={row} keys={["myRole", "status"]} />
              <Link className="button" href={`/brand/${scalar(row.brandId ?? row.id)}`}>
                Open brand →
              </Link>
            </>
          )}
        />
      </WorkFrame>
    );
  if (tab === "redeem") return <FanStaff brandId={id} />;
  const links = tabs.map(([key, label]) => ({
    label: label ?? key ?? "Workspace",
    href: `/brand/${id}/${key}`,
  }));
  return (
    <WorkFrame
      title={tabs.find(([key]) => key === tab)?.[1] ?? "Brand"}
      parent={{ label: "Brands", href: "/brand" }}
      links={links}
      current={`/brand/${id}/${tab}`}
    >
      <BrandArea id={id} tab={tab} challenge={challenge} />
    </WorkFrame>
  );
}
