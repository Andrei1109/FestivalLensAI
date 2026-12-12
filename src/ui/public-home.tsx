"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function FestivalEntry() {
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);
  const router = useRouter();
  return (
    <div className="auth-layout">
      <div className="entry-art" aria-hidden="true">
        {["left", "right", "main"].map((position) => (
          <img key={position} alt="" src={`/ui/home-polaroid-${position}.webp`} />
        ))}
      </div>
      <section className="auth-content">
        <p className="eyebrow">FestivalLens</p>
        <h1>Find yourself in the crowd</h1>
        <p className="muted">Enter a festival code or paste the link from your ticket.</p>
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            const value = input.trim().match(/(?:^|\/f\/)([a-z0-9]+(?:-[a-z0-9]+)*)(?:[/?#].*)?$/i)?.[1];
            if (!value) {
              setInvalid(true);
              return;
            }
            const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
            const selfie = submitter instanceof HTMLButtonElement && submitter.value === "selfie";
            router.push(`/f/${encodeURIComponent(value.toLowerCase())}${selfie ? "/find-photos" : ""}`);
          }}
        >
          <label className="field">
            <span>Festival link or code</span>
            <input
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? "festival-entry-error" : undefined}
              autoCapitalize="none"
              spellCheck={false}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setInvalid(false);
              }}
              placeholder="beach-please"
              required
            />
          </label>
          <button className="button" type="submit" name="action" value="festival">
            Open festival
          </button>
          <button className="button outline" type="submit" name="action" value="selfie">
            Find my photos
          </button>
          {invalid && (
            <p className="entry-error" id="festival-entry-error" role="alert">
              Check the link from the organizer.
            </p>
          )}
        </form>
        <nav className="auth-links">
          <Link href="/auth/login?next=/organizer">Organizer</Link>
          <Link href="/auth/login?next=/brand">Brand</Link>
          <Link href="/auth/login?next=/admin">Admin</Link>
        </nav>
      </section>
    </div>
  );
}
