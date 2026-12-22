import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { closeDb, getDb } from "#/db";
import { auditLog } from "#/db/schema";
import { getShipmentReceiptVersion } from "#/lib/shipment-pricing";
import type { ReviewStatus, ReviewableTable } from "#/db/types";
import { getReviewVersion, indexRecordReviews } from "#/server/services/verification";
import { calculateFarmLoss } from "#/server/services/loss-report";
import {
	applyRecordCorrection,
	computeBatchMetrics,
	createHarvestDispatch,
	deleteMasterRecord,
	insertBlock,
	insertBuyer,
	insertFarm,
	insertGrade,
	insertPayment,
	insertPhaseRecord,
	insertSale,
	insertShipment,
	insertShipmentLines,
	insertStockBatch,
	insertTreeMeasurement,
	insertTreesBulk,
	insertWarehouse,
	loadFarmTransactions,
	loadState,
	receiveHarvestDispatch,
	saveRecordReview,
	saveShipmentReceipts,
	setShipmentItemReceivedKg,
	settleShipmentReceipt,
} from "#/server/services/store";

function operationalEvents(ids: string[]) {
	return getDb()!.select().from(auditLog).where(
		and(inArray(auditLog.recordId, ids), isNotNull(auditLog.operation)),
	);
}

// Supply only a disposable database with the PSM migration and seed applied.
const testDatabase = process.env.PSM_TEST_DATABASE_URL;
describe.skipIf(!testDatabase)("PostgreSQL transactions", () => {
	beforeAll(() => vi.stubEnv("DATABASE_URL", testDatabase!));
	afterAll(async () => {
		await closeDb();
		vi.unstubAllEnvs();
	});

	it("audits master data and tree measurements without changing existing recap history", async () => {
		const userId = "demo-supervisor";
		const code = "QA-" + crypto.randomUUID().slice(0, 8);
		const farm = await insertFarm({ code, name: "Kebun audit", commodity: "alpukat" }, userId);
		const block = await insertBlock({ farmId: farm.id, code, name: "Blok audit" }, userId);
		const warehouse = await insertWarehouse({ code, name: "Gudang audit" }, userId);
		const grade = await insertGrade({ code, name: "Grade audit", commodity: "alpukat" }, userId);
		const buyer = await insertBuyer({ name: code, type: "ritel" }, userId);
		const [used, unused] = await insertTreesBulk({ blockId: block.id, prefix: code, startNumber: 1, endNumber: 2 }, userId);
		const day = "2026-12-09";
		const phase = await insertPhaseRecord({ treeId: used.id, phase: "planting", occurredOn: day, recordedBy: userId });
		const measurement = await insertTreeMeasurement({ treeId: used.id, occurredOn: day, recordedBy: userId, diameterCm: 10, heightM: 2, mainBranchCount: 1, branchCount: 2 });
		await deleteMasterRecord({ kind: "tree", id: unused.id, farmId: farm.id, userId, isAdmin: true });
		await expect(deleteMasterRecord({ kind: "tree", id: used.id, farmId: farm.id, userId, isAdmin: true })).rejects.toThrow();
		// A repeated planting date still creates a phase, without a second tree UPDATE audit.
		await insertPhaseRecord({ treeId: used.id, phase: "planting", occurredOn: day, recordedBy: userId });

		const events = await operationalEvents([farm.id, block.id, warehouse.id, grade.id, buyer.id, used.id, unused.id, phase.id, measurement.id]);
		expect(events.every(row => row.userId === userId)).toBe(true);
		expect(events.filter(row => row.operation === "insert").map(row => row.tableName).sort()).toEqual(
			["farm", "block", "warehouse", "grade", "buyer", "tree", "tree", "phase_record", "tree_measurement"].sort(),
		);
		expect(events.filter(row => row.operation === "update")).toMatchObject([
			{ tableName: "tree", recordId: used.id, oldValues: { planted_on: null }, newValues: { planted_on: day } },
		]);
		expect(events.filter(row => row.operation === "delete")).toMatchObject([
			{ tableName: "tree", recordId: unused.id, oldValues: { id: unused.id, code: unused.code }, newValues: {} },
		]);
		const ids = new Set(events.map(row => row.id));
		expect((await loadState()).auditLogs.some(row => ids.has(row.id))).toBe(false);
	});

	it("allocates sequential shipment numbers and bills the adjusted receipt price", async () => {
		const state = await loadState();
		const { farmId, warehouseId, gradeId, recordedBy } = state.stockBatches[0];
		const batch = await insertStockBatch({
			farmId, warehouseId, gradeId, recordedBy, fruitCount: 20, weightKg: 20,
			harvestedOn: "2026-12-09",
		});
		const input = {
			farmId, recordedBy, buyerId: state.buyers[0].id, shippedOn: batch.harvestedOn,
			items: [{ stockBatchId: batch.id, sentKg: 8, fruitCount: 8, quotedPricePerKg: 10000 }],
		};
		const firstRequest = { ...input, requestId: crypto.randomUUID() };
		const [first, second] = await Promise.all([
			insertShipmentLines(firstRequest),
			insertShipmentLines({ ...input, requestId: crypto.randomUUID() }),
		]);
		const firstNumber = Number(first.shipment.deliveryNoteNo.split("-")[1]);
		const secondNumber = Number(second.shipment.deliveryNoteNo.split("-")[1]);
		expect(Math.abs(firstNumber - secondNumber)).toBe(1);
		await expect(insertShipmentLines(firstRequest)).resolves.toEqual(first);
		const expectedVersion = getShipmentReceiptVersion(first.items);
		const receipt = {
			farmId,
			shipmentId: first.shipment.id,
			actorId: recordedBy,
			expectedVersion,
			items: [
				{
					shipmentItemId: first.items[0].id,
					receivedKg: 7,
					receivedFruitCount: 8,
					finalPricePerKg: 9000,
				},
			],
		};
		const conflictingReceipt = {
			...receipt,
			items: [{ ...receipt.items[0], receivedKg: 6 }],
		};
		const saves = await Promise.allSettled([
			saveShipmentReceipts(receipt),
			saveShipmentReceipts(conflictingReceipt),
		]);
		expect(saves.filter((result) => result.status === "fulfilled")).toHaveLength(
			1,
		);
		const rejected = saves.find((result) => result.status === "rejected");
		expect(rejected?.reason).toMatchObject({
			message: expect.stringContaining("Penerimaan berubah"),
		});
		const accepted =
			saves[0].status === "fulfilled" ? receipt : conflictingReceipt;
		await expect(saveShipmentReceipts(accepted)).resolves.toMatchObject(
			accepted.items.map(({ shipmentItemId, ...item }) => ({
				id: shipmentItemId,
				...item,
			})),
		);
		await saveShipmentReceipts({
			farmId, shipmentId: first.shipment.id,
			items: [{ shipmentItemId: first.items[0].id, receivedKg: 7, receivedFruitCount: 8, finalPricePerKg: 9000 }],
		});
		const payment = {
			requestId: crypto.randomUUID(), farmId, shipmentId: first.shipment.id, paidOn: input.shippedOn,
			amount: 63000, totalAmount: 63000, method: "transfer", recordedBy,
		};
		await expect(settleShipmentReceipt({ ...payment, totalAmount: 80000 })).rejects.toThrow("Nilai tagihan berubah");
		const { saleId } = await settleShipmentReceipt(payment);
		const changes = await operationalEvents([first.shipment.id, first.items[0].id, saleId, payment.requestId]);
		expect(changes.filter(row => row.operation === "insert").map(row => row.tableName).sort()).toEqual([
			"payment", "sale", "shipment", "shipment_item",
		]);
		expect(changes.filter(row => row.operation === "update" && row.tableName === "shipment_item")[0]).toMatchObject({
			userId: recordedBy, oldValues: { received_kg: null }, newValues: { final_price_per_kg: 9000 },
		});
		const saved = await loadFarmTransactions(farmId);
		expect(saved.sales.find((sale) => sale.id === saleId)).toMatchObject({ totalAmount: 63000, paymentStatus: "paid" });
		expect(saved.shipmentItems.find((item) => item.id === first.items[0].id)).toMatchObject({
			quotedPricePerKg: 10000, finalPricePerKg: 9000,
		});
		await applyRecordCorrection({ tableName: "shipment", recordId: first.shipment.id, supervisorId: state.users.find((user) => user.id !== recordedBy)!.id, reason: "Harga disesuaikan", newValues: { ["finalPricePerKg:" + first.items[0].id]: 9500 } });
		expect((await loadFarmTransactions(farmId)).sales.find((sale) => sale.id === saleId)).toMatchObject({totalAmount: 66500, paymentStatus: "partial"});
	});

	it("preserves balances, rollback, and ownership in a farm workflow", async () => {
		const state = await loadState();
		const { farmId, warehouseId, gradeId, recordedBy } = state.stockBatches[0];
		const batch = await insertStockBatch({
			farmId,
			warehouseId,
			gradeId,
			recordedBy,
			fruitCount: 12,
			weightKg: 12,
			harvestedOn: "2026-12-09",
		});
		const delivery = {
			buyerId: state.buyers[0].id,
			deliveryNoteNo: batch.id,
			shippedOn: batch.harvestedOn,
			stockBatchId: batch.id,
			sentKg: 8,
			recordedBy,
		};
		// Overflow on the detail insert after PostgreSQL has accepted the header.
		await expect(
			insertShipment({ ...delivery, fruitCount: 2 ** 40 }),
		).rejects.toThrow();
		expect(
			(await loadState()).shipments.some((s) => s.deliveryNoteNo === batch.id),
		).toBe(false);
		const failedAudit = await getDb()!.select().from(auditLog)
			.where(and(eq(auditLog.tableName, "shipment"), eq(auditLog.operation, "insert")));
		expect(failedAudit.some(row => row.newValues.delivery_note_no === batch.id)).toBe(false);
		const concurrent = await Promise.allSettled([
			insertShipment(delivery),
			insertShipment(delivery),
		]);
		expect(concurrent.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const shipped = (await loadState()).shipmentItems.find(
			(i) => i.stockBatchId === batch.id,
		)!;
		const invoice = {
			farmId,
			buyerId: delivery.buyerId,
			shipmentId: shipped.shipmentId,
			invoiceNo: batch.id,
			soldOn: batch.harvestedOn,
			totalAmount: 100,
			items: [{ stockBatchId: batch.id, weightKg: 6 }],
			recordedBy,
		};
		await expect(insertSale(invoice)).rejects.toThrow();
		await saveRecordReview({
			tableName: "shipment",
			recordId: shipped.shipmentId,
			reviewedBy: "demo-supervisor",
			status: "verified",
		});
		await setShipmentItemReceivedKg({
			shipmentItemId: shipped.id,
			receivedKg: 6,
		});
		expect(
			(await loadState()).recordReviews.some(
				(r) => r.tableName === "shipment" && r.recordId === shipped.shipmentId,
			),
		).toBe(false);
		const otherFarm = state.farms.find((f) => f.id !== farmId)!.id;
		await expect(
			insertSale({ ...invoice, farmId: otherFarm }),
		).rejects.toThrow();
		const sales = await Promise.allSettled([
			insertSale(invoice),
			insertSale(invoice),
		]);
		expect(sales.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		await expect(
			setShipmentItemReceivedKg({ shipmentItemId: shipped.id, receivedKg: 5 }),
		).rejects.toThrow();
		const sale = (await loadState()).sales.find(
			(s) => s.invoiceNo === batch.id,
		)!;
		const pay = {
			farmId,
			saleId: sale.id,
			recordedBy,
			paidOn: batch.harvestedOn,
			method: "tunai",
			amount: 60,
		};
		await expect(
			insertPayment({ ...pay, farmId: otherFarm }),
		).rejects.toThrow();
		const firstPayment = { ...pay, requestId: crypto.randomUUID() };
		const payments = await Promise.allSettled([
			insertPayment(firstPayment),
			insertPayment({ ...pay, requestId: crypto.randomUUID() }),
		]);
		expect(payments.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const finalPayment = { ...pay, amount: 40, requestId: crypto.randomUUID() };
		expect((await insertPayment(finalPayment)).sale.paymentStatus).toBe("paid");
		expect((await insertPayment(finalPayment)).payment.id).toBe(
			finalPayment.requestId,
		);
		await insertSale({
			...invoice,
			shipmentId: null,
			invoiceNo: batch.id + "-D",
			items: [{ stockBatchId: batch.id, weightKg: 4 }],
		});
		const final = await loadState();
		expect(computeBatchMetrics(final, batch)).toMatchObject({
			soldKg: 10,
			sentKg: 8,
			receivedKg: 6,
			remainingStockKg: 0,
		});
		expect(final.payments.filter((p) => p.saleId === sale.id)).toHaveLength(2);
	});

	it("combines harvests across blocks and records each dispatch only once", async () => {
		const initial = await loadState();
		const farm = initial.farms.find((entry) => entry.code === "ARJ")!;
		const user = "demo-field";
		const clerk = "demo-clerk";
		const day = "2027-01-12";
		const treeIds = initial.blocks
			.filter((entry) => entry.farmId === farm.id)
			.slice(0, 2)
			.map(
				(block) => initial.trees.find((tree) => tree.blockId === block.id)!.id,
			);
		const picks = await Promise.all(
			[60, 40, 10].map((count, index) =>
				insertPhaseRecord({
					treeId: treeIds[index % 2],
					phase: "harvest",
					occurredOn: day,
					fruitCount: count,
					weightKg: count / 2,
					recordedBy: user,
				}),
			),
		);
		const first = await createHarvestDispatch({
			farmId: farm.id,
			phaseIds: picks.slice(0, 2).map((pick) => pick.id),
			recordedBy: user,
		});
		expect(first).toMatchObject({ fruitCount: 100, weightKg: 50 });
		await expect(
			createHarvestDispatch({
				farmId: farm.id,
				phaseIds: [picks[0].id],
				recordedBy: user,
			}),
		).rejects.toThrow();
		const second = await createHarvestDispatch({
			farmId: farm.id,
			phaseIds: [picks[2].id],
			recordedBy: user,
		});
		expect(second.code).not.toBe(first.code);
		const [a, b] = initial.grades.filter(
			(grade) => grade.commodity === farm.commodity,
		);
		const input = {
			lotId: first.id,
			farmIds: new Set([farm.id]),
			warehouseId: initial.warehouses[0].id,
			recordedBy: clerk,
			fruitCount: 94,
			weightKg: 47,
			grades: [
				{ gradeId: a.id, fruitCount: 60, weightKg: 30 },
				{ gradeId: b.id, fruitCount: 30, weightKg: 15 },
			],
		};
		await expect(
			receiveHarvestDispatch({ ...input, farmIds: new Set() }),
		).rejects.toThrow();
		await expect(
			receiveHarvestDispatch({ ...input, fruitCount: 80 }),
		).rejects.toThrow();
		const attempts = await Promise.allSettled([
			receiveHarvestDispatch(input),
			receiveHarvestDispatch(input),
		]);
		expect(
			attempts.filter((result) => result.status === "fulfilled"),
		).toHaveLength(1);
		let state = await loadState();
		const grouped = state.stockBatches.filter(
			(item) => item.harvestDispatchId === first.id,
		);
		expect(grouped.map((item) => item.fruitCount).sort()).toEqual([30, 60]);
		const events = await operationalEvents([...picks.map(row => row.id), first.id, ...grouped.map(row => row.id)]);
		expect(events).toHaveLength(10);
		expect(events.filter(row => row.tableName === "phase_record" && row.operation === "update")).toHaveLength(3);
		expect(events.filter(row => row.tableName === "phase_record").every(row => row.userId === user)).toBe(true);
		expect(events.find(row => row.tableName === "harvest_dispatch" && row.operation === "update")).toMatchObject({ userId: clerk });
		expect(events.filter(row => row.tableName === "stock_batch" && row.operation === "insert")).toHaveLength(2);
		const report = () =>
			calculateFarmLoss({
				...state,
				farmId: farm.id,
				month: "2027-01",
				closedOnly: false,
			});
		expect(report().stages[0]).toMatchObject({
			inputWeightKg: 50,
			outputWeightKg: 45,
			lossKg: 5,
		});
		expect(report().fruitStages.find((stage) => stage.label === "Petik → masuk gudang")).toMatchObject({
			base: 100,
			lost: 10,
			percent: 10,
		});
		await receiveHarvestDispatch({
			...input,
			lotId: second.id,
			fruitCount: 0,
			weightKg: 0,
			grades: [],
		});
		state = await loadState();
		expect(
			state.stockBatches.some((item) => item.harvestDispatchId === second.id),
		).toBe(false);
		expect(report().stages[0]).toMatchObject({
			inputWeightKg: 55,
			outputWeightKg: 45,
			lossKg: 10,
		});
	});

	it("invoices a multi-grade receipt once and closes the batch after verification", async () => {
		const initial = await loadState();
		const farm = initial.farms.find((entry) => entry.code === "ARJ")!;
		const [gradeA, gradeB] = initial.grades.filter(
			(grade) => grade.commodity === farm.commodity,
		);
		const day = "2027-02-10";
		const recordedBy = "demo-clerk";
		const batches = await Promise.all(
			[gradeA, gradeB].map((grade) =>
				insertStockBatch({
					farmId: farm.id,
					warehouseId: initial.warehouses[0].id,
					gradeId: grade.id,
					recordedBy,
					harvestedOn: day,
					fruitCount: 10,
					weightKg: 10,
				}),
			),
		);
		const shipment = await insertShipmentLines({
			farmId: farm.id,
			buyerId: initial.buyers[0].id,
			deliveryNoteNo: crypto.randomUUID(),
			recordedBy,
			shippedOn: day,
			items: batches.map((batch, index) => ({
				stockBatchId: batch.id,
				sentKg: index ? 6 : 10,
				fruitCount: index ? 6 : 10,
			})),
		});
		const shipmentId = shipment.shipment.id;
		const approve = {
			tableName: "shipment",
			recordId: shipmentId,
			reviewedBy: "demo-supervisor",
			status: "verified",
		} as const;
		const input = {
			farmId: farm.id,
			shipmentId,
			requestId: crypto.randomUUID(),
			recordedBy,
			paidOn: day,
			amount: 70_000,
			totalAmount: 100_000,
			method: "tunai",
		};
		await expect(saveRecordReview(approve, true)).rejects.toThrow("penerimaan");
		await expect(settleShipmentReceipt(input)).rejects.toThrow("penerimaan");
		await saveShipmentReceipts({
			farmId: farm.id,
			shipmentId,
			items: shipment.items.map((line) => ({
				shipmentItemId: line.id,
				receivedKg: line.sentKg - 1,
				receivedFruitCount: line.fruitCount! - 1,
			})),
		});
		const paid = await settleShipmentReceipt(input);
		expect(await settleShipmentReceipt(input)).toEqual(paid);
		await expect(
			settleShipmentReceipt({ ...input, requestId: crypto.randomUUID() }),
		).rejects.toThrow("sudah memiliki tagihan");
		const beforeApproval = await loadFarmTransactions(farm.id);
		expect(
			beforeApproval.stockBatches.find((batch) => batch.id === batches[0].id)
				?.isClosed,
		).toBe(false);
		await saveRecordReview(approve, true);
		const state = await loadFarmTransactions(farm.id);
		expect(
			state.stockBatches.find((batch) => batch.id === batches[0].id)?.isClosed,
		).toBe(true);
		expect(
			state.stockBatches.find((batch) => batch.id === batches[1].id)?.isClosed,
		).toBe(false);
		expect(
			state.sales.find((invoice) => invoice.id === paid.saleId),
		).toMatchObject({ fromShipmentReceipt: true, paymentStatus: "partial" });
		expect(
			state.saleItems
				.filter((line) => line.saleId === paid.saleId)
				.map((line) => line.fruitCount)
				.sort(),
		).toEqual([5, 9]);
		const report = calculateFarmLoss({
			...state,
			farmId: farm.id,
			month: "2027-02",
			closedOnly: false,
		});
		expect(
			report.deliveryRows.find((row) => row.id === shipmentId),
		).toMatchObject({
			pending: false,
			fruits: { start: 16, end: 14, lost: 2, percent: 12.5 },
		});
		expect(report.soldFruit).toBe(0);
		expect(report.stages.find((row) => row.key === "penjualan")?.lossKg).toBe(
			0,
		);
		expect(
			(
				await insertPayment({
					...input,
					requestId: crypto.randomUUID(),
					saleId: paid.saleId,
					amount: 30_000,
				})
			).sale.paymentStatus,
		).toBe("paid");
	});
	it("holds rejected transactions, preserves downstream history and resolves safe corrections", async () => {
		const seed = await loadState();
		const farmId = seed.farms[0].id;
		const day = "2027-03-10";
		const recordedBy = "demo-clerk";
		const reviewer = "demo-supervisor";
		const batch = await insertStockBatch({
			farmId,
			recordedBy,
			harvestedOn: day,
			fruitCount: 20,
			weightKg: 20,
			warehouseId: seed.warehouses[0].id,
			gradeId: seed.grades[0].id,
		});
		const create = () =>
			insertShipmentLines({
				farmId,
				recordedBy,
				buyerId: seed.buyers[0].id,
				shippedOn: day,
				items: [
					{
						stockBatchId: batch.id,
						sentKg: 10,
						fruitCount: 10,
						quotedPricePerKg: 10_000,
					},
				],
			});
		const scoped = () => loadFarmTransactions(farmId);
		const scope = async (table: ReviewableTable, id: string) => ({
			farmId,
			expectedVersion: getReviewVersion(await scoped(), table, id),
		});
		const review = async (
			tableName: ReviewableTable,
			recordId: string,
			status: ReviewStatus,
		) =>
			saveRecordReview(
				{
					tableName,
					recordId,
					status,
					reviewedBy: reviewer,
					note: status === "rejected" ? "Periksa bukti transaksi." : null,
				},
				true,
				await scope(tableName, recordId),
			);
		const {
			shipment,
			items: [line],
		} = await create();
		const current = await scope("stock_batch", batch.id);
		await expect(
			saveRecordReview(
				{
					tableName: "stock_batch",
					recordId: batch.id,
					status: "rejected",
					reviewedBy: recordedBy,
					note: "Coba menolak catatan sendiri.",
				},
				false,
				current,
			),
		).rejects.toThrow("berbeda");
		await expect(
			saveRecordReview(
				{
					tableName: "stock_batch",
					recordId: batch.id,
					status: "verified",
					reviewedBy: reviewer,
				},
				true,
				{ ...current, farmId: seed.farms[1].id },
			),
		).rejects.toThrow("kebun aktif");
		await review("stock_batch", batch.id, "rejected");
		await expect(create()).rejects.toThrow("stok yang ditolak");
		const stockCorrection = {
			tableName: "stock_batch" as const,
			recordId: batch.id,
			supervisorId: reviewer,
			reason: "Cocokkan dengan hasil sortir.",
			scope: await scope("stock_batch", batch.id),
		};
		await expect(
			applyRecordCorrection({
				...stockCorrection,
				newValues: { weightKg: 9 },
			}),
		).rejects.toThrow("sudah dikirim");
		expect(
			(await scoped()).stockBatches.find((row) => row.id === batch.id)
				?.weightKg,
		).toBe(20);
		await applyRecordCorrection({
			...stockCorrection,
			newValues: { weightKg: 18 },
		});

		await review("shipment", shipment.id, "rejected");
		const beforeReceipt = await scope("shipment", shipment.id);
		await saveShipmentReceipts({
			farmId,
			shipmentId: shipment.id,
			items: [
				{ shipmentItemId: line.id, receivedKg: 9, receivedFruitCount: 9 },
			],
		});
		expect(
			indexRecordReviews((await scoped()).recordReviews).get(
				"shipment:" + shipment.id,
			),
		).toBe("rejected");
		await expect(
			saveRecordReview(
				{
					tableName: "shipment",
					recordId: shipment.id,
					status: "verified",
					reviewedBy: reviewer,
				},
				true,
				beforeReceipt,
			),
		).rejects.toThrow("sudah berubah");
		const firstPayment = {
			farmId,
			shipmentId: shipment.id,
			requestId: crypto.randomUUID(),
			recordedBy,
			paidOn: day,
			amount: 70_000,
			totalAmount: 90_000,
			method: "transfer",
		};
		await expect(settleShipmentReceipt(firstPayment)).rejects.toThrow(
			"Surat jalan ditolak",
		);
		await review("shipment", shipment.id, "verified");
		const { saleId } = await settleShipmentReceipt(firstPayment);
		await review("sale", saleId, "rejected");
		const secondPayment = {
			farmId,
			saleId,
			requestId: crypto.randomUUID(),
			recordedBy,
			paidOn: day,
			amount: 11_000,
			method: "transfer",
		};
		await expect(insertPayment(secondPayment)).rejects.toThrow(
			"Tagihan ditolak",
		);

		const changeShipment = {
			tableName: "shipment" as const,
			recordId: shipment.id,
			supervisorId: reviewer,
			reason: "Penyesuaian setelah toko mengirim konfirmasi.",
			scope: await scope("shipment", shipment.id),
		};
		await expect(
			applyRecordCorrection({
				...changeShipment,
				newValues: { ["receivedKg:" + line.id]: 8 },
			}),
		).rejects.toThrow("terkunci");
		await expect(
			applyRecordCorrection({
				...changeShipment,
				newValues: { ["finalPricePerKg:" + line.id]: 7_000 },
			}),
		).rejects.toThrow("mencakup pembayaran");
		await applyRecordCorrection({
			...changeShipment,
			newValues: { ["finalPricePerKg:" + line.id]: 9_000 },
		});
		const repriced = await scoped();
		expect(
			indexRecordReviews(repriced.recordReviews).get("sale:" + saleId),
		).toBe("rejected");
		expect(repriced.sales.find((row) => row.id === saleId)).toMatchObject({
			totalAmount: 81_000,
			paymentStatus: "partial",
		});
		expect(
			repriced.saleItems.find((row) => row.saleId === saleId)?.weightKg,
		).toBe(9);
		expect(
			repriced.payments.find((row) => row.id === firstPayment.requestId)
				?.amount,
		).toBe(70_000);
		await review("sale", saleId, "verified");

		await review("payment", firstPayment.requestId, "rejected");
		await expect(insertPayment(secondPayment)).rejects.toThrow(
			"pembayaran yang ditolak",
		);
		await applyRecordCorrection({
			tableName: "payment",
			recordId: firstPayment.requestId,
			supervisorId: reviewer,
			reason: "Bukti transfer salah dan uang tidak diterima.",
			newValues: { amount: 0 },
			scope: await scope("payment", firstPayment.requestId),
		});
		const corrected = await scoped();
		expect(
			corrected.payments.find((row) => row.id === firstPayment.requestId)
				?.amount,
		).toBe(0);
		expect(
			corrected.sales.find((row) => row.id === saleId)?.paymentStatus,
		).toBe("unpaid");
		expect(
			corrected.auditLogs.some(
				(row) =>
					row.recordId === firstPayment.requestId &&
					row.oldValues.amount === 70_000 &&
					row.newValues.amount === 0 &&
					row.oldValues.reviewStatus === "rejected",
			),
		).toBe(true);
		expect(
			(await insertPayment({ ...secondPayment, amount: 81_000 })).sale
				.paymentStatus,
		).toBe("paid");
		expect(
			corrected.auditLogs.filter((row) => row.recordId === shipment.id),
		).toHaveLength(3);
	});

	it("accepts only one decision from two supervisors using the same review version", async () => {
		const state = await loadState();
		const { farmId, warehouseId, gradeId, recordedBy } = state.stockBatches[0];
		const batch = await insertStockBatch({
			farmId,
			warehouseId,
			gradeId,
			recordedBy,
			harvestedOn: "2027-04-10",
			fruitCount: 7,
			weightKg: 7,
		});
		const scope = {
			farmId,
			expectedVersion: getReviewVersion(
				await loadFarmTransactions(farmId),
				"stock_batch",
				batch.id,
			),
		};
		const reviewers = state.users
			.filter((user) => user.id !== recordedBy)
			.slice(0, 2);
		const decisions = await Promise.allSettled([
			saveRecordReview(
				{
					tableName: "stock_batch",
					recordId: batch.id,
					reviewedBy: reviewers[0].id,
					status: "verified",
				},
				true,
				scope,
			),
			saveRecordReview(
				{
					tableName: "stock_batch",
					recordId: batch.id,
					reviewedBy: reviewers[1].id,
					status: "rejected",
					note: "Perlu pemeriksaan fisik.",
				},
				false,
				scope,
			),
		]);
		expect(decisions.filter((row) => row.status === "fulfilled")).toHaveLength(
			1,
		);
		expect(
			decisions.find((row) => row.status === "rejected")?.reason.message,
		).toContain("sudah berubah");
	});
});
