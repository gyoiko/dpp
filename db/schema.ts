import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const authUsers = sqliteTable(
  "auth_users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("scm"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    tokenVersion: integer("token_version").notNull().default(0),
    lastLoginAt: text("last_login_at"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("auth_users_email_idx").on(table.email)],
);

export type AuthUserRow = typeof authUsers.$inferSelect;
export type NewAuthUser = typeof authUsers.$inferInsert;

export const supplyChainMappings = sqliteTable(
  "dpp_supply_chain_mappings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mappingKey: text("mapping_key").notNull(),
    keDanHao: text("ke_dan_hao").notNull(),
    keDanHang: text("ke_dan_hang").notNull(),
    contractNo: text("contract_no").notNull().default(""),
    lotNo: text("lot_no").notNull().default(""),
    stage: text("stage").notNull(),
    process: text("process").notNull().default(""),
    relation: text("relation").notNull().default("external"),
    supplier: text("supplier").notNull().default(""),
    batchNo: text("batch_no").notNull().default(""),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("draft"),
    reviewedBy: text("reviewed_by").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("dpp_supply_chain_mappings_key_idx").on(table.mappingKey),
    index("dpp_supply_chain_mappings_milref_idx").on(table.keDanHao, table.keDanHang),
  ],
);

export const traceabilityNodeMappings = sqliteTable(
  "dpp_traceability_node_mappings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mappingKey: text("mapping_key").notNull(),
    keDanHao: text("ke_dan_hao").notNull(),
    keDanHang: text("ke_dan_hang").notNull(),
    nodeId: integer("node_id").notNull(),
    nodeSeqNo: integer("node_seq_no"),
    stage: text("stage").notNull(),
    process: text("process").notNull().default(""),
    notes: text("notes").notNull().default(""),
    // Legacy column kept so existing D1 databases need no migration; the app writes "mapped" and never reads it.
    status: text("status").notNull().default("draft"),
    reviewedBy: text("reviewed_by").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("dpp_traceability_node_mappings_key_idx").on(table.mappingKey),
    index("dpp_traceability_node_mappings_milref_idx").on(table.keDanHao, table.keDanHang),
  ],
);

export type TraceabilityNodeMappingRow = typeof traceabilityNodeMappings.$inferSelect;
export type NewTraceabilityNodeMapping = typeof traceabilityNodeMappings.$inferInsert;

export const dppPages = sqliteTable(
  "dpp_pages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    milRef: text("mil_ref").notNull(),
    keDanHao: text("ke_dan_hao").notNull(),
    keDanHang: text("ke_dan_hang").notNull(),
    title: text("title").notNull().default(""),
    intro: text("intro").notNull().default(""),
    styleName: text("style_name"),
    photoData: text("photo_data"),
    compositionNotes: text("composition_notes"),
    visibleCertifications: text("visible_certifications"),
    customFields: text("custom_fields"),
    status: text("status").notNull().default("draft"),
    publishedAt: text("published_at"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("dpp_pages_milref_idx").on(table.milRef)],
);

export type DppPageRow = typeof dppPages.$inferSelect;
export type NewDppPage = typeof dppPages.$inferInsert;

