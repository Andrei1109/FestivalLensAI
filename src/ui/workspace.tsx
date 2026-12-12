"use client";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Feedback, Frame, Masthead, Protected, Status, date } from "./base";
import { cursor, formText, mutation } from "./http";
import type { PageData } from "./http";
import { useSession } from "./session";
import { GeometryField } from "./geometry";
import { ChallengeRules } from "./challenge-rules";

export type Row = Record<string, unknown>;
export const string = (row: Row, key: string) => (typeof row[key] === "string" ? row[key] : "none");
export const scalar = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
    : typeof value === "boolean"
      ? value
        ? "Yes"
        : "No"
      : "";
export interface Field {
  name: string;
  label: string;
  type?:
    | "text"
    | "email"
    | "number"
    | "date"
    | "datetime-local"
    | "textarea"
    | "json"
    | "geometry"
    | "rules"
    | "list"
    | "checkbox"
    | "select"
    | "password";
  options?: readonly string[];
  required?: boolean;
  initial?: string | boolean;
}
export function field(name: string, label: string, type: Field["type"] = "text", required = false): Field {
  return { name, label, type, required };
}
export function select(name: string, label: string, options: readonly string[]): Field {
  return { name, label, type: "select", options, required: true };
}
const detailLabels: Readonly<Record<string, string>> = {
  accounts: "Accounts",
  approved: "Approved",
  artistMatchedPhotos: "Artist photos",
  artists: "Artists",
  generatedAt: "Updated",
  guests: "Guests",
  participants: "Participants",
  performances: "Shows",
  stages: "Stages",
  submissions: "Submissions",
  sponsorPhotos: "Sponsor photos",
  title: "Title",
};

export function Display({ row, keys }: { row: Row; keys: readonly string[] }) {
  return (
    <dl className="details">
      {keys.map((key) => {
        const value = scalar(row[key]);
        return value ? (
          <div key={key}>
            <dt>{detailLabels[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ")}</dt>
            <dd>
              {key === "status" ? (
                <Status value={value} />
              ) : key.endsWith("At") && /^\d{4}-\d{2}-\d{2}T/.test(value) ? (
                date(value)
              ) : (
                value
              )}
            </dd>
          </div>
        ) : null;
      })}
    </dl>
  );
}
export function WorkFrame({
  title,
  parent,
  links,
  current,
  children,
}: {
  title: string;
  parent?: { label: string; href: string };
  links?: { label: string; href: string }[];
  current?: string;
  children: ReactNode;
}) {
  const brand = parent?.href === "/brand";
  const scope =
    parent &&
    current
      ?.split("/")
      .slice(0, brand ? 3 : 4)
      .join("/");
  const context = useWork<Row>(
    scope?.replace(/^\/organizer/, "").replace(/^\/brand\//, "/brands/") ?? "",
    Boolean(scope),
  );
  const name = scalar(context.data?.name) || parent?.label;
  const role = brand ? "Brand" : "Organizer";
  const rail = useRef<HTMLDivElement>(null);
  const { identity } = useSession();
  useEffect(() => {
    const navigation = rail.current;
    const active = navigation?.querySelector('[aria-current="page"]');
    if (!navigation || !active) return;
    const bounds = navigation.getBoundingClientRect();
    const selected = active.getBoundingClientRect();
    if (selected.right > bounds.right || selected.left < bounds.left) {
      navigation.scrollLeft += selected.left - bounds.left;
    }
  }, [current, identity]);
  return (
    <Frame variant="work" tape={title} badge={name ? `${name} · ${role}` : undefined}>
      <Protected>
        {links?.length ? (
          <div className="shell">
            <nav className="rail" aria-label="Workspace">
              <div className="rail-links" ref={rail}>
                {links.map((link) => (
                  <Link
                    aria-current={current === link.href ? "page" : undefined}
                    href={link.href}
                    key={link.href}
                  >
                    <i
                      aria-hidden="true"
                      className={`nav-icon icon-${link.href.split("/").at(-1) ?? "overview"}`}
                    />
                    {link.label}
                  </Link>
                ))}
              </div>
              {parent && (
                <Link className="rail-parent" href={parent.href}>
                  <b>{name?.charAt(0).toUpperCase()}</b>
                  <span>
                    {name}
                    <small>{parent.label} ↗</small>
                  </span>
                </Link>
              )}
            </nav>
            <div className="work-content">
              <Masthead>{title}</Masthead>
              <p className="work-subtitle">
                {name} · {role}
              </p>
              {children}
            </div>
          </div>
        ) : (
          <>
            <Masthead>{title}</Masthead>
            {children}
          </>
        )}
      </Protected>
    </Frame>
  );
}
export function useWork<T>(path: string, enabled = true, interval?: (data: T | undefined) => number | false) {
  const { call, identity } = useSession();
  return useQuery({
    queryKey: ["work", identity, path],
    queryFn: () => call<T>(path),
    enabled: Boolean(identity && enabled),
    refetchInterval: interval ? (query) => interval(query.state.data) : false,
  });
}
export function DataList({
  path,
  render,
  empty = "No results yet.",
  paginated = false,
  layout = "list",
  filter,
}: {
  path: string;
  render: (row: Row) => ReactNode;
  empty?: string;
  paginated?: boolean;
  layout?: "list" | "gallery" | "directory";
  filter?: (row: Row) => boolean;
}) {
  const [page, setPage] = useState<string | null>(null);
  const query = useWork<PageData<Row> | Row[]>(cursor(path, page));
  const rows = Array.isArray(query.data) ? query.data : query.data?.items;
  const items = filter ? rows?.filter(filter) : rows;
  const next = Array.isArray(query.data) ? null : query.data?.nextCursor;
  return (
    <>
      <Feedback error={query.error}>{query.isPending ? "Loading…" : null}</Feedback>
      {items?.length === 0 && <Feedback>{empty}</Feedback>}
      <div
        className={
          layout === "gallery" ? "rows work-gallery" : layout === "directory" ? "rows directory" : "rows"
        }
      >
        {items?.map((row, index) => (
          <div
            className="panel"
            key={
              scalar(
                row.id ??
                  row.photoId ??
                  row.challengeId ??
                  row.userId ??
                  row.assetId ??
                  row.performanceId ??
                  row.submissionId ??
                  row.exportId,
              ) || index
            }
          >
            {render(row)}
          </div>
        ))}
      </div>
      {paginated && (page || next) && (
        <div className="actions section">
          {page && (
            <button
              className="button outline"
              onClick={() => {
                setPage(null);
              }}
            >
              First page
            </button>
          )}
          {next && (
            <button
              className="button outline"
              onClick={() => {
                setPage(next);
              }}
            >
              Next page
            </button>
          )}
        </div>
      )}
    </>
  );
}
export function ActionForm({
  title,
  path,
  method = "POST",
  fields = [],
  fixed,
  confirmText,
  output,
  afterSave,
}: {
  title: string;
  path: string;
  method?: string;
  fields?: Field[];
  fixed?: Row;
  confirmText?: string;
  output?: (row: Row) => ReactNode;
  afterSave?: (row: Row) => void;
}) {
  const { call } = useSession();
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Row | null>(null);
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmText && !confirm(confirmText)) return;
        setError(null);
        setResult(null);
        const data = new FormData(event.currentTarget);
        const body: Row = { ...fixed };
        try {
          for (const input of fields) {
            const value = formText(data, input.name).trim();
            if (input.type === "checkbox") {
              body[input.name] = data.has(input.name);
              continue;
            }
            if (!value) continue;
            if (input.type === "json" || input.type === "geometry" || input.type === "rules") {
              body[input.name] = JSON.parse(value) as unknown;
              continue;
            }
            if (input.type === "list") {
              body[input.name] = value.split(/[\s,]+/).filter(Boolean);
              continue;
            }
            if (input.type === "number") {
              body[input.name] = Number(value);
              continue;
            }
            if (input.type === "datetime-local") {
              body[input.name] = new Date(value).toISOString();
              continue;
            }
            body[input.name] = value;
          }
        } catch (problem) {
          setError(problem);
          return;
        }
        setBusy(true);
        void call<Row | undefined>(path, mutation(method, Object.keys(body).length ? body : undefined))
          .then((answer) => {
            setResult(answer ?? {});
            afterSave?.(answer ?? {});
            return cache.invalidateQueries({ queryKey: ["work"] });
          })
          .catch(setError)
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      {fields.map((input) =>
        input.type === "rules" || input.type === "geometry" ? (
          <fieldset key={input.name} className="field">
            <legend>{input.label}</legend>
            {input.type === "rules" ? (
              <ChallengeRules
                name={input.name}
                initial={String(input.initial ?? "")}
                required={input.required}
              />
            ) : (
              <GeometryField
                name={input.name}
                initial={String(input.initial ?? "")}
                required={input.required}
              />
            )}
          </fieldset>
        ) : (
          <label className={input.type === "checkbox" ? "check" : "field"} key={input.name}>
            {input.type === "checkbox" ? (
              <>
                <input name={input.name} type="checkbox" defaultChecked={input.initial === true} />
                {input.label}
              </>
            ) : (
              <>
                {input.label}
                {input.type === "select" ? (
                  <select
                    name={input.name}
                    required={input.required}
                    defaultValue={String(input.initial ?? "")}
                  >
                    <option value="">Choose…</option>
                    {input.options?.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : input.type === "textarea" || input.type === "json" ? (
                  <textarea
                    name={input.name}
                    required={input.required}
                    defaultValue={String(input.initial ?? "")}
                  />
                ) : (
                  <input
                    name={input.name}
                    type={input.type === "list" ? "text" : (input.type ?? "text")}
                    required={input.required}
                    defaultValue={String(input.initial ?? "")}
                  />
                )}
              </>
            )}
          </label>
        ),
      )}
      <button className="button small" disabled={busy}>
        {busy ? "Saving…" : title}
      </button>
      <Feedback error={error}>{result ? "Operation complete." : null}</Feedback>
      {result && output?.(result)}
    </form>
  );
}
export function InviteLink({ row, brand = false }: { row: Row; brand?: boolean }) {
  const token = scalar(row.token ?? row.invitationToken);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!token) return null;
  return (
    <div>
      <button
        type="button"
        className="button outline"
        onClick={() => {
          void navigator.clipboard
            .writeText(
              `${location.origin}/invite${brand ? "?role=brand" : ""}#token=${encodeURIComponent(token)}`,
            )
            .then(() => {
              setCopied(true);
            })
            .catch(setError);
        }}
      >
        {copied ? "Link copied" : "Copy invitation link"}
      </button>
      <Feedback error={error} />
    </div>
  );
}
