export type JsonPrimitive = string | number | boolean | null;
export type JsonRecord = Record<string, JsonPrimitive>;

export type Phase = "planting" | "flowering" | "fruit_set" | "harvest";
export type PaymentStatus = "unpaid" | "partial" | "paid";
export type FarmRole =
	| "field_officer"
	| "recording_officer"
	| "supervisor"
	| "management"
	| "dtds";
export type AppRole = Exclude<FarmRole, "dtds"> | "admin";
export type ReviewStatus = "verified" | "corrected" | "rejected";

export type ReviewableTable =
	| "phase_record"
	| "tree_measurement"
	| "stock_batch"
	| "shipment"
	| "sale"
	| "payment";

export interface UserRow {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	image: string | null;
	isActive: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface FarmRow {
	id: string;
	code: string;
	name: string;
	commodity: string;
}

export interface BlockRow {
	id: string;
	farmId: string;
	code: string;
	name: string;
}

export interface TreeRow {
	id: string;
	code: string;
	blockId: string;
	plantedOn: string | null;
	isActive: boolean;
}

export interface TreeMeasurementRow {
	id: string;
	treeId: string;
	diameterCm: number;
	mainBranchCount: number;
	branchCount: number;
	heightM: number;
	occurredOn: string;
	recordedAt: string;
	recordedBy: string;
}

export interface PhaseRecordRow {
	harvestDispatchId?: string | null;
	id: string;
	treeId: string;
	phase: Phase;
	occurredOn: string;
	recordedAt: string;
	season: string | null;
	fruitCount: number | null;
	weightKg: number | null;
	details: JsonRecord | null;
	recordedBy: string;
}

export interface WarehouseRow {
	id: string;
	code: string;
	name: string;
}

export interface GradeRow {
	id: string;
	commodity: string;
	code: string;
	name: string;
	sizeSpec: string | null;
}

export interface BuyerRow {
	id: string;
	name: string;
	type: string;
}

export interface HarvestReceipt {
	warehouseId: string;
	fruitCount: number;
	weightKg: number;
	gradedFruitCount: number;
	gradedWeightKg: number;
	receivedAt: string;
	receivedBy: string;
}

export interface HarvestDispatchRow {
	id: string;
	code: string;
	farmId: string;
	harvestedOn: string;
	fruitCount: number;
	weightKg: number;
	legacy: boolean;
	receipt: HarvestReceipt | null;
	recordedAt: string;
	recordedBy: string;
}

export interface StockLoss {
	shipmentId: string | null;
	fruitCount: number;
	weightKg: number;
	weighing?: { beforeKg: number; weighedKg: number };
	reason: string;
	recordedBy: string;
	recordedAt: string;
}
export interface StockBatchRow {
	completedByDistribution?: boolean;
	harvestDispatchId?: string | null;
	intakeLoss?: { fruitCount: number; weightKg: number } | null;
	losses?: StockLoss[] | null;
	id: string;
	batchCode: string;
	farmId: string;
	warehouseId: string;
	gradeId: string;
	harvestedOn: string;
	fruitCount: number;
	weightKg: number;
	isClosed: boolean;
	recordedAt: string;
	recordedBy: string;
}

export interface ShipmentRow {
	id: string;
	buyerId: string;
	deliveryNoteNo: string;
	shippedOn: string;
	recordedAt: string;
	recordedBy: string;
}

export interface ShipmentItemRow {
	quotedPricePerKg?: number | null;
	finalPricePerKg?: number | null;
	receivedFruitCount?: number | null;
	id: string;
	shipmentId: string;
	stockBatchId: string;
	sentKg: number;
	receivedKg: number | null;
	fruitCount: number | null;
}

export interface SaleRow {
	fromShipmentReceipt?: boolean;
	id: string;
	shipmentId: string | null;
	buyerId: string;
	invoiceNo: string;
	soldOn: string;
	totalAmount: number;
	paymentStatus: PaymentStatus;
	recordedAt: string;
	recordedBy: string;
}

export interface SaleItemRow {
	fruitCount?: number | null;
	id: string;
	saleId: string;
	stockBatchId: string;
	weightKg: number;
}

export interface PaymentRow {
	id: string;
	saleId: string;
	paidOn: string;
	amount: number;
	method: string;
	recordedAt: string;
	recordedBy: string;
}

export interface FarmAssignmentRow {
	id: string;
	userId: string;
	farmId: string;
	role: FarmRole;
}

export interface RecordReviewRow {
	id: string;
	tableName: ReviewableTable;
	recordId: string;
	reviewedBy: string;
	status: ReviewStatus;
	note: string | null;
	reviewedAt: string;
}

export interface AuditLogRow {
	id: string;
	userId: string;
	tableName: ReviewableTable;
	recordId: string;
	oldValues: JsonRecord;
	newValues: JsonRecord;
	reason: string;
	changedAt: string;
}

export type AdminAccessEvent = {
	id: string;
	userId: string;
	recordId: string;
	reason: string;
	oldValues: JsonRecord;
	newValues: JsonRecord;
	changedAt: string;
};

export interface PsmDatabaseState {
	adminAccessEvents?: AdminAccessEvent[];
	users: UserRow[];
	farms: FarmRow[];
	blocks: BlockRow[];
	trees: TreeRow[];
	treeMeasurements: TreeMeasurementRow[];
	phaseRecords: PhaseRecordRow[];
	harvestDispatches?: HarvestDispatchRow[];
	warehouses: WarehouseRow[];
	grades: GradeRow[];
	buyers: BuyerRow[];
	stockBatches: StockBatchRow[];
	shipments: ShipmentRow[];
	shipmentItems: ShipmentItemRow[];
	sales: SaleRow[];
	saleItems: SaleItemRow[];
	payments: PaymentRow[];
	farmAssignments: FarmAssignmentRow[];
	recordReviews: RecordReviewRow[];
	auditLogs: AuditLogRow[];
}
