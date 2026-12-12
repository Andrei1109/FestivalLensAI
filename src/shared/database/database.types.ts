
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {

  "public": {
          Tables: {
            "ai_usage_logs": {
                  Row: {
                    "brand_id": string | null,"challenge_id": string | null,"correlation_id": string | null,"created_at": string,"currency": string,"duration_ms": number | null,"error_category": string | null,"estimated_cost": number | null,"festival_id": string | null,"id": string,"input_units": number | null,"model": string | null,"operation": string,"output_units": number | null,"photo_id": string | null,"pricing_version": string | null,"provider": string,"purpose": string,"request_id": string | null,"status": string,"submission_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id"?: string | null,"challenge_id"?: string | null,"correlation_id"?: string | null,"created_at"?: string,"currency"?: string,"duration_ms"?: number | null,"error_category"?: string | null,"estimated_cost"?: number | null,"festival_id"?: string | null,"id"?: string,"input_units"?: number | null,"model"?: string | null,"operation": string,"output_units"?: number | null,"photo_id"?: string | null,"pricing_version"?: string | null,"provider": string,"purpose": string,"request_id"?: string | null,"status": string,"submission_id"?: string | null
                  }
                  Update: {
                    "brand_id"?: string | null,"challenge_id"?: string | null,"correlation_id"?: string | null,"created_at"?: string,"currency"?: string,"duration_ms"?: number | null,"error_category"?: string | null,"estimated_cost"?: number | null,"festival_id"?: string | null,"id"?: string,"input_units"?: number | null,"model"?: string | null,"operation"?: string,"output_units"?: number | null,"photo_id"?: string | null,"pricing_version"?: string | null,"provider"?: string,"purpose"?: string,"request_id"?: string | null,"status"?: string,"submission_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_logs_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_logs_challenge_id_fkey"
      columns: ["challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_logs_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_logs_photo_id_fkey"
      columns: ["photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_logs_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "challenge_submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"artist_accounts": {
                  Row: {
                    "artist_id": string,"created_at": string,"id": string,"status": Database["public"]['Enums']["assignment_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id": string,"created_at"?: string,"id"?: string,"status"?: Database["public"]['Enums']["assignment_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "artist_id"?: string,"created_at"?: string,"id"?: string,"status"?: Database["public"]['Enums']["assignment_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "artist_accounts_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artist_accounts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"artist_photo_associations": {
                  Row: {
                    "artist_id": string,"confidence": string,"created_at": string,"festival_id": string,"id": string,"performance_id": string,"photo_id": string,"stage_match": boolean,"time_match": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id": string,"confidence": string,"created_at"?: string,"festival_id": string,"id"?: string,"performance_id": string,"photo_id": string,"stage_match": boolean,"time_match": boolean
                  }
                  Update: {
                    "artist_id"?: string,"confidence"?: string,"created_at"?: string,"festival_id"?: string,"id"?: string,"performance_id"?: string,"photo_id"?: string,"stage_match"?: boolean,"time_match"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "artist_photo_associations_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artist_photo_associations_performance_id_fkey"
      columns: ["performance_id"]
isOneToOne: false
      referencedRelation: "performances"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artist_photo_associations_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"artist_photo_favorites": {
                  Row: {
                    "artist_id": string,"created_at": string,"created_by": string | null,"festival_id": string,"photo_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id": string,"created_at"?: string,"created_by"?: string | null,"festival_id": string,"photo_id": string
                  }
                  Update: {
                    "artist_id"?: string,"created_at"?: string,"created_by"?: string | null,"festival_id"?: string,"photo_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "artist_photo_favorites_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artist_photo_favorites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artist_photo_favorites_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artist_photo_favorites_photo_id_fkey"
      columns: ["photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["id"]
    }
                  ]
                },"artists": {
                  Row: {
                    "archived_at": string | null,"bio": string | null,"created_at": string,"created_by": string | null,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"bio"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"bio"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "artists_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_type": string,"actor_user_id": string | null,"correlation_id": string | null,"festival_id": string | null,"id": number,"metadata": NonNullable<Json>,"occurred_at": string,"resource_id": string | null,"resource_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_type": string,"actor_user_id"?: string | null,"correlation_id"?: string | null,"festival_id"?: string | null,"id"?: never,"metadata"?: NonNullable<Json>,"occurred_at"?: string,"resource_id"?: string | null,"resource_type": string
                  }
                  Update: {
                    "action"?: string,"actor_type"?: string,"actor_user_id"?: string | null,"correlation_id"?: string | null,"festival_id"?: string | null,"id"?: never,"metadata"?: NonNullable<Json>,"occurred_at"?: string,"resource_id"?: string | null,"resource_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_user_id_fkey"
      columns: ["actor_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_logs_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_assets": {
                  Row: {
                    "brand_id": string,"created_at": string,"created_by": string | null,"declared_content_type": string,"declared_size_bytes": number,"deleted_at": string | null,"id": string,"kind": Database["public"]['Enums']["brand_asset_kind"],"label": string | null,"status": string,"storage_key": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"created_by"?: string | null,"declared_content_type": string,"declared_size_bytes": number,"deleted_at"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["brand_asset_kind"],"label"?: string | null,"status"?: string,"storage_key": string,"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"created_by"?: string | null,"declared_content_type"?: string,"declared_size_bytes"?: number,"deleted_at"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["brand_asset_kind"],"label"?: string | null,"status"?: string,"storage_key"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_assets_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_assets_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_exports": {
                  Row: {
                    "brand_id": string,"challenge_id": string | null,"completed_at": string | null,"created_at": string,"error_code": string | null,"expires_at": string | null,"festival_id": string,"file_keys": (string)[],"id": string,"item_count": number | null,"kind": string,"params": NonNullable<Json>,"requested_by": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"challenge_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"error_code"?: string | null,"expires_at"?: string | null,"festival_id": string,"file_keys"?: (string)[],"id"?: string,"item_count"?: number | null,"kind": string,"params"?: NonNullable<Json>,"requested_by"?: string | null,"status"?: string
                  }
                  Update: {
                    "brand_id"?: string,"challenge_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"error_code"?: string | null,"expires_at"?: string | null,"festival_id"?: string,"file_keys"?: (string)[],"id"?: string,"item_count"?: number | null,"kind"?: string,"params"?: NonNullable<Json>,"requested_by"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_exports_brand_fk"
      columns: ["festival_id","brand_id"]
isOneToOne: false
      referencedRelation: "festival_brands"
      referencedColumns: ["festival_id","brand_id"]
    },{
      foreignKeyName: "brand_exports_challenge_id_fkey"
      columns: ["challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_exports_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_memberships": {
                  Row: {
                    "brand_id": string,"created_at": string,"granted_by": string | null,"id": string,"revoked_at": string | null,"role": Database["public"]['Enums']["brand_role"],"status": Database["public"]['Enums']["membership_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"granted_by"?: string | null,"id"?: string,"revoked_at"?: string | null,"role": Database["public"]['Enums']["brand_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"granted_by"?: string | null,"id"?: string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["brand_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_memberships_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_memberships_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_zone_associations": {
                  Row: {
                    "brand_id": string,"created_at": string,"created_by": string | null,"festival_id": string,"zone_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"created_by"?: string | null,"festival_id": string,"zone_id": string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"created_by"?: string | null,"festival_id"?: string,"zone_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_zone_associations_brand_fk"
      columns: ["festival_id","brand_id"]
isOneToOne: false
      referencedRelation: "festival_brands"
      referencedColumns: ["festival_id","brand_id"]
    },{
      foreignKeyName: "brand_zone_associations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_zone_associations_zone_fk"
      columns: ["festival_id","zone_id"]
isOneToOne: false
      referencedRelation: "festival_zones"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"brands": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"logo_asset_id": string | null,"name": string,"slug": string,"status": string,"updated_at": string,"website_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"logo_asset_id"?: string | null,"name": string,"slug": string,"status"?: string,"updated_at"?: string,"website_url"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"logo_asset_id"?: string | null,"name"?: string,"slug"?: string,"status"?: string,"updated_at"?: string,"website_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "brands_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brands_logo_fk"
      columns: ["id","logo_asset_id"]
isOneToOne: false
      referencedRelation: "brand_assets"
      referencedColumns: ["brand_id","id"]
    }
                  ]
                },"challenge_reference_assets": {
                  Row: {
                    "brand_asset_id": string,"brand_id": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_asset_id": string,"brand_id": string,"version_id": string
                  }
                  Update: {
                    "brand_asset_id"?: string,"brand_id"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenge_reference_assets_asset_fk"
      columns: ["brand_id","brand_asset_id"]
isOneToOne: false
      referencedRelation: "brand_assets"
      referencedColumns: ["brand_id","id"]
    },{
      foreignKeyName: "challenge_reference_assets_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "challenge_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"challenge_submission_review_events": {
                  Row: {
                    "challenge_version_id": string,"created_at": string,"festival_id": string,"from_status": Database["public"]['Enums']["submission_validation_status"],"id": number,"reason": string | null,"reviewer_user_id": string | null,"submission_id": string,"to_status": Database["public"]['Enums']["submission_validation_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "challenge_version_id": string,"created_at"?: string,"festival_id": string,"from_status": Database["public"]['Enums']["submission_validation_status"],"id"?: never,"reason"?: string | null,"reviewer_user_id"?: string | null,"submission_id": string,"to_status": Database["public"]['Enums']["submission_validation_status"]
                  }
                  Update: {
                    "challenge_version_id"?: string,"created_at"?: string,"festival_id"?: string,"from_status"?: Database["public"]['Enums']["submission_validation_status"],"id"?: never,"reason"?: string | null,"reviewer_user_id"?: string | null,"submission_id"?: string,"to_status"?: Database["public"]['Enums']["submission_validation_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenge_submission_review_events_reviewer_user_id_fkey"
      columns: ["reviewer_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenge_submission_review_events_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "challenge_submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"challenge_submission_rule_results": {
                  Row: {
                    "category": string,"confidence": number | null,"created_at": string,"reason_code": string | null,"required": boolean,"result": string,"rule_id": string,"rule_type": string,"submission_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"confidence"?: number | null,"created_at"?: string,"reason_code"?: string | null,"required"?: boolean,"result": string,"rule_id": string,"rule_type": string,"submission_id": string
                  }
                  Update: {
                    "category"?: string,"confidence"?: number | null,"created_at"?: string,"reason_code"?: string | null,"required"?: boolean,"result"?: string,"rule_id"?: string,"rule_type"?: string,"submission_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenge_submission_rule_results_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "challenge_submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"challenge_submissions": {
                  Row: {
                    "age_confirmed": boolean,"boundary_id": string | null,"boundary_revision": string | null,"brand_id": string,"capture_time_kind": string | null,"captured_at": string | null,"challenge_id": string,"challenge_version_id": string,"content_hash": string | null,"created_at": string,"declared_content_type": string,"declared_size_bytes": number,"festival_id": string,"gps": unknown,"id": string,"idempotency_key": string,"location_checked_at": string | null,"matched_zone_ids": (string)[],"moderation_status": Database["public"]['Enums']["submission_moderation_status"],"processing_stage": string | null,"processing_status": Database["public"]['Enums']["photo_processing_status"],"reason_codes": (string)[],"reward_status": Database["public"]['Enums']["submission_reward_status"],"risk_flags": (string)[],"sponsor_access_revoked_at": string | null,"sponsor_photo_access_consent": boolean,"storage_key": string,"submitted_at": string | null,"terms_version": string,"updated_at": string,"upload_expires_at": string,"user_id": string,"validated_at": string | null,"validation_status": Database["public"]['Enums']["submission_validation_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "age_confirmed"?: boolean,"boundary_id"?: string | null,"boundary_revision"?: string | null,"brand_id": string,"capture_time_kind"?: string | null,"captured_at"?: string | null,"challenge_id": string,"challenge_version_id": string,"content_hash"?: string | null,"created_at"?: string,"declared_content_type": string,"declared_size_bytes": number,"festival_id": string,"gps"?: unknown,"id"?: string,"idempotency_key": string,"location_checked_at"?: string | null,"matched_zone_ids"?: (string)[],"moderation_status"?: Database["public"]['Enums']["submission_moderation_status"],"processing_stage"?: string | null,"processing_status"?: Database["public"]['Enums']["photo_processing_status"],"reason_codes"?: (string)[],"reward_status"?: Database["public"]['Enums']["submission_reward_status"],"risk_flags"?: (string)[],"sponsor_access_revoked_at"?: string | null,"sponsor_photo_access_consent"?: boolean,"storage_key": string,"submitted_at"?: string | null,"terms_version": string,"updated_at"?: string,"upload_expires_at": string,"user_id": string,"validated_at"?: string | null,"validation_status"?: Database["public"]['Enums']["submission_validation_status"]
                  }
                  Update: {
                    "age_confirmed"?: boolean,"boundary_id"?: string | null,"boundary_revision"?: string | null,"brand_id"?: string,"capture_time_kind"?: string | null,"captured_at"?: string | null,"challenge_id"?: string,"challenge_version_id"?: string,"content_hash"?: string | null,"created_at"?: string,"declared_content_type"?: string,"declared_size_bytes"?: number,"festival_id"?: string,"gps"?: unknown,"id"?: string,"idempotency_key"?: string,"location_checked_at"?: string | null,"matched_zone_ids"?: (string)[],"moderation_status"?: Database["public"]['Enums']["submission_moderation_status"],"processing_stage"?: string | null,"processing_status"?: Database["public"]['Enums']["photo_processing_status"],"reason_codes"?: (string)[],"reward_status"?: Database["public"]['Enums']["submission_reward_status"],"risk_flags"?: (string)[],"sponsor_access_revoked_at"?: string | null,"sponsor_photo_access_consent"?: boolean,"storage_key"?: string,"submitted_at"?: string | null,"terms_version"?: string,"updated_at"?: string,"upload_expires_at"?: string,"user_id"?: string,"validated_at"?: string | null,"validation_status"?: Database["public"]['Enums']["submission_validation_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenge_submissions_scope_fk"
      columns: ["festival_id","brand_id","challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["festival_id","brand_id","id"]
    },{
      foreignKeyName: "challenge_submissions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenge_submissions_version_fk"
      columns: ["challenge_id","challenge_version_id"]
isOneToOne: false
      referencedRelation: "challenge_versions"
      referencedColumns: ["challenge_id","id"]
    }
                  ]
                },"challenge_templates": {
                  Row: {
                    "active": boolean,"created_at": string,"default_rules": NonNullable<Json>,"description": string,"display_name": string,"id": string,"required_rule_types": (string)[],"schema_version": number,"supported_rule_types": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"default_rules"?: NonNullable<Json>,"description": string,"display_name": string,"id": string,"required_rule_types"?: (string)[],"schema_version"?: number,"supported_rule_types": (string)[]
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"default_rules"?: NonNullable<Json>,"description"?: string,"display_name"?: string,"id"?: string,"required_rule_types"?: (string)[],"schema_version"?: number,"supported_rule_types"?: (string)[]
                  }
                  Relationships: [

                  ]
                },"challenge_version_zones": {
                  Row: {
                    "festival_id": string,"version_id": string,"zone_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "festival_id": string,"version_id": string,"zone_id": string
                  }
                  Update: {
                    "festival_id"?: string,"version_id"?: string,"zone_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenge_version_zones_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "challenge_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenge_version_zones_zone_fk"
      columns: ["festival_id","zone_id"]
isOneToOne: false
      referencedRelation: "festival_zones"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"challenge_versions": {
                  Row: {
                    "challenge_id": string,"created_at": string,"created_by": string | null,"id": string,"locked_at": string | null,"rules": NonNullable<Json>,"schema_version": number,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "challenge_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"locked_at"?: string | null,"rules": NonNullable<Json>,"schema_version"?: number,"version": number
                  }
                  Update: {
                    "challenge_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"locked_at"?: string | null,"rules"?: NonNullable<Json>,"schema_version"?: number,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenge_versions_challenge_id_fkey"
      columns: ["challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenge_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"challenges": {
                  Row: {
                    "brand_id": string,"created_at": string,"created_by": string | null,"current_version_id": string | null,"description": string,"ends_at": string,"festival_id": string,"gps_policy": string,"id": string,"instructions": string | null,"max_attempts_per_user": number,"max_rewards_per_user": number,"max_winners": number | null,"published_at": string | null,"requires_age_confirmation": boolean,"slug": string,"starts_at": string,"status": Database["public"]['Enums']["challenge_status"],"template_id": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description": string,"ends_at": string,"festival_id": string,"gps_policy"?: string,"id"?: string,"instructions"?: string | null,"max_attempts_per_user"?: number,"max_rewards_per_user"?: number,"max_winners"?: number | null,"published_at"?: string | null,"requires_age_confirmation"?: boolean,"slug": string,"starts_at": string,"status"?: Database["public"]['Enums']["challenge_status"],"template_id"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string,"ends_at"?: string,"festival_id"?: string,"gps_policy"?: string,"id"?: string,"instructions"?: string | null,"max_attempts_per_user"?: number,"max_rewards_per_user"?: number,"max_winners"?: number | null,"published_at"?: string | null,"requires_age_confirmation"?: boolean,"slug"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["challenge_status"],"template_id"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenges_brand_fk"
      columns: ["festival_id","brand_id"]
isOneToOne: false
      referencedRelation: "festival_brands"
      referencedColumns: ["festival_id","brand_id"]
    },{
      foreignKeyName: "challenges_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenges_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenges_current_version_fk"
      columns: ["id","current_version_id"]
isOneToOne: false
      referencedRelation: "challenge_versions"
      referencedColumns: ["challenge_id","id"]
    },{
      foreignKeyName: "challenges_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "challenges_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "challenge_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"consent_records": {
                  Row: {
                    "consent_version": string,"festival_id": string,"granted_at": string,"guest_session_id": string | null,"id": string,"purpose": string,"user_id": string | null,"withdrawn_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consent_version": string,"festival_id": string,"granted_at"?: string,"guest_session_id"?: string | null,"id"?: string,"purpose": string,"user_id"?: string | null,"withdrawn_at"?: string | null
                  }
                  Update: {
                    "consent_version"?: string,"festival_id"?: string,"granted_at"?: string,"guest_session_id"?: string | null,"id"?: string,"purpose"?: string,"user_id"?: string | null,"withdrawn_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consent_records_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consent_records_guest_session_id_fkey"
      columns: ["guest_session_id"]
isOneToOne: false
      referencedRelation: "guest_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consent_records_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"face_index_entries": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"embedding": string | null,"festival_id": string,"id": string,"model_version": string | null,"photo_id": string,"provider": string,"provider_collection": string,"provider_face_ref": string,"quality": number | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"embedding"?: string | null,"festival_id": string,"id"?: string,"model_version"?: string | null,"photo_id": string,"provider": string,"provider_collection": string,"provider_face_ref": string,"quality"?: number | null,"status"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"embedding"?: string | null,"festival_id"?: string,"id"?: string,"model_version"?: string | null,"photo_id"?: string,"provider"?: string,"provider_collection"?: string,"provider_face_ref"?: string,"quality"?: number | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "face_index_entries_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"face_search_results": {
                  Row: {
                    "created_at": string,"festival_id": string,"photo_id": string,"search_id": string,"similarity": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"festival_id": string,"photo_id": string,"search_id": string,"similarity": number
                  }
                  Update: {
                    "created_at"?: string,"festival_id"?: string,"photo_id"?: string,"search_id"?: string,"similarity"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "face_search_results_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    },{
      foreignKeyName: "face_search_results_search_fk"
      columns: ["festival_id","search_id"]
isOneToOne: false
      referencedRelation: "face_search_sessions"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"face_search_sessions": {
                  Row: {
                    "completed_at": string | null,"consent_record_id": string,"created_at": string,"expires_at": string,"failure_reason": string | null,"festival_id": string,"guest_session_id": string | null,"id": string,"selfie_deleted_at": string | null,"selfie_expires_at": string | null,"selfie_frames": number,"selfie_storage_key": string | null,"status": Database["public"]['Enums']["face_search_status"],"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"consent_record_id": string,"created_at"?: string,"expires_at": string,"failure_reason"?: string | null,"festival_id": string,"guest_session_id"?: string | null,"id"?: string,"selfie_deleted_at"?: string | null,"selfie_expires_at"?: string | null,"selfie_frames"?: number,"selfie_storage_key"?: string | null,"status"?: Database["public"]['Enums']["face_search_status"],"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "completed_at"?: string | null,"consent_record_id"?: string,"created_at"?: string,"expires_at"?: string,"failure_reason"?: string | null,"festival_id"?: string,"guest_session_id"?: string | null,"id"?: string,"selfie_deleted_at"?: string | null,"selfie_expires_at"?: string | null,"selfie_frames"?: number,"selfie_storage_key"?: string | null,"status"?: Database["public"]['Enums']["face_search_status"],"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "face_search_sessions_consent_record_id_fkey"
      columns: ["consent_record_id"]
isOneToOne: false
      referencedRelation: "consent_records"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "face_search_sessions_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "face_search_sessions_guest_session_id_fkey"
      columns: ["guest_session_id"]
isOneToOne: false
      referencedRelation: "guest_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "face_search_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_artists": {
                  Row: {
                    "artist_id": string,"created_at": string,"festival_id": string,"id": string,"status": Database["public"]['Enums']["assignment_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id": string,"created_at"?: string,"festival_id": string,"id"?: string,"status"?: Database["public"]['Enums']["assignment_status"],"updated_at"?: string
                  }
                  Update: {
                    "artist_id"?: string,"created_at"?: string,"festival_id"?: string,"id"?: string,"status"?: Database["public"]['Enums']["assignment_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_artists_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_artists_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_brands": {
                  Row: {
                    "assigned_by": string | null,"brand_id": string,"created_at": string,"festival_id": string,"id": string,"status": Database["public"]['Enums']["festival_brand_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_by"?: string | null,"brand_id": string,"created_at"?: string,"festival_id": string,"id"?: string,"status"?: Database["public"]['Enums']["festival_brand_status"],"updated_at"?: string
                  }
                  Update: {
                    "assigned_by"?: string | null,"brand_id"?: string,"created_at"?: string,"festival_id"?: string,"id"?: string,"status"?: Database["public"]['Enums']["festival_brand_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_brands_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_brands_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_brands_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_memberships": {
                  Row: {
                    "created_at": string,"festival_id": string,"granted_by": string | null,"id": string,"revoked_at": string | null,"role": Database["public"]['Enums']["festival_role"],"status": Database["public"]['Enums']["membership_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"festival_id": string,"granted_by"?: string | null,"id"?: string,"revoked_at"?: string | null,"role": Database["public"]['Enums']["festival_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"festival_id"?: string,"granted_by"?: string | null,"id"?: string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["festival_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_memberships_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_memberships_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_zones": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"festival_id": string,"geom": unknown,"id": string,"kind": Database["public"]['Enums']["zone_kind"],"name": string,"owner_module": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"festival_id": string,"geom": unknown,"id"?: string,"kind": Database["public"]['Enums']["zone_kind"],"name": string,"owner_module"?: string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"festival_id"?: string,"geom"?: unknown,"id"?: string,"kind"?: Database["public"]['Enums']["zone_kind"],"name"?: string,"owner_module"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_zones_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_zones_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"festivals": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"description": string | null,"ends_at": string,"id": string,"name": string,"slug": string,"starts_at": string,"status": Database["public"]['Enums']["festival_status"],"timezone": string,"updated_at": string,"upload_closes_at": string | null,"upload_opens_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"ends_at": string,"id"?: string,"name": string,"slug": string,"starts_at": string,"status"?: Database["public"]['Enums']["festival_status"],"timezone": string,"updated_at"?: string,"upload_closes_at"?: string | null,"upload_opens_at"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"ends_at"?: string,"id"?: string,"name"?: string,"slug"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["festival_status"],"timezone"?: string,"updated_at"?: string,"upload_closes_at"?: string | null,"upload_opens_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "festivals_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"guest_sessions": {
                  Row: {
                    "created_at": string,"expires_at": string,"festival_id": string,"id": string,"last_seen_at": string | null,"revoked_at": string | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at": string,"festival_id": string,"id"?: string,"last_seen_at"?: string | null,"revoked_at"?: string | null,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"festival_id"?: string,"id"?: string,"last_seen_at"?: string | null,"revoked_at"?: string | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guest_sessions_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"artist_id": string | null,"brand_id": string | null,"brand_role": string | null,"created_at": string,"email": string,"expires_at": string,"festival_id": string | null,"id": string,"invited_by": string | null,"kind": Database["public"]['Enums']["invitation_kind"],"revoked_at": string | null,"role": Database["public"]['Enums']["festival_role"] | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"artist_id"?: string | null,"brand_id"?: string | null,"brand_role"?: string | null,"created_at"?: string,"email": string,"expires_at": string,"festival_id"?: string | null,"id"?: string,"invited_by"?: string | null,"kind": Database["public"]['Enums']["invitation_kind"],"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["festival_role"] | null,"token_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"artist_id"?: string | null,"brand_id"?: string | null,"brand_role"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"festival_id"?: string | null,"id"?: string,"invited_by"?: string | null,"kind"?: Database["public"]['Enums']["invitation_kind"],"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["festival_role"] | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_artist_fk"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_brand_fk"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"performances": {
                  Row: {
                    "allow_outside_festival_window": boolean,"artist_id": string,"created_at": string,"ends_at": string,"festival_id": string,"id": string,"stage_id": string,"starts_at": string,"status": Database["public"]['Enums']["performance_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_outside_festival_window"?: boolean,"artist_id": string,"created_at"?: string,"ends_at": string,"festival_id": string,"id"?: string,"stage_id": string,"starts_at": string,"status"?: Database["public"]['Enums']["performance_status"],"updated_at"?: string
                  }
                  Update: {
                    "allow_outside_festival_window"?: boolean,"artist_id"?: string,"created_at"?: string,"ends_at"?: string,"festival_id"?: string,"id"?: string,"stage_id"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["performance_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "performances_artist_fk"
      columns: ["festival_id","artist_id"]
isOneToOne: false
      referencedRelation: "festival_artists"
      referencedColumns: ["festival_id","artist_id"]
    },{
      foreignKeyName: "performances_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "performances_stage_fk"
      columns: ["festival_id","stage_id"]
isOneToOne: false
      referencedRelation: "stages"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"photo_assets": {
                  Row: {
                    "created_at": string,"festival_id": string,"height": number,"id": string,"kind": Database["public"]['Enums']["photo_asset_kind"],"photo_id": string,"size_bytes": number,"storage_key": string,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"festival_id": string,"height": number,"id"?: string,"kind": Database["public"]['Enums']["photo_asset_kind"],"photo_id": string,"size_bytes": number,"storage_key": string,"width": number
                  }
                  Update: {
                    "created_at"?: string,"festival_id"?: string,"height"?: number,"id"?: string,"kind"?: Database["public"]['Enums']["photo_asset_kind"],"photo_id"?: string,"size_bytes"?: number,"storage_key"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_assets_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"photo_moderation_events": {
                  Row: {
                    "actor_type": string,"actor_user_id": string | null,"created_at": string,"festival_id": string,"from_status": Database["public"]['Enums']["photo_moderation_status"],"id": number,"photo_id": string,"reason": string | null,"to_status": Database["public"]['Enums']["photo_moderation_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_type": string,"actor_user_id"?: string | null,"created_at"?: string,"festival_id": string,"from_status": Database["public"]['Enums']["photo_moderation_status"],"id"?: never,"photo_id": string,"reason"?: string | null,"to_status": Database["public"]['Enums']["photo_moderation_status"]
                  }
                  Update: {
                    "actor_type"?: string,"actor_user_id"?: string | null,"created_at"?: string,"festival_id"?: string,"from_status"?: Database["public"]['Enums']["photo_moderation_status"],"id"?: never,"photo_id"?: string,"reason"?: string | null,"to_status"?: Database["public"]['Enums']["photo_moderation_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_moderation_events_actor_user_id_fkey"
      columns: ["actor_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_moderation_events_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"photo_publications": {
                  Row: {
                    "artist_id": string,"festival_id": string,"id": string,"photo_id": string,"published_at": string,"published_by": string | null,"revoked_at": string | null,"revoked_by": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "artist_id": string,"festival_id": string,"id"?: string,"photo_id": string,"published_at"?: string,"published_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"status"?: string
                  }
                  Update: {
                    "artist_id"?: string,"festival_id"?: string,"id"?: string,"photo_id"?: string,"published_at"?: string,"published_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_publications_artist_id_fkey"
      columns: ["artist_id"]
isOneToOne: false
      referencedRelation: "artists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_publications_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_publications_photo_id_fkey"
      columns: ["photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_publications_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_publications_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"photo_share_links": {
                  Row: {
                    "created_at": string,"created_by_guest_session_id": string | null,"created_by_user_id": string | null,"expires_at": string,"festival_id": string,"id": string,"photo_id": string,"revoked_at": string | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by_guest_session_id"?: string | null,"created_by_user_id"?: string | null,"expires_at": string,"festival_id": string,"id"?: string,"photo_id": string,"revoked_at"?: string | null,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by_guest_session_id"?: string | null,"created_by_user_id"?: string | null,"expires_at"?: string,"festival_id"?: string,"id"?: string,"photo_id"?: string,"revoked_at"?: string | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_share_links_created_by_guest_session_id_fkey"
      columns: ["created_by_guest_session_id"]
isOneToOne: false
      referencedRelation: "guest_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_share_links_created_by_user_id_fkey"
      columns: ["created_by_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_share_links_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"photo_validation_results": {
                  Row: {
                    "check_type": string,"created_at": string,"details": NonNullable<Json>,"duration_ms": number | null,"festival_id": string,"id": string,"model_version": string | null,"outcome": string,"photo_id": string,"provider": string | null,"reason_code": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "check_type": string,"created_at"?: string,"details"?: NonNullable<Json>,"duration_ms"?: number | null,"festival_id": string,"id"?: string,"model_version"?: string | null,"outcome": string,"photo_id": string,"provider"?: string | null,"reason_code"?: string | null
                  }
                  Update: {
                    "check_type"?: string,"created_at"?: string,"details"?: NonNullable<Json>,"duration_ms"?: number | null,"festival_id"?: string,"id"?: string,"model_version"?: string | null,"outcome"?: string,"photo_id"?: string,"provider"?: string | null,"reason_code"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_validation_results_photo_fk"
      columns: ["festival_id","photo_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"photos": {
                  Row: {
                    "allow_artist_publication": boolean,"capture_local_time": string | null,"capture_time_kind": string | null,"captured_at": string | null,"content_hash": string | null,"created_at": string,"declared_content_type": string,"declared_size_bytes": number,"deleted_at": string | null,"duplicate_of": string | null,"face_index_model": string | null,"face_index_provider": string | null,"face_index_status": Database["public"]['Enums']["face_index_status"],"face_search_audience": (string)[],"face_search_download": boolean,"face_search_eligible": boolean,"festival_id": string,"format": string | null,"gps": unknown,"guest_session_id": string | null,"height": number | null,"id": string,"last_error_code": string | null,"moderation_status": Database["public"]['Enums']["photo_moderation_status"],"orientation": number | null,"processed_at": string | null,"processing_attempts": number,"processing_stage": string | null,"processing_status": Database["public"]['Enums']["photo_processing_status"],"reason_codes": (string)[],"size_bytes": number | null,"storage_key": string,"terms_version": string,"updated_at": string,"upload_session_id": string,"uploaded_at": string | null,"uploader_user_id": string | null,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_artist_publication"?: boolean,"capture_local_time"?: string | null,"capture_time_kind"?: string | null,"captured_at"?: string | null,"content_hash"?: string | null,"created_at"?: string,"declared_content_type": string,"declared_size_bytes": number,"deleted_at"?: string | null,"duplicate_of"?: string | null,"face_index_model"?: string | null,"face_index_provider"?: string | null,"face_index_status"?: Database["public"]['Enums']["face_index_status"],"face_search_audience"?: (string)[],"face_search_download"?: boolean,"face_search_eligible"?: boolean,"festival_id": string,"format"?: string | null,"gps"?: unknown,"guest_session_id"?: string | null,"height"?: number | null,"id"?: string,"last_error_code"?: string | null,"moderation_status"?: Database["public"]['Enums']["photo_moderation_status"],"orientation"?: number | null,"processed_at"?: string | null,"processing_attempts"?: number,"processing_stage"?: string | null,"processing_status"?: Database["public"]['Enums']["photo_processing_status"],"reason_codes"?: (string)[],"size_bytes"?: number | null,"storage_key": string,"terms_version": string,"updated_at"?: string,"upload_session_id": string,"uploaded_at"?: string | null,"uploader_user_id"?: string | null,"width"?: number | null
                  }
                  Update: {
                    "allow_artist_publication"?: boolean,"capture_local_time"?: string | null,"capture_time_kind"?: string | null,"captured_at"?: string | null,"content_hash"?: string | null,"created_at"?: string,"declared_content_type"?: string,"declared_size_bytes"?: number,"deleted_at"?: string | null,"duplicate_of"?: string | null,"face_index_model"?: string | null,"face_index_provider"?: string | null,"face_index_status"?: Database["public"]['Enums']["face_index_status"],"face_search_audience"?: (string)[],"face_search_download"?: boolean,"face_search_eligible"?: boolean,"festival_id"?: string,"format"?: string | null,"gps"?: unknown,"guest_session_id"?: string | null,"height"?: number | null,"id"?: string,"last_error_code"?: string | null,"moderation_status"?: Database["public"]['Enums']["photo_moderation_status"],"orientation"?: number | null,"processed_at"?: string | null,"processing_attempts"?: number,"processing_stage"?: string | null,"processing_status"?: Database["public"]['Enums']["photo_processing_status"],"reason_codes"?: (string)[],"size_bytes"?: number | null,"storage_key"?: string,"terms_version"?: string,"updated_at"?: string,"upload_session_id"?: string,"uploaded_at"?: string | null,"uploader_user_id"?: string | null,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "photos_duplicate_of_fkey"
      columns: ["duplicate_of"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photos_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photos_guest_session_id_fkey"
      columns: ["guest_session_id"]
isOneToOne: false
      referencedRelation: "guest_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photos_session_fk"
      columns: ["festival_id","upload_session_id"]
isOneToOne: false
      referencedRelation: "upload_sessions"
      referencedColumns: ["festival_id","id"]
    },{
      foreignKeyName: "photos_uploader_user_id_fkey"
      columns: ["uploader_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string | null,"id": string,"is_platform_admin": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"id": string,"is_platform_admin"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"id"?: string,"is_platform_admin"?: boolean,"updated_at"?: string
                  }
                  Relationships: [

                  ]
                },"reward_allocations": {
                  Row: {
                    "allocated_at": string,"brand_id": string,"challenge_id": string,"code_hash": string,"expires_at": string | null,"festival_id": string,"id": string,"redeemed_at": string | null,"redeemed_by": string | null,"revoked_at": string | null,"reward_id": string,"status": Database["public"]['Enums']["reward_allocation_status"],"submission_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allocated_at"?: string,"brand_id": string,"challenge_id": string,"code_hash": string,"expires_at"?: string | null,"festival_id": string,"id": string,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"revoked_at"?: string | null,"reward_id": string,"status"?: Database["public"]['Enums']["reward_allocation_status"],"submission_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "allocated_at"?: string,"brand_id"?: string,"challenge_id"?: string,"code_hash"?: string,"expires_at"?: string | null,"festival_id"?: string,"id"?: string,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"revoked_at"?: string | null,"reward_id"?: string,"status"?: Database["public"]['Enums']["reward_allocation_status"],"submission_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reward_allocations_redeemed_by_fkey"
      columns: ["redeemed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reward_allocations_reward_id_fkey"
      columns: ["reward_id"]
isOneToOne: false
      referencedRelation: "rewards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reward_allocations_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: true
      referencedRelation: "challenge_submissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reward_allocations_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reward_events": {
                  Row: {
                    "actor_user_id": string | null,"allocation_id": string | null,"brand_id": string,"created_at": string,"details": NonNullable<Json>,"event_type": string,"festival_id": string,"id": number,"reward_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_user_id"?: string | null,"allocation_id"?: string | null,"brand_id": string,"created_at"?: string,"details"?: NonNullable<Json>,"event_type": string,"festival_id": string,"id"?: never,"reward_id": string
                  }
                  Update: {
                    "actor_user_id"?: string | null,"allocation_id"?: string | null,"brand_id"?: string,"created_at"?: string,"details"?: NonNullable<Json>,"event_type"?: string,"festival_id"?: string,"id"?: never,"reward_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reward_events_actor_user_id_fkey"
      columns: ["actor_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reward_events_allocation_id_fkey"
      columns: ["allocation_id"]
isOneToOne: false
      referencedRelation: "reward_allocations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reward_events_reward_id_fkey"
      columns: ["reward_id"]
isOneToOne: false
      referencedRelation: "rewards"
      referencedColumns: ["id"]
    }
                  ]
                },"rewards": {
                  Row: {
                    "allocated_count": number,"allocation_ttl_hours": number | null,"brand_id": string,"challenge_id": string,"created_at": string,"created_by": string | null,"description": string | null,"festival_id": string,"id": string,"redeemed_count": number,"redemption_expires_at": string | null,"redemption_location": string | null,"return_expired_to_stock": boolean,"status": string,"terms": string | null,"title": string,"total_quantity": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allocated_count"?: number,"allocation_ttl_hours"?: number | null,"brand_id": string,"challenge_id": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"festival_id": string,"id"?: string,"redeemed_count"?: number,"redemption_expires_at"?: string | null,"redemption_location"?: string | null,"return_expired_to_stock"?: boolean,"status"?: string,"terms"?: string | null,"title": string,"total_quantity": number,"updated_at"?: string
                  }
                  Update: {
                    "allocated_count"?: number,"allocation_ttl_hours"?: number | null,"brand_id"?: string,"challenge_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"festival_id"?: string,"id"?: string,"redeemed_count"?: number,"redemption_expires_at"?: string | null,"redemption_location"?: string | null,"return_expired_to_stock"?: boolean,"status"?: string,"terms"?: string | null,"title"?: string,"total_quantity"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rewards_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rewards_scope_fk"
      columns: ["festival_id","brand_id","challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["festival_id","brand_id","id"]
    }
                  ]
                },"selfie_cleanup_tasks": {
                  Row: {
                    "festival_id": string,"not_before": string,"search_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "festival_id": string,"not_before": string,"search_id": string
                  }
                  Update: {
                    "festival_id"?: string,"not_before"?: string,"search_id"?: string
                  }
                  Relationships: [

                  ]
                },"stages": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"description": string | null,"festival_id": string,"id": string,"name": string,"updated_at": string,"zone_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"description"?: string | null,"festival_id": string,"id"?: string,"name": string,"updated_at"?: string,"zone_id"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"description"?: string | null,"festival_id"?: string,"id"?: string,"name"?: string,"updated_at"?: string,"zone_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stages_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stages_zone_fk"
      columns: ["festival_id","zone_id"]
isOneToOne: false
      referencedRelation: "festival_zones"
      referencedColumns: ["festival_id","id"]
    }
                  ]
                },"upload_sessions": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"expires_at": string,"festival_id": string,"guest_session_id": string | null,"id": string,"idempotency_key": string,"status": Database["public"]['Enums']["upload_session_status"],"uploader_user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"expires_at": string,"festival_id": string,"guest_session_id"?: string | null,"id"?: string,"idempotency_key": string,"status"?: Database["public"]['Enums']["upload_session_status"],"uploader_user_id"?: string | null
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"expires_at"?: string,"festival_id"?: string,"guest_session_id"?: string | null,"id"?: string,"idempotency_key"?: string,"status"?: Database["public"]['Enums']["upload_session_status"],"uploader_user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "upload_sessions_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "upload_sessions_guest_session_id_fkey"
      columns: ["guest_session_id"]
isOneToOne: false
      referencedRelation: "guest_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "upload_sessions_uploader_user_id_fkey"
      columns: ["uploader_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_correlation_id"?: string,"p_token_hash": string }; Returns: {
              "artist_id": string,"brand_id": string,"festival_id": string,"invitation_id": string,"kind": Database["public"]['Enums']["invitation_kind"],"role": Database["public"]['Enums']["festival_role"]
            }[]
                           },
"admin_create_festival":
{ Args: { "p_correlation_id"?: string,"p_description"?: string,"p_ends_at": string,"p_name": string,"p_organizer_user_id": string,"p_slug": string,"p_starts_at": string,"p_timezone": string }; Returns: string
                           },
"ai_budget_status":
{ Args: { "p_challenge_id": string,"p_festival_id": string }; Returns: {
              "challenge_requests_24h": number,"festival_cost_24h": number,"festival_requests_24h": number
            }[]
                           },
"allocate_reward":
{ Args: { "p_allocation_id": string,"p_code_hash": string,"p_submission_id": string }; Returns: {
              "allocation_id": string,"outcome": string
            }[]
                           },
"brand_challenge_stats":
{ Args: { "p_brand_id": string,"p_festival_id"?: string }; Returns: {
              "approved": number,"challenge_id": string,"failed": number,"festival_id": string,"manual_review": number,"participants": number,"pending": number,"rejected": number,"rewards_allocated": number,"rewards_expired": number,"rewards_redeemed": number,"rewards_total": number,"sponsor_photos": number,"status": Database["public"]['Enums']["challenge_status"],"submissions": number,"title": string
            }[]
                           },
"challenge_daily_stats":
{ Args: { "p_challenge_id": string,"p_from": string,"p_to": string }; Returns: {
              "approved": number,"day": string,"redeemed": number,"submissions": number
            }[]
                           },
"challenge_schedule_tick":
{ Args: Record<PropertyKey, never>; Returns: {
              "activated": number,"ended": number
            }[]
                           },
"claim_submission_image":
{ Args: { "p_hash": string,"p_id": string }; Returns: boolean
                           },
"complete_face_search":
{ Args: { "p_embedding": string,"p_id": string,"p_model": string,"p_provider": string,"p_threshold": number }; Returns: undefined
                           },
"complete_face_search_scan":
{ Args: { "p_embeddings": Json,"p_id": string,"p_model": string,"p_provider": string,"p_threshold": number }; Returns: undefined
                           },
"create_challenge":
{ Args: { "p_asset_ids": (string)[],"p_brand_id": string,"p_correlation_id"?: string,"p_description": string,"p_ends_at": string,"p_festival_id": string,"p_gps_policy": string,"p_instructions": string,"p_max_attempts": number,"p_max_rewards": number,"p_max_winners": number,"p_requires_age": boolean,"p_rules": Json,"p_slug": string,"p_starts_at": string,"p_template_id": string,"p_title": string,"p_zone_ids": (string)[] }; Returns: string
                           },
"create_challenge_submission":
{ Args: { "p_accuracy": number,"p_age_confirmed": boolean,"p_challenge_id": string,"p_content_type": string,"p_idempotency_key": string,"p_lat": number,"p_lon": number,"p_observed": string,"p_size_bytes": number,"p_sponsor_consent": boolean,"p_storage_key": string,"p_submission_id": string,"p_terms_version": string,"p_upload_ttl": string,"p_user_id": string }; Returns: {
              "created": boolean,"outcome": string,"submission_id": string
            }[]
                           },
"create_face_search":
{ Args: { "p_expires": string,"p_festival": string,"p_guest": boolean,"p_id": string,"p_owner": string,"p_selfie_expires": string,"p_version": string }; Returns: undefined
                           },
"create_festival_artist":
{ Args: { "p_bio"?: string,"p_festival_id": string,"p_name": string }; Returns: string
                           },
"create_festival_brand":
{ Args: { "p_description"?: string,"p_festival_id": string,"p_name": string,"p_slug": string,"p_website_url"?: string }; Returns: string
                           },
"expire_reward_allocations":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"festival_stats_overview":
{ Args: { "p_festival_id": string }; Returns: Json
                           },
"festival_stats_photos":
{ Args: { "p_bucket"?: string,"p_festival_id": string,"p_from": string,"p_to": string }; Returns: Json
                           },
"festival_upload_window":
{ Args: { "p_festival_id": string,"p_grace"?: string }; Returns: {
              "closes_at": string,"ends_at": string,"opens_at": string,"starts_at": string,"status": Database["public"]['Enums']["festival_status"],"timezone": string
            }[]
                           },
"geo_point_in_festival":
{ Args: { "p_festival_id": string,"p_lat": number,"p_lon": number }; Returns: {
              "reason": string,"status": string,"zone_id": string
            }[]
                           },
"geo_point_in_zone":
{ Args: { "p_lat": number,"p_lon": number,"p_zone_id": string }; Returns: {
              "reason": string,"status": string,"zone_id": string
            }[]
                           },
"geo_validate_geometry":
{ Args: { "p_geojson": Json }; Returns: {
              "geom": unknown,"reason": string,"valid": boolean
            }[]
                           },
"geo_zone_geojson":
{ Args: { "p_zone_id": string }; Returns: Json
                           },
"get_public_festival":
{ Args: { "p_slug": string }; Returns: {
              "description": string,"ends_at": string,"id": string,"name": string,"slug": string,"starts_at": string,"status": Database["public"]['Enums']["festival_status"],"timezone": string
            }[]
                           },
"list_public_challenges":
{ Args: { "p_after_id"?: string,"p_festival_slug": string,"p_limit"?: number }; Returns: {
              "brand_description": string,"brand_name": string,"brand_slug": string,"description": string,"ends_at": string,"gps_policy": string,"id": string,"instructions": string,"requires_age_confirmation": boolean,"reward_available": boolean,"reward_description": string,"reward_title": string,"rule_types": (string)[],"slug": string,"starts_at": string,"status": Database["public"]['Enums']["challenge_status"],"template_id": string,"title": string
            }[]
                           },
"match_photo_artists":
{ Args: { "p_photo_id": string,"p_tolerance"?: string }; Returns: number
                           },
"moderate_photo":
{ Args: { "p_correlation_id"?: string,"p_photo_id": string,"p_reason": string,"p_to": Database["public"]['Enums']["photo_moderation_status"] }; Returns: Database["public"]['Enums']["photo_moderation_status"]
                           },
"pending_face_photos":
{ Args: { "p_model": string,"p_provider": string }; Returns: {
              "festival_id": string,"id": string,"updated_at": string
            }[]
                           },
"rate_limit_cleanup":
{ Args: { "p_older_than"?: string }; Returns: number
                           },
"rate_limit_hit":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: {
              "allowed": boolean,"remaining": number,"retry_after_seconds": number
            }[]
                           },
"redeem_reward":
{ Args: { "p_brand_id": string,"p_code_hash": string,"p_correlation_id"?: string,"p_staff_user_id": string }; Returns: {
              "allocation_id": string,"outcome": string,"redeemed_at": string,"reward_title": string
            }[]
                           },
"replace_photo_face_index":
{ Args: { "p_festival": string,"p_model": string,"p_photo": string,"p_provider": string,"p_vectors": Json }; Returns: undefined
                           },
"reserve_vision_request":
{ Args: { "p_challenge": string,"p_challenge_limit": number,"p_festival": string,"p_festival_limit": number }; Returns: boolean
                           },
"set_challenge_rules":
{ Args: { "p_asset_ids": (string)[],"p_challenge_id": string,"p_correlation_id"?: string,"p_rules": Json,"p_zone_ids": (string)[] }; Returns: number
                           },
"set_festival_brand_status":
{ Args: { "p_brand_id": string,"p_festival_id": string,"p_status": Database["public"]['Enums']["festival_brand_status"] }; Returns: Database["public"]['Enums']["festival_brand_status"]
                           },
"set_photo_discovery":
{ Args: { "p_actor": string,"p_audience": (string)[],"p_download"?: boolean,"p_eligible": boolean,"p_festival": string,"p_photo": string }; Returns: undefined
                           },
"transition_challenge_status":
{ Args: { "p_challenge_id": string,"p_correlation_id"?: string,"p_to": Database["public"]['Enums']["challenge_status"] }; Returns: Database["public"]['Enums']["challenge_status"]
                           },
"transition_festival_status":
{ Args: { "p_correlation_id"?: string,"p_festival_id": string,"p_to": Database["public"]['Enums']["festival_status"] }; Returns: Database["public"]['Enums']["festival_status"]
                           },
"update_challenge":
{ Args: { "p_challenge_id": string,"p_description"?: string,"p_ends_at"?: string,"p_gps_policy"?: string,"p_instructions"?: string,"p_max_attempts"?: number,"p_max_rewards"?: number,"p_max_winners"?: number,"p_requires_age"?: boolean,"p_slug"?: string,"p_starts_at"?: string,"p_title"?: string }; Returns: undefined
                           },
"upsert_festival_zone":
{ Args: { "p_festival_id": string,"p_geojson": Json,"p_kind": Database["public"]['Enums']["zone_kind"],"p_name": string,"p_owner_module"?: string,"p_zone_id": string }; Returns: string
                           },
"withdraw_face_search":
{ Args: { "p_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "assignment_status": "ACTIVE"|"REVOKED","brand_asset_kind": "LOGO"|"PRODUCT_REFERENCE"|"BOOTH_REFERENCE"|"CHALLENGE_REFERENCE","brand_role": "OWNER"|"MANAGER"|"STAFF","challenge_status": "DRAFT"|"SCHEDULED"|"ACTIVE"|"PAUSED"|"ENDED"|"ARCHIVED","face_index_status": "NOT_REQUESTED"|"DISABLED"|"PENDING"|"INDEXED"|"FAILED"|"DELETED","face_search_status": "AWAITING_SELFIE"|"PROCESSING"|"COMPLETED"|"FAILED"|"EXPIRED"|"DELETED","festival_brand_status": "ACTIVE"|"INACTIVE"|"REVOKED","festival_role": "ORGANIZER"|"ARTIST"|"BRAND"|"FAN","festival_status": "DRAFT"|"PUBLISHED"|"ACTIVE"|"ENDED"|"ARCHIVED","invitation_kind": "FESTIVAL_ROLE"|"BRAND_MEMBER","membership_status": "ACTIVE"|"REVOKED","performance_status": "SCHEDULED"|"CANCELLED","photo_asset_kind": "THUMBNAIL"|"PREVIEW"|"DISPLAY","photo_moderation_status": "PENDING"|"APPROVED"|"REJECTED"|"PENDING_REVIEW"|"HIDDEN","photo_processing_status": "AWAITING_UPLOAD"|"QUEUED"|"PROCESSING"|"COMPLETED"|"FAILED"|"UPLOAD_MISSING","reward_allocation_status": "ALLOCATED"|"REDEEMED"|"EXPIRED"|"REVOKED","submission_moderation_status": "PENDING"|"PASSED"|"REJECTED"|"REVIEW","submission_reward_status": "NOT_EVALUATED"|"ALLOCATED"|"OUT_OF_STOCK"|"LIMIT_REACHED"|"NO_REWARD"|"NOT_ELIGIBLE","submission_validation_status": "PENDING"|"APPROVED"|"REJECTED"|"MANUAL_REVIEW","upload_session_status": "OPEN"|"COMPLETED"|"EXPIRED","zone_kind": "FESTIVAL_BOUNDARY"|"STAGE"|"EXTERNAL"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "assignment_status": ["ACTIVE", "REVOKED"],"brand_asset_kind": ["LOGO", "PRODUCT_REFERENCE", "BOOTH_REFERENCE", "CHALLENGE_REFERENCE"],"brand_role": ["OWNER", "MANAGER", "STAFF"],"challenge_status": ["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "ENDED", "ARCHIVED"],"face_index_status": ["NOT_REQUESTED", "DISABLED", "PENDING", "INDEXED", "FAILED", "DELETED"],"face_search_status": ["AWAITING_SELFIE", "PROCESSING", "COMPLETED", "FAILED", "EXPIRED", "DELETED"],"festival_brand_status": ["ACTIVE", "INACTIVE", "REVOKED"],"festival_role": ["ORGANIZER", "ARTIST", "BRAND", "FAN"],"festival_status": ["DRAFT", "PUBLISHED", "ACTIVE", "ENDED", "ARCHIVED"],"invitation_kind": ["FESTIVAL_ROLE", "BRAND_MEMBER"],"membership_status": ["ACTIVE", "REVOKED"],"performance_status": ["SCHEDULED", "CANCELLED"],"photo_asset_kind": ["THUMBNAIL", "PREVIEW", "DISPLAY"],"photo_moderation_status": ["PENDING", "APPROVED", "REJECTED", "PENDING_REVIEW", "HIDDEN"],"photo_processing_status": ["AWAITING_UPLOAD", "QUEUED", "PROCESSING", "COMPLETED", "FAILED", "UPLOAD_MISSING"],"reward_allocation_status": ["ALLOCATED", "REDEEMED", "EXPIRED", "REVOKED"],"submission_moderation_status": ["PENDING", "PASSED", "REJECTED", "REVIEW"],"submission_reward_status": ["NOT_EVALUATED", "ALLOCATED", "OUT_OF_STOCK", "LIMIT_REACHED", "NO_REWARD", "NOT_ELIGIBLE"],"submission_validation_status": ["PENDING", "APPROVED", "REJECTED", "MANUAL_REVIEW"],"upload_session_status": ["OPEN", "COMPLETED", "EXPIRED"],"zone_kind": ["FESTIVAL_BOUNDARY", "STAGE", "EXTERNAL"]
          }
        }
} as const
