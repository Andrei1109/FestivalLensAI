import { randomUUID } from "node:crypto";
import { z } from "zod";
import { metadata, storage } from "@/infrastructure/services";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { writeAudit } from "@/shared/audit/audit";
import { getEnv } from "@/shared/config/env";
import type { StorageObjectRef } from "@/shared/contracts/storage";
import { mapDbError, must } from "@/shared/database/errors";
import { AppError, errors } from "@/shared/errors/app-error";
import type { BrandActor } from "./access";

/** BRAND-01..07 — brands, festival assignment, brand zones, members and reference assets. */

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .min(2)
  .max(80);
const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(500)
  .refine((u) => !/\s/.test(u), "No whitespace.");

export const createBrandSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug,
  description: z.string().trim().max(3000).optional(),
  websiteUrl: httpsUrl.optional(),
});

export const updateBrandSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(3000).nullable(),
    websiteUrl: httpsUrl.nullable(),
    logoAssetId: z.uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field.");

export const festivalBrandStatusSchema = z.object({ status: z.enum(["ACTIVE", "INACTIVE", "REVOKED"]) });
export const brandZonesSchema = z.object({ zoneIds: z.array(z.uuid()).max(50) });

const BRAND_COLUMNS =
  "id, name, slug, description, website_url, logo_asset_id, status, created_at, updated_at";

type BrandRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  website_url: string | null;
  logo_asset_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};
const toBrand = (b: BrandRow) => ({
  id: b.id,
  name: b.name,
  slug: b.slug,
  description: b.description,
  websiteUrl: b.website_url,
  logoAssetId: b.logo_asset_id,
  status: b.status,
  createdAt: b.created_at,
  updatedAt: b.updated_at,
});

// ---------------------------------------------------------------- organizer side

export async function createFestivalBrand(
  token: string,
  festivalId: string,
  input: z.infer<typeof createBrandSchema>,
) {
  const { data, error } = await userDb(token).rpc("create_festival_brand", {
    p_festival_id: festivalId,
    p_name: input.name,
    p_slug: input.slug,
    ...(input.description ? { p_description: input.description } : {}),
    ...(input.websiteUrl ? { p_website_url: input.websiteUrl } : {}),
  });
  if (error) {
    if (error.code === "23505") throw errors.conflict("A brand with this slug already exists.");
    throw mapDbError(error, "Festival");
  }
  return getBrand(token, data);
}

export async function listFestivalBrands(token: string, festivalId: string) {
  const rows = must(
    await userDb(token)
      .from("festival_brands")
      .select(`status, created_at, brands!inner(${BRAND_COLUMNS})`)
      .eq("festival_id", festivalId)
      .order("created_at"),
  );
  return rows.map((r) => ({ ...toBrand(r.brands), festivalStatus: r.status, assignedAt: r.created_at }));
}

export async function setFestivalBrandStatus(
  token: string,
  festivalId: string,
  brandId: string,
  status: "ACTIVE" | "INACTIVE" | "REVOKED",
) {
  const { error } = await userDb(token).rpc("set_festival_brand_status", {
    p_festival_id: festivalId,
    p_brand_id: brandId,
    p_status: status,
  });
  if (error) throw mapDbError(error, error.code === "23503" ? "Brand" : "Festival");
  return { brandId, festivalId, status };
}

/** BRAND-05 — zones in which the brand's challenges may be located (organizer-managed). */
export async function setBrandZones(festivalId: string, brandId: string, zoneIds: string[], actorId: string) {
  const db = serviceDb();
  must(
    await db
      .from("festival_brands")
      .select("id")
      .eq("festival_id", festivalId)
      .eq("brand_id", brandId)
      .maybeSingle(),
    "Brand",
  );
  const unique = [...new Set(zoneIds)];
  if (unique.length > 0) {
    const { data: zones } = await db
      .from("festival_zones")
      .select("id")
      .eq("festival_id", festivalId)
      .is("archived_at", null)
      .in("id", unique);
    if ((zones ?? []).length !== unique.length) {
      throw errors.validation([
        { path: "zoneIds", message: "Every zone must be an active zone of this festival." },
      ]);
    }
  }
  const del = await db
    .from("brand_zone_associations")
    .delete()
    .eq("festival_id", festivalId)
    .eq("brand_id", brandId);
  if (del.error) throw mapDbError(del.error, "Brand");
  if (unique.length > 0) {
    const ins = await db.from("brand_zone_associations").insert(
      unique.map((zoneId) => ({
        festival_id: festivalId,
        brand_id: brandId,
        zone_id: zoneId,
        created_by: actorId,
      })),
    );
    if (ins.error) throw mapDbError(ins.error, "Brand");
  }
  await writeAudit({
    actorType: "user",
    actorUserId: actorId,
    festivalId,
    action: "brand.zones_changed",
    resourceType: "brand",
    resourceId: brandId,
    metadata: { zones: unique.length },
  });
  return listBrandZones(festivalId, brandId);
}

export async function listBrandZones(festivalId: string, brandId: string) {
  const rows = must(
    await serviceDb()
      .from("brand_zone_associations")
      .select("zone_id, festival_zones!inner(name, kind)")
      .eq("festival_id", festivalId)
      .eq("brand_id", brandId),
  );
  return rows.map((r) => ({ zoneId: r.zone_id, name: r.festival_zones.name, kind: r.festival_zones.kind }));
}

// ---------------------------------------------------------------- brand side

export async function listMyBrands(userId: string) {
  const rows = must(
    await serviceDb()
      .from("brand_memberships")
      .select(`role, brands!inner(${BRAND_COLUMNS})`)
      .eq("user_id", userId)
      .eq("status", "ACTIVE")
      .eq("brands.status", "ACTIVE"),
  );
  return rows.map((r) => ({ ...toBrand(r.brands), myRole: r.role }));
}

export async function getBrand(token: string, brandId: string) {
  const db = userDb(token);
  const brand = must(await db.from("brands").select(BRAND_COLUMNS).eq("id", brandId).maybeSingle(), "Brand");
  const links = must(await db.from("festival_brands").select("festival_id, status").eq("brand_id", brandId));
  // Festival names are public-ish metadata; brand members are not festival members, so read them as service.
  const { data: fests } = await serviceDb()
    .from("festivals")
    .select("id, name, slug")
    .in(
      "id",
      links.map((l) => l.festival_id),
    );
  const byId = new Map((fests ?? []).map((f) => [f.id, f]));
  return {
    ...toBrand(brand),
    festivals: links.map((f) => ({
      festivalId: f.festival_id,
      status: f.status,
      name: byId.get(f.festival_id)?.name ?? null,
      slug: byId.get(f.festival_id)?.slug ?? null,
    })),
  };
}

export async function updateBrand(token: string, brandId: string, input: z.infer<typeof updateBrandSchema>) {
  const patch: {
    name?: string;
    description?: string | null;
    website_url?: string | null;
    logo_asset_id?: string | null;
  } = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.websiteUrl !== undefined) patch.website_url = input.websiteUrl;
  if (input.logoAssetId !== undefined) {
    if (input.logoAssetId !== null) {
      const asset = await serviceDb()
        .from("brand_assets")
        .select("status, kind")
        .eq("id", input.logoAssetId)
        .eq("brand_id", brandId)
        .is("deleted_at", null)
        .maybeSingle();
      if (asset.data?.status !== "READY") {
        throw errors.validation([
          { path: "logoAssetId", message: "The logo must be a READY asset of this brand." },
        ]);
      }
    }
    patch.logo_asset_id = input.logoAssetId;
  }
  const { data, error } = await userDb(token).from("brands").update(patch).eq("id", brandId).select("id");
  if (error) throw mapDbError(error, "Brand");
  if (data.length === 0) throw errors.notFound("Brand");
  return getBrand(token, brandId);
}

// ---------------------------------------------------------------- members

export async function listBrandMembers(brandId: string) {
  const rows = must(
    await serviceDb()
      .from("brand_memberships")
      .select(
        "id, user_id, role, status, created_at, revoked_at, profiles!brand_memberships_user_id_fkey(display_name)",
      )
      .eq("brand_id", brandId)
      .order("created_at"),
  );
  return rows.map((m) => ({
    memberId: m.id,
    userId: m.user_id,
    displayName: m.profiles.display_name,
    role: m.role,
    status: m.status,
    createdAt: m.created_at,
    revokedAt: m.revoked_at,
  }));
}

/** Who may invite whom: organizers and owners any role; managers only staff. */
export function canInvite(actor: BrandActor, role: "OWNER" | "MANAGER" | "STAFF") {
  if (actor === "ORGANIZER" || actor === "OWNER") return true;
  return actor === "MANAGER" && role === "STAFF";
}

export async function revokeBrandMember(
  brandId: string,
  memberId: string,
  actor: { userId: string; role: BrandActor },
) {
  const db = serviceDb();
  const member = must(
    await db
      .from("brand_memberships")
      .select("id, user_id, role, status")
      .eq("id", memberId)
      .eq("brand_id", brandId)
      .maybeSingle(),
    "Member",
  );
  if (member.status === "REVOKED") return;
  if (actor.role === "MANAGER" && member.role !== "STAFF") throw errors.forbidden();
  if (member.role === "OWNER") {
    const { count } = await db
      .from("brand_memberships")
      .select("id", { count: "exact", head: true })
      .eq("brand_id", brandId)
      .eq("role", "OWNER")
      .eq("status", "ACTIVE");
    if ((count ?? 0) <= 1) throw errors.conflict("The last owner of a brand cannot be removed.");
  }
  const { error } = await db
    .from("brand_memberships")
    .update({ status: "REVOKED", revoked_at: new Date().toISOString() })
    .eq("id", memberId);
  if (error) throw mapDbError(error, "Member");
  await writeAudit({
    actorType: "user",
    actorUserId: actor.userId,
    festivalId: null,
    action: "brand.member_revoked",
    resourceType: "brand_membership",
    resourceId: memberId,
    metadata: { brand_id: brandId, role: member.role },
  });
}

// ---------------------------------------------------------------- assets (BRAND-04)

export const ASSET_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const ASSET_MAX_BYTES = 10 * 1024 * 1024;

export const initAssetSchema = z.object({
  kind: z.enum(["LOGO", "PRODUCT_REFERENCE", "BOOTH_REFERENCE", "CHALLENGE_REFERENCE"]),
  label: z.string().trim().max(120).optional(),
  contentType: z.enum(ASSET_CONTENT_TYPES),
  sizeBytes: z.number().int().positive(),
});

export const assetRef = (brandId: string, assetId: string): StorageObjectRef => ({
  area: "brand-assets",
  key: `brands/${brandId}/assets/${assetId}`,
});

type AssetRow = {
  id: string;
  kind: string;
  label: string | null;
  declared_content_type: string;
  status: string;
  created_at: string;
};
const toAsset = (a: AssetRow) => ({
  assetId: a.id,
  kind: a.kind,
  label: a.label,
  contentType: a.declared_content_type,
  status: a.status,
  createdAt: a.created_at,
});

export async function initAssetUpload(
  brandId: string,
  userId: string,
  input: z.infer<typeof initAssetSchema>,
) {
  if (input.sizeBytes > ASSET_MAX_BYTES) {
    throw new AppError("PAYLOAD_TOO_LARGE", "Brand assets are limited to 10 MiB.");
  }
  const id = randomUUID();
  const ref = assetRef(brandId, id);
  const { error } = await serviceDb()
    .from("brand_assets")
    .insert({
      id,
      brand_id: brandId,
      kind: input.kind,
      label: input.label ?? null,
      storage_key: ref.key,
      declared_content_type: input.contentType,
      declared_size_bytes: input.sizeBytes,
      created_by: userId,
    });
  if (error) throw mapDbError(error, "Brand asset");
  const auth = await storage().createUploadAuthorization({
    object: ref,
    maxBytes: ASSET_MAX_BYTES,
    allowedContentTypes: ASSET_CONTENT_TYPES,
  });
  return {
    assetId: id,
    status: "PENDING_UPLOAD",
    upload: {
      method: "PUT",
      url: auth.uploadUrl,
      headers: { "content-type": input.contentType, "x-upsert": "false" },
      maxBytes: ASSET_MAX_BYTES,
    },
    expiresAt: auth.expiresAt.toISOString(),
  };
}

async function loadAsset(brandId: string, assetId: string) {
  return must(
    await serviceDb()
      .from("brand_assets")
      .select("id, kind, label, declared_content_type, status, created_at")
      .eq("id", assetId)
      .eq("brand_id", brandId)
      .is("deleted_at", null)
      .maybeSingle(),
    "Brand asset",
  );
}

/** Verifies the uploaded bytes (real image, size and pixel limits) and marks the asset READY or REJECTED. */
export async function completeAssetUpload(brandId: string, assetId: string) {
  const asset = await loadAsset(brandId, assetId);
  if (asset.status !== "PENDING_UPLOAD") return toAsset(asset);
  const ref = assetRef(brandId, assetId);
  const object = await storage().verifyUploadedObject(ref);
  if (!object) throw new AppError("CONFLICT", "The file has not been uploaded yet.");
  let status: "READY" | "REJECTED" = "REJECTED";
  if (object.sizeBytes > 0 && object.sizeBytes <= ASSET_MAX_BYTES) {
    const bytes = await storage().readObject(ref, { maxBytes: ASSET_MAX_BYTES });
    const check = await metadata().validateImageFile(bytes, {
      maxBytes: ASSET_MAX_BYTES,
      maxPixels: getEnv().IMAGE_MAX_PIXELS,
    });
    if (check.ok) status = "READY";
  }
  if (status === "REJECTED") await storage().deleteObjects([ref]);
  const { error } = await serviceDb().from("brand_assets").update({ status }).eq("id", assetId);
  if (error) throw mapDbError(error, "Brand asset");
  return { ...toAsset(asset), status };
}

export async function listAssets(brandId: string) {
  const rows = must(
    await serviceDb()
      .from("brand_assets")
      .select("id, kind, label, declared_content_type, status, created_at")
      .eq("brand_id", brandId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200),
  );
  const ready = rows.filter((r) => r.status === "READY");
  const urls = await storage().createTemporaryAccessUrls(
    ready.map((r) => assetRef(brandId, r.id)),
    300,
  );
  const byId = new Map(ready.map((r, i) => [r.id, urls[i]?.url ?? null]));
  return rows.map((r) => ({ ...toAsset(r), url: byId.get(r.id) ?? null }));
}

/** Soft delete. Assets used by a challenge that can still receive submissions are kept. */
export async function deleteAsset(brandId: string, assetId: string) {
  await loadAsset(brandId, assetId);
  const db = serviceDb();
  const { data: uses } = await db
    .from("challenge_reference_assets")
    .select("version_id, challenge_versions!inner(challenges!inner(status, current_version_id))")
    .eq("brand_asset_id", assetId);
  const inUse = (uses ?? []).some(
    (u) =>
      u.challenge_versions.challenges.current_version_id === u.version_id &&
      !["ENDED", "ARCHIVED"].includes(u.challenge_versions.challenges.status),
  );
  if (inUse) throw errors.conflict("The asset is used by an open challenge.");
  const { data: logo } = await db.from("brands").select("logo_asset_id").eq("id", brandId).single();
  if (logo?.logo_asset_id === assetId)
    await db.from("brands").update({ logo_asset_id: null }).eq("id", brandId);
  const { error } = await db
    .from("brand_assets")
    .update({ status: "DELETED", deleted_at: new Date().toISOString() })
    .eq("id", assetId);
  if (error) throw mapDbError(error, "Brand asset");
  await storage().deleteObjects([assetRef(brandId, assetId)]);
}
