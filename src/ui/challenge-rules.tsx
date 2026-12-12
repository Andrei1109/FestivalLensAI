"use client";

import { useState } from "react";

const ruleKinds = [
  ["required_product", "Produs vizibil"],
  ["product_held", "Produs ținut în mână"],
  ["required_logo", "Logo vizibil"],
  ["brand_booth", "Standul brandului"],
  ["minimum_people", "Număr minim de persoane"],
  ["visual_context", "Context vizual"],
  ["festival_context", "Context de festival"],
  ["required_zone", "Zonă obligatorie"],
  ["capture_time_window", "Intervalul de captură"],
] as const;

type Kind = (typeof ruleKinds)[number][0];
type Rule = Record<string, unknown>;
const property: Partial<Record<Kind, [string, string]>> = {
  required_product: ["productName", "Denumirea produsului"],
  product_held: ["productName", "Denumirea produsului"],
  required_logo: ["brandName", "Denumirea brandului"],
  brand_booth: ["description", "Descrierea standului"],
  visual_context: ["description", "Descrierea contextului"],
  required_zone: ["zoneIds", "ID-urile zonelor"],
  minimum_people: ["count", "Număr minim"],
  capture_time_window: ["toleranceMinutes", "Toleranță în minute"],
};

function parseRules(text: string): Rule[] | null {
  try {
    const data: unknown = JSON.parse(text || "[]");
    return Array.isArray(data) &&
      data.every((value) => typeof value === "object" && value !== null && !Array.isArray(value))
      ? (data as Rule[])
      : null;
  } catch {
    return null;
  }
}
function display(value: unknown) {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string").join(", ")
      : "";
}

export function ChallengeRules({
  name,
  initial,
  required,
}: {
  name: string;
  initial: string;
  required?: boolean;
}) {
  const [raw, setRaw] = useState(initial || "[]");
  const [kind, setKind] = useState<Kind>("festival_context");
  const rules = parseRules(raw);
  function update(index: number, key: string, value: unknown) {
    if (rules)
      setRaw(
        JSON.stringify(
          rules.map((rule, i) => (i === index ? { ...rule, [key]: value } : rule)),
          null,
          2,
        ),
      );
  }
  return (
    <div className="stack">
      <div className="actions">
        <label className="field">
          Tipul regulii
          <select
            value={kind}
            onChange={(event) => {
              const type = ruleKinds.find((value) => value[0] === event.target.value)?.[0];
              if (type) setKind(type);
            }}
          >
            {ruleKinds.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button outline small"
          disabled={!rules || rules.length >= 10}
          onClick={() => {
            if (!rules) return;
            const fields =
              kind === "minimum_people"
                ? { count: 1 }
                : kind === "capture_time_window"
                  ? { toleranceMinutes: 15 }
                  : {};
            setRaw(
              JSON.stringify(
                [
                  ...rules,
                  { id: `rule-${crypto.randomUUID().slice(0, 8)}`, type: kind, required: true, ...fields },
                ],
                null,
                2,
              ),
            );
          }}
        >
          Adaugă regula
        </button>
      </div>
      {rules?.map((rule, index) => {
        const entry = ruleKinds.find(([value]) => value === rule.type);
        const type = entry?.[0];
        const spec = type ? property[type] : null;
        return (
          <section className="panel quiet stack" key={display(rule.id) || index}>
            <strong>{entry?.[1] ?? display(rule.type)}</strong>
            {spec && (
              <label className="field">
                {spec[1]}
                <input
                  value={display(rule[spec[0]])}
                  onChange={(event) => {
                    const value = event.target.value;
                    update(
                      index,
                      spec[0],
                      spec[0] === "zoneIds"
                        ? value.split(/[\s,]+/).filter(Boolean)
                        : ["count", "toleranceMinutes"].includes(spec[0])
                          ? Number(value)
                          : value,
                    );
                  }}
                />
              </label>
            )}
            {type && ["required_logo", "required_product", "brand_booth"].includes(type) && (
              <label className="field">
                ID-uri materiale de referință
                <input
                  value={display(rule.referenceAssetIds)}
                  onChange={(event) => {
                    update(index, "referenceAssetIds", event.target.value.split(/[\s,]+/).filter(Boolean));
                  }}
                />
              </label>
            )}
            {type !== "product_held" && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={rule.required !== false}
                  onChange={(event) => {
                    update(index, "required", event.target.checked);
                  }}
                />
                Regulă obligatorie
              </label>
            )}
            <button
              type="button"
              className="button outline small"
              onClick={() => {
                setRaw(
                  JSON.stringify(
                    rules.filter((_, i) => i !== index),
                    null,
                    2,
                  ),
                );
              }}
            >
              Elimină regula
            </button>
          </section>
        );
      })}
      <details>
        <summary>JSON pentru reguli avansate</summary>
        <label className="field">
          Reguli validate · JSON
          <textarea
            name={name}
            value={raw}
            onChange={(event) => {
              setRaw(event.target.value);
            }}
            required={required}
          />
        </label>
      </details>
      {!rules && <p role="alert">Verifică formatul listei de reguli.</p>}
    </div>
  );
}
