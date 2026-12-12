"use client";
import { useEffect, useRef, useState } from "react";
import { distinctFaces, centeredFace } from "./face-scan-geometry";
import type { FaceLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";

/**
 * Guided live face scan (ADR-017). MediaPipe Face Landmarker runs in the browser and only tracks the
 * head; no video leaves the device. When the head reaches each requested pose, one frame is captured
 * automatically. Only these frames are uploaded; matching happens on the server (OpenCV YuNet/SFace).
 */
const WASM_URL = "/face-scan/mediapipe-1.4.0";
const MODEL_URL = "/face-scan/face_landmarker.task";

/** Landmarks of the face mesh: nose tip and the two face edges at cheek height. */
const NOSE = 1;
const EDGE_A = 234;
const EDGE_B = 454;
const FRONT_MAX = 0.05;
const SIDE_MIN = 0.12;
const FAR_MIN = 0.24;
/** Milliseconds to hold a pose, independent of the laptop frame rate. */
const HOLD_MS = 400;
const MIN_FACE_WIDTH = 0.22;
const MAX_EDGE_PX = 1280;
export const SCAN_FRAMES = 5;

type Step = "front" | "near" | "nearOther" | "far" | "farOther";
const ORDER: Step[] = ["front", "near", "nearOther", "far", "farOther"];

/** Signed head turn: 0 frontal, sign = side, magnitude grows with the turn (uncalibrated). */
export function headTurn(points: NormalizedLandmark[]) {
  const nose = points[NOSE];
  const a = points[EDGE_A];
  const b = points[EDGE_B];
  if (!nose || !a || !b) return null;
  const width = Math.abs(b.x - a.x);
  if (width < 1e-3) return null;
  return { turn: (nose.x - (a.x + b.x) / 2) / width, width };
}

function instruction(step: Step, firstSide: "stânga" | "dreapta", captured: number | null) {
  // The sign-to-side mapping is not assumed: the second side is "the other one" relative to the capture.
  const other = firstSide === "stânga" ? "dreapta" : "stânga";
  switch (step) {
    case "front":
      return "Privește drept în cameră";
    case "near":
      return `Întoarce încet capul spre ${firstSide}`;
    case "nearOther":
      return `Acum întoarce capul spre ${other}`;
    case "far":
      return captured === null ? "Întoarce capul mai mult" : `Întoarce capul mai mult spre ${firstSide}`;
    case "farOther":
      return `Și mai mult spre ${other}`;
  }
}

function matches(step: Step, turn: number, side: number | null) {
  const size = Math.abs(turn);
  const sign = Math.sign(turn);
  switch (step) {
    case "front":
      return size <= FRONT_MAX;
    case "near":
      return size >= SIDE_MIN;
    case "nearOther":
      return size >= SIDE_MIN && side !== null && sign === -side;
    case "far":
      return size >= FAR_MIN && side !== null && sign === side;
    case "farOther":
      return size >= FAR_MIN && side !== null && sign === -side;
  }
}

async function grab(video: HTMLVideoElement, index: number) {
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", 0.92);
  });
  if (!blob) throw new Error("Cadrul nu a putut fi capturat.");
  return new File([blob], `scan-${String(index)}.jpg`, { type: "image/jpeg" });
}

export function FaceScan({ onDone, onCancel }: { onDone: (frames: File[]) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState("Se pornește camera…");
  const [hint, setHint] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [cameraRatio, setCameraRatio] = useState(4 / 3);
  const [tracked, setTracked] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const finish = useRef(onDone);
  finish.current = onDone;

  useEffect(() => {
    // An object, so TypeScript does not narrow the flag across awaits.
    const life = { stopped: false };
    const isStopped = () => life.stopped;
    let stream: MediaStream | null = null;
    let landmarker: FaceLandmarker | null = null;
    const downloads = new AbortController();
    let wasmUrl: string | null = null;
    let raf = 0;
    const firstSide = Math.random() < 0.5 ? "stânga" : "dreapta";
    const frames: File[] = [];
    let step = 0;
    let heldSince: number | null = null;
    let lastVideoTime = -1;
    let lastDetection = 0;
    let multipleSince: number | null = null;
    let side: number | null = null;
    let busy = false;

    const release = () => {
      downloads.abort();
      if (wasmUrl) URL.revokeObjectURL(wasmUrl);
      wasmUrl = null;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
      landmarker?.close();
      landmarker = null;
    };
    const fail = (message: string) => {
      if (life.stopped) return;
      life.stopped = true;
      release();
      setFailed(message);
    };
    const startupTimer = window.setTimeout(() => {
      fail("Încărcarea scanerului durează prea mult. Poți continua cu un selfie încărcat din telefon.");
    }, 90000);
    const tick = () => {
      if (life.stopped || !landmarker || !video.current) return;
      const element = video.current;
      const current = ORDER[step];
      const now = performance.now();
      if (
        element.readyState >= 2 &&
        current &&
        !busy &&
        element.currentTime !== lastVideoTime &&
        now - lastDetection >= 66
      ) {
        lastVideoTime = element.currentTime;
        lastDetection = now;
        let faces: NormalizedLandmark[][];
        try {
          faces = distinctFaces(landmarker.detectForVideo(element, now).faceLandmarks);
        } catch {
          fail("Detectorul nu poate procesa camera. Încarcă un selfie din telefon.");
          return;
        }
        setTracked(faces.length === 1 && Boolean(faces[0] && centeredFace(faces[0])));
        const pose = faces.length === 1 && faces[0] ? headTurn(faces[0]) : null;
        let ok = false;
        if (faces.length > 1) multipleSince ??= now;
        else multipleSince = null;
        if (faces.length === 0) setHint("Nu se vede nicio față.");
        else if (faces.length > 1)
          setHint(
            multipleSince !== null && now - multipleSince > 600
              ? "Doar o persoană în cadru, te rog."
              : "Stabilizează poziția în fața camerei.",
          );
        else if (!pose) setHint(null);
        else if (faces[0] && !centeredFace(faces[0])) setHint("Așază fața în centrul conturului.");
        else if (pose.width < MIN_FACE_WIDTH) setHint("Apropie-te puțin de cameră.");
        else {
          setHint(null);
          ok = matches(current, pose.turn, side);
          if (ok && current === "near") side = Math.sign(pose.turn);
        }
        heldSince = ok ? (heldSince ?? now) : null;
        if (heldSince !== null && now - heldSince >= HOLD_MS) {
          heldSince = null;
          busy = true;
          void grab(element, step)
            .then((file) => {
              if (isStopped()) return;
              frames.push(file);
              step += 1;
              setDone(step);
              const next = ORDER[step];
              if (next) setMessage(instruction(next, firstSide, side));
              else finish.current(frames);
            })
            .catch((error: unknown) => {
              fail(error instanceof Error ? error.message : "Captura a eșuat.");
            })
            .finally(() => {
              busy = false;
            });
        }
      }
      raf = requestAnimationFrame(tick);
    };

    void (async () => {
      try {
        // Undefined outside a secure context (HTTPS or localhost).
        const devices = navigator.mediaDevices as MediaDevices | undefined;
        if (!devices) throw new Error("Browserul nu permite accesul la cameră pe această pagină.");
        stream = await devices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 15, max: 24 },
          },
          audio: false,
        });
        if (isStopped() || !video.current) {
          release();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        setMessage("Se încarcă detectorul de față…");
        const vision = await import("@mediapipe/tasks-vision");
        if (isStopped()) return;
        const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
        if (isStopped()) return;
        setMessage("Se încarcă modelul de scanare…");
        // Download both large assets together, before loading the runtime script. The blob
        // gives MediaPipe the downloaded WASM without a second network request.
        // The overall startup deadline also aborts downloads, including on cancellation.
        const signal = downloads.signal;
        const [modelBytes, wasmBytes] = await Promise.all(
          [MODEL_URL, fileset.wasmBinaryPath].map(async (url) => {
            const response = await fetch(url, { signal, cache: "force-cache" });
            if (!response.ok)
              throw new Error("Modelul de scanare nu este disponibil. Încarcă un selfie din telefon.");
            return response.arrayBuffer();
          }),
        );
        if (isStopped()) return;
        if (!modelBytes || !wasmBytes) throw new Error("Resursele scanerului nu sunt disponibile.");
        const modelAssetBuffer = new Uint8Array(modelBytes);
        wasmUrl = URL.createObjectURL(new Blob([wasmBytes], { type: "application/wasm" }));
        setMessage("Se inițializează detectorul… La prima utilizare poate dura mai mult.");
        landmarker = await vision.FaceLandmarker.createFromOptions(
          { ...fileset, wasmBinaryPath: wasmUrl },
          {
            baseOptions: { modelAssetBuffer },
            runningMode: "VIDEO",
            numFaces: 2,
            minFaceDetectionConfidence: 0.7,
            minFacePresenceConfidence: 0.7,
            minTrackingConfidence: 0.65,
          },
        );
        if (wasmUrl) URL.revokeObjectURL(wasmUrl);
        wasmUrl = null;
        if (isStopped()) {
          release();
          return;
        }
        clearTimeout(startupTimer);
        setMessage(instruction("front", firstSide, null));
        raf = requestAnimationFrame(tick);
      } catch (error) {
        clearTimeout(startupTimer);
        fail(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Accesul la cameră a fost refuzat."
            : error instanceof DOMException && error.name === "NotFoundError"
              ? "Nu am găsit nicio cameră pe acest dispozitiv."
              : error instanceof DOMException && error.name === "NotReadableError"
                ? "Camera este folosită de altă aplicație."
                : error instanceof DOMException && ["TimeoutError", "AbortError"].includes(error.name)
                  ? "Modelul de scanare nu s-a încărcat la timp. Încarcă un selfie din telefon."
                  : error instanceof Error
                    ? error.message
                    : "Camera nu a putut fi pornită.",
        );
      }
    })();

    return () => {
      life.stopped = true;
      clearTimeout(startupTimer);
      release();
    };
  }, []);

  return (
    <section className="panel face-scan" aria-live="polite">
      <div className="face-scan-view" style={{ aspectRatio: cameraRatio }}>
        <video
          ref={video}
          className="face-scan-video"
          playsInline
          muted
          onLoadedMetadata={(event) => {
            const el = event.currentTarget;
            if (el.videoHeight) setCameraRatio(el.videoWidth / el.videoHeight);
          }}
        />
        <div className={`face-scan-ring${tracked ? " tracked" : ""}`} aria-hidden="true" />
      </div>
      <p className="face-scan-prompt">{failed ?? message}</p>
      {hint && !failed && <p className="face-scan-hint">{hint}</p>}
      <ol
        className="face-scan-steps"
        aria-label={`Cadre capturate: ${String(done)} din ${String(SCAN_FRAMES)}`}
      >
        {ORDER.map((step, index) => (
          <li key={step} className={index < done ? "done" : index === done ? "current" : undefined} />
        ))}
      </ol>
      <p className="face-scan-note">
        Camera rulează doar în browser. Se trimit numai cele {SCAN_FRAMES} cadre capturate, care se șterg după
        căutare.
      </p>
      <button type="button" className="button outline" onClick={onCancel}>
        {failed ? "Încarcă un selfie din telefon" : "Renunță"}
      </button>
    </section>
  );
}
