-- CORE-03 — Initial PostgreSQL extensions.
-- Owner: Developer 1. Extensions live in the `extensions` schema (Supabase convention),
-- never in `public`, so they are not exposed through the Data API.

create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- Private schema for helper functions and internals. Not exposed through the Data API
-- (it is not listed in supabase config `api.schemas`).
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anon, service_role;

comment on schema private is
  'FestivalLens internals: RLS helper functions and triggers. Not exposed via PostgREST.';
