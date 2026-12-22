import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb, setAuditActor } from "#/db";
import {
	auditLog,
	block,
	buyer,
	farm,
	farmAssignment,
	grade,
	harvestDispatch,
	payment,
	phaseRecord,
	recordReview,
	sale,
	saleItem,
	shipment,
	shipmentItem,
	stockBatch,
	tree,
	treeMeasurement,
	user,
	warehouse,
} from "#/db/schema";
import { createSeedState } from "#/db/seed-data";
import type {
	AdminAccessEvent,
	AuditLogRow,
	BlockRow,
	BuyerRow,
	FarmAssignmentRow,
	FarmRole,
	FarmRow,
	GradeRow,
	HarvestDispatchRow,
	HarvestReceipt,
	JsonRecord,
	PaymentRow,
	Phase,
	PhaseRecordRow,
	PsmDatabaseState,
	RecordReviewRow,
	ReviewableTable,
	ReviewStatus,
	SaleItemRow,
	SaleRow,
	ShipmentItemRow,
	ShipmentRow,
	StockBatchRow,
	TreeMeasurementRow,
	TreeRow,
	UserRow,
	WarehouseRow,
} from "#/db/types";
import {
	getShipmentAmounts,
	getShipmentReceiptVersion,
} from "#/lib/shipment-pricing";
import {
	type MasterRecordKind,
	measurementInputSchema,
	pricePerKgSchema,
} from "#/lib/validation/schemas";
import {
	calculatePaymentStatus,
	calculateWeightDifferenceKg,
	validatePaymentAmount,
	validateReceivedQuantity,
	validateSaleQuantity,
	validateShipmentQuantity,
} from "./business-validation";
import { hasCompleteReceipt, shipmentReferenceKey } from "./distribution";
import { pendingHarvestEntries, readyHarvestIntakes } from "./harvest-dispatch";
import {
	findSupplyChainRecord,
	getReviewVersion,
	indexRecordReviews,
	paymentReviewHold,
	shipmentReviewHold,
} from "./verification";

function getLocalFilePath(): string {
	return (
		process.env.PSM_LOCAL_STORE_PATH ||
		path.resolve(process.cwd(), ".psm-local-data.json")
	);
}

function readLocalState(): PsmDatabaseState {
	const filePath = getLocalFilePath();
	if (!existsSync(filePath)) {
		const initial = createSeedState();
		writeLocalState(initial);
		return initial;
	}
	const raw = readFileSync(filePath, "utf8");
	return JSON.parse(raw) as PsmDatabaseState;
}

function writeLocalState(state: PsmDatabaseState): void {
	const filePath = getLocalFilePath();
	const temporary = filePath + "." + randomUUID() + ".tmp";
	try {
		writeFileSync(temporary, JSON.stringify(state, null, 2), "utf8");
		renameSync(temporary, filePath);
	} finally {
		rmSync(temporary, { force: true });
	}
}

function isoDateStr(d: string | Date | null | undefined): string {
	if (!d) return new Date().toISOString().slice(0, 10);
	if (typeof d === "string") return d.slice(0, 10);
	return d.toISOString().slice(0, 10);
}

function isoTsStr(d: string | Date | null | undefined): string {
	if (!d) return new Date().toISOString();
	if (typeof d === "string") return d;
	return d.toISOString();
}

type Database = NonNullable<ReturnType<typeof getDb>>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Writer = Transaction | null;

let pendingWrite = Promise.resolve();
function writeTransaction<T>(
	work: (db: Writer) => Promise<T>,
	actorId?: string,
): Promise<T> {
	const result = pendingWrite.then(() => {
		const db = getDb();
		if (!db) return work(null);
		// Wait in this process before checking out a connection. The advisory
		// lock also protects concurrent writes from other server processes.
		return db.transaction(async (tx) => {
			await tx.execute(sql`select pg_advisory_xact_lock(18362701)`);
			if (actorId) await setAuditActor(tx, actorId);
			return work(tx);
		});
	});
	pendingWrite = result.then(
		() => undefined,
		() => undefined,
	);
	return result;
}

export async function findSessionUser(
	id: string,
	fallbackEmail?: string | null,
): Promise<UserRow | null> {
	const db = getDb();
	if (!db) {
		const { users } = readLocalState();
		return (
			users.find((row) => row.id === id) ??
			users.find(
				(row) => row.email.toLowerCase() === fallbackEmail?.toLowerCase(),
			) ??
			null
		);
	}
	let [row] = await db.select().from(user).where(eq(user.id, id)).limit(1);
	if (!row && fallbackEmail) {
		[row] = await db
			.select()
			.from(user)
			.where(sql`lower(${user.email}) = lower(${fallbackEmail})`)
			.limit(1);
	}
	return row
		? {
				...row,
				createdAt: isoTsStr(row.createdAt),
				updatedAt: isoTsStr(row.updatedAt),
			}
		: null;
}

export async function loadSessionFarms(
	userId: string,
	isAdmin: boolean,
): Promise<{ farm: FarmRow; role: FarmRole | "admin" }[]> {
	const db = getDb();
	if (db) {
		if (isAdmin)
			return (await db.select().from(farm)).map((row) => ({
				farm: row,
				role: "admin",
			}));
		return db
			.select({ farm, role: farmAssignment.role })
			.from(farmAssignment)
			.innerJoin(farm, eq(farm.id, farmAssignment.farmId))
			.where(eq(farmAssignment.userId, userId));
	}
	const state = readLocalState();
	if (isAdmin) return state.farms.map((row) => ({ farm: row, role: "admin" }));
	return state.farmAssignments
		.filter((row) => row.userId === userId)
		.flatMap((row) => {
			const assigned = state.farms.find((f) => f.id === row.farmId);
			return assigned ? [{ farm: assigned, role: row.role }] : [];
		});
}

export async function loadState(
	db: Database | Writer = getDb(),
	collections?: readonly (keyof PsmDatabaseState)[],
): Promise<PsmDatabaseState> {
	if (!db) {
		return readLocalState();
	}

	// Pool reads can run concurrently. Transactions share one pg connection.
	const pooled = db === getDb();
	let queued: Promise<unknown> = Promise.resolve();
	function read<T>(
		collection: keyof PsmDatabaseState,
		query: PromiseLike<T[]>,
	): Promise<T[]> {
		if (collections && !collections.includes(collection))
			return Promise.resolve([]);

		if (pooled) return Promise.resolve(query);
		const result = queued.then(() => query);
		queued = result;
		return result;
	}

	const [
		users,
		farms,
		blocks,
		trees,
		treeMeasurements,
		phaseRecords,
		harvestDispatches,
		warehouses,
		grades,
		buyers,
		stockBatches,
		shipments,
		shipmentItems,
		sales,
		saleItems,
		payments,
		farmAssignments,
		recordReviews,
		auditLogs,
	] = await Promise.all([
		read("users", db.select().from(user)),
		read("farms", db.select().from(farm)),
		read("blocks", db.select().from(block)),
		read("trees", db.select().from(tree)),
		read("treeMeasurements", db.select().from(treeMeasurement)),
		read("phaseRecords", db.select().from(phaseRecord)),
		read("harvestDispatches", db.select().from(harvestDispatch)),
		read("warehouses", db.select().from(warehouse)),
		read("grades", db.select().from(grade)),
		read("buyers", db.select().from(buyer)),
		read("stockBatches", db.select().from(stockBatch)),
		read("shipments", db.select().from(shipment)),
		read("shipmentItems", db.select().from(shipmentItem)),
		read("sales", db.select().from(sale)),
		read("saleItems", db.select().from(saleItem)),
		read("payments", db.select().from(payment)),
		read("farmAssignments", db.select().from(farmAssignment)),
		read("recordReviews", db.select().from(recordReview)),
		read(
			"auditLogs",
			db.select().from(auditLog).where(
				and(ne(auditLog.tableName, "admin_access"), isNull(auditLog.operation)),
			),
		),
	]);

	return {
		users: users.map((u) => ({
			...u,
			createdAt: isoTsStr(u.createdAt),
			updatedAt: isoTsStr(u.updatedAt),
		})),
		farms,
		blocks,
		trees: trees.map((t) => ({
			...t,
			plantedOn: t.plantedOn ? isoDateStr(t.plantedOn) : null,
		})),
		treeMeasurements: treeMeasurements.map((m) => ({
			...m,
			diameterCm: Number(m.diameterCm),
			heightM: Number(m.heightM),
			occurredOn: isoDateStr(m.occurredOn),
			recordedAt: isoTsStr(m.recordedAt),
		})),
		phaseRecords: phaseRecords.map((p) => ({
			...p,
			weightKg: p.weightKg !== null ? Number(p.weightKg) : null,
			occurredOn: isoDateStr(p.occurredOn),
			recordedAt: isoTsStr(p.recordedAt),
		})),
		harvestDispatches: harvestDispatches.map((dispatch) => ({
			...dispatch,
			weightKg: Number(dispatch.weightKg),
			harvestedOn: isoDateStr(dispatch.harvestedOn),
			recordedAt: isoTsStr(dispatch.recordedAt),
		})),
		warehouses,
		grades,
		buyers,
		stockBatches: stockBatches.map((s) => ({
			...s,
			weightKg: Number(s.weightKg),
			harvestedOn: isoDateStr(s.harvestedOn),
			recordedAt: isoTsStr(s.recordedAt),
		})),
		shipments: shipments.map((s) => ({
			...s,
			shippedOn: isoDateStr(s.shippedOn),
			recordedAt: isoTsStr(s.recordedAt),
		})),
		shipmentItems: shipmentItems.map((si) => ({
			...si,
			sentKg: Number(si.sentKg),
			quotedPricePerKg:
				si.quotedPricePerKg === null ? null : Number(si.quotedPricePerKg),
			finalPricePerKg:
				si.finalPricePerKg === null ? null : Number(si.finalPricePerKg),
			receivedKg: si.receivedKg !== null ? Number(si.receivedKg) : null,
		})),
		sales: sales.map((s) => ({
			...s,
			totalAmount: Number(s.totalAmount),
			soldOn: isoDateStr(s.soldOn),
			recordedAt: isoTsStr(s.recordedAt),
		})),
		saleItems: saleItems.map((si) => ({
			...si,
			weightKg: Number(si.weightKg),
		})),
		payments: payments.map((p) => ({
			...p,
			amount: Number(p.amount),
			paidOn: isoDateStr(p.paidOn),
			recordedAt: isoTsStr(p.recordedAt),
		})),
		farmAssignments,
		recordReviews: recordReviews.map((r) => ({
			...r,
			tableName: r.tableName as ReviewableTable,
			reviewedAt: isoTsStr(r.reviewedAt),
		})),
		auditLogs: auditLogs.map((a) => ({
			...a,
			tableName: a.tableName as ReviewableTable,
			changedAt: isoTsStr(a.changedAt),
		})),
	};
}

// A document belongs to a farm only when every line belongs to that farm.
function ownedDocumentIds<T extends { stockBatchId: string }>(
	items: T[],
	documentId: (item: T) => string,
	batchIds: Set<string>,
) {
	const owned = new Set<string>();
	const foreign = new Set<string>();
	for (const item of items) {
		(batchIds.has(item.stockBatchId) ? owned : foreign).add(documentId(item));
	}
	for (const id of foreign) owned.delete(id);
	return owned;
}

export function scopeTransactions(
	state: PsmDatabaseState,
	farmId: string,
): PsmDatabaseState {
	const stockBatches = state.stockBatches.filter((b) => b.farmId === farmId);
	const batchIds = new Set(stockBatches.map((b) => b.id));
	const shipmentIds = ownedDocumentIds(
		state.shipmentItems,
		(i) => i.shipmentId,
		batchIds,
	);
	const saleIds = ownedDocumentIds(state.saleItems, (i) => i.saleId, batchIds);
	const sales = state.sales.filter(
		(s) =>
			saleIds.has(s.id) && (!s.shipmentId || shipmentIds.has(s.shipmentId)),
	);
	const visibleSales = new Set(sales.map((s) => s.id));
	return {
		...state,
		harvestDispatches: state.harvestDispatches?.filter(
			(dispatch) => dispatch.farmId === farmId,
		),
		stockBatches,
		sales,
		shipments: state.shipments.filter((s) => shipmentIds.has(s.id)),
		shipmentItems: state.shipmentItems.filter((i) =>
			shipmentIds.has(i.shipmentId),
		),
		saleItems: state.saleItems.filter((i) => visibleSales.has(i.saleId)),
		payments: state.payments.filter((p) => visibleSales.has(p.saleId)),
	};
}

export async function loadFarmTransactions(farmId: string) {
	const state = scopeTransactions(await loadState(), farmId);
	const reviewed = new Set(
		state.recordReviews
			.filter(
				(review) =>
					review.tableName === "shipment" &&
					(review.status === "verified" || review.status === "corrected"),
			)
			.map((review) => review.recordId),
	);
	const linesByShipment = new Map<string, ShipmentItemRow[]>();
	const linesByBatch = new Map<string, ShipmentItemRow[]>();
	for (const line of state.shipmentItems) {
		const shipmentLines = linesByShipment.get(line.shipmentId);
		if (shipmentLines) shipmentLines.push(line);
		else linesByShipment.set(line.shipmentId, [line]);
		const batchLines = linesByBatch.get(line.stockBatchId);
		if (batchLines) batchLines.push(line);
		else linesByBatch.set(line.stockBatchId, [line]);
	}
	const completeShipments = new Set<string>();
	for (const [shipmentId, lines] of linesByShipment)
		if (reviewed.has(shipmentId) && hasCompleteReceipt(lines))
			completeShipments.add(shipmentId);
	state.stockBatches = state.stockBatches.map((batch) => {
		if (batch.isClosed) return batch;
		const lines = linesByBatch.get(batch.id);
		if (
			!lines ||
			!lines.every((line) => completeShipments.has(line.shipmentId))
		)
			return batch;
		const balance = computeBatchMetrics(state, batch);
		if (
			balance.remainingStockKg > 0 ||
			(batch.intakeLoss && balance.remainingFruitCount > 0)
		)
			return batch;
		return { ...batch, isClosed: true, completedByDistribution: true };
	});
	return state;
}

export function shipmentBalance(
	state: PsmDatabaseState,
	batchId: string,
	shipmentId: string,
) {
	const received = state.shipmentItems
		.filter((i) => i.stockBatchId === batchId && i.shipmentId === shipmentId)
		.reduce((total, i) => total + (i.receivedKg ?? 0), 0);
	const invoices = new Set(
		state.sales.filter((s) => s.shipmentId === shipmentId).map((s) => s.id),
	);
	const sold = state.saleItems
		.filter((i) => i.stockBatchId === batchId && invoices.has(i.saleId))
		.reduce((total, i) => total + i.weightKg, 0);
	const losses =
		state.stockBatches
			.find((b) => b.id === batchId)
			?.losses?.filter((l) => l.shipmentId === shipmentId)
			.reduce((sum, l) => sum + l.weightKg, 0) ?? 0;
	return Math.round((received - sold - losses) * 100) / 100;
}

export function receiptFruitBalance(
	state: PsmDatabaseState,
	batch: StockBatchRow,
	shipmentId: string,
) {
	const receipt = state.shipmentItems.find(
		(i) => i.stockBatchId === batch.id && i.shipmentId === shipmentId,
	);
	if (receipt?.receivedFruitCount == null) return null;
	const invoices = new Set(
		state.sales.filter((s) => s.shipmentId === shipmentId).map((s) => s.id),
	);
	const sold = state.saleItems.filter(
		(i) => i.stockBatchId === batch.id && invoices.has(i.saleId),
	);
	return (
		receipt.receivedFruitCount -
		sold.reduce((sum, i) => sum + (i.fruitCount ?? 0), 0) -
		(batch.losses ?? [])
			.filter((l) => l.shipmentId === shipmentId)
			.reduce((sum, l) => sum + l.fruitCount, 0)
	);
}

export async function recordStockLoss(
	input: {
		farmId: string;
		batchId: string;
		fruitCount: number;
		reason: string;
		recordedBy: string;
	} & (
		| { shipmentId: string | null; weightKg: number }
		| { shipmentId: null; weighedKg: number; expectedRemainingKg: number }
	),
) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, [
			"stockBatches",
			"shipmentItems",
			"sales",
			"saleItems",
		]);
		const batch = state.stockBatches.find(
			(b) => b.id === input.batchId && b.farmId === input.farmId,
		);
		if (!batch || batch.isClosed) throw new Error("Batch tidak tersedia.");
		const balance = computeBatchMetrics(state, batch);
		const available = input.shipmentId
			? shipmentBalance(state, batch.id, input.shipmentId)
			: balance.remainingStockKg;
		const availableFruit = input.shipmentId
			? receiptFruitBalance(state, batch, input.shipmentId)
			: balance.remainingFruitCount;
		let weightKg: number;
		let weighing: { beforeKg: number; weighedKg: number } | undefined;
		if ("weighedKg" in input) {
			if (input.expectedRemainingKg !== balance.remainingStockKg)
				return {
					status: "stock_changed",
					remainingKg: balance.remainingStockKg,
				} as const;
			weightKg = calculateWeightDifferenceKg(
				balance.remainingStockKg,
				input.weighedKg,
			);
			if (weightKg < 0)
				throw new Error("Berat timbang ulang melebihi saldo gudang.");
			if (weightKg === 0)
				throw new Error("Berat timbang ulang sama dengan saldo gudang.");
			weighing = {
				beforeKg: balance.remainingStockKg,
				weighedKg: input.weighedKg,
			};
		} else {
			weightKg = input.weightKg;
		}
		if (
			weightKg > available ||
			(input.fruitCount > 0 &&
				availableFruit != null &&
				input.fruitCount > availableFruit)
		)
			throw new Error("Susut melebihi saldo di lokasi ini.");
		const { shipmentId, fruitCount, reason, recordedBy } = input;
		batch.losses = [
			...(batch.losses ?? []),
			{
				shipmentId,
				weightKg,
				fruitCount,
				...(weighing && { weighing }),
				reason,
				recordedBy,
				recordedAt: new Date().toISOString(),
			},
		];
		if (db)
			await db
				.update(stockBatch)
				.set({ losses: batch.losses })
				.where(eq(stockBatch.id, batch.id));
		else writeLocalState(state);
		return { status: "recorded", weightKg } as const;
	}, input.recordedBy);
}

export function computeBatchMetrics(
	state: PsmDatabaseState,
	batch: StockBatchRow,
) {
	const shipItems = state.shipmentItems.filter(
		(si) => si.stockBatchId === batch.id,
	);
	const sentKg = shipItems.reduce((s, si) => s + si.sentKg, 0);
	const receivedKg = shipItems.reduce((s, si) => s + (si.receivedKg ?? 0), 0);
	const soldKg = state.saleItems
		.filter((si) => si.stockBatchId === batch.id)
		.reduce((s, si) => s + si.weightKg, 0);

	const directInvoices = new Set(
		state.sales.filter((s) => !s.shipmentId).map((s) => s.id),
	);
	const directKg = state.saleItems
		.filter((i) => i.stockBatchId === batch.id && directInvoices.has(i.saleId))
		.reduce((total, i) => total + i.weightKg, 0);
	const warehouseLosses = (batch.losses ?? []).filter((l) => !l.shipmentId);
	const lostKg = warehouseLosses.reduce((s, l) => s + l.weightKg, 0);
	const remainingFruitCount =
		batch.fruitCount -
		shipItems.reduce((s, i) => s + (i.fruitCount ?? 0), 0) -
		state.saleItems
			.filter(
				(i) => i.stockBatchId === batch.id && directInvoices.has(i.saleId),
			)
			.reduce((s, i) => s + (i.fruitCount ?? 0), 0) -
		warehouseLosses.reduce((s, l) => s + l.fruitCount, 0);
	const remainingStockKg = Math.max(
		0,
		Math.round((batch.weightKg - sentKg - directKg - lostKg) * 100) / 100,
	);
	const availableForSaleKg = Math.max(
		0,
		Math.round(
			(batch.weightKg -
				sentKg +
				receivedKg -
				soldKg -
				(batch.losses ?? []).reduce((s, l) => s + l.weightKg, 0)) *
				100,
		) / 100,
	);

	return {
		sentKg: Math.round(sentKg * 100) / 100,
		receivedKg: Math.round(receivedKg * 100) / 100,
		soldKg: Math.round(soldKg * 100) / 100,
		remainingFruitCount,
		remainingStockKg,
		availableForSaleKg,
	};
}

export async function insertPhaseRecord(input: {
	treeId: string;
	phase: Phase;
	occurredOn: string;
	season?: string | null;
	fruitCount?: number | null;
	weightKg?: number | null;
	details?: JsonRecord | null;
	recordedBy: string;
}): Promise<PhaseRecordRow> {
	const row: PhaseRecordRow = {
		id: randomUUID(),
		treeId: input.treeId,
		phase: input.phase,
		occurredOn: input.occurredOn,
		recordedAt: new Date().toISOString(),
		season: input.season ?? null,
		fruitCount: input.fruitCount ?? null,
		weightKg: input.weightKg ?? null,
		details: input.details ?? null,
		recordedBy: input.recordedBy,
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(phaseRecord).values({
				...row,
				weightKg: row.weightKg !== null ? String(row.weightKg) : null,
				recordedAt: new Date(row.recordedAt),
			});
			if (row.phase === "planting")
				await db
					.update(tree)
					.set({ plantedOn: row.occurredOn })
					.where(eq(tree.id, row.treeId));
			return row;
		}
		const state = readLocalState();
		const plantedTree = state.trees.find((t) => t.id === row.treeId);
		if (!plantedTree) throw new Error("Pohon tidak ditemukan.");
		if (row.phase === "planting") plantedTree.plantedOn = row.occurredOn;
		state.phaseRecords.push(row);
		writeLocalState(state);
		return row;
	}, input.recordedBy);
}

export async function insertTreeMeasurement(input: {
	treeId: string;
	diameterCm: number;
	mainBranchCount: number;
	branchCount: number;
	heightM: number;
	occurredOn: string;
	recordedBy: string;
}): Promise<TreeMeasurementRow> {
	// A new measurement is recorded separately to preserve measurement history.
	const row: TreeMeasurementRow = {
		id: randomUUID(),
		treeId: input.treeId,
		diameterCm: input.diameterCm,
		mainBranchCount: input.mainBranchCount,
		branchCount: input.branchCount,
		heightM: input.heightM,
		occurredOn: input.occurredOn,
		recordedAt: new Date().toISOString(),
		recordedBy: input.recordedBy,
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(treeMeasurement).values({
				...row,
				diameterCm: String(row.diameterCm),
				heightM: String(row.heightM),
				recordedAt: new Date(row.recordedAt),
			});
			return row;
		}
		const state = readLocalState();
		if (!state.trees.some((record) => record.id === row.treeId)) {
			throw new Error("Pohon tidak ditemukan.");
		}
		state.treeMeasurements.push(row);
		writeLocalState(state);
		return row;
	}, input.recordedBy);
}

export function generateNextBatchCode(
	state: PsmDatabaseState,
	farmId: string,
	harvestedOn: string,
): string {
	const farmObj = state.farms.find((f) => f.id === farmId);
	const farmCode = farmObj?.code ?? "PSM";
	const ym = harvestedOn.slice(0, 7);
	const existing = state.stockBatches.filter(
		(b) => b.farmId === farmId && b.harvestedOn.startsWith(ym),
	).length;
	const suffix = String.fromCharCode(65 + (existing % 26));
	const seq = existing >= 26 ? `${Math.floor(existing / 26)}${suffix}` : suffix;
	return farmCode === "ARJ"
		? `BCH-${ym}-${seq}`
		: `BCH-${farmCode}-${ym}-${seq}`;
}

export async function insertStockBatch(input: {
	intakeLoss?: { fruitCount: number; weightKg: number };
	farmId: string;
	warehouseId: string;
	gradeId: string;
	harvestedOn: string;
	fruitCount: number;
	weightKg: number;
	recordedBy: string;
}): Promise<StockBatchRow> {
	return writeTransaction(async (db) => {
		const state = await loadState(db);
		if (!state.farms.some((f) => f.id === input.farmId)) {
			throw new Error("Kebun asal tidak ditemukan.");
		}
		const selectedGrade = state.grades.find((row) => row.id === input.gradeId);
		if (
			!selectedGrade ||
			!state.warehouses.some((row) => row.id === input.warehouseId)
		) {
			throw new Error("Periksa grade dan gudang penerima.");
		}
		if (input.intakeLoss) {
			const blockIds = new Set(
				state.blocks.filter((b) => b.farmId === input.farmId).map((b) => b.id),
			);
			const trees = new Set(
				state.trees.filter((t) => blockIds.has(t.blockId)).map((t) => t.id),
			);
			const harvested = state.phaseRecords.filter(
				(p) =>
					p.phase === "harvest" &&
					trees.has(p.treeId) &&
					p.occurredOn === input.harvestedOn,
			);
			const graded = state.stockBatches.filter(
				(b) => b.farmId === input.farmId && b.harvestedOn === input.harvestedOn,
			);
			if (
				input.fruitCount +
					input.intakeLoss.fruitCount +
					graded.reduce(
						(n, b) => n + b.fruitCount + (b.intakeLoss?.fruitCount ?? 0),
						0,
					) >
					harvested.reduce((n, p) => n + (p.fruitCount ?? 0), 0) ||
				input.weightKg +
					input.intakeLoss.weightKg +
					graded.reduce(
						(n, b) => n + b.weightKg + (b.intakeLoss?.weightKg ?? 0),
						0,
					) >
					harvested.reduce((n, p) => n + (p.weightKg ?? 0), 0) + 0.000001
			)
				throw new Error(
					"Jumlah diterima dan rusak melebihi sisa kiriman petik.",
				);
			const farm = state.farms.find((f) => f.id === input.farmId);
			if (selectedGrade.commodity !== farm?.commodity)
				throw new Error("Periksa grade dan gudang penerima.");
		}
		const batchCode = generateNextBatchCode(
			state,
			input.farmId,
			input.harvestedOn,
		);
		const row: StockBatchRow = {
			id: randomUUID(),
			batchCode,
			intakeLoss: input.intakeLoss ?? null,
			losses: input.intakeLoss ? [] : null,
			farmId: input.farmId,
			warehouseId: input.warehouseId,
			gradeId: input.gradeId,
			harvestedOn: input.harvestedOn,
			fruitCount: input.fruitCount,
			weightKg: input.weightKg,
			isClosed: false,
			recordedAt: new Date().toISOString(),
			recordedBy: input.recordedBy,
		};
		if (db) {
			await db.insert(stockBatch).values({
				...row,
				weightKg: String(row.weightKg),
				recordedAt: new Date(row.recordedAt),
			});
			return row;
		}
		const local = readLocalState();
		local.stockBatches.push(row);
		writeLocalState(local);
		return row;
	}, input.recordedBy);
}

export function createHarvestDispatch(input: {
	farmId: string;
	phaseIds: string[];
	recordedBy: string;
}) {
	return writeTransaction(async (db) => {
		const state = await loadState(db);
		const selectedIds = new Set(input.phaseIds);
		const selected = pendingHarvestEntries(state, input.farmId).filter(
			(entry) => selectedIds.has(entry.id),
		);
		const harvestedOn = selected[0]?.date;
		if (
			!harvestedOn ||
			selected.length !== selectedIds.size ||
			selected.some((entry) => entry.date !== harvestedOn)
		) {
			throw new Error(
				"Pilih petikan pada satu tanggal yang masih tersedia. Muat ulang untuk melihat petikan terbaru.",
			);
		}
		const dispatches = state.harvestDispatches ?? [];
		const seq =
			dispatches.filter(
				(dispatch) => !dispatch.legacy && dispatch.harvestedOn === harvestedOn,
			).length + 1;
		const dispatch: HarvestDispatchRow = {
			id: randomUUID(),
			code: [
				"KRM",
				harvestedOn.replaceAll("-", ""),
				String(seq).padStart(3, "0"),
			].join("-"),
			farmId: input.farmId,
			harvestedOn,
			fruitCount: selected.reduce(
				(total, entry) => total + entry.fruitCount,
				0,
			),
			weightKg:
				Math.round(
					selected.reduce((total, entry) => total + entry.weightKg, 0) * 100,
				) / 100,
			legacy: false,
			receipt: null,
			recordedAt: new Date().toISOString(),
			recordedBy: input.recordedBy,
		};
		if (db) {
			await db.insert(harvestDispatch).values({
				...dispatch,
				weightKg: String(dispatch.weightKg),
				recordedAt: new Date(dispatch.recordedAt),
			});
			await db
				.update(phaseRecord)
				.set({ harvestDispatchId: dispatch.id })
				.where(inArray(phaseRecord.id, [...selectedIds]));
		} else {
			state.harvestDispatches = [...dispatches, dispatch];
			for (const phase of state.phaseRecords) {
				if (selectedIds.has(phase.id)) phase.harvestDispatchId = dispatch.id;
			}
			writeLocalState(state);
		}
		return dispatch;
	}, input.recordedBy);
}

export function receiveHarvestDispatch(input: {
	lotId: string;
	farmIds: ReadonlySet<string>;
	warehouseId: string;
	fruitCount: number;
	weightKg: number;
	grades: { gradeId: string; fruitCount: number; weightKg: number }[];
	recordedBy: string;
}) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, [
			"farms",
			"harvestDispatches",
			"warehouses",
			"grades",
			"stockBatches",
			// Legacy lots are addressed by farm/date and rely on harvest history.
			...(input.lotId.includes("/")
				? (["blocks", "trees", "phaseRecords"] as const)
				: []),
		]);
		const lot = readyHarvestIntakes(state, input.farmIds).find(
			(entry) => entry.id === input.lotId,
		);
		if (!lot)
			throw new Error(
				"Kiriman sudah diterima atau tidak tersedia. Muat ulang daftar kiriman.",
			);
		const commodity = state.farms.find(
			(farm) => farm.id === lot.farmId,
		)?.commodity;
		const gradeIds = new Set(
			state.grades
				.filter((grade) => grade.commodity === commodity)
				.map((grade) => grade.id),
		);
		if (
			!state.warehouses.some((warehouse) => warehouse.id === input.warehouseId)
		)
			throw new Error("Pilih gudang penerima yang tersedia.");
		if (
			input.grades.some((grade) => !gradeIds.has(grade.gradeId)) ||
			new Set(input.grades.map((grade) => grade.gradeId)).size !==
				input.grades.length
		)
			throw new Error(
				"Pilih grade yang sesuai dan berbeda untuk setiap baris.",
			);
		const gradedFruitCount = input.grades.reduce(
			(total, grade) => total + grade.fruitCount,
			0,
		);
		const gradedWeightCents = input.grades.reduce(
			(total, grade) => total + Math.round(grade.weightKg * 100),
			0,
		);
		const receivedWeightCents = Math.round(input.weightKg * 100);
		if (
			input.fruitCount > lot.fruitCount ||
			receivedWeightCents > Math.round(lot.weightKg * 100)
		)
			throw new Error(
				"Jumlah atau berat yang tiba melebihi total kiriman. Cocokkan angka dengan petugas kebun.",
			);
		if (
			gradedFruitCount > input.fruitCount ||
			gradedWeightCents > receivedWeightCents
		)
			throw new Error(
				"Total hasil grading melebihi jumlah atau berat yang tiba.",
			);
		const receipt: HarvestReceipt = {
			warehouseId: input.warehouseId,
			fruitCount: input.fruitCount,
			weightKg: input.weightKg,
			gradedFruitCount,
			gradedWeightKg: gradedWeightCents / 100,
			receivedAt: new Date().toISOString(),
			receivedBy: input.recordedBy,
		};
		const saved = state.harvestDispatches?.find(
			(dispatch) => dispatch.id === lot.id,
		);
		const dispatch: HarvestDispatchRow = saved
			? { ...saved, receipt }
			: {
					...lot,
					id: randomUUID(),
					receipt,
					recordedAt: receipt.receivedAt,
					recordedBy: input.recordedBy,
				};
		const batches: StockBatchRow[] = [];
		for (const grade of input.grades) {
			const batch: StockBatchRow = {
				...grade,
				id: randomUUID(),
				batchCode: generateNextBatchCode(
					state,
					dispatch.farmId,
					dispatch.harvestedOn,
				),
				harvestDispatchId: dispatch.id,
				farmId: dispatch.farmId,
				warehouseId: input.warehouseId,
				harvestedOn: dispatch.harvestedOn,
				intakeLoss: { fruitCount: 0, weightKg: 0 },
				losses: [],
				isClosed: false,
				recordedAt: receipt.receivedAt,
				recordedBy: input.recordedBy,
			};
			state.stockBatches.push(batch);
			batches.push(batch);
		}
		if (db) {
			if (saved) {
				await db
					.update(harvestDispatch)
					.set({ receipt })
					.where(eq(harvestDispatch.id, dispatch.id));
			} else {
				await db.insert(harvestDispatch).values({
					...dispatch,
					weightKg: String(dispatch.weightKg),
					recordedAt: new Date(dispatch.recordedAt),
				});
			}
			if (batches.length)
				await db.insert(stockBatch).values(
					batches.map((batch) => ({
						...batch,
						weightKg: String(batch.weightKg),
						recordedAt: new Date(batch.recordedAt),
					})),
				);
		} else {
			state.harvestDispatches = (state.harvestDispatches ?? [])
				.filter((row) => row.id !== dispatch.id)
				.concat(dispatch);
			writeLocalState(state);
		}
		return { dispatch, batches };
	}, input.recordedBy);
}

interface ShipmentLine {
	quotedPricePerKg?: number;
	stockBatchId: string;
	sentKg: number;
	receivedKg?: number | null;
	fruitCount?: number | null;
	receivedFruitCount?: number | null;
}
type ShipmentHeader = {
	buyerId: string;
	deliveryNoteNo?: string;
	requestId?: string;
	shippedOn: string;
	recordedBy: string;
};
export async function insertShipment(input: ShipmentHeader & ShipmentLine) {
	const result = await insertShipmentLines({ ...input, items: [input] });
	return { shipment: result.shipment, item: result.items[0] };
}
export async function insertShipmentLines(
	input: ShipmentHeader & { items: ShipmentLine[]; farmId?: string },
) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, [
			"buyers",
			"stockBatches",
			"shipments",
			"shipmentItems",
			"sales",
			"saleItems",
			"recordReviews",
		]);
		if (!state.buyers.some((b) => b.id === input.buyerId))
			throw new Error("Pembeli tidak ditemukan.");
		if (
			!input.items.length ||
			new Set(input.items.map((l) => l.stockBatchId)).size !==
				input.items.length
		)
			throw new Error("Pilih batch berbeda untuk setiap baris.");
		const shipRow: ShipmentRow = {
			id: input.requestId ?? randomUUID(),
			buyerId: input.buyerId,
			deliveryNoteNo: input.deliveryNoteNo?.trim() ?? "",
			shippedOn: input.shippedOn,
			recordedAt: new Date().toISOString(),
			recordedBy: input.recordedBy,
		};
		const batchById = new Map(
			state.stockBatches.map((batch) => [batch.id, batch]),
		);
		const batches = input.items.map((line) => {
			const batch = batchById.get(line.stockBatchId);
			if (
				!batch ||
				batch.isClosed ||
				(input.farmId && batch.farmId !== input.farmId)
			)
				throw new Error("Batch tidak tersedia.");
			return batch;
		});
		const farmIds = new Set(batches.map((batch) => batch.farmId));
		if (farmIds.size !== 1) throw new Error("Pilih stok dari kebun yang sama.");
		const existing = state.shipments.find((row) => row.id === shipRow.id);
		if (existing) {
			const items = state.shipmentItems.filter(
				(row) => row.shipmentId === existing.id,
			);
			if (
				existing.recordedBy === input.recordedBy &&
				existing.buyerId === input.buyerId &&
				existing.shippedOn === input.shippedOn &&
				items.length === input.items.length &&
				input.items.every((line) =>
					items.some(
						(item) =>
							item.stockBatchId === line.stockBatchId &&
							item.sentKg === line.sentKg &&
							item.fruitCount === (line.fruitCount ?? null) &&
							item.quotedPricePerKg === (line.quotedPricePerKg ?? null),
					),
				)
			)
				return { shipment: existing, items };
			throw new Error("Permintaan distribusi ini sudah digunakan.");
		}
		const reviews = indexRecordReviews(state.recordReviews);
		if (
			batches.some(
				(batch) => reviews.get("stock_batch:" + batch.id) === "rejected",
			)
		)
			throw new Error(
				"Pilih batch lain. Ada stok yang ditolak dan perlu diperiksa.",
			);
		if (!shipRow.deliveryNoteNo) {
			const serial = db
				? Number(
						(
							await db.execute<{ serial: string }>(
								sql`select nextval('delivery_note_sequence') as serial`,
							)
						).rows[0].serial,
					)
				: state.shipments.reduce((current, row) => {
						const number = Number(
							/^SJ-(?:\d{4}-\d{2}-)?(\d{1,9})$/i.exec(
								row.deliveryNoteNo.trim(),
							)?.[1] ?? 0,
						);
						return Math.max(current, number);
					}, 0) + 1;
			shipRow.deliveryNoteNo = "SJ-" + String(serial).padStart(6, "0");
		}
		const reference = shipmentReferenceKey(shipRow);
		const matchingIds = new Set(
			state.shipments
				.filter((saved) => shipmentReferenceKey(saved) === reference)
				.map((saved) => saved.id),
		);
		if (
			state.shipmentItems.some((item) => {
				const batch = batchById.get(item.stockBatchId);
				return (
					batch && farmIds.has(batch.farmId) && matchingIds.has(item.shipmentId)
				);
			})
		) {
			throw new Error(
				"Nomor surat jalan ini sudah dipakai untuk toko dan tanggal yang sama. Periksa pengiriman yang sudah tercatat di Rincian distribusi.",
			);
		}
		const items = input.items.map((line, index) => {
			const batch = batches[index];
			const balance = computeBatchMetrics(state, batch);
			if (
				batch.intakeLoss &&
				(!line.fruitCount ||
					(line.receivedKg != null && line.receivedFruitCount == null))
			)
				throw new Error(
					"Isi jumlah buah kirim dan jumlah buah yang sudah diterima.",
				);
			const check = validateShipmentQuantity(
				line.sentKg,
				balance.remainingStockKg,
			);
			if (!check.ok) throw new Error(check.error);
			if (line.receivedKg != null) {
				const check = validateReceivedQuantity(line.receivedKg, line.sentKg);
				if (!check.ok) throw new Error(check.error);
			}
			if (
				line.fruitCount != null &&
				line.fruitCount > balance.remainingFruitCount
			)
				throw new Error("Jumlah kirim melebihi jumlah buah tersedia.");
			return {
				id: randomUUID(),
				shipmentId: shipRow.id,
				stockBatchId: batch.id,
				quotedPricePerKg: line.quotedPricePerKg ?? null,
				finalPricePerKg: null,
				sentKg: line.sentKg,
				receivedKg: line.receivedKg ?? null,
				fruitCount: line.fruitCount ?? null,
				receivedFruitCount: line.receivedFruitCount ?? null,
			};
		});
		if (db) {
			await db
				.insert(shipment)
				.values({ ...shipRow, recordedAt: new Date(shipRow.recordedAt) });
			await db.insert(shipmentItem).values(
				items.map((i) => ({
					...i,
					sentKg: String(i.sentKg),
					quotedPricePerKg:
						i.quotedPricePerKg == null ? null : String(i.quotedPricePerKg),
					finalPricePerKg: null,
					receivedKg: i.receivedKg === null ? null : String(i.receivedKg),
				})),
			);
		} else {
			state.shipments.push(shipRow);
			state.shipmentItems.push(...items);
			writeLocalState(state);
		}
		return { shipment: shipRow, items };
	}, input.recordedBy);
}

type ShipmentReceiptLine = {
	finalPricePerKg?: number | null;
	shipmentItemId: string;
	receivedFruitCount?: number;
	receivedKg: number;
};

export async function setShipmentItemReceivedKg(
	line: ShipmentReceiptLine,
): Promise<ShipmentItemRow> {
	const [item] = await writeShipmentReceipts([line]);
	return item;
}

export function saveShipmentReceipts(input: {
	farmId: string;
	shipmentId: string;
	expectedVersion?: string;
	actorId?: string;
	items: ShipmentReceiptLine[];
}) {
	return writeShipmentReceipts(input.items, input);
}

function writeShipmentReceipts(
	lines: ShipmentReceiptLine[],
	shipmentScope?: {
		farmId: string;
		shipmentId: string;
		expectedVersion?: string;
		actorId?: string;
	},
) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, [
			"stockBatches",
			"shipments",
			"shipmentItems",
			"sales",
			"saleItems",
		]);
		const scoped = shipmentScope
			? scopeTransactions(state, shipmentScope.farmId)
			: state;
		const items = new Map(scoped.shipmentItems.map((item) => [item.id, item]));
		const batches = new Map(
			scoped.stockBatches.map((batch) => [batch.id, batch]),
		);
		if (new Set(lines.map((line) => line.shipmentItemId)).size !== lines.length)
			throw new Error("Setiap baris penerimaan hanya dapat dicatat sekali.");
		const changes: ShipmentItemRow[] = [];
		const result = lines.map((line) => {
			const item = items.get(line.shipmentItemId);
			if (
				!item ||
				(shipmentScope && item.shipmentId !== shipmentScope.shipmentId)
			)
				throw new Error(
					"Item pengiriman tidak ditemukan pada surat jalan ini.",
				);

			if (
				shipmentBalance(state, item.stockBatchId, item.shipmentId) +
					line.receivedKg -
					(item.receivedKg ?? 0) <
				-0.000001
			) {
				throw new Error(
					"Jumlah diterima lebih kecil dari jumlah yang sudah dijual.",
				);
			}
			const batch = batches.get(item.stockBatchId);
			const nextCount =
				line.receivedFruitCount ?? item.receivedFruitCount ?? null;
			if (
				line.receivedFruitCount != null &&
				(item.fruitCount == null ||
					line.receivedFruitCount > item.fruitCount ||
					!batch ||
					line.receivedFruitCount +
						(receiptFruitBalance(state, batch, item.shipmentId) ?? 0) -
						(item.receivedFruitCount ?? 0) <
						0)
			)
				throw new Error(
					"Jumlah buah diterima tidak sesuai dengan pengiriman atau penjualan.",
				);
			if (batch?.intakeLoss && nextCount == null)
				throw new Error("Isi jumlah buah diterima.");
			const check = validateReceivedQuantity(line.receivedKg, item.sentKg);
			const nextPrice =
				line.finalPricePerKg === undefined
					? (item.finalPricePerKg ?? null)
					: line.finalPricePerKg;
			if (nextPrice != null) pricePerKgSchema.parse(nextPrice);
			if (!check.ok) throw new Error(check.error);
			if (
				line.receivedKg === item.receivedKg &&
				nextCount === (item.receivedFruitCount ?? null) &&
				nextPrice === (item.finalPricePerKg ?? null)
			)
				return item;

			const updated = {
				...item,
				receivedKg: line.receivedKg,
				receivedFruitCount: nextCount,
				finalPricePerKg: nextPrice,
			};
			changes.push(updated);
			return updated;
		});

		if (!changes.length) return result;
		if (shipmentScope?.expectedVersion !== undefined) {
			const currentLines = scoped.shipmentItems.filter(
				(item) => item.shipmentId === shipmentScope.shipmentId,
			);
			if (
				getShipmentReceiptVersion(currentLines) !==
				shipmentScope.expectedVersion
			) {
				throw new Error(
					"Penerimaan berubah sejak formulir dibuka. Muat ulang halaman dan periksa angka terbaru sebelum menyimpan.",
				);
			}
		}
		const changedItemIds = new Map(changes.map((item) => [item.id, item]));
		const changedShipmentIds = new Set(changes.map((item) => item.shipmentId));
		if (
			state.sales.some(
				(row) =>
					row.fromShipmentReceipt &&
					row.shipmentId &&
					changedShipmentIds.has(row.shipmentId),
			)
		)
			throw new Error("Penerimaan sudah menjadi dasar tagihan dan terkunci.");
		if (db) {
			for (const item of changes) {
				await db
					.update(shipmentItem)
					.set({
						receivedKg: String(item.receivedKg),
						receivedFruitCount: item.receivedFruitCount,
						finalPricePerKg:
							item.finalPricePerKg == null
								? null
								: String(item.finalPricePerKg),
					})
					.where(eq(shipmentItem.id, item.id));
			}
			await db
				.delete(recordReview)
				.where(
					and(
						eq(recordReview.tableName, "shipment"),
						ne(recordReview.status, "rejected"),
						inArray(recordReview.recordId, [...changedShipmentIds]),
					),
				);
		} else {
			state.shipmentItems = state.shipmentItems.map(
				(item) => changedItemIds.get(item.id) ?? item,
			);
			state.recordReviews = state.recordReviews.filter(
				(review) =>
					review.tableName !== "shipment" ||
					review.status === "rejected" ||
					!changedShipmentIds.has(review.recordId),
			);
			writeLocalState(state);
		}
		return result;
	}, shipmentScope?.actorId);
}

export async function toggleBatchClosedState(
	batchId: string,
	isClosed: boolean,
	actorId?: string,
): Promise<StockBatchRow> {
	return writeTransaction(async (db) => {
		if (isClosed) {
			const state = await loadState(db);
			const b = state.stockBatches.find((row) => row.id === batchId);
			if (
				b?.intakeLoss != null &&
				(computeBatchMetrics(state, b).availableForSaleKg > 0 ||
					state.shipmentItems.some(
						(i) => i.stockBatchId === batchId && i.receivedKg == null,
					))
			)
				throw new Error(
					"Selesaikan penerimaan, penjualan atau pencatatan susut sebelum menutup batch.",
				);
		}
		if (db) {
			const [updated] = await db
				.update(stockBatch)
				.set({ isClosed })
				.where(eq(stockBatch.id, batchId))
				.returning();
			if (!updated) throw new Error("Batch stok tidak ditemukan.");
			return {
				...updated,
				weightKg: Number(updated.weightKg),
				harvestedOn: isoDateStr(updated.harvestedOn),
				recordedAt: isoTsStr(updated.recordedAt),
			};
		}
		const local = readLocalState();
		const target = local.stockBatches.find((b) => b.id === batchId);
		if (!target) throw new Error("Batch stok tidak ditemukan.");
		target.isClosed = isClosed;
		writeLocalState(local);
		return target;
	}, actorId);
}

export async function insertSale(input: {
	farmId: string;
	buyerId: string;
	shipmentId?: string | null;
	invoiceNo: string;
	soldOn: string;
	totalAmount: number;
	items: {
		stockBatchId: string;
		weightKg: number;
		fruitCount?: number | null;
	}[];
	recordedBy: string;
}): Promise<{ sale: SaleRow; items: SaleItemRow[] }> {
	return writeTransaction(async (db) => {
		const state = await loadState(db);
		if (!state.buyers.some((row) => row.id === input.buyerId))
			throw new Error("Pembeli tidak ditemukan.");
		const scoped = scopeTransactions(state, input.farmId);
		if (
			input.shipmentId &&
			!scoped.shipments.some(
				(sh) => sh.id === input.shipmentId && sh.buyerId === input.buyerId,
			)
		) {
			throw new Error(
				"Pengiriman dan pembeli harus sesuai dengan kebun aktif.",
			);
		}
		const reviews = indexRecordReviews(state.recordReviews);
		const hold =
			input.shipmentId && shipmentReviewHold(state, input.shipmentId, reviews);
		if (hold) throw new Error(hold);
		const requestedByBatch = new Map<string, number>();
		for (const line of input.items) {
			requestedByBatch.set(
				line.stockBatchId,
				(requestedByBatch.get(line.stockBatchId) ?? 0) + line.weightKg,
			);
		}
		for (const [stockBatchId, totalRequestedKg] of requestedByBatch) {
			const batch = scoped.stockBatches.find((b) => b.id === stockBatchId);
			if (!batch) throw new Error("Batch stok tidak ditemukan.");
			if (batch.isClosed) throw new Error("Batch sudah ditutup.");
			if (reviews.get("stock_batch:" + batch.id) === "rejected")
				throw new Error("Batch ditolak dan perlu diperiksa sebelum dipakai.");
			if (
				batch.intakeLoss &&
				input.items.some((l) => l.stockBatchId === batch.id && !l.fruitCount)
			)
				throw new Error("Jumlah buah terjual wajib diisi.");
			const metrics = computeBatchMetrics(state, batch);
			const units = input.items
				.filter((l) => l.stockBatchId === batch.id)
				.reduce((s, l) => s + (l.fruitCount ?? 0), 0);
			const available = input.shipmentId
				? receiptFruitBalance(state, batch, input.shipmentId)
				: metrics.remainingFruitCount;
			if (available != null && units > available)
				throw new Error("Jumlah jual melebihi saldo buah.");
			const check = validateSaleQuantity(
				totalRequestedKg,
				Math.min(
					metrics.availableForSaleKg,
					input.shipmentId
						? shipmentBalance(state, batch.id, input.shipmentId)
						: metrics.remainingStockKg,
				),
			);
			if (!check.ok) {
				throw new Error(`Batch ${batch.batchCode}: ${check.error}`);
			}
		}

		const saleRow: SaleRow = {
			id: randomUUID(),
			shipmentId: input.shipmentId || null,
			buyerId: input.buyerId,
			invoiceNo: input.invoiceNo,
			soldOn: input.soldOn,
			totalAmount: input.totalAmount,
			paymentStatus: "unpaid",
			recordedAt: new Date().toISOString(),
			recordedBy: input.recordedBy,
		};
		const itemRows: SaleItemRow[] = input.items.map((line) => ({
			id: randomUUID(),
			saleId: saleRow.id,
			stockBatchId: line.stockBatchId,
			weightKg: line.weightKg,
			fruitCount: line.fruitCount ?? null,
		}));

		if (db) {
			await db.insert(sale).values({
				...saleRow,
				totalAmount: String(saleRow.totalAmount),
				recordedAt: new Date(saleRow.recordedAt),
			});
			await db.insert(saleItem).values(
				itemRows.map((i) => ({
					...i,
					weightKg: String(i.weightKg),
				})),
			);
			return { sale: saleRow, items: itemRows };
		}

		const local = readLocalState();
		local.sales.push(saleRow);
		local.saleItems.push(...itemRows);
		writeLocalState(local);
		return { sale: saleRow, items: itemRows };
	}, input.recordedBy);
}

export function settleShipmentReceipt(input: {
	requestId: string;
	farmId: string;
	shipmentId: string;
	paidOn: string;
	amount: number;
	totalAmount: number;
	method: string;
	recordedBy: string;
}) {
	return writeTransaction(async (db) => {
		const state = scopeTransactions(
			await loadState(db, [
				"stockBatches",
				"shipments",
				"shipmentItems",
				"sales",
				"saleItems",
				"payments",
				"recordReviews",
			]),
			input.farmId,
		);
		const target = state.shipments.find((row) => row.id === input.shipmentId);
		if (!target)
			throw new Error("Surat jalan tidak ditemukan pada kebun aktif.");

		const invoices = state.sales.filter((row) => row.shipmentId === target.id);
		const retry = state.payments.find((row) => row.id === input.requestId);
		if (retry) {
			const invoice = invoices.find((row) => row.id === retry.saleId);
			if (
				invoice?.fromShipmentReceipt &&
				invoice.totalAmount === input.totalAmount &&
				retry.recordedBy === input.recordedBy &&
				retry.paidOn === input.paidOn &&
				retry.amount === input.amount &&
				retry.method === input.method
			)
				return { saleId: invoice.id };
			throw new Error("Permintaan pembayaran ini sudah digunakan.");
		}
		const hold = shipmentReviewHold(
			state,
			target.id,
			indexRecordReviews(state.recordReviews),
		);
		if (hold) throw new Error(hold);
		if (invoices.length)
			throw new Error(
				"Surat jalan ini sudah memiliki tagihan. Buka tagihan yang ada.",
			);
		const lines = state.shipmentItems.filter(
			(line) => line.shipmentId === target.id,
		);
		if (!hasCompleteReceipt(lines))
			throw new Error(
				"Lengkapi penerimaan semua grade sebelum mencatat pembayaran.",
			);
		const received = lines.filter(
			(line) =>
				(line.receivedKg ?? 0) > 0 || (line.receivedFruitCount ?? 0) > 0,
		);
		if (!received.length)
			throw new Error("Tidak ada buah yang diterima untuk dibayar.");
		if (input.paidOn < target.shippedOn)
			throw new Error("Tanggal bayar tidak boleh sebelum tanggal pengiriman.");
		const { receivedAmount } = getShipmentAmounts(lines);
		if (
			receivedAmount == null &&
			lines.some(
				(line) => line.quotedPricePerKg != null || line.finalPricePerKg != null,
			)
		)
			throw new Error("Lengkapi harga akhir setiap grade pada penerimaan.");
		if (receivedAmount != null && receivedAmount !== input.totalAmount)
			throw new Error(
				"Nilai tagihan berubah. Muat ulang untuk melihat harga penerimaan terbaru.",
			);
		const check = validatePaymentAmount(
			input.amount,
			0,
			receivedAmount ?? input.totalAmount,
		);
		if (!check.ok) throw new Error(check.error);

		const recordedAt = new Date().toISOString();
		const invoice: SaleRow = {
			id: randomUUID(),
			fromShipmentReceipt: true,
			shipmentId: target.id,
			buyerId: target.buyerId,
			invoiceNo:
				"INV-" +
				target.shippedOn.replaceAll("-", "") +
				"-" +
				target.id.slice(-8).toUpperCase(),
			soldOn: input.paidOn,
			totalAmount: input.totalAmount,
			paymentStatus: calculatePaymentStatus(input.amount, input.totalAmount),
			recordedAt,
			recordedBy: input.recordedBy,
		};
		const items: SaleItemRow[] = received.map((line) => ({
			id: randomUUID(),
			saleId: invoice.id,
			stockBatchId: line.stockBatchId,
			weightKg: line.receivedKg ?? 0,
			fruitCount: line.receivedFruitCount ?? null,
		}));
		const receipt: PaymentRow = {
			id: input.requestId,
			saleId: invoice.id,
			paidOn: input.paidOn,
			method: input.method,
			amount: input.amount,
			recordedAt,
			recordedBy: input.recordedBy,
		};
		if (db) {
			await db.insert(sale).values({
				...invoice,
				totalAmount: String(invoice.totalAmount),
				recordedAt: new Date(recordedAt),
			});
			await db
				.insert(saleItem)
				.values(
					items.map((line) => ({ ...line, weightKg: String(line.weightKg) })),
				);
			await db.insert(payment).values({
				...receipt,
				amount: String(receipt.amount),
				recordedAt: new Date(recordedAt),
			});
		} else {
			const local = readLocalState();
			local.sales.push(invoice);
			local.saleItems.push(...items);
			local.payments.push(receipt);
			writeLocalState(local);
		}
		return { saleId: invoice.id };
	}, input.recordedBy);
}

export async function insertPayment(input: {
	farmId: string;
	requestId?: string;
	saleId: string;
	paidOn: string;
	amount: number;
	method: string;
	recordedBy: string;
}): Promise<{ payment: PaymentRow; sale: SaleRow }> {
	return writeTransaction(async (db) => {
		const state = await loadState(db, [
			"stockBatches",
			"shipments",
			"shipmentItems",
			"sales",
			"saleItems",
			"payments",
			"recordReviews",
		]);
		const scoped = scopeTransactions(state, input.farmId);
		const targetSale = scoped.sales.find((s) => s.id === input.saleId);
		if (!targetSale) throw new Error("Tagihan tidak ditemukan.");
		if (targetSale.fromShipmentReceipt) {
			const delivery = scoped.shipments.find(
				(row) => row.id === targetSale.shipmentId,
			);
			if (delivery && input.paidOn < delivery.shippedOn)
				throw new Error(
					"Tanggal bayar tidak boleh sebelum tanggal pengiriman.",
				);
		}

		const existing = input.requestId
			? state.payments.find((p) => p.id === input.requestId)
			: undefined;
		if (existing) {
			if (
				existing.saleId === targetSale.id &&
				existing.recordedBy === input.recordedBy &&
				existing.amount === input.amount &&
				existing.method === input.method &&
				existing.paidOn === input.paidOn
			) {
				return { payment: existing, sale: targetSale };
			}
			throw new Error("Permintaan pembayaran ini sudah digunakan.");
		}
		const hold = paymentReviewHold(
			scoped,
			targetSale,
			indexRecordReviews(scoped.recordReviews),
		);
		if (hold) throw new Error(hold);
		const alreadyPaid = state.payments
			.filter((p) => p.saleId === input.saleId)
			.reduce((sum, p) => sum + p.amount, 0);

		const check = validatePaymentAmount(
			input.amount,
			alreadyPaid,
			targetSale.totalAmount,
		);
		if (!check.ok) throw new Error(check.error);

		const newTotalPaid = alreadyPaid + input.amount;
		const newStatus = calculatePaymentStatus(
			newTotalPaid,
			targetSale.totalAmount,
		);

		const payRow: PaymentRow = {
			id: input.requestId ?? randomUUID(),
			saleId: input.saleId,
			paidOn: input.paidOn,
			amount: input.amount,
			method: input.method,
			recordedAt: new Date().toISOString(),
			recordedBy: input.recordedBy,
		};

		if (db) {
			await db.insert(payment).values({
				...payRow,
				amount: String(payRow.amount),
				recordedAt: new Date(payRow.recordedAt),
			});
			await db
				.update(sale)
				.set({ paymentStatus: newStatus })
				.where(eq(sale.id, input.saleId));
			return {
				payment: payRow,
				sale: { ...targetSale, paymentStatus: newStatus },
			};
		}

		const local = readLocalState();
		local.payments.push(payRow);
		const localSale = local.sales.find((s) => s.id === input.saleId);
		if (localSale) {
			localSale.paymentStatus = newStatus;
		}
		writeLocalState(local);
		return {
			payment: payRow,
			sale: localSale ?? { ...targetSale, paymentStatus: newStatus },
		};
	}, input.recordedBy);
}

type ReviewInput = {
	tableName: ReviewableTable;
	recordId: string;
	reviewedBy: string;
	status: ReviewStatus;
	note?: string | null;
};

type ReviewScope = { farmId: string; expectedVersion: string };

function requireCurrentReviewTarget(
	state: PsmDatabaseState,
	scope: ReviewScope,
	table: ReviewableTable,
	id: string,
	reviewer: string,
) {
	const scoped = scopeTransactions(state, scope.farmId);
	const record = findSupplyChainRecord(scoped, table, id);
	if (!record) throw new Error("Catatan tidak ditemukan pada kebun aktif.");
	if (record.recordedBy === reviewer)
		throw new Error(
			"Catatan harus diperiksa oleh akun yang berbeda dari pencatat.",
		);
	if (getReviewVersion(scoped, table, id) !== scope.expectedVersion)
		throw new Error(
			"Data atau keputusan sudah berubah. Muat ulang halaman sebelum melanjutkan.",
		);
}

export function saveRecordReview(
	input: ReviewInput,
	requireReceipt = false,
	scope?: ReviewScope,
) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, [
			"stockBatches",
			"shipments",
			"shipmentItems",
			"sales",
			"saleItems",
			"payments",
			"recordReviews",
		]);
		if (scope)
			requireCurrentReviewTarget(
				state,
				scope,
				input.tableName,
				input.recordId,
				input.reviewedBy,
			);
		const previous = state.recordReviews.find(
			(row) =>
				row.tableName === input.tableName && row.recordId === input.recordId,
		);
		if (
			input.status === "rejected" &&
			(!input.note || input.note.trim().length < 3)
		)
			throw new Error("Isi alasan penolakan minimal 3 karakter.");
		if (
			requireReceipt &&
			input.status !== "rejected" &&
			input.tableName === "shipment"
		) {
			if (
				!hasCompleteReceipt(
					state.shipmentItems.filter(
						(line) => line.shipmentId === input.recordId,
					),
				)
			)
				throw new Error(
					"Lengkapi penerimaan toko sebelum memverifikasi surat jalan.",
				);
		}
		if (
			previous?.status === input.status &&
			previous.note === (input.note ?? null)
		)
			return previous;
		const review = await writeReview(input, db, state);
		await writeAudit(
			{
				id: randomUUID(),
				userId: input.reviewedBy,
				tableName: input.tableName,
				recordId: input.recordId,
				oldValues: { reviewStatus: previous?.status ?? null },
				newValues: { reviewStatus: input.status },
				reason:
					input.note ??
					(previous?.status === "rejected"
						? "Penolakan diselesaikan melalui verifikasi ulang."
						: "Catatan diverifikasi."),
				changedAt: review.reviewedAt,
			},
			db,
			state,
		);
		if (!db) writeLocalState(state);
		return review;
	}, input.reviewedBy);
}

async function writeAudit(
	row: AuditLogRow,
	db: Writer,
	state: PsmDatabaseState,
) {
	if (db) {
		await db
			.insert(auditLog)
			.values({ ...row, changedAt: new Date(row.changedAt) });
	} else {
		state.auditLogs.push(row);
	}
}

async function writeReview(
	input: ReviewInput,
	db: Writer,
	state: PsmDatabaseState,
): Promise<RecordReviewRow> {
	const row: RecordReviewRow = {
		id: randomUUID(),
		tableName: input.tableName,
		recordId: input.recordId,
		reviewedBy: input.reviewedBy,
		status: input.status,
		note: input.note ?? null,
		reviewedAt: new Date().toISOString(),
	};

	if (db) {
		const existing = await db
			.select()
			.from(recordReview)
			.where(
				and(
					eq(recordReview.tableName, input.tableName),
					eq(recordReview.recordId, input.recordId),
				),
			);
		if (existing.length > 0) {
			await db
				.update(recordReview)
				.set({
					reviewedBy: row.reviewedBy,
					status: row.status,
					note: row.note,
					reviewedAt: new Date(row.reviewedAt),
				})
				.where(eq(recordReview.id, existing[0].id));
			return { ...row, id: existing[0].id };
		}
		await db.insert(recordReview).values({
			...row,
			reviewedAt: new Date(row.reviewedAt),
		});
		return row;
	}

	const idx = state.recordReviews.findIndex(
		(r) => r.tableName === input.tableName && r.recordId === input.recordId,
	);
	if (idx >= 0) {
		state.recordReviews[idx] = { ...row, id: state.recordReviews[idx].id };
	} else {
		state.recordReviews.push(row);
	}
	return idx >= 0 ? state.recordReviews[idx] : row;
}

export async function applyRecordCorrection(input: {
	tableName: ReviewableTable;
	recordId: string;
	supervisorId: string;
	reason: string;
	newValues: JsonRecord;
	scope?: ReviewScope;
}): Promise<{ audit: AuditLogRow; review: RecordReviewRow }> {
	return writeTransaction(async (db) => {
		const state = await loadState(db);
		if (input.scope)
			requireCurrentReviewTarget(
				state,
				input.scope,
				input.tableName,
				input.recordId,
				input.supervisorId,
			);
		if (input.scope) {
			const record = findSupplyChainRecord(
				state,
				input.tableName,
				input.recordId,
			);
			const current: JsonRecord = {};
			if (record && "batchCode" in record) {
				current.fruitCount = record.fruitCount;
				current.weightKg = record.weightKg;
			} else if (record && "invoiceNo" in record) {
				current.totalAmount = record.totalAmount;
			} else if (record && "saleId" in record) {
				current.amount = record.amount;
			} else if (input.tableName === "shipment") {
				for (const line of state.shipmentItems.filter(
					(line) => line.shipmentId === input.recordId,
				)) {
					current["sentKg:" + line.id] = line.sentKg;
					current["receivedKg:" + line.id] = line.receivedKg;
					current["fruitCount:" + line.id] = line.fruitCount;
					current["receivedFruitCount:" + line.id] =
						line.receivedFruitCount ?? null;
					current["finalPricePerKg:" + line.id] =
						line.finalPricePerKg ?? line.quotedPricePerKg ?? null;
				}
			}
			const entries = Object.entries(input.newValues);
			if (
				entries.some(
					([key, value]) =>
						!Object.hasOwn(current, key) || typeof value !== "number",
				)
			)
				throw new Error("Ada isian koreksi yang tidak dikenali.");
			if (!entries.some(([key, value]) => current[key] !== value))
				throw new Error(
					"Ubah setidaknya satu nilai sebelum menyimpan koreksi.",
				);
		}
		let oldValues: JsonRecord = {};
		const newValues: JsonRecord = { ...input.newValues };

		if (input.tableName === "phase_record") {
			const rec = state.phaseRecords.find((r) => r.id === input.recordId);
			if (!rec) throw new Error("Catatan fase tidak ditemukan.");
			oldValues = {
				occurredOn: rec.occurredOn,
				fruitCount: rec.fruitCount,
				weightKg: rec.weightKg,
			};
			const nextFruit =
				newValues.fruitCount !== undefined
					? Number(newValues.fruitCount)
					: rec.fruitCount;
			const nextWeight =
				newValues.weightKg !== undefined
					? Number(newValues.weightKg)
					: rec.weightKg;
			const nextOccurred =
				typeof newValues.occurredOn === "string" && newValues.occurredOn
					? newValues.occurredOn
					: rec.occurredOn;

			if (
				!/^\d{4}-\d{2}-\d{2}$/.test(nextOccurred) ||
				!Number.isFinite(Date.parse(nextOccurred)) ||
				new Date(nextOccurred).toISOString().slice(0, 10) !== nextOccurred
			)
				throw new Error("Tanggal kejadian tidak valid.");
			const latestPlanting = state.phaseRecords
				.filter((p) => p.treeId === rec.treeId && p.phase === "planting")
				.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
			const updatePlanting =
				rec.phase === "planting" && latestPlanting?.id === rec.id;
			if (db) {
				if (updatePlanting)
					await db
						.update(tree)
						.set({ plantedOn: nextOccurred })
						.where(eq(tree.id, rec.treeId));
				await db
					.update(phaseRecord)
					.set({
						occurredOn: nextOccurred,
						fruitCount: nextFruit,
						weightKg: nextWeight !== null ? String(nextWeight) : null,
					})
					.where(eq(phaseRecord.id, input.recordId));
			} else {
				const plantedTree = state.trees.find((t) => t.id === rec.treeId);
				if (updatePlanting && plantedTree) plantedTree.plantedOn = nextOccurred;
				rec.occurredOn = nextOccurred;
				rec.fruitCount = nextFruit;
				rec.weightKg = nextWeight;
			}
		} else if (input.tableName === "tree_measurement") {
			const rec = state.treeMeasurements.find((r) => r.id === input.recordId);
			if (!rec) throw new Error("Catatan pengukuran tidak ditemukan.");
			oldValues = {
				diameterCm: rec.diameterCm,
				heightM: rec.heightM,
				mainBranchCount: rec.mainBranchCount,
				branchCount: rec.branchCount,
			};
			const nextDiam =
				newValues.diameterCm !== undefined
					? Number(newValues.diameterCm)
					: rec.diameterCm;
			const nextHeight =
				newValues.heightM !== undefined
					? Number(newValues.heightM)
					: rec.heightM;
			const nextMain =
				newValues.mainBranchCount !== undefined
					? Number(newValues.mainBranchCount)
					: rec.mainBranchCount;
			const nextBranch =
				newValues.branchCount !== undefined
					? Number(newValues.branchCount)
					: rec.branchCount;

			measurementInputSchema.parse({
				...rec,
				diameterCm: nextDiam,
				heightM: nextHeight,
				mainBranchCount: nextMain,
				branchCount: nextBranch,
			});

			if (db) {
				await db
					.update(treeMeasurement)
					.set({
						diameterCm: String(nextDiam),
						heightM: String(nextHeight),
						mainBranchCount: nextMain,
						branchCount: nextBranch,
					})
					.where(eq(treeMeasurement.id, input.recordId));
			} else {
				const target = state.treeMeasurements.find(
					(r) => r.id === input.recordId,
				);
				if (target) {
					target.diameterCm = nextDiam;
					target.heightM = nextHeight;
					target.mainBranchCount = nextMain;
					target.branchCount = nextBranch;
				}
			}
		} else if (input.tableName === "stock_batch") {
			const rec = state.stockBatches.find((r) => r.id === input.recordId);
			if (!rec) throw new Error("Batch stok tidak ditemukan.");
			oldValues = { fruitCount: rec.fruitCount, weightKg: rec.weightKg };
			const nextFruit =
				newValues.fruitCount !== undefined
					? Number(newValues.fruitCount)
					: rec.fruitCount;
			const nextWeight =
				newValues.weightKg !== undefined
					? Number(newValues.weightKg)
					: rec.weightKg;
			if (
				!Number.isSafeInteger(nextFruit) ||
				nextFruit > 2147483647 ||
				nextFruit <= 0 ||
				rec.fruitCount - nextFruit >
					computeBatchMetrics(state, rec).remainingFruitCount ||
				!Number.isFinite(nextWeight) ||
				nextWeight <= 0 ||
				nextWeight > 99999999.99 ||
				Math.abs(nextWeight * 100 - Math.round(nextWeight * 100)) > 0.00001 ||
				calculateWeightDifferenceKg(rec.weightKg, nextWeight) >
					computeBatchMetrics(state, rec).remainingStockKg
			) {
				throw new Error(
					"Koreksi stok tidak boleh mengurangi berat yang sudah dikirim atau dijual.",
				);
			}
			const dispatch = (state.harvestDispatches ?? []).find(
				(row) => row.id === rec.harvestDispatchId,
			);
			const receipt = dispatch?.receipt
				? {
						...dispatch.receipt,
						gradedFruitCount:
							dispatch.receipt.gradedFruitCount - rec.fruitCount + nextFruit,
						gradedWeightKg:
							Math.round(
								(dispatch.receipt.gradedWeightKg - rec.weightKg + nextWeight) *
									100,
							) / 100,
					}
				: null;
			if (
				receipt &&
				(receipt.gradedFruitCount > receipt.fruitCount ||
					receipt.gradedWeightKg > receipt.weightKg)
			)
				throw new Error(
					"Koreksi hasil sortir tidak boleh melebihi jumlah atau berat yang tiba di gudang.",
				);
			if (dispatch && receipt) dispatch.receipt = receipt;
			if (db) {
				if (dispatch && receipt)
					await db
						.update(harvestDispatch)
						.set({ receipt })
						.where(eq(harvestDispatch.id, dispatch.id));
				await db
					.update(stockBatch)
					.set({ fruitCount: nextFruit, weightKg: String(nextWeight) })
					.where(eq(stockBatch.id, input.recordId));
			} else {
				rec.fruitCount = nextFruit;
				rec.weightKg = nextWeight;
			}
		} else if (input.tableName === "shipment") {
			const items = state.shipmentItems.filter(
				(si) => si.shipmentId === input.recordId,
			);
			if (!hasCompleteReceipt(items))
				throw new Error(
					"Lengkapi penerimaan toko sebelum mengoreksi surat jalan.",
				);
			const invoices = state.sales.filter(
				(row) => row.shipmentId === input.recordId,
			);
			const settled = invoices.find((row) => row.fromShipmentReceipt);
			const updated = items.map((item) => {
				const sentKey =
					items.length === 1 && newValues.sentKg !== undefined
						? "sentKg"
						: "sentKg:" + item.id;
				const recKey =
					items.length === 1 && newValues.receivedKg !== undefined
						? "receivedKg"
						: "receivedKg:" + item.id;
				oldValues[sentKey] = item.sentKg;
				oldValues[recKey] = item.receivedKg;
				const nextSent =
					newValues[sentKey] !== undefined
						? Number(newValues[sentKey])
						: item.sentKg;
				const nextRec =
					newValues[recKey] !== undefined
						? Number(newValues[recKey])
						: item.receivedKg;
				const sentFruitKey = "fruitCount:" + item.id;
				const receivedFruitKey = "receivedFruitCount:" + item.id;
				const nextSentFruit =
					newValues[sentFruitKey] === undefined
						? item.fruitCount
						: Number(newValues[sentFruitKey]);
				const nextReceivedFruit =
					newValues[receivedFruitKey] === undefined
						? (item.receivedFruitCount ?? null)
						: Number(newValues[receivedFruitKey]);
				if (newValues[sentFruitKey] !== undefined)
					oldValues[sentFruitKey] = item.fruitCount;
				if (newValues[receivedFruitKey] !== undefined)
					oldValues[receivedFruitKey] = item.receivedFruitCount ?? null;
				const quantitiesChanged =
					nextSent !== item.sentKg ||
					nextRec !== item.receivedKg ||
					nextSentFruit !== item.fruitCount ||
					nextReceivedFruit !== (item.receivedFruitCount ?? null);
				if (invoices.length && quantitiesChanged)
					throw new Error(
						"Jumlah kirim dan terima terkunci karena sudah menjadi dasar tagihan.",
					);
				const batch = state.stockBatches.find(
					(b) => b.id === item.stockBatchId,
				);
				if (
					!batch ||
					!Number.isFinite(nextSent) ||
					nextSent <= 0 ||
					nextSent > 99999999.99 ||
					Math.abs(nextSent * 100 - Math.round(nextSent * 100)) > 0.00001 ||
					(nextRec !== null &&
						Math.abs(nextRec * 100 - Math.round(nextRec * 100)) > 0.00001) ||
					calculateWeightDifferenceKg(nextSent, item.sentKg) >
						computeBatchMetrics(state, batch).remainingStockKg ||
					(nextRec !== null && (!Number.isFinite(nextRec) || nextRec < 0)) ||
					shipmentBalance(state, item.stockBatchId, item.shipmentId) +
						(nextRec ?? 0) -
						(item.receivedKg ?? 0) <
						-0.000001
				) {
					throw new Error(
						"Koreksi distribusi tidak sesuai saldo stok atau penjualan.",
					);
				}
				if (nextRec !== null && nextRec > nextSent) {
					throw new Error("Jumlah diterima tidak boleh melebihi jumlah kirim.");
				}
				if (
					quantitiesChanged &&
					((nextSentFruit != null &&
						(!Number.isInteger(nextSentFruit) ||
							nextSentFruit <= 0 ||
							nextSentFruit > 2147483647 ||
							nextSentFruit - (item.fruitCount ?? 0) >
								computeBatchMetrics(state, batch).remainingFruitCount)) ||
						(nextReceivedFruit != null &&
							(!Number.isInteger(nextReceivedFruit) ||
								nextReceivedFruit < 0 ||
								nextSentFruit == null ||
								nextReceivedFruit > nextSentFruit ||
								nextReceivedFruit +
									(receiptFruitBalance(state, batch, item.shipmentId) ?? 0) -
									(item.receivedFruitCount ?? 0) <
									0)))
				)
					throw new Error(
						"Koreksi jumlah buah tidak sesuai saldo kirim atau terima.",
					);
				const priceKey = "finalPricePerKg:" + item.id;
				const finalPrice =
					newValues[priceKey] === undefined
						? (item.finalPricePerKg ?? null)
						: pricePerKgSchema.parse(newValues[priceKey]);
				if (
					invoices.length &&
					!settled &&
					finalPrice !== (item.finalPricePerKg ?? null)
				)
					throw new Error(
						"Surat jalan lama sudah memiliki tagihan terpisah. Koreksi nilai pada tagihan tersebut.",
					);
				if (newValues[priceKey] !== undefined)
					oldValues[priceKey] =
						item.finalPricePerKg ?? item.quotedPricePerKg ?? null;
				return {
					...item,
					sentKg: nextSent,
					receivedKg: nextRec,
					fruitCount: nextSentFruit,
					receivedFruitCount: nextReceivedFruit,
					finalPricePerKg: finalPrice,
				};
			});
			const newAmount = getShipmentAmounts(updated).receivedAmount;
			const amountChanged =
				settled && newAmount != null && newAmount !== settled.totalAmount;
			const paid = settled
				? state.payments
						.filter((row) => row.saleId === settled.id)
						.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100
				: 0;
			if (
				amountChanged &&
				(newAmount <= 0 || newAmount < paid || newAmount > 999999999999.99)
			) {
				throw new Error(
					"Nilai baru harus positif, dalam batas tagihan, dan mencakup pembayaran yang sudah diterima.",
				);
			}
			for (const [index, item] of updated.entries()) {
				if (db)
					await db
						.update(shipmentItem)
						.set({
							sentKg: String(item.sentKg),
							fruitCount: item.fruitCount,
							receivedFruitCount: item.receivedFruitCount,
							receivedKg:
								item.receivedKg == null ? null : String(item.receivedKg),
							finalPricePerKg:
								item.finalPricePerKg == null
									? null
									: String(item.finalPricePerKg),
						})
						.where(eq(shipmentItem.id, item.id));
				else Object.assign(items[index], item);
			}
			if (amountChanged) {
				oldValues.totalAmount = settled.totalAmount;
				newValues.totalAmount = newAmount;
				const paymentStatus = calculatePaymentStatus(paid, newAmount);
				if (db) {
					await db
						.update(sale)
						.set({ totalAmount: String(newAmount), paymentStatus })
						.where(eq(sale.id, settled.id));
					await db
						.delete(recordReview)
						.where(
							and(
								eq(recordReview.tableName, "sale"),
								ne(recordReview.status, "rejected"),
								eq(recordReview.recordId, settled.id),
							),
						);
				} else {
					settled.totalAmount = newAmount;
					settled.paymentStatus = paymentStatus;
					state.recordReviews = state.recordReviews.filter(
						(review) =>
							review.tableName !== "sale" ||
							review.recordId !== settled.id ||
							review.status === "rejected",
					);
				}
			}
		} else if (input.tableName === "sale") {
			const rec = state.sales.find((r) => r.id === input.recordId);
			if (!rec) throw new Error("Data penjualan tidak ditemukan.");
			oldValues = { totalAmount: rec.totalAmount };
			const nextAmount =
				newValues.totalAmount !== undefined
					? Number(newValues.totalAmount)
					: rec.totalAmount;
			const totalPaid = state.payments
				.filter((p) => p.saleId === rec.id)
				.reduce((s, p) => s + p.amount, 0);
			if (
				!Number.isFinite(nextAmount) ||
				nextAmount <= 0 ||
				nextAmount > 999999999999.99 ||
				Math.abs(nextAmount * 100 - Math.round(nextAmount * 100)) > 0.01 ||
				Math.round(nextAmount * 100) < Math.round(totalPaid * 100)
			)
				throw new Error(
					"Total nota harus positif dan mencakup pembayaran yang sudah masuk.",
				);
			if (
				rec.fromShipmentReceipt &&
				nextAmount !== rec.totalAmount &&
				state.shipmentItems.some(
					(item) =>
						item.shipmentId === rec.shipmentId &&
						(item.quotedPricePerKg != null || item.finalPricePerKg != null),
				)
			)
				throw new Error(
					"Koreksi harga pada surat jalan untuk memperbarui total tagihan.",
				);
			const nextStatus = calculatePaymentStatus(totalPaid, nextAmount);
			if (db) {
				await db
					.update(sale)
					.set({ totalAmount: String(nextAmount), paymentStatus: nextStatus })
					.where(eq(sale.id, rec.id));
			} else {
				const target = state.sales.find((s) => s.id === rec.id);
				if (target) {
					target.totalAmount = nextAmount;
					target.paymentStatus = nextStatus;
				}
			}
		} else if (input.tableName === "payment") {
			const rec = state.payments.find((r) => r.id === input.recordId);
			if (!rec) throw new Error("Data pembayaran tidak ditemukan.");
			oldValues = { amount: rec.amount, method: rec.method };
			const nextAmount =
				newValues.amount !== undefined ? Number(newValues.amount) : rec.amount;
			const nextMethod =
				typeof newValues.method === "string" ? newValues.method : rec.method;

			const parentSale = state.sales.find((s) => s.id === rec.saleId);
			if (parentSale) {
				const otherPaid = state.payments
					.filter((p) => p.saleId === rec.saleId && p.id !== rec.id)
					.reduce((s, p) => s + p.amount, 0);
				if (
					!Number.isFinite(nextAmount) ||
					nextAmount < 0 ||
					(nextAmount === 0 &&
						rec.amount !== 0 &&
						indexRecordReviews(state.recordReviews).get("payment:" + rec.id) !==
							"rejected") ||
					nextAmount > 999999999999.99 ||
					Math.abs(nextAmount * 100 - Math.round(nextAmount * 100)) > 0.01 ||
					Math.round(otherPaid * 100) + Math.round(nextAmount * 100) >
						Math.round(parentSale.totalAmount * 100)
				) {
					throw new Error(
						"Nominal harus sesuai sisa tagihan. Isi 0 hanya untuk membatalkan pembayaran yang sudah ditolak.",
					);
				}
				const nextStatus = calculatePaymentStatus(
					otherPaid + nextAmount,
					parentSale.totalAmount,
				);
				if (db) {
					await db
						.update(payment)
						.set({ amount: String(nextAmount), method: nextMethod })
						.where(eq(payment.id, rec.id));
					await db
						.update(sale)
						.set({ paymentStatus: nextStatus })
						.where(eq(sale.id, parentSale.id));
				} else {
					const target = state.payments.find((p) => p.id === rec.id);
					const localSale = state.sales.find((s) => s.id === parentSale.id);
					if (target) {
						target.amount = nextAmount;
						target.method = nextMethod;
					}
					if (localSale) {
						localSale.paymentStatus = nextStatus;
					}
				}
			}
		}

		const auditRow: AuditLogRow = {
			id: randomUUID(),
			userId: input.supervisorId,
			tableName: input.tableName,
			recordId: input.recordId,
			oldValues,
			newValues,
			reason: input.reason,
			changedAt: new Date().toISOString(),
		};

		const previous = state.recordReviews.find(
			(row) =>
				row.tableName === input.tableName && row.recordId === input.recordId,
		);
		if (previous?.status === "rejected") {
			auditRow.oldValues.reviewStatus = "rejected";
			auditRow.newValues.reviewStatus = "corrected";
		}
		await writeAudit(auditRow, db, state);

		const review = await writeReview(
			{
				tableName: input.tableName,
				recordId: input.recordId,
				reviewedBy: input.supervisorId,
				status: "corrected",
				note: input.reason,
			},
			db,
			state,
		);

		if (!db) writeLocalState(state);
		return { audit: auditRow, review };
	}, input.supervisorId);
}

const masterRecords = {
	farm: { table: farm, collection: "farms" },
	block: { table: block, collection: "blocks" },
	tree: { table: tree, collection: "trees" },
	warehouse: { table: warehouse, collection: "warehouses" },
	grade: { table: grade, collection: "grades" },
	buyer: { table: buyer, collection: "buyers" },
} as const;

function checkMasterRecordDeletion(
	state: PsmDatabaseState,
	kind: MasterRecordKind,
	id: string,
	farmId: string,
) {
	switch (kind) {
		case "farm":
			if (id !== farmId) throw new Error("Akses kebun ditolak.");
			if (
				state.stockBatches.some((row) => row.farmId === id) ||
				state.harvestDispatches?.some((row) => row.farmId === id)
			)
				throw new Error("Kebun sudah digunakan dalam transaksi.");
			if (state.blocks.some((row) => row.farmId === id))
				throw new Error(
					"Kebun masih memiliki blok. Kosongkan bloknya terlebih dahulu.",
				);
			if (state.farms.length === 1)
				throw new Error(
					"Kebun terakhir perlu dipertahankan agar pengelolaan tetap dapat diakses.",
				);
			break;
		case "block":
			if (!state.blocks.some((row) => row.id === id && row.farmId === farmId))
				throw new Error("Blok tidak ditemukan di kebun aktif.");
			if (state.trees.some((row) => row.blockId === id))
				throw new Error(
					"Blok masih memiliki pohon. Kosongkan bloknya terlebih dahulu.",
				);
			break;
		case "tree": {
			const target = state.trees.find((row) => row.id === id);
			if (
				!state.blocks.some(
					(row) => row.id === target?.blockId && row.farmId === farmId,
				)
			)
				throw new Error("Pohon tidak ditemukan di kebun aktif.");
			if (
				state.phaseRecords.some((row) => row.treeId === id) ||
				state.treeMeasurements.some((row) => row.treeId === id)
			)
				throw new Error("Pohon sudah memiliki catatan fase atau pengukuran.");
			break;
		}
		case "warehouse":
			if (
				state.stockBatches.some((row) => row.warehouseId === id) ||
				state.harvestDispatches?.some((row) => row.receipt?.warehouseId === id)
			)
				throw new Error("Gudang sudah digunakan dalam penerimaan atau stok.");
			break;
		case "grade":
			if (state.stockBatches.some((row) => row.gradeId === id))
				throw new Error("Grade sudah digunakan dalam stok.");
			break;
		case "buyer":
			if (
				state.shipments.some((row) => row.buyerId === id) ||
				state.sales.some((row) => row.buyerId === id)
			)
				throw new Error(
					"Pembeli sudah digunakan dalam distribusi atau tagihan.",
				);
			break;
	}
}

export function deleteMasterRecord(input: {
	kind: MasterRecordKind;
	id: string;
	farmId: string;
	userId: string;
	isAdmin?: boolean;
}) {
	const { kind, id, farmId, userId, isAdmin } = input;
	const { table, collection } = masterRecords[kind];
	return writeTransaction(async (db) => {
		if (db) {
			// Prevent a concurrent insert from adding a reference after the check.
			await db
				.select({ id: table.id })
				.from(table)
				.where(eq(table.id, id))
				.for("update");
		}
		const state = await loadState(db);
		if (
			(!isAdmin &&
				!state.farmAssignments.some(
					(row) =>
						row.farmId === farmId &&
						row.userId === userId &&
						row.role === "supervisor",
				)) ||
			!state.users.some((row) => row.id === userId && row.isActive)
		)
			throw new Error(
				"Hanya admin atau supervisor yang ditugaskan di kebun ini yang dapat menghapus data.",
			);
		const index = state[collection].findIndex((row) => row.id === id);
		if (index < 0)
			throw new Error("Data sudah tidak tersedia. Muat ulang halaman.");
		checkMasterRecordDeletion(state, kind, id, farmId);
		if (kind === "farm") {
			for (const assignment of state.farmAssignments.filter(row => row.farmId === id)) {
				await recordAccessChange(db, state, userId, assignment.userId, assignment, assignment.role, null);
			}
		}
		if (db) {
			await db.delete(table).where(eq(table.id, id));
		} else {
			state[collection].splice(index, 1);
			if (kind === "farm")
				state.farmAssignments = state.farmAssignments.filter(
					(row) => row.farmId !== id,
				);
			writeLocalState(state);
		}
	}, userId);
}

export async function insertFarm(
	input: {
		code: string;
		name: string;
		commodity: string;
	},
	actorId?: string,
): Promise<FarmRow> {
	const row: FarmRow = {
		id: randomUUID(),
		code: input.code.toUpperCase(),
		name: input.name,
		commodity: input.commodity.toLowerCase(),
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(farm).values(row);
			return row;
		}
		const local = readLocalState();
		if (local.farms.some((f) => f.code === row.code)) {
			throw new Error(`Kode kebun ${row.code} sudah digunakan.`);
		}
		local.farms.push(row);
		writeLocalState(local);
		return row;
	}, actorId);
}

export async function insertBlock(
	input: {
		farmId: string;
		code: string;
		name: string;
	},
	actorId?: string,
): Promise<BlockRow> {
	const row: BlockRow = {
		id: randomUUID(),
		farmId: input.farmId,
		code: input.code.toUpperCase(),
		name: input.name,
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(block).values(row);
			return row;
		}
		const local = readLocalState();
		if (!local.farms.some((record) => record.id === row.farmId)) {
			throw new Error("Kebun tidak ditemukan.");
		}
		local.blocks.push(row);
		writeLocalState(local);
		return row;
	}, actorId);
}

export async function insertTreesBulk(
	input: {
		blockId: string;
		prefix: string;
		startNumber: number;
		endNumber: number;
		plantedOn?: string | null;
	},
	actorId?: string,
): Promise<TreeRow[]> {
	if (input.endNumber < input.startNumber) {
		throw new Error("Nomor akhir tidak boleh lebih kecil dari nomor awal.");
	}
	if (input.endNumber - input.startNumber > 500) {
		throw new Error("Maksimal 500 pohon per pendaftaran massal.");
	}
	return writeTransaction(async (db) => {
		const state = await loadState(db, ["trees"]);
		const existingCodes = new Set(state.trees.map((t) => t.code));
		const newRows: TreeRow[] = [];
		for (let n = input.startNumber; n <= input.endNumber; n++) {
			const code = `${input.prefix.toUpperCase()}-${String(n).padStart(3, "0")}`;
			if (!existingCodes.has(code)) {
				newRows.push({
					id: randomUUID(),
					code,
					blockId: input.blockId,
					plantedOn: input.plantedOn || null,
					isActive: true,
				});
			}
		}
		if (newRows.length === 0) {
			throw new Error(
				"Semua kode pohon pada rentang tersebut sudah terdaftar.",
			);
		}
		if (db) {
			await db.insert(tree).values(newRows);
			return newRows;
		}
		const local = readLocalState();
		if (!local.blocks.some((record) => record.id === input.blockId)) {
			throw new Error("Blok tidak ditemukan.");
		}
		local.trees.push(...newRows);
		writeLocalState(local);
		return newRows;
	}, actorId);
}

export async function insertWarehouse(
	input: {
		code: string;
		name: string;
	},
	actorId?: string,
): Promise<WarehouseRow> {
	const row: WarehouseRow = {
		id: randomUUID(),
		code: input.code.toUpperCase(),
		name: input.name,
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(warehouse).values(row);
			return row;
		}
		const local = readLocalState();
		if (local.warehouses.some((w) => w.code === row.code)) {
			throw new Error(`Kode gudang ${row.code} sudah digunakan.`);
		}
		local.warehouses.push(row);
		writeLocalState(local);
		return row;
	}, actorId);
}

export async function insertGrade(
	input: {
		commodity: string;
		code: string;
		name: string;
		sizeSpec?: string | null;
	},
	actorId?: string,
): Promise<GradeRow> {
	const row: GradeRow = {
		id: randomUUID(),
		commodity: input.commodity.toLowerCase(),
		code: input.code.toUpperCase(),
		name: input.name,
		sizeSpec: input.sizeSpec || null,
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(grade).values(row);
			return row;
		}
		const local = readLocalState();
		local.grades.push(row);
		writeLocalState(local);
		return row;
	}, actorId);
}

export async function insertBuyer(
	input: {
		name: string;
		type: string;
	},
	actorId?: string,
): Promise<BuyerRow> {
	const row: BuyerRow = {
		id: randomUUID(),
		name: input.name,
		type: input.type.toLowerCase(),
	};
	return writeTransaction(async (db) => {
		if (db) {
			await db.insert(buyer).values(row);
			return row;
		}
		const local = readLocalState();
		local.buyers.push(row);
		writeLocalState(local);
		return row;
	}, actorId);
}

async function recordAccessChange(
	db: Writer,
	state: PsmDatabaseState,
	actorId: string,
	targetId: string,
	assignment: FarmAssignmentRow | null,
	before: string | boolean | null,
	after: string | boolean | null,
) {
	const actor = state.users.find((row) => row.id === actorId);
	const target = state.users.find((row) => row.id === targetId);
	if (!actor?.isActive || !target)
		throw new Error("Akun pengguna tidak tersedia.");
	const context = {
		actorName: actor.name,
		targetId,
		targetName: target.name,
		targetEmail: target.email,
		farmId: assignment?.farmId ?? null,
		farmName:
			state.farms.find((row) => row.id === assignment?.farmId)?.name ?? null,
	};
	const event: AdminAccessEvent = {
		id: randomUUID(),
		userId: actorId,
		recordId: assignment?.id ?? randomUUID(),
		reason: !assignment
			? "Status akun diubah"
			: before === null
				? "Penugasan ditambahkan"
				: after === null
					? "Penugasan dihapus"
					: "Peran diubah",
		oldValues: { ...context, value: before },
		newValues: { ...context, value: after },
		changedAt: new Date().toISOString(),
	};
	if (db)
		await db
			.insert(auditLog)
			.values({
				...event,
				tableName: "admin_access",
				changedAt: sql`clock_timestamp() at time zone 'UTC'`,
			});
	else {
		state.adminAccessEvents ??= [];
		state.adminAccessEvents.unshift(event);
	}
}

const accessCollections = ["users", "farms", "farmAssignments"] as const;
export async function loadAccessDirectory() {
	return loadState(getDb(), accessCollections);
}

export async function loadAdminHistory(page: number) {
	const size = 15;
	const offset = (page - 1) * size;
	const db = getDb();
	const records = db
		? await db
				.select()
				.from(auditLog)
				.where(eq(auditLog.tableName, "admin_access"))
				.orderBy(desc(auditLog.changedAt), desc(auditLog.id))
				.offset(offset)
				.limit(size + 1)
		: (readLocalState().adminAccessEvents ?? []).slice(
				offset,
				offset + size + 1,
			);
	return {
		hasMore: records.length > size,
		events: records.slice(0, size).map((row) => ({
			id: row.id,
			reason: row.reason,
			changedAt: isoTsStr(row.changedAt),
			actor: String(row.newValues.actorName),
			target: String(row.newValues.targetName),
			email: String(row.newValues.targetEmail),
			farm: row.newValues.farmName,
			before: row.oldValues.value,
			after: row.newValues.value,
		})),
	};
}

export function saveFarmAssignment(
	input: { userId: string; farmId: string; role: FarmRole },
	actorId: string,
) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, accessCollections);
		if (!state.farms.some((row) => row.id === input.farmId))
			throw new Error("Kebun tidak ditemukan.");
		const existing = state.farmAssignments.find(
			(row) => row.userId === input.userId && row.farmId === input.farmId,
		);
		if (existing?.role === input.role) return existing;
		const row = { id: existing?.id ?? randomUUID(), ...input };
		await recordAccessChange(
			db,
			state,
			actorId,
			input.userId,
			row,
			existing?.role ?? null,
			input.role,
		);
		if (db) {
			if (existing)
				await db
					.update(farmAssignment)
					.set({ role: input.role })
					.where(eq(farmAssignment.id, existing.id));
			else await db.insert(farmAssignment).values(row);
		} else {
			if (existing) existing.role = input.role;
			else state.farmAssignments.push(row);
			writeLocalState(state);
		}
		return row;
	});
}

export function removeFarmAssignment(id: string, actorId: string) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, accessCollections);
		const row = state.farmAssignments.find((item) => item.id === id);
		if (!row) return;
		await recordAccessChange(
			db,
			state,
			actorId,
			row.userId,
			row,
			row.role,
			null,
		);
		if (db) await db.delete(farmAssignment).where(eq(farmAssignment.id, id));
		else {
			state.farmAssignments = state.farmAssignments.filter(
				(item) => item.id !== id,
			);
			writeLocalState(state);
		}
	});
}

export function setUserActiveStatus(
	userId: string,
	isActive: boolean,
	actorId: string,
) {
	return writeTransaction(async (db) => {
		const state = await loadState(db, accessCollections);
		const target = state.users.find((row) => row.id === userId);
		if (!target) throw new Error("Akun pengguna tidak ditemukan.");
		if (target.isActive === isActive) return;
		await recordAccessChange(
			db,
			state,
			actorId,
			userId,
			null,
			target.isActive,
			isActive,
		);
		if (db)
			await db
				.update(user)
				.set({ isActive, updatedAt: new Date() })
				.where(eq(user.id, userId));
		else {
			target.isActive = isActive;
			target.updatedAt = new Date().toISOString();
			writeLocalState(state);
		}
	});
}
