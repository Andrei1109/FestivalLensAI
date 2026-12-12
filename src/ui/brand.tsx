"use client";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Feedback, Status, useAccount } from "./base";
import { formText, mutation, request, transfer } from "./http";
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
import type { Row } from "./workspace";

const input = (name: string, label: string) => field(name, label, "text", true);
const tabs = [
  ["overview", "Privire de ansamblu"],
  ["challenges", "Provocări"],
  ["photos", "Fotografii"],
  ["redeem", "Revendi­care"],
  ["reports", "Rapoarte"],
  ["assets", "Materiale"],
  ["settings", "Setări"],
];
const challengeFields = [
  input("title", "Titlu"),
  input("slug", "Cod public"),
  field("description", "Descriere", "textarea", true),
  field("instructions", "Instrucțiuni", "textarea"),
  field("startsAt", "Început (ora browserului)", "datetime-local", true),
  field("endsAt", "Final (ora browserului)", "datetime-local", true),
  field("maxWinners", "Număr maxim de câștigători", "number"),
  field("maxAttemptsPerUser", "Încercări per participant", "number"),
  field("maxRewardsPerUser", "Recompense per participant", "number"),
  field("requiresAgeConfirmation", "Confirmarea vârstei", "checkbox"),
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
        <Panel title="Profil brand">
          <Display row={details.data} keys={["name", "slug", "description", "websiteUrl", "status"]} />
          {manage && (
            <ActionForm
              path={base}
              method="PATCH"
              title="Salvează profilul"
              fields={[
                field("name", "Denumire"),
                field("description", "Descriere", "textarea"),
                field("websiteUrl", "Site HTTPS"),
                field("logoAssetId", "ID asset logo"),
              ]}
            />
          )}
        </Panel>
      )}
      {manage && (
        <>
          <Panel title="Invită un membru">
            <ActionForm
              path={`${base}/invitations`}
              title="Creează invitația"
              fields={[
                field("email", "E-mail", "email", true),
                select("brandRole", "Rol", ["OWNER", "MANAGER", "STAFF"]),
              ]}
              output={(row) => <InviteLink row={row} />}
            />
          </Panel>
          <Panel title="Echipa brandului">
            <DataList
              path={`${base}/members`}
              render={(row) => (
                <>
                  <Display row={row} keys={["displayName", "role", "status", "userId"]} />
                  <ActionForm
                    path={`${base}/members/${scalar(row.memberId ?? row.id)}`}
                    method="DELETE"
                    title="Elimină membrul"
                    confirmText="Retragi accesul acestui membru?"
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
        <Panel title="Încarcă un material">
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
                  setNotice("Material verificat.");
                  form.reset();
                })
                .catch(setError)
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            <label className="field">
              Tip
              <select name="kind">
                <option>LOGO</option>
                <option>PRODUCT_REFERENCE</option>
                <option>BOOTH_REFERENCE</option>
                <option>CHALLENGE_REFERENCE</option>
              </select>
            </label>
            <label className="field">
              Etichetă
              <input name="label" />
            </label>
            <label className="field">
              Fotografie
              <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
            </label>
            <button className="button" disabled={busy}>
              {busy ? "Se verifică…" : "Încarcă materialul"}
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
                title="Șterge materialul"
                confirmText="Ștergi materialul?"
              />
            )}
          </>
        )}
      />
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
      <Feedback error={item.error}>{item.isPending ? "Se încarcă provocarea…" : null}</Feedback>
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
              <Panel title="Editează detaliile">
                <ActionForm
                  path={base}
                  method="PATCH"
                  title="Salvează detaliile"
                  fields={challengeFields.map((item) => ({ ...item, required: false }))}
                />
              </Panel>
              <Panel title="Publicare și reguli">
                <ActionForm
                  path={`${base}/status`}
                  title="Schimbă starea"
                  fields={[select("status", "Stare", states)]}
                />
                <ActionForm
                  path={`${base}/rules`}
                  method="PUT"
                  title="Salvează regulile"
                  fields={[
                    {
                      ...field("rules", "Reguli de validare", "rules", true),
                      initial: version ? JSON.stringify(version.rules, null, 2) : "",
                    },
                  ]}
                />
              </Panel>
              <Panel title="Recompensă">
                <ActionForm
                  path={`${base}/reward`}
                  method="PUT"
                  title="Salvează recompensa"
                  fields={[
                    input("title", "Titlu"),
                    field("description", "Descriere", "textarea"),
                    field("terms", "Condiții", "textarea"),
                    field("totalQuantity", "Stoc total", "number", true),
                    field("redemptionLocation", "Loc de revendicare"),
                    field("redemptionExpiresAt", "Expirare", "datetime-local"),
                    field("allocationTtlHours", "Valabilitate în ore", "number"),
                    field("returnExpiredToStock", "Returnează în stoc după expirare", "checkbox"),
                  ]}
                />
              </Panel>
              <Panel title="Alocări">
                <DataList
                  path={`${base}/allocations`}
                  render={(row) => (
                    <Display row={row} keys={["status", "allocatedAt", "expiresAt", "redeemedAt"]} />
                  )}
                />
              </Panel>
            </div>
          )}
          <Panel title="Statistici zilnice">
            <div className="actions">
              <label className="field">
                De la
                <input
                  type="date"
                  value={window.from}
                  onChange={(event) => {
                    setWindow({ ...window, from: event.target.value });
                  }}
                />
              </label>
              <label className="field">
                Până la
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
        <Panel title="Provocare nouă">
          <p>
            Participanții trebuie să fie în perimetrul stabilit de organizator. Adaugă o regulă vizuală
            obligatorie.
          </p>
          <TemplatePicker onSelect={setTemplate} />
          <ActionForm
            key={scalar(template?.id)}
            path={path}
            title="Creează o ciornă"
            fields={[
              input("festivalId", "ID festival"),
              ...challengeFields,
              field("templateId", "Codul șablonului"),
              {
                ...field("rules", "Reguli de validare", "rules", true),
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
              Deschide →
            </Link>
          </>
        )}
      />
    </div>
  );
}
function TemplatePicker({ onSelect }: { onSelect: (row: Row | null) => void }) {
  const [items, setItems] = useState<Row[]>([]);
  const [error, setError] = useState<unknown>(null);
  return (
    <>
      <button
        type="button"
        className="button outline small"
        onClick={() => {
          void request<PageData<Row>>("/challenge-templates")
            .then((value) => {
              setItems(value.items);
            })
            .catch(setError);
        }}
      >
        Încarcă șabloanele
      </button>
      <Feedback error={error} />
      {items.length > 0 && (
        <label className="field">
          Șablon
          <select
            onChange={(event) => {
              onSelect(items.find((row) => scalar(row.id ?? row.templateId) === event.target.value) ?? null);
            }}
          >
            <option value="">Provocare nouă</option>
            {items.map((row) => (
              <option key={scalar(row.id ?? row.templateId)} value={scalar(row.id ?? row.templateId)}>
                {scalar(row.displayName ?? row.name ?? row.title ?? row.id)}
              </option>
            ))}
          </select>
        </label>
      )}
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
      <Panel title="Generează un export">
        <ActionForm
          path={path}
          title="Solicită exportul"
          fields={[
            select("kind", "Format", ["REPORT_CSV", "PHOTO_ZIP"]),
            input("festivalId", "ID festival"),
            field("challengeId", "ID provocare (opțional)"),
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
              Vezi exportul
            </button>
          </>
        )}
      />
      {selected && (
        <Panel title="Stare export">
          <Feedback error={detail.error} />
          {detail.data && <Display row={detail.data} keys={["kind", "status", "expiresAt"]} />}
          <button className="button outline" onClick={() => void detail.refetch()}>
            Actualizează starea
          </button>
          {typeof detail.data?.downloadUrl === "string" && (
            <a className="button" href={scalar(detail.data.downloadUrl)} referrerPolicy="no-referrer">
              Descarcă exportul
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
        Provocare
        <select
          value={challenge}
          onChange={(event) => {
            setChallenge(event.target.value);
          }}
        >
          <option value="">Selectează o provocare</option>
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
                  alt="Fotografie disponibilă brandului"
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
  ["challenges", "Provocări"],
  ["submissions", "Participări"],
  ["approved", "Participări aprobate"],
  ["rewardsAllocated", "Recompense alocate"],
  ["rewardsRedeemed", "Recompense revendicate"],
] as const;

function Analytics({ id }: { id: string }) {
  const { data, error, isPending } = useWork<{
    totals: Record<(typeof summaryMetrics)[number][0], number>;
    challenges: Row[];
  }>(`/brands/${id}/analytics`);
  return (
    <>
      <Feedback error={error}>{isPending ? "Se încarcă statisticile…" : null}</Feedback>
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
          <Panel title="Compară provocările">
            {data.challenges.map((row) => (
              <div className="row" key={scalar(row.challengeId)}>
                <Display
                  row={row}
                  keys={[
                    "title",
                    "status",
                    "participants",
                    "submissions",
                    "approved",
                    "approvalRate",
                    "sponsorPhotos",
                  ]}
                />
                <Link href={`/brand/${id}/challenges/${scalar(row.challengeId)}`}>Detalii →</Link>
              </div>
            ))}
          </Panel>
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
  if (account.isPending || brand.isPending) return <Feedback>Se verifică accesul…</Feedback>;
  if (brand.error || account.error) return <Feedback error={brand.error ?? account.error} />;
  if (tab === "settings") return <Profile id={id} manage={manage || organizer} />;
  if (tab === "challenges") return <Challenges id={id} challenge={challenge} manage={manage} />;
  if (tab === "photos" || tab === "reports") {
    if (!manage) return <Feedback>E nevoie de accesul unui manager al brandului.</Feedback>;
    return tab === "photos" ? <Photos id={id} /> : <Reports id={id} />;
  }
  if (tab === "assets") return <Assets id={id} manage={manage} />;
  if (tab === "redeem")
    return role ? (
      <Panel title="Verifică un cod">
        <ActionForm
          path={`/brands/${id}/rewards/redeem`}
          title="Revendică recompensa"
          fields={[input("code", "Codul recompensei")]}
          confirmText="Revendici recompensa pentru acest cod?"
          output={(row) => <Display row={row} keys={["status", "title", "redeemedAt"]} />}
        />
      </Panel>
    ) : (
      <Feedback>E nevoie de un cont asociat brandului pentru revendicare.</Feedback>
    );
  return <Analytics id={id} />;
}
export function BrandScreen({ sections }: { sections: string[] }) {
  const [id, tab = "overview", challenge] = sections;
  if (!id)
    return (
      <WorkFrame title="Branduri">
        <DataList
          path="/brands/me"
          render={(row) => (
            <>
              <h2>{scalar(row.name ?? row.brandName)}</h2>
              <Display row={row} keys={["myRole", "status"]} />
              <Link className="button" href={`/brand/${scalar(row.brandId ?? row.id)}`}>
                Deschide brandul →
              </Link>
            </>
          )}
        />
      </WorkFrame>
    );
  const links = tabs.map(([key, label]) => ({
    label: label ?? key ?? "Spațiu de lucru",
    href: `/brand/${id}/${key}`,
  }));
  return (
    <WorkFrame
      title={tabs.find(([key]) => key === tab)?.[1] ?? "Brand"}
      parent={{ label: "Branduri", href: "/brand" }}
      links={links}
      current={`/brand/${id}/${tab}`}
    >
      <BrandArea id={id} tab={tab} challenge={challenge} />
    </WorkFrame>
  );
}
