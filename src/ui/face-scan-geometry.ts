import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
type Box = { left: number; top: number; right: number; bottom: number };
function bounds(points: NormalizedLandmark[]): Box | null {
  if (points.length < 455 || points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const box = {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
  return box.right - box.left >= 0.08 && box.bottom - box.top >= 0.08 ? box : null;
}
function overlap(a: Box, b: Box) {
  const area = (r: Box) => (r.right - r.left) * (r.bottom - r.top);
  const intersection =
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return intersection / (area(a) + area(b) - intersection);
}
/** Collapse overlapping detector tracks, while retaining distinct people. */
export function distinctFaces(faces: NormalizedLandmark[][]) {
  const kept: { points: NormalizedLandmark[]; box: Box }[] = [];
  for (const points of faces) {
    const box = bounds(points);
    if (box && !kept.some((face) => overlap(box, face.box) > 0.5)) kept.push({ points, box });
  }
  return kept.map((f) => f.points);
}
export function centeredFace(points: NormalizedLandmark[]) {
  const b = bounds(points);
  if (!b) return false;
  const x = (b.left + b.right) / 2,
    y = (b.top + b.bottom) / 2;
  return x >= 0.25 && x <= 0.75 && y >= 0.2 && y <= 0.8;
}
