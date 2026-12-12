"use client";
import { useEffect, useRef, useState } from "react";

export type CameraIssue = "unsupported" | "denied" | "missing" | "busy" | "blank" | "disconnected" | "failed";

/**
 * Native front camera for the selfie search (ADR-020). Capture is enabled only once a real
 * video frame exists; one JPEG (max edge 1600, quality 0.95) is produced when the person presses
 * the button. The stream stops on capture, cancel, unmount, disconnect and failure. Face detection
 * and matching use the same server pipeline as file uploads.
 */
export function useCamera(enabled: boolean, facing: "user" | "environment" = "user") {
  const video = useRef<HTMLVideoElement>(null);
  const active = useRef(false);
  const capturing = useRef(false);
  const stopRef = useRef(() => {});
  const markReady = useRef(() => {});
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<CameraIssue | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const isActive = () => active.current;

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let stream: MediaStream | null = null;
    let frameTimer: number | undefined;
    active.current = true;
    setReady(false);
    setIssue(null);
    setCaptureError(null);
    const release = () => {
      live = false;
      active.current = false;
      clearTimeout(frameTimer);
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
      if (video.current) video.current.srcObject = null;
    };
    stopRef.current = release;
    const fail = (reason: CameraIssue) => {
      if (!live) return;
      release();
      setReady(false);
      setIssue(reason);
    };
    markReady.current = () => {
      const el = video.current;
      if (!live || !el || el.readyState < 2 || !el.videoWidth || !el.videoHeight) return;
      clearTimeout(frameTimer);
      setReady(true);
    };
    const isLive = () => live;
    void (async () => {
      try {
        const devices = navigator.mediaDevices as MediaDevices | undefined;
        if (!devices) {
          fail("unsupported");
          return;
        }
        stream = await devices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } },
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
            fail("disconnected");
          });
        });
        video.current.srcObject = stream;
        frameTimer = window.setTimeout(() => {
          fail("blank");
        }, 5000);
        await video.current.play();
        markReady.current();
      } catch (error) {
        const name = error instanceof DOMException ? error.name : "";
        fail(
          name === "NotAllowedError"
            ? "denied"
            : name === "NotFoundError"
              ? "missing"
              : name === "NotReadableError"
                ? "busy"
                : "failed",
        );
      }
    })();
    return release;
  }, [enabled, facing, attempt]);

  async function capture(): Promise<File | null> {
    const el = video.current;
    if (!active.current || capturing.current || !ready || !el || el.readyState < 2) return null;
    capturing.current = true;
    setBusy(true);
    setCaptureError(null);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1600 / Math.max(el.videoWidth, el.videoHeight));
      canvas.width = Math.round(el.videoWidth * scale);
      canvas.height = Math.round(el.videoHeight * scale);
      const context = canvas.getContext("2d");
      if (!context || !canvas.width || !canvas.height) throw new Error("The camera has no picture yet.");
      context.drawImage(el, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.95);
      });
      if (!blob?.size) throw new Error("We couldn’t take the photo. Try again.");
      if (!isActive()) return null;
      stopRef.current();
      return new File([blob], "selfie-camera.jpg", { type: "image/jpeg" });
    } catch (error) {
      if (isActive()) setCaptureError(error instanceof Error ? error.message : "The capture failed.");
      return null;
    } finally {
      capturing.current = false;
      setBusy(false);
    }
  }

  return {
    video,
    ready,
    busy,
    issue,
    captureError,
    capture,
    stop: () => {
      stopRef.current();
    },
    retry: () => {
      setAttempt((n) => n + 1);
    },
    onFrame: () => {
      markReady.current();
    },
  };
}

/** English copy for each camera failure (FanError text). */
export const cameraIssueText: Record<CameraIssue, string> = {
  unsupported: "The camera needs HTTPS and a supported browser. You can upload a selfie instead.",
  denied: "Allow camera access in your browser settings, then try again, or upload a selfie.",
  missing: "We couldn’t find a camera on this device. Upload a selfie instead.",
  busy: "Another app is using the camera. Close it and try again.",
  blank: "The camera is not sending a picture. Try again.",
  disconnected: "The camera was disconnected. Try again.",
  failed: "The camera didn’t start. Try again or upload a selfie.",
};
