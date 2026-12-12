"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function FestivalEntry() {
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);
  const router = useRouter();
  return (
    <form
      className="hero-form"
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
        <span>Linkul sau codul festivalului</span>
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
          placeholder="ex. festivalul-meu"
          required
        />
      </label>
      <p>Alege festivalul pentru a găsi fotografiile în care apari. Nu ai nevoie de cont.</p>
      <button className="button" type="submit" name="action" value="selfie">
        Încarcă un selfie
      </button>
      <button className="button outline" type="submit" name="action" value="festival">
        Deschide festivalul <span aria-hidden="true">↗</span>
      </button>
      {invalid && (
        <p className="entry-error" id="festival-entry-error" role="alert">
          Verifică linkul primit de la organizator.
        </p>
      )}
    </form>
  );
}
