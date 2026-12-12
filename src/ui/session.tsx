"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { z } from "zod";
import { ApiError, mutation, request } from "./http";

const tokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: z.string().nullable(),
  user: z.object({ id: z.string() }),
});
export type Tokens = z.infer<typeof tokensSchema>;
export interface Account {
  id: string;
  email: string | null;
  displayName: string | null;
  isPlatformAdmin: boolean;
  festivalRoles: { festivalId: string; role: string }[];
  brandRoles: { brandId: string; role: string }[];
  artistIds: string[];
}
interface Session {
  ready: boolean;
  identity: string | null;
  save: (value: Tokens | null) => void;
  call: <T>(path: string, init?: RequestInit) => Promise<T>;
  logout: () => Promise<void>;
}
const Context = createContext<Session | null>(null);
const storageKey = "festivallens.account";

function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState<string | null>(null);
  const current = useRef<Tokens | null>(null);
  const pending = useRef<Promise<Tokens | null> | null>(null);
  const cache = useQueryClient();
  const save = useCallback(
    (value: Tokens | null) => {
      const previousIdentity = current.current?.user.id;
      current.current = value;
      if (previousIdentity && previousIdentity !== value?.user.id) {
        cache.removeQueries({ predicate: (query) => query.queryKey.includes(previousIdentity) });
      }
      setIdentity(value?.user.id ?? null);
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    },
    [cache],
  );
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      save(tokensSchema.safeParse(stored).data ?? null);
    } catch {
      save(null);
    }
    setReady(true);
  }, [save]);
  const renew = useCallback(async () => {
    if (pending.current) return pending.current;
    const snapshot = current.current;
    if (!snapshot) return null;
    pending.current = request<Tokens>(
      "/auth/refresh",
      mutation("POST", { refreshToken: snapshot.refreshToken }),
    )
      .then((next) => {
        if (current.current === snapshot) save(next);
        return current.current;
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401 && current.current === snapshot) save(null);
        throw error;
      })
      .finally(() => {
        pending.current = null;
      });
    return pending.current;
  }, [save]);
  const call = useCallback(
    async <T,>(path: string, init?: RequestInit) => {
      let value = current.current;
      if (value?.expiresAt && Date.parse(value.expiresAt) - Date.now() < 30_000) value = await renew();
      if (!value) throw new ApiError("Autentifică-te pentru a continua.", 401);
      try {
        return await request<T>(path, init, value.accessToken);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401 || (init?.method && init.method !== "GET"))
          throw error;
        const updated = current.current?.accessToken === value.accessToken ? await renew() : current.current;
        if (!updated) throw error;
        return request<T>(path, init, updated.accessToken);
      }
    },
    [renew],
  );
  const logout = useCallback(async () => {
    try {
      await call("/auth/logout", mutation("POST"));
    } finally {
      save(null);
    }
  }, [call, save]);
  const session = useMemo(
    () => ({ ready, identity, save, call, logout }),
    [ready, identity, save, call, logout],
  );
  return <Context.Provider value={session}>{children}</Context.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5000 } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error("Session provider missing");
  return session;
}
