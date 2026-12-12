import { expect, test } from "vitest";
import { unzipSync } from "fflate";
import { makeArchive } from "@/ui/fan/archive";

test("selected photos retain their order and original bytes across ZIP chunk boundaries", async () => {
  const files = [12, 524288, 1032100].map(
    (length, i) => new File([new Uint8Array(length).fill(17 + i)], "photo-" + String(i) + ".jpg"),
  );
  const archive = await makeArchive(files, new AbortController().signal);
  expect(archive.type).toBe("application/zip");
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect(Object.keys(entries)).toEqual(files.map((f) => f.name));
  for (const f of files)
    expect(Buffer.from(entries[f.name] ?? []).equals(Buffer.from(await f.arrayBuffer()))).toBe(true);
});
