"use client";
import { useEffect, useRef, useState } from "react";

/** Camera capture only. Face detection and matching use the same server pipeline as file uploads. */
export function FaceScan({ onDone, onCancel }: { onDone: (frames: File[]) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const active = useRef(false);
  const capturing = useRef(false);
  const stop = useRef(() => {});
  const markReady = useRef(() => {});
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ratio, setRatio] = useState(4 / 3);
  const [failed, setFailed] = useState<string | null>(null);
  const isActive = () => active.current;

  useEffect(() => {
    let live = true;
    const isLive = () => live;
    let stream: MediaStream | null = null;
    let frameTimer: number | undefined;
    active.current = true;
    setReady(false);
    setFailed(null);
    const release = () => {
      live = false;
      active.current = false;
      clearTimeout(frameTimer);
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
      if (video.current) video.current.srcObject = null;
    };
    stop.current = release;
    const fail = (message: string) => {
      if (!live) return;
      release();
      setReady(false);
      setFailed(message);
    };
    markReady.current = () => {
      const el = video.current;
      if (!live || !el || el.readyState < 2 || !el.videoWidth || !el.videoHeight) return;
      clearTimeout(frameTimer);
      setRatio(el.videoWidth / el.videoHeight);
      setReady(true);
    };
    void (async () => {
      try {
        const devices = navigator.mediaDevices as MediaDevices | undefined;
        if (!devices) throw new Error("Camera necesită HTTPS și un browser compatibil.");
        stream = await devices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (!isLive() || !video.current) {
          stream.getTracks().forEach((track) => {
            track.stop();
          });
          return;
        }
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener("ended", () => {
            fail("Camera s-a deconectat. Poți încerca din nou.");
          });
        });
        video.current.srcObject = stream;
        frameTimer = window.setTimeout(() => {
          fail("Camera nu trimite imagine. Poți încerca din nou.");
        }, 5000);
        await video.current.play();
        markReady.current();
      } catch (error) {
        fail(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Permite accesul la cameră în browser sau încarcă o fotografie."
            : error instanceof DOMException && error.name === "NotFoundError"
              ? "Nu am găsit o cameră. Încarcă o fotografie."
              : error instanceof DOMException && error.name === "NotReadableError"
                ? "Camera este folosită de altă aplicație. Închide aplicația și încearcă din nou."
                : "Camera nu a putut fi pornită. Poți încerca din nou sau încărca o fotografie.",
        );
      }
    })();
    return release;
  }, [attempt]);

  async function capture() {
    const el = video.current;
    if (!isActive() || capturing.current || !ready || !el || el.readyState < 2) return;
    capturing.current = true;
    setBusy(true);
    setFailed(null);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1600 / Math.max(el.videoWidth, el.videoHeight));
      canvas.width = Math.round(el.videoWidth * scale);
      canvas.height = Math.round(el.videoHeight * scale);
      const context = canvas.getContext("2d");
      if (!context || !canvas.width || !canvas.height) throw new Error("Camera nu are încă imagine.");
      context.drawImage(el, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.95);
      });
      if (!blob?.size) throw new Error("Fotografia nu a putut fi capturată. Încearcă din nou.");
      if (!isActive()) return;
      stop.current();
      onDone([new File([blob], "selfie-camera.jpg", { type: "image/jpeg" })]);
    } catch (error) {
      if (isActive()) setFailed(error instanceof Error ? error.message : "Captura a eșuat.");
    } finally {
      capturing.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="panel face-scan" aria-label="Selfie cu camera">
      <div className="face-scan-view" style={{ aspectRatio: ratio }}>
        <video
          ref={video}
          className="face-scan-video"
          playsInline
          muted
          autoPlay
          onLoadedData={() => {
            markReady.current();
          }}
          onPlaying={() => {
            markReady.current();
          }}
          aria-label="Imagine live din cameră"
        />
        {ready && <div className="face-scan-ring" aria-hidden="true" />}
      </div>
      <p className="face-scan-prompt" role="status">
        {failed ??
          (ready
            ? "Privește camera și fotografiază-te. Doar tu în cadru, cu fața bine luminată."
            : "Permite accesul la cameră în browser…")}
      </p>
      <p className="face-scan-note">
        Se trimite o singură fotografie când apeși butonul. Fotografia se șterge după căutare.
      </p>
      <button type="button" className="button" disabled={!ready || busy} onClick={() => void capture()}>
        {busy ? "Se capturează…" : "Fotografiază și caută"}
      </button>
      {failed && (
        <button
          type="button"
          className="button outline"
          disabled={busy}
          onClick={() => {
            setAttempt((value) => value + 1);
          }}
        >
          Repornește camera
        </button>
      )}
      <button
        type="button"
        className="button outline"
        onClick={() => {
          stop.current();
          onCancel();
        }}
      >
        Încarcă o fotografie
      </button>
    </section>
  );
}
