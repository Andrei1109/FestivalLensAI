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
        router.push(`/f/${encodeURIComponent(value.toLowerCase())}`);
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
      <button className="button">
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
