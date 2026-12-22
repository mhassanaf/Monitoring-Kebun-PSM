import { existsSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSeedState } from "#/db/seed-data";
import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";
import {
	correctionInputSchema,
	measurementInputSchema,
	warehouseWeighingInputSchema,
} from "#/lib/validation/schemas";
import {
	calculatePaymentStatus,
	validatePaymentAmount,
	validateReceivedQuantity,
	validateSaleQuantity,
	validateShipmentQuantity,
} from "#/server/services/business-validation";
import { buildRecapWorkbook } from "#/server/services/excel-export";
import { calculateFarmLoss } from "#/server/services/loss-report";
import {
	applyRecordCorrection,
	computeBatchMetrics,
	insertPhaseRecord,
	insertSale,
	insertShipmentLines,
	insertStockBatch,
	insertTreeMeasurement,
	loadState,
	recordStockLoss,
	saveRecordReview,
	saveShipmentReceipts,
	scopeTransactions,
	setShipmentItemReceivedKg,
} from "#/server/services/store";
import {
	indexRecordReviews,
	pendingTransactionReviews,
} from "#/server/services/verification";

const tempStorePath = path.join(
	os.tmpdir(),
	`psm-test-store-${Date.now()}.json`,
);

beforeAll(() => {
	vi.stubEnv("DATABASE_URL", "");
	vi.stubEnv("PSM_ENV", "local");
	vi.stubEnv("PSM_LOCAL_STORE_PATH", tempStorePath);
});

afterAll(() => {
	if (existsSync(tempStorePath)) {
		rmSync(tempStorePath, { force: true });
	}
	vi.unstubAllEnvs();
});

describe("Farm loss calculations (specification page 7)", () => {
	it("calculates recorded loss without counting the balance of an open batch", () => {
		const seed = createSeedState();
		const arjFarmId = seed.farms[0].id;

		const report = calculateFarmLoss({
			farmId: arjFarmId,
			month: "2026-05",
			closedOnly: false,
			blocks: seed.blocks,
			trees: seed.trees,
			phaseRecords: seed.phaseRecords,
			stockBatches: seed.stockBatches,
			shipmentItems: seed.shipmentItems,
			saleItems: seed.saleItems,
		});

		const stage1 = report.stages.find((s) => s.key === "petik_ke_gudang")!;
		const stage2 = report.stages.find((s) => s.key === "pengiriman")!;
		const stage3 = report.stages.find((s) => s.key === "penjualan")!;
		const stageTotal = report.stages.find((s) => s.key === "total")!;

		// Bukit Hijau harvest in May 2026: 14.5 + 17.5 + 92 + 162 + 215 + 235 = 736 kg
		expect(stage1.inputWeightKg).toBe(736);
		// Bukit Hijau stock in May 2026: 260 + 210 + 245 = 715 kg
		expect(stage1.outputWeightKg).toBe(715);
		expect(stage1.lossKg).toBe(21);

		// Sent: 155 + 210 + 245 = 610 kg. Received: 150 + 204 + 240 = 594 kg.
		expect(stage2.inputWeightKg).toBe(610);
		expect(stage2.outputWeightKg).toBe(594);
		expect(stage2.lossKg).toBe(16);

		// The open batch still has 2 kg left at the store.
		expect(stage3.inputWeightKg).toBe(594);
		expect(stage3.outputWeightKg).toBe(586);
		expect(stage3.lossKg).toBe(8);

		// 21 kg lost at intake, 16 kg in transit, and 8 kg at the store.
		expect(stageTotal.lossKg).toBe(45);
		expect(stageTotal.percent).toBeCloseTo(6.11, 2);
	});

	it("can limit the calculation to closed batches", () => {
		const seed = createSeedState();
		const arjFarmId = seed.farms[0].id;

		const report = calculateFarmLoss({
			farmId: arjFarmId,
			month: "2026-05",
			closedOnly: true,
			blocks: seed.blocks,
			trees: seed.trees,
			phaseRecords: seed.phaseRecords,
			stockBatches: seed.stockBatches,
			shipmentItems: seed.shipmentItems,
			saleItems: seed.saleItems,
		});

		expect(report.closedBatchCount).toBe(2);
		expect(report.openBatchCount).toBe(1);
		expect(report.batchRows).toHaveLength(2);
	});

	it("returns zero percent when intake weight is zero", () => {
		const seed = createSeedState();
		const report = calculateFarmLoss({
			farmId: seed.farms[0].id,
			month: "2025-01",
			closedOnly: false,
			blocks: seed.blocks,
			trees: seed.trees,
			phaseRecords: seed.phaseRecords,
			stockBatches: seed.stockBatches,
			shipmentItems: seed.shipmentItems,
			saleItems: seed.saleItems,
		});

		for (const st of report.stages) {
			expect(st.lossKg).toBe(0);
			expect(st.percent).toBe(0);
		}
		expect(report.fruitStages.at(-1)).toMatchObject({
			base: null,
			lost: null,
			percent: null,
		});
	});

	it("shows the total since harvest when fruit set counts are unavailable", () => {
		const seed = createSeedState();
		const harvestedOn = "2026-12-13";
		const batch = {
			...seed.stockBatches[0],
			harvestedOn,
			fruitCount: 140,
			weightKg: 140,
			intakeLoss: { fruitCount: 10, weightKg: 10 },
			losses: [],
		};
		const shipment = {
			...seed.shipmentItems[0],
			stockBatchId: batch.id,
			fruitCount: 140,
			receivedFruitCount: 133,
			sentKg: 140,
			receivedKg: 133,
		};
		const input = {
			...seed,
			farmId: batch.farmId,
			month: "2026-12",
			closedOnly: false,
			stockBatches: [batch],
			phaseRecords: [
				{
					...seed.phaseRecords[0],
					phase: "harvest" as const,
					occurredOn: harvestedOn,
					fruitCount: 150,
					weightKg: 150,
					details: null,
				},
			],
			shipmentItems: [shipment],
			saleItems: [],
		};

		const report = calculateFarmLoss(input);
		expect(report.fruitTotalBasis).toBe("petik");
		expect(
			report.fruitStages.find((stage) => stage.label === "Pentil setelah sortasi → petik"),
		).toMatchObject({ base: null, lost: null });
		expect(report.fruitStages.at(-1)).toEqual({
			label: "Keseluruhan sejak petik",
			base: 150,
			lost: 17,
			percent: 11.33,
		});

		const pending = calculateFarmLoss({
			...input,
			shipmentItems: [
				{ ...shipment, receivedFruitCount: null, receivedKg: null },
			],
		});
		expect(pending.fruitStages.at(-1)).toEqual({
			label: "Susut tercatat sejak petik",
			base: 150,
			lost: 10,
			percent: 6.67,
		});
	});
});

describe("Supply chain and payment rules (specification pages 6–7)", () => {
	it("rejects a shipment exceeding the batch balance", () => {
		expect(validateShipmentQuantity(100, 105).ok).toBe(true);
		expect(validateShipmentQuantity(110, 105).ok).toBe(false);
	});

	it("rejects receipt quantities above the shipped quantity", () => {
		expect(validateReceivedQuantity(98, 100).ok).toBe(true);
		expect(validateReceivedQuantity(101, 100).ok).toBe(false);
	});

	it("rejects sale quantities above the received quantity", () => {
		expect(validateSaleQuantity(150, 150).ok).toBe(true);
		expect(validateSaleQuantity(151, 150).ok).toBe(false);
	});

	it("derives the payment status and rejects overpayment", () => {
		expect(calculatePaymentStatus(0, 1000000)).toBe("unpaid");
		expect(calculatePaymentStatus(400000, 1000000)).toBe("partial");
		expect(calculatePaymentStatus(1000000, 1000000)).toBe("paid");

		expect(validatePaymentAmount(600000, 400000, 1000000).ok).toBe(true);
		expect(validatePaymentAmount(600001, 400000, 1000000).ok).toBe(false);
	});
});

describe("Measurement validation and correction rules (specification page 5)", () => {
	it("rejects an implausible tree height of 25 m", () => {
		const bad = measurementInputSchema.safeParse({
			treeId: "tree-1",
			occurredOn: "2026-05-24",
			diameterCm: 18.4,
			heightM: 25,
			mainBranchCount: 3,
			branchCount: 12,
		});
		expect(bad.success).toBe(false);

		const good = measurementInputSchema.safeParse({
			treeId: "tree-1",
			occurredOn: "2026-05-24",
			diameterCm: 18.4,
			heightM: 2.5,
			mainBranchCount: 3,
			branchCount: 12,
		});
		expect(good.success).toBe(true);
	});

	it("preserves earlier measurements and audits corrections to existing records", async () => {
		const before = await loadState();
		const targetTree = before.trees[0];
		const initialCount = before.treeMeasurements.length;

		const created = await insertTreeMeasurement({
			treeId: targetTree.id,
			diameterCm: 15.2,
			heightM: 3.1,
			mainBranchCount: 3,
			branchCount: 9,
			occurredOn: "2026-05-25",
			recordedBy: "demo-field",
		});

		const afterInsert = await loadState();
		expect(afterInsert.treeMeasurements.length).toBe(initialCount + 1);

		const { audit, review } = await applyRecordCorrection({
			tableName: "tree_measurement",
			recordId: created.id,
			supervisorId: "demo-supervisor",
			reason: "Salah baca meteran tinggi pohon",
			newValues: { heightM: 2.9 },
		});

		const afterCorrection = await loadState();
		expect(afterCorrection.treeMeasurements.length).toBe(initialCount + 1);
		const updatedRow = afterCorrection.treeMeasurements.find(
			(m) => m.id === created.id,
		);
		expect(updatedRow?.heightM).toBe(2.9);
		expect(audit.oldValues).toMatchObject({ heightM: 3.1 });
		expect(audit.newValues).toMatchObject({ heightM: 2.9 });
		expect(review.status).toBe("corrected");
	});
});

it("reconciles 100 fruit at fruit set with 70 sold, 6 remaining, and 24 lost", async () => {
	const seed = await loadState();
	const tree = seed.trees[0],
		farmId = seed.blocks.find((b) => b.id === tree.blockId)!.farmId,
		recordedBy = seed.users[0].id;
	const date = "2026-12-01";
	const phase = {
		treeId: tree.id,
		season: "uji",
		occurredOn: date,
		recordedBy,
	};
	await insertPhaseRecord({
		...phase,
		phase: "planting",
		occurredOn: "2020-01-01",
	});
	expect(
		(await loadState()).trees.find((t) => t.id === tree.id)?.plantedOn,
	).toBe("2020-01-01");
	await insertPhaseRecord({
		...phase,
		phase: "fruit_set",
		occurredOn: "2026-11-01",
		fruitCount: 100,
	});
	await insertPhaseRecord({
		...phase,
		phase: "harvest",
		fruitCount: 85,
		weightKg: 85,
		details: { [PHASE_DETAIL_KEYS.finalPick]: true },
	});
	const common = {
		farmId,
		harvestedOn: date,
		warehouseId: seed.warehouses[0].id,
		recordedBy,
	};
	const a = await insertStockBatch({
		...common,
		gradeId: seed.grades[0].id,
		fruitCount: 52,
		weightKg: 52,
		intakeLoss: { fruitCount: 3, weightKg: 3 },
	});
	const b = await insertStockBatch({
		...common,
		gradeId: seed.grades[1].id,
		fruitCount: 30,
		weightKg: 30,
		intakeLoss: { fruitCount: 0, weightKg: 0 },
	});
	const loss = {
		farmId,
		batchId: a.id,
		weightKg: 2,
		fruitCount: 2,
		recordedBy,
		reason: "Rusak",
	};
	await recordStockLoss({ ...loss, shipmentId: null });
	const header = {
		farmId,
		buyerId: seed.buyers[0].id,
		deliveryNoteNo: "SJ-UJI",
		shippedOn: date,
		recordedBy,
	};
	const first = { stockBatchId: a.id, sentKg: 50, fruitCount: 50 };
	await expect(
		insertShipmentLines({
			...header,
			items: [first, { stockBatchId: b.id, sentKg: 31 }],
		}),
	).rejects.toThrow();
	expect(
		(await loadState()).shipments.some(
			(s) => s.deliveryNoteNo === header.deliveryNoteNo,
		),
	).toBe(false);
	const delivery = await insertShipmentLines({
		...header,
		items: [
			first,
			{
				stockBatchId: b.id,
				sentKg: 30,
				receivedKg: 30,
				fruitCount: 30,
				receivedFruitCount: 30,
			},
		],
	});
	await setShipmentItemReceivedKg({
		shipmentItemId: delivery.items[0].id,
		receivedKg: 48,
		receivedFruitCount: 48,
	});
	await recordStockLoss({ ...loss, shipmentId: delivery.shipment.id });
	await insertSale({
		...header,
		shipmentId: delivery.shipment.id,
		invoiceNo: "INV-UJI",
		soldOn: date,
		totalAmount: 700000,
		items: [
			{ stockBatchId: a.id, weightKg: 40, fruitCount: 40 },
			{ stockBatchId: b.id, weightKg: 30, fruitCount: 30 },
		],
	});
	const state = await loadState();
	const report = calculateFarmLoss({
		...state,
		farmId,
		month: "2026-12",
		closedOnly: false,
	});
	expect(report.fruitStages.map((s) => s.lost)).toEqual([null, 15, 3, 2, 2, 2, 24]);
	expect(report.fruitStages.at(-1)?.percent).toBe(24);
	expect(report).toMatchObject({ soldFruit: 70, remainingShopFruit: 6 });
	expect(
		computeBatchMetrics(
			state,
			state.stockBatches.find((batch) => batch.id === a.id)!,
		).availableForSaleKg,
	).toBe(6);
});

it("reports pentil sorting separately and shows the orchard losses once for batches from the same dispatch", async () => {
	const state = createSeedState();
	const tree = state.trees[0];
	const farmId = state.blocks.find((block) => block.id === tree.blockId)!.farmId;
	const baseBatch = state.stockBatches.find((row) => row.farmId === farmId)!;
	const dispatchId = "dispatch-pentil";
	const date = "2026-12-18";
	const recordedBy = state.users[0].id;
	const fruitSet = {
		id: "pentil",
		treeId: tree.id,
		phase: "fruit_set" as const,
		occurredOn: "2026-11-22",
		recordedAt: "2026-11-22T01:00:00.000Z",
		season: "uji",
		fruitCount: 100,
		weightKg: null,
		details: { [PHASE_DETAIL_KEYS.beforeSortCount]: 120 },
		recordedBy,
	};
	const harvest = {
		...fruitSet,
		id: "petik",
		phase: "harvest" as const,
		occurredOn: date,
		recordedAt: date + "T01:00:00.000Z",
		fruitCount: 85,
		weightKg: 85,
		details: { [PHASE_DETAIL_KEYS.finalPick]: true },
		harvestDispatchId: dispatchId,
	};
	const input = {
		...state,
		farmId,
		month: "all",
		closedOnly: false,
		phaseRecords: [fruitSet, harvest],
		harvestDispatches: [{
			id: dispatchId, code: "KRM-UJI", fruitCount: 85, weightKg: 85, farmId,
			harvestedOn: date, legacy: false, receipt: null, recordedBy,
			recordedAt: date + "T02:00:00.000Z",
		}],
		stockBatches: [50, 30].map((count) => ({
			...baseBatch, id: "batch-" + count, batchCode: "BCH-" + count, harvestedOn: date,
			harvestDispatchId: dispatchId, isClosed: false, fruitCount: count, weightKg: count,
		})),
		shipmentItems: [],
		saleItems: [],
	};
	const report = calculateFarmLoss(input);
	expect(report.fruitStages.slice(0, 2).map((stage) => stage.lost)).toEqual([20, 15]);
	const batchSource = report.batchRows[0].sourceDispatch;
	expect(batchSource).toMatchObject({
		code: "KRM-UJI",
		sort: { start: 120, end: 100, lost: 20, percent: 16.67 },
		picking: { start: 100, end: 85, lost: 15, percent: 15 },
	});
	expect(report.batchRows[1].sourceDispatch).toBe(batchSource);
	expect(report.batchRows.map((row) => row.batchLossKg)).toEqual([0, 0]);

	const december = calculateFarmLoss({ ...input, month: "2026-12" });
	expect(december.fruitStages.slice(0, 2).map((stage) => stage.lost)).toEqual([null, 15]);
	expect(december.batchRows[0].sourceDispatch?.sort.lost).toBe(20);

	const pending = calculateFarmLoss({ ...input, phaseRecords: [fruitSet, { ...harvest, details: null }] });
	expect(pending.fruitStages.slice(0, 2).map((stage) => stage.lost)).toEqual([20, null]);
	expect(pending.batchRows[0].sourceDispatch?.picking.lost).toBeNull();
	const split = calculateFarmLoss({
		...input,
		phaseRecords: [
			fruitSet,
			{ ...harvest, id: "first-pick", fruitCount: 35, details: null, harvestDispatchId: "other-dispatch", recordedAt: date + "T00:00:00.000Z" },
			{ ...harvest, fruitCount: 50 },
		],
		harvestDispatches: [{ ...input.harvestDispatches[0], fruitCount: 50 }],
	});
	expect(split.fruitStages[1].lost).toBe(15);
	expect(split.batchRows[0].sourceDispatch?.sort.lost).toBeNull();
	expect(split.batchRows[0].sourceDispatch?.picking.lost).toBeNull();

	const bytes = await buildRecapWorkbook({
		report: "susut", farmName: "Bukit Hijau", monthLabel: "Semua periode",
		treeRows: [], batchRows: [], saleRows: [], lossReport: report,
	});
	const book = new ExcelJS.Workbook();
	await book.xlsx.load(Uint8Array.from(bytes).buffer);
	const sheet = book.getWorksheet("Susut per Batch")!;
	expect([sheet.getCell("N3").value, sheet.getCell("N4").value]).toEqual(["KRM-UJI", "KRM-UJI"]);
	expect(sheet.getCell("A8").value).toBe("KRM-UJI");
	expect(sheet.getCell("D8").value).toBe(20);
	expect(sheet.getCell("G8").value).toBe(15);
	expect(sheet.getCell("A9").value).toBeNull();
});

it("records warehouse weight loss with an unchanged fruit count", async () => {
	const seed = await loadState();
	const { farmId, warehouseId, gradeId, recordedBy } = seed.stockBatches[0];
	const blockIds = new Set(
		seed.blocks.filter((row) => row.farmId === farmId).map((row) => row.id),
	);
	const tree = seed.trees.find((row) => blockIds.has(row.blockId))!;
	const occurredOn = "2026-12-16";
	await insertPhaseRecord({
		treeId: tree.id,
		phase: "harvest",
		occurredOn,
		fruitCount: 45,
		weightKg: 45,
		recordedBy,
	});
	const batch = await insertStockBatch({
		farmId,
		warehouseId,
		gradeId,
		recordedBy,
		harvestedOn: occurredOn,
		fruitCount: 45,
		weightKg: 45,
		intakeLoss: { fruitCount: 0, weightKg: 0 },
	});
	await insertShipmentLines({
		farmId,
		buyerId: seed.buyers[0].id,
		deliveryNoteNo: "SJ-SEBELUM-TIMBANG",
		shippedOn: occurredOn,
		recordedBy,
		items: [{ stockBatchId: batch.id, sentKg: 5, fruitCount: 5 }],
	});
	const input = { batchId: batch.id, expectedRemainingKg: 40, weighedKg: 38 };
	expect(
		warehouseWeighingInputSchema.safeParse({ ...input, fruitCount: -1 })
			.success,
	).toBe(false);
	expect(
		warehouseWeighingInputSchema.safeParse({ ...input, weighedKg: -1 }).success,
	).toBe(false);
	const weighing = {
		...warehouseWeighingInputSchema.parse(input),
		farmId,
		shipmentId: null,
		recordedBy,
		reason: "Timbang ulang",
	};
	const results = await Promise.all([
		recordStockLoss(weighing),
		recordStockLoss(weighing),
	]);
	expect(results).toEqual(
		expect.arrayContaining([
			{ status: "recorded", weightKg: 2 },
			{ status: "stock_changed", remainingKg: 38 },
		]),
	);
	await expect(
		recordStockLoss({ ...weighing, expectedRemainingKg: 38, weighedKg: 39 }),
	).rejects.toThrow("melebihi saldo");
	await expect(
		recordStockLoss({ ...weighing, expectedRemainingKg: 38 }),
	).rejects.toThrow("sama dengan saldo");
	const state = await loadState();
	const saved = state.stockBatches.find((row) => row.id === batch.id)!;
	expect(saved.losses).toMatchObject([
		{ fruitCount: 0, weightKg: 2, weighing: { beforeKg: 40, weighedKg: 38 } },
	]);
	expect(computeBatchMetrics(state, saved)).toMatchObject({
		remainingFruitCount: 40,
		remainingStockKg: 38,
	});
	const report = calculateFarmLoss({
		...state,
		farmId,
		month: "2026-12",
		closedOnly: false,
	});
	expect(
		report.batchRows.find((row) => row.batchId === batch.id),
	).toMatchObject({
		warehouseLossKg: 2,
		batchFruits: { start: 45, lost: 0 },
		batchLossKg: 2,
	});
	const file = await buildRecapWorkbook({
		report: "susut",
		farmName: "Bukit Hijau",
		monthLabel: "Desember 2026",
		treeRows: [],
		batchRows: [],
		saleRows: [],
		lossReport: report,
	});
	const workbook = new ExcelJS.Workbook();
	await workbook.xlsx.load(Uint8Array.from(file).buffer);
	const sheet = workbook.getWorksheet("Susut per Batch")!;
	const row = sheet
		.getRows(3, sheet.rowCount - 2)
		?.find((row) => row.getCell(1).value === batch.batchCode);
	expect(row?.getCell(7).value).toBe(2);
	expect(row?.getCell(8).value).toBe(2);
	expect(row?.getCell(11).value).toBe(0);
});

it("completes transaction verification and rechecks an amended receipt", async () => {
	const initial = await loadState();
	const batch = initial.stockBatches[0];
	const { farmId, recordedBy } = batch;
	const reviewer = "demo-supervisor";
	const shipment = await insertShipmentLines({
		farmId,
		buyerId: initial.buyers[0].id,
		deliveryNoteNo: "SJ-VERIFIKASI",
		shippedOn: "2026-12-02",
		recordedBy,
		items: [{ stockBatchId: batch.id, sentKg: 2, receivedKg: 2 }],
	});
	const { sale } = await insertSale({
		farmId,
		buyerId: initial.buyers[0].id,
		shipmentId: shipment.shipment.id,
		invoiceNo: "INV-VERIFIKASI",
		soldOn: "2026-12-02",
		recordedBy,
		totalAmount: 20000,
		items: [{ stockBatchId: batch.id, weightKg: 1 }],
	});
	const pending = () =>
		loadState().then((state) =>
			pendingTransactionReviews(scopeTransactions(state, farmId)),
		);
	expect((await pending()).shipments.map((row) => row.id)).toContain(
		shipment.shipment.id,
	);
	expect((await pending()).sales.map((row) => row.id)).toContain(sale.id);
	await saveRecordReview({
		tableName: "shipment",
		recordId: shipment.shipment.id,
		reviewedBy: reviewer,
		status: "verified",
	});
	await saveRecordReview({
		tableName: "sale",
		recordId: sale.id,
		reviewedBy: reviewer,
		status: "verified",
	});
	expect((await pending()).shipments.map((row) => row.id)).not.toContain(
		shipment.shipment.id,
	);
	expect((await pending()).sales.map((row) => row.id)).not.toContain(sale.id);
	const approved = await loadState();
	expect(approved.sales.find((row) => row.id === sale.id)?.paymentStatus).toBe(
		"unpaid",
	);
	expect(
		indexRecordReviews(approved.recordReviews).get("sale:" + sale.id),
	).toBe("verified");
	await setShipmentItemReceivedKg({
		shipmentItemId: shipment.items[0].id,
		receivedKg: 2,
	});
	expect((await pending()).shipments.map((row) => row.id)).not.toContain(
		shipment.shipment.id,
	);
	await setShipmentItemReceivedKg({
		shipmentItemId: shipment.items[0].id,
		receivedKg: 1.5,
	});
	expect((await pending()).shipments.map((row) => row.id)).toContain(
		shipment.shipment.id,
	);
	expect((await pending()).sales.map((row) => row.id)).not.toContain(sale.id);
	expect(
		correctionInputSchema.safeParse({
			tableName: "tree_measurement",
			recordId: "old",
			reason: "Koreksi angka",
			newValues: {},
		}).success,
	).toBe(false);
});

it("stores several grades on one delivery note and rejects duplicate note numbers", async () => {
	const seed = await loadState();
	const { recordedBy, farmId, warehouseId } = seed.stockBatches[0];
	const batches = await Promise.all(
		seed.grades.slice(0, 2).map((grade) =>
			insertStockBatch({
				farmId,
				warehouseId,
				gradeId: grade.id,
				recordedBy,
				harvestedOn: "2026-12-07",
				fruitCount: 10,
				weightKg: 10,
			}),
		),
	);
	const header = {
		farmId,
		buyerId: seed.buyers[0].id,
		deliveryNoteNo: "SJ-GABUNGAN",
		shippedOn: "2026-12-07",
		recordedBy,
	};
	const items = batches.map((batch) => ({
		stockBatchId: batch.id,
		sentKg: 1,
		fruitCount: 1,
	}));
	const shipment = await insertShipmentLines({ ...header, items });
	expect(shipment.items.map((item) => item.shipmentId)).toEqual([
		shipment.shipment.id,
		shipment.shipment.id,
	]);
	await expect(
		insertShipmentLines({
			...header,
			deliveryNoteNo: " sj-gabungan ",
			items: [items[1]],
		}),
	).rejects.toThrow("Nomor surat jalan ini sudah dipakai");
	const saved = await loadState();
	expect(saved.shipments).toHaveLength(seed.shipments.length + 1);
	expect(saved.shipmentItems).toHaveLength(seed.shipmentItems.length + 2);

	const receipt = {
		farmId,
		shipmentId: shipment.shipment.id,
		items: shipment.items.map((item) => ({
			shipmentItemId: item.id,
			receivedKg: 1,
			receivedFruitCount: 1,
		})),
	};
	await expect(
		saveShipmentReceipts({
			...receipt,
			items: [receipt.items[0], { ...receipt.items[1], receivedKg: 2 }],
		}),
	).rejects.toThrow();
	const afterFailure = await loadState();
	expect(
		afterFailure.shipmentItems
			.filter((item) => item.shipmentId === receipt.shipmentId)
			.map((item) => item.receivedKg),
	).toEqual([null, null]);

	await expect(saveShipmentReceipts(receipt)).resolves.toHaveLength(2);
	const invoice = await insertSale({
		farmId,
		buyerId: header.buyerId,
		shipmentId: receipt.shipmentId,
		invoiceNo: "INV-GABUNGAN",
		soldOn: header.shippedOn,
		recordedBy,
		totalAmount: 25000,
		items: items.map((item) => ({
			stockBatchId: item.stockBatchId,
			weightKg: 1,
			fruitCount: 1,
		})),
	});
	expect(invoice.items.map((item) => item.saleId)).toEqual([
		invoice.sale.id,
		invoice.sale.id,
	]);
	await expect(
		insertShipmentLines({
			...header,
			shippedOn: "2026-12-08",
			items: [items[1]],
		}),
	).resolves.toHaveProperty("shipment");
});
