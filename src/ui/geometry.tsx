"use client";

import { useState } from "react";

type Point = [number, number];
function isPoint(value: unknown): value is Point {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((point) => typeof point === "number" && Number.isFinite(point))
  );
}
function rings(value: string): Point[][] {
  try {
    const geometry = JSON.parse(value) as { type?: string; coordinates?: unknown };
    const list = geometry.coordinates;
    if (!Array.isArray(list)) return [];
    const grouped: unknown[] =
      geometry.type === "Polygon" ? list : geometry.type === "MultiPolygon" ? list.flat() : [];
    return grouped.filter(
      (ring): ring is Point[] => Array.isArray(ring) && ring.length > 0 && ring.every(isPoint),
    );
  } catch {
    return [];
  }
}
export function GeometryField({
  name,
  initial,
  required,
  preview = false,
}: {
  name: string;
  initial: string;
  required?: boolean;
  preview?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [longitude, setLongitude] = useState("");
  const [latitude, setLatitude] = useState("");
  const shapes = rings(value);
  const points = shapes.flat();
  const west = Math.min(...points.map(([lng]) => lng));
  const east = Math.max(...points.map(([lng]) => lng));
  const south = Math.min(...points.map(([, lat]) => lat));
  const north = Math.max(...points.map(([, lat]) => lat));
  const span = Math.max(east - west, north - south, 0.00001);
  const polygon = shapes.length <= 1;
  return (
    <div className="stack">
      {!preview && (
        <textarea
          name={name}
          required={required}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
          aria-label="GeoJSON geometry"
        />
      )}
      <div className="panel quiet">
        <svg viewBox="0 0 300 230" width="300" height="230" role="img" aria-label="Zone preview, north up">
          <rect x="0" y="0" width="300" height="230" fill="#f3f1f4" />
          <path d="M0 57H300M0 115H300M0 173H300M75 0V230M150 0V230M225 0V230" stroke="#dedce0" />
          {shapes.map((ring, index) => (
            <polygon
              key={index}
              points={ring
                .map(
                  ([lng, lat]) =>
                    `${String(30 + ((lng - west) / span) * 180)},${String(200 - ((lat - south) / span) * 180)}`,
                )
                .join(" ")}
              fill="#ff4db3"
              fillOpacity=".35"
              stroke="#151515"
              strokeWidth="2"
            />
          ))}
        </svg>
        {points.length === 0 && (
          <p className="muted">{preview ? "Zone preview unavailable." : "Add points or enter GeoJSON."}</p>
        )}
      </div>
      {polygon && !preview && (
        <div className="actions">
          <label className="field">
            Longitude
            <input
              inputMode="decimal"
              value={longitude}
              onChange={(event) => {
                setLongitude(event.target.value);
              }}
            />
          </label>
          <label className="field">
            Latitude
            <input
              inputMode="decimal"
              value={latitude}
              onChange={(event) => {
                setLatitude(event.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="button outline small"
            disabled={
              !longitude.trim() ||
              !latitude.trim() ||
              !Number.isFinite(Number(longitude)) ||
              !Number.isFinite(Number(latitude)) ||
              Math.abs(Number(longitude)) > 180 ||
              Math.abs(Number(latitude)) > 90
            }
            onClick={() => {
              const existing = shapes[0] ?? [];
              const first = existing[0];
              const last = existing.at(-1);
              const open =
                first && last && first[0] === last[0] && first[1] === last[1] && existing.length > 1
                  ? existing.slice(0, -1)
                  : existing;
              const next: Point[] = [...open, [Number(longitude), Number(latitude)]];
              const start = next[0];
              setValue(
                JSON.stringify(
                  {
                    type: "Polygon",
                    coordinates: [[...next, ...(start && next.length >= 3 ? [start] : [])]],
                  },
                  null,
                  2,
                ),
              );
              setLongitude("");
              setLatitude("");
            }}
          >
            Add point
          </button>
        </div>
      )}
    </div>
  );
}
