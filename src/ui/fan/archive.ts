import { mutation } from "../http";
import type { Caller } from "../festival";

// Scope signed URLs and completed transfers to one mounted selection.
export function selectionFiles(call: Caller, path: string, ids: string[], signal: AbortSignal) {
  type Ticket = { url: string; expiresAt: string };
  const tickets = new Map<string, Promise<Ticket>>();
  const files = new Map<string, File>();
  function sign(id: string) {
    const pending = tickets.get(id);
    if (pending) return pending;
    const ticket = call<Ticket>(path + "/" + id + "/download", { ...mutation("POST"), signal });
    tickets.set(id, ticket);
    void ticket.catch(() => {
      tickets.delete(id);
    });
    return ticket;
  }
  async function get(id: string, n: number) {
    const cached = files.get(id);
    if (cached) return cached;
    let ticket = await sign(id);
    if (Date.parse(ticket.expiresAt) < Date.now() + 5000) {
      tickets.delete(id);
      ticket = await sign(id);
    }
    const response = await fetch(ticket.url, {
      signal,
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) {
      tickets.delete(id);
      throw new Error("Download interrupted. Try again to resume.");
    }
    const blob = await response.blob();
    if (!blob.size || !blob.type.startsWith("image/")) throw new Error("Photo unavailable. Try again.");
    const file = new File([blob], "festival-photo-" + String(n + 1).padStart(3, "0") + ".jpg", {
      type: blob.type,
    });
    files.set(id, file);
    return file;
  }
  return {
    prepare() {
      for (const id of ids.slice(0, 3)) void sign(id);
      void import("fflate").catch(() => undefined);
    },
    async collect(progress: (count: number) => void) {
      const result: File[] = [];
      let next = 0,
        done = 0;
      const worker = async () => {
        while (next < ids.length) {
          const index = next++;
          const id = ids[index];
          if (!id) break;
          try {
            result[index] = await get(id, index);
            progress(++done);
          } catch (error) {
            next = ids.length;
            throw error;
          }
        }
      };
      const workers = await Promise.allSettled(Array.from({ length: Math.min(3, ids.length) }, worker));
      for (const worker of workers) if (worker.status === "rejected") throw worker.reason;
      return result;
    },
  };
}

// JPEGs are already compressed. Feed the ZIP writer in chunks to avoid
// allocating another full-size array for the entire selection on phones.
export async function makeArchive(files: File[], signal: AbortSignal) {
  const { Zip, ZipPassThrough } = await import("fflate");
  const chunks: Blob[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    chunks.push(new Blob([new Uint8Array(data)]));
  });
  try {
    for (const file of files) {
      const entry = new ZipPassThrough(file.name);
      zip.add(entry);
      for (let start = 0; start < file.size; start += 524288) {
        signal.throwIfAborted();
        const end = start + 524288;
        entry.push(new Uint8Array(await file.slice(start, end).arrayBuffer()), end >= file.size);
      }
    }
    zip.end();
    return new Blob(chunks, { type: "application/zip" });
  } finally {
    zip.terminate();
  }
}
