import { expect, it } from "vitest";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { distinctFaces, centeredFace } from "@/ui/face-scan-geometry";
function face(x: number, y: number, w = 0.3): NormalizedLandmark[] {
  return Array.from({ length: 478 }, (_, i) => ({
    x: x + (i % 2) * w,
    y: y + ((i % 3) * w) / 2,
    z: 0,
    visibility: 1,
  }));
}
it("merges overlapping tracks but preserves two separate people", () => {
  expect(distinctFaces([face(0.3, 0.2), face(0.31, 0.21)])).toHaveLength(1);
  expect(distinctFaces([face(0.1, 0.2), face(0.6, 0.2)])).toHaveLength(2);
});
it("rejects invalid meshes and tiny detections, and guides off-center faces", () => {
  expect(distinctFaces([[], face(0.3, 0.2, 0.01)])).toHaveLength(0);
  const invalid = face(0.3, 0.2);
  invalid[0] = { x: NaN, y: 0, z: 0, visibility: 1 };
  expect(distinctFaces([invalid])).toHaveLength(0);
  expect(centeredFace(face(0.3, 0.2))).toBe(true);
  expect(centeredFace(face(0.8, 0.2))).toBe(false);
});
