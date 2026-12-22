import {
	boolean,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgEnum,
	pgSequence,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import type { HarvestReceipt, JsonRecord, StockLoss } from "./types";

export const phaseEnum = pgEnum("phase", [
	"planting",
	"flowering",
	"fruit_set",
	"harvest",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
	"unpaid",
	"partial",
	"paid",
]);

export const farmRoleEnum = pgEnum("farm_role", [
	"field_officer",
	"recording_officer",
	"supervisor",
	"management",
	"dtds",
]);

export const reviewStatusEnum = pgEnum("review_status", [
	"verified",
	"corrected",
	"rejected",
]);

export const user = pgTable("user", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").notNull().default(false),
	image: text("image"),
	isActive: boolean("is_active").notNull().default(true),
	createdAt: timestamp("created_at").notNull().defaultNow(),
	updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
	id: text("id").primaryKey(),
	expiresAt: timestamp("expires_at").notNull(),
	token: text("token").notNull().unique(),
	createdAt: timestamp("created_at").notNull().defaultNow(),
	updatedAt: timestamp("updated_at").notNull().defaultNow(),
	ipAddress: text("ip_address"),
	userAgent: text("user_agent"),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
	id: text("id").primaryKey(),
	accountId: text("account_id").notNull(),
	providerId: text("provider_id").notNull(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	accessToken: text("access_token"),
	refreshToken: text("refresh_token"),
	idToken: text("id_token"),
	accessTokenExpiresAt: timestamp("access_token_expires_at"),
	refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
	scope: text("scope"),
	password: text("password"),
	createdAt: timestamp("created_at").notNull().defaultNow(),
	updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
	id: text("id").primaryKey(),
	identifier: text("identifier").notNull(),
	value: text("value").notNull(),
	expiresAt: timestamp("expires_at").notNull(),
	createdAt: timestamp("created_at").defaultNow(),
	updatedAt: timestamp("updated_at").defaultNow(),
});

export const farm = pgTable("farm", {
	id: uuid("id").defaultRandom().primaryKey(),
	code: text("code").notNull().unique(),
	name: text("name").notNull(),
	commodity: text("commodity").notNull(),
});

export const block = pgTable("block", {
	id: uuid("id").defaultRandom().primaryKey(),
	farmId: uuid("farm_id")
		.notNull()
		.references(() => farm.id, { onDelete: "cascade" }),
	code: text("code").notNull(),
	name: text("name").notNull(),
});

export const tree = pgTable("tree", {
	id: uuid("id").defaultRandom().primaryKey(),
	code: text("code").notNull().unique(),
	blockId: uuid("block_id")
		.notNull()
		.references(() => block.id, { onDelete: "cascade" }),
	plantedOn: date("planted_on"),
	isActive: boolean("is_active").notNull().default(true),
});

export const treeMeasurement = pgTable("tree_measurement", {
	id: uuid("id").defaultRandom().primaryKey(),
	treeId: uuid("tree_id")
		.notNull()
		.references(() => tree.id, { onDelete: "cascade" }),
	diameterCm: numeric("diameter_cm", { precision: 8, scale: 2 }).notNull(),
	mainBranchCount: integer("main_branch_count").notNull(),
	branchCount: integer("branch_count").notNull(),
	heightM: numeric("height_m", { precision: 6, scale: 2 }).notNull(),
	occurredOn: date("occurred_on").notNull(),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const harvestDispatch = pgTable("harvest_dispatch", {
	id: uuid("id").defaultRandom().primaryKey(),
	code: text("code").notNull().unique(),
	farmId: uuid("farm_id")
		.notNull()
		.references(() => farm.id),
	harvestedOn: date("harvested_on").notNull(),
	fruitCount: integer("fruit_count").notNull(),
	weightKg: numeric("weight_kg", { precision: 12, scale: 2 }).notNull(),
	legacy: boolean("legacy").notNull().default(false),
	receipt: jsonb("receipt").$type<HarvestReceipt>(),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const phaseRecord = pgTable("phase_record", {
	harvestDispatchId: uuid("harvest_dispatch_id").references(
		() => harvestDispatch.id,
	),
	id: uuid("id").defaultRandom().primaryKey(),
	treeId: uuid("tree_id")
		.notNull()
		.references(() => tree.id, { onDelete: "cascade" }),
	phase: phaseEnum("phase").notNull(),
	occurredOn: date("occurred_on").notNull(),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	season: text("season"),
	fruitCount: integer("fruit_count"),
	weightKg: numeric("weight_kg", { precision: 10, scale: 2 }),
	details: jsonb("details").$type<JsonRecord>(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const warehouse = pgTable("warehouse", {
	id: uuid("id").defaultRandom().primaryKey(),
	code: text("code").notNull().unique(),
	name: text("name").notNull(),
});

export const grade = pgTable("grade", {
	id: uuid("id").defaultRandom().primaryKey(),
	commodity: text("commodity").notNull(),
	code: text("code").notNull(),
	name: text("name").notNull(),
	sizeSpec: text("size_spec"),
});

export const buyer = pgTable("buyer", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(),
	type: text("type").notNull(),
});

export const stockBatch = pgTable("stock_batch", {
	harvestDispatchId: uuid("harvest_dispatch_id").references(
		() => harvestDispatch.id,
	),
	id: uuid("id").defaultRandom().primaryKey(),
	batchCode: text("batch_code").notNull().unique(),
	farmId: uuid("farm_id")
		.notNull()
		.references(() => farm.id),
	warehouseId: uuid("warehouse_id")
		.notNull()
		.references(() => warehouse.id),
	gradeId: uuid("grade_id")
		.notNull()
		.references(() => grade.id),
	harvestedOn: date("harvested_on").notNull(),
	fruitCount: integer("fruit_count").notNull(),
	weightKg: numeric("weight_kg", { precision: 10, scale: 2 }).notNull(),
	intakeLoss: jsonb("intake_loss").$type<{
		fruitCount: number;
		weightKg: number;
	}>(),
	losses: jsonb("losses").$type<StockLoss[]>(),
	isClosed: boolean("is_closed").notNull().default(false),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const deliveryNoteSequence = pgSequence("delivery_note_sequence", {
	maxValue: 999999999,
});

export const shipment = pgTable("shipment", {
	id: uuid("id").defaultRandom().primaryKey(),
	buyerId: uuid("buyer_id")
		.notNull()
		.references(() => buyer.id),
	deliveryNoteNo: text("delivery_note_no").notNull(),
	shippedOn: date("shipped_on").notNull(),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const shipmentItem = pgTable("shipment_item", {
	id: uuid("id").defaultRandom().primaryKey(),
	shipmentId: uuid("shipment_id")
		.notNull()
		.references(() => shipment.id, { onDelete: "cascade" }),
	stockBatchId: uuid("stock_batch_id")
		.notNull()
		.references(() => stockBatch.id),
	sentKg: numeric("sent_kg", { precision: 10, scale: 2 }).notNull(),
	quotedPricePerKg: numeric("quoted_price_per_kg", { precision: 12, scale: 2 }),
	finalPricePerKg: numeric("final_price_per_kg", { precision: 12, scale: 2 }),
	receivedFruitCount: integer("received_fruit_count"),
	receivedKg: numeric("received_kg", { precision: 10, scale: 2 }),
	fruitCount: integer("fruit_count"),
});

export const sale = pgTable("sale", {
	fromShipmentReceipt: boolean("from_shipment_receipt")
		.notNull()
		.default(false),
	id: uuid("id").defaultRandom().primaryKey(),
	shipmentId: uuid("shipment_id").references(() => shipment.id),
	buyerId: uuid("buyer_id")
		.notNull()
		.references(() => buyer.id),
	invoiceNo: text("invoice_no").notNull(),
	soldOn: date("sold_on").notNull(),
	totalAmount: numeric("total_amount", { precision: 14, scale: 2 }).notNull(),
	paymentStatus: paymentStatusEnum("payment_status")
		.notNull()
		.default("unpaid"),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const saleItem = pgTable("sale_item", {
	fruitCount: integer("fruit_count"),
	id: uuid("id").defaultRandom().primaryKey(),
	saleId: uuid("sale_id")
		.notNull()
		.references(() => sale.id, { onDelete: "cascade" }),
	stockBatchId: uuid("stock_batch_id")
		.notNull()
		.references(() => stockBatch.id),
	weightKg: numeric("weight_kg", { precision: 10, scale: 2 }).notNull(),
});

export const payment = pgTable("payment", {
	id: uuid("id").defaultRandom().primaryKey(),
	saleId: uuid("sale_id")
		.notNull()
		.references(() => sale.id, { onDelete: "cascade" }),
	paidOn: date("paid_on").notNull(),
	amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
	method: text("method").notNull(),
	recordedAt: timestamp("recorded_at").notNull().defaultNow(),
	recordedBy: text("recorded_by")
		.notNull()
		.references(() => user.id),
});

export const farmAssignment = pgTable("farm_assignment", {
	id: uuid("id").defaultRandom().primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	farmId: uuid("farm_id")
		.notNull()
		.references(() => farm.id, { onDelete: "cascade" }),
	role: farmRoleEnum("role").notNull(),
});

export const recordReview = pgTable("record_review", {
	id: uuid("id").defaultRandom().primaryKey(),
	tableName: text("table_name").notNull(),
	recordId: uuid("record_id").notNull(),
	reviewedBy: text("reviewed_by")
		.notNull()
		.references(() => user.id),
	status: reviewStatusEnum("status").notNull(),
	note: text("note"),
	reviewedAt: timestamp("reviewed_at").notNull().defaultNow(),
});

export const auditLog = pgTable(
	"audit_log",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id),
		tableName: text("table_name").notNull(),
		operation: text("operation", { enum: ["insert", "update", "delete"] }),
		recordId: uuid("record_id").notNull(),
		recordLabel: text("record_label"),
		oldValues: jsonb("old_values").$type<JsonRecord>().notNull(),
		newValues: jsonb("new_values").$type<JsonRecord>().notNull(),
		reason: text("reason").notNull(),
		changedAt: timestamp("changed_at").notNull().defaultNow(),
	},
	(table) => [
		index("audit_log_chronology_idx").on(
			table.changedAt.desc(),
			table.id.desc(),
		),
		index("audit_log_record_history_idx").on(
			table.tableName,
			table.recordId,
			table.changedAt.desc(),
			table.id.desc(),
		),
	],
);
