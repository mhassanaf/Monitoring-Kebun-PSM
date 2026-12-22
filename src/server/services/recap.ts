import type { Phase, PsmDatabaseState } from "#/db/types";
import {
	formatIndonesianDate,
	formatIndonesianNumber,
	formatKg,
	PHASE_LABELS,
	TABLE_LABELS,
} from "#/lib/glossary";
import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";
import { calculateFarmLoss } from "./loss-report";

export interface FieldReportFilters {
	month: string;
	blockId: string;
	phase: string;
	recorderId: string;
	treeQuery: string;
}

export interface FieldReportRow {
	id: string;
	treeId: string;
	treeCode: string;
	blockId: string;
	blockName: string;
	kind: Phase | "measurement";
	label: string;
	occurredOn: string;
	recordedAt: string;
	recordedBy: string;
	recorderName: string;
	details: string[];
	fruitCount: number | null;
	weightKg: number | null;
	measurements?: {
		diameterCm: number;
		heightM: number;
		mainBranchCount: number;
		branchCount: number;
	};
}

export type RecapMetricUnit = "count" | "kg" | "rupiah";
export interface RecapMetricGroup {
	label: string;
	period: string;
	metrics: { label: string; value: number; unit?: RecapMetricUnit }[];
}

export function matchesReportMonth(date: string, month: string) {
	return month === "all" || date.startsWith(month);
}

// Transaction rows must already be scoped to the active farm.
export function buildFarmRecap(
	state: PsmDatabaseState,
	farmId: string,
	filters: FieldReportFilters,
) {
	const blocks = state.blocks.filter((block) => block.farmId === farmId);
	const blockMap = new Map(blocks.map((block) => [block.id, block]));
	const trees = state.trees.filter((tree) => blockMap.has(tree.blockId));
	const treeMap = new Map(trees.map((tree) => [tree.id, tree]));
	const users = new Map(state.users.map((user) => [user.id, user.name]));
	const fieldRows: FieldReportRow[] = [];

	for (const record of state.phaseRecords) {
		const tree = treeMap.get(record.treeId);
		if (!tree) continue;
		const details: string[] = [];
		const flowerCount = record.details?.[PHASE_DETAIL_KEYS.flowerCount];
		const beforeSortCount = record.details?.[PHASE_DETAIL_KEYS.beforeSortCount];
		const youngFruitCount = record.details?.[PHASE_DETAIL_KEYS.youngFruitCount];
		const plantingNotes = record.details?.[PHASE_DETAIL_KEYS.plantingNotes];

		if (record.phase === "flowering" && typeof flowerCount === "number")
			details.push(unit(flowerCount, "bunga"));
		if (record.phase === "fruit_set" && typeof beforeSortCount === "number")
			details.push(unit(beforeSortCount, "buah sebelum sortasi"));
		if (record.fruitCount !== null)
			details.push(
				unit(
					record.fruitCount,
					record.phase === "fruit_set" ? "buah lolos sortasi" : "buah",
				),
			);
		if (record.weightKg !== null) details.push(formatKg(record.weightKg));
		if (record.details?.[PHASE_DETAIL_KEYS.finalPick] === true)
			details.push("Petikan terakhir");
		const forecast =
			record.details?.[PHASE_DETAIL_KEYS.fruitSetHarvestEstimate] ??
			record.details?.[PHASE_DETAIL_KEYS.floweringHarvestEstimate];
		if (typeof forecast === "string")
			details.push(`Perkiraan panen ${formatIndonesianDate(forecast)}`);
		if (typeof youngFruitCount === "number")
			details.push(unit(youngFruitCount, "buah muda"));
		if (typeof plantingNotes === "string") details.push(plantingNotes);
		fieldRows.push({
			id: record.id,
			treeId: tree.id,
			treeCode: tree.code,
			blockId: tree.blockId,
			blockName: blockMap.get(tree.blockId)?.name ?? "—",
			kind: record.phase,
			label: PHASE_LABELS[record.phase],
			occurredOn: record.occurredOn,
			recordedAt: record.recordedAt,
			recordedBy: record.recordedBy,
			recorderName: users.get(record.recordedBy) ?? "Petugas",
			details,
			fruitCount: record.fruitCount,
			weightKg: record.weightKg,
		});
	}
	for (const record of state.treeMeasurements) {
		const tree = treeMap.get(record.treeId);
		if (!tree) continue;
		fieldRows.push({
			id: record.id,
			treeId: tree.id,
			treeCode: tree.code,
			blockId: tree.blockId,
			blockName: blockMap.get(tree.blockId)?.name ?? "—",
			kind: "measurement",
			label: "Pengukuran",
			occurredOn: record.occurredOn,
			recordedAt: record.recordedAt,
			recordedBy: record.recordedBy,
			recorderName: users.get(record.recordedBy) ?? "Petugas",
			details: [
				unit(record.diameterCm, "cm diameter"),
				unit(record.heightM, "m tinggi"),
				unit(record.mainBranchCount, "header"),
				unit(record.branchCount, "cabang"),
			],
			fruitCount: null,
			weightKg: null,
			measurements: {
				diameterCm: record.diameterCm,
				heightM: record.heightM,
				mainBranchCount: record.mainBranchCount,
				branchCount: record.branchCount,
			},
		});
	}

	const matchMonth = (date: string) => matchesReportMonth(date, filters.month);
	const periodFieldRows = fieldRows.filter((row) => matchMonth(row.occurredOn));
	const blockRows = blocks.map((block) => summarizeBlock(block.id, block.name));
	function summarizeBlock(blockId: string, name: string) {
		const blockTrees = trees.filter(
			(tree) =>
				tree.isActive && (blockId === "all" || tree.blockId === blockId),
		);
		const blockFieldRows = periodFieldRows.filter(
			(row) => blockId === "all" || row.blockId === blockId,
		);
		const recordedTrees = new Set(blockFieldRows.map((row) => row.treeId));
		const harvests = blockFieldRows.filter((row) => row.kind === "harvest");
		return {
			id: blockId,
			name,
			activeTrees: blockTrees.length,
			recordedTrees: blockTrees.filter((tree) => recordedTrees.has(tree.id))
				.length,
			phases: blockFieldRows.filter((row) => row.kind !== "measurement").length,
			measurements: blockFieldRows.filter((row) => row.kind === "measurement")
				.length,
			harvestedFruit: harvests.reduce(
				(sum, row) => sum + (row.fruitCount ?? 0),
				0,
			),
			harvestedKg: harvests.reduce((sum, row) => sum + (row.weightKg ?? 0), 0),
		};
	}
	const fieldTotal = summarizeBlock("all", "Total kebun");

	const periodBatches = state.stockBatches.filter((batch) =>
		matchMonth(batch.recordedAt),
	);
	const shipments = state.shipments.filter((shipment) =>
		matchMonth(shipment.shippedOn),
	);
	const shipmentIds = new Set(shipments.map((shipment) => shipment.id));
	const shipmentItems = state.shipmentItems.filter((item) =>
		shipmentIds.has(item.shipmentId),
	);
	const pendingReceipts = new Set(
		shipmentItems
			.filter(
				(item) =>
					item.receivedKg == null ||
					(item.fruitCount != null && item.receivedFruitCount == null),
			)
			.map((item) => item.shipmentId),
	);
	const periodSales = state.sales.filter((sale) => matchMonth(sale.soldOn));
	const saleIds = new Set(periodSales.map((sale) => sale.id));
	const saleItems = state.saleItems.filter((item) => saleIds.has(item.saleId));
	const paidBySale = new Map<string, number>();
	for (const payment of state.payments)
		paidBySale.set(
			payment.saleId,
			(paidBySale.get(payment.saleId) ?? 0) + payment.amount,
		);
	const periodPayments = state.payments.filter((payment) =>
		matchMonth(payment.paidOn),
	);
	const balanceByBatch = new Map(
		state.stockBatches
			.filter((batch) => !batch.isClosed)
			.map((batch) => [
				batch.id,
				batch.weightKg -
					(batch.losses ?? [])
						.filter((loss) => !loss.shipmentId)
						.reduce((sum, loss) => sum + loss.weightKg, 0),
			]),
	);
	for (const item of state.shipmentItems) {
		if (balanceByBatch.has(item.stockBatchId))
			balanceByBatch.set(
				item.stockBatchId,
				(balanceByBatch.get(item.stockBatchId) ?? 0) - item.sentKg,
			);
	}
	const directSales = new Set(
		state.sales.filter((sale) => !sale.shipmentId).map((sale) => sale.id),
	);
	for (const item of state.saleItems) {
		if (directSales.has(item.saleId) && balanceByBatch.has(item.stockBatchId))
			balanceByBatch.set(
				item.stockBatchId,
				(balanceByBatch.get(item.stockBatchId) ?? 0) - item.weightKg,
			);
	}
	const summary: RecapMetricGroup[] = [
		{
			label: "Kebun",
			period: "Menurut tanggal kegiatan",
			metrics: [
				{ label: "Blok", value: blocks.length },
				{ label: "Pohon aktif", value: fieldTotal.activeTrees },
				{ label: "Pohon aktif tercatat", value: fieldTotal.recordedTrees },
				{ label: "Catatan fase", value: fieldTotal.phases },
				{ label: "Pengukuran", value: fieldTotal.measurements },
				{ label: "Buah dipetik", value: fieldTotal.harvestedFruit },
				{ label: "Berat petik", value: fieldTotal.harvestedKg, unit: "kg" },
			],
		},
		{
			label: "Gudang dan distribusi",
			period: "Menurut tanggal catat stok dan tanggal kirim",
			metrics: [
				{ label: "Batch masuk", value: periodBatches.length },
				{
					label: "Buah masuk",
					value: periodBatches.reduce(
						(sum, batch) => sum + batch.fruitCount,
						0,
					),
				},
				{
					label: "Berat masuk",
					value: periodBatches.reduce((sum, batch) => sum + batch.weightKg, 0),
					unit: "kg",
				},
				{ label: "Surat jalan", value: shipments.length },
				{ label: "Penerimaan belum lengkap", value: pendingReceipts.size },
				{
					label: "Dikirim",
					value: shipmentItems.reduce((sum, item) => sum + item.sentKg, 0),
					unit: "kg",
				},
				{
					label: "Diterima",
					value: shipmentItems.reduce(
						(sum, item) => sum + (item.receivedKg ?? 0),
						0,
					),
					unit: "kg",
				},
				{
					label: "Saldo gudang saat ini",
					value: Array.from(balanceByBatch.values()).reduce(
						(sum, balance) => sum + Math.max(0, balance),
						0,
					),
					unit: "kg",
				},
			],
		},
		{
			label: "Tagihan dan pembayaran",
			period: "Menurut tanggal faktur dan tanggal pembayaran",
			metrics: [
				{ label: "Faktur", value: periodSales.length },
				{
					label: "Berat pada faktur",
					value: saleItems.reduce((sum, item) => sum + item.weightKg, 0),
					unit: "kg",
				},
				{
					label: "Nilai faktur",
					value: periodSales.reduce((sum, sale) => sum + sale.totalAmount, 0),
					unit: "rupiah",
				},
				{
					label: "Pembayaran masuk",
					value: periodPayments.reduce(
						(sum, payment) => sum + payment.amount,
						0,
					),
					unit: "rupiah",
				},
				{
					label: "Sisa tagihan faktur periode ini",
					value: periodSales.reduce(
						(sum, sale) =>
							sum +
							Math.max(0, sale.totalAmount - (paidBySale.get(sale.id) ?? 0)),
						0,
					),
					unit: "rupiah",
				},
			],
		},
	];
	const availableMonths = Array.from(
		new Set([
			...fieldRows.map((row) => row.occurredOn.slice(0, 7)),
			...state.stockBatches.flatMap((row) => [
				row.recordedAt.slice(0, 7),
				row.harvestedOn.slice(0, 7),
			]),
			...state.shipments.map((row) => row.shippedOn.slice(0, 7)),
			...state.sales.map((row) => row.soldOn.slice(0, 7)),
			...state.payments.map((row) => row.paidOn.slice(0, 7)),
		]),
	).sort((left, right) => right.localeCompare(left));
	const recorders = Array.from(
		new Map(fieldRows.map((row) => [row.recordedBy, row.recorderName])),
		([id, name]) => ({ id, name }),
	).sort((left, right) => left.name.localeCompare(right.name, "id"));
	const treeQuery = filters.treeQuery.trim().toLowerCase();
	const rows = periodFieldRows
		.filter(
			(row) =>
				(filters.blockId === "all" || row.blockId === filters.blockId) &&
				(filters.phase === "all" || row.kind === filters.phase) &&
				(filters.recorderId === "all" ||
					row.recordedBy === filters.recorderId) &&
				row.treeCode.toLowerCase().includes(treeQuery),
		)
		.sort(
			(left, right) =>
				right.occurredOn.localeCompare(left.occurredOn) ||
				right.recordedAt.localeCompare(left.recordedAt) ||
				left.treeCode.localeCompare(right.treeCode),
		);
	return {
		blocks,
		blockRows,
		fieldTotal,
		summary,
		rows,
		availableMonths,
		recorders,
	};
}

function unit(value: number, suffix: string) {
	return [formatIndonesianNumber(value, 2), suffix].join(" ");
}

export function buildRecapLoss(
	state: PsmDatabaseState,
	farmId: string,
	month: string,
	closedOnly: boolean,
) {
	return calculateFarmLoss({ ...state, farmId, month, closedOnly });
}

export function buildRecapAudit(
	state: PsmDatabaseState,
	farmId: string,
	month: string,
) {
	const blockIds = new Set(
		state.blocks
			.filter((block) => block.farmId === farmId)
			.map((block) => block.id),
	);
	const treeIds = new Set(
		state.trees
			.filter((tree) => blockIds.has(tree.blockId))
			.map((tree) => tree.id),
	);
	const batchIds = new Set(
		state.stockBatches
			.filter((batch) => batch.farmId === farmId)
			.map((batch) => batch.id),
	);
	const shipmentIds = new Set(
		state.shipmentItems
			.filter((row) => batchIds.has(row.stockBatchId))
			.map((row) => row.shipmentId),
	);
	const saleIds = new Set(
		state.saleItems
			.filter((row) => batchIds.has(row.stockBatchId))
			.map((row) => row.saleId),
	);
	const targets = {
		phase_record: new Set(
			state.phaseRecords
				.filter((row) => treeIds.has(row.treeId))
				.map((row) => row.id),
		),
		tree_measurement: new Set(
			state.treeMeasurements
				.filter((row) => treeIds.has(row.treeId))
				.map((row) => row.id),
		),
		stock_batch: batchIds,
		shipment: shipmentIds,
		sale: saleIds,
		payment: new Set(
			state.payments
				.filter((row) => saleIds.has(row.saleId))
				.map((row) => row.id),
		),
	};
	const users = new Map(state.users.map((user) => [user.id, user.name]));
	return state.auditLogs
		.filter(
			(log) =>
				targets[log.tableName]?.has(log.recordId) &&
				matchesReportMonth(log.changedAt, month),
		)
		.sort((a, b) => b.changedAt.localeCompare(a.changedAt))
		.map((log) => ({
			id: log.id,
			tableName: log.tableName,
			tableLabel: TABLE_LABELS[log.tableName],
			recordId: log.recordId,
			userName: users.get(log.userId) ?? log.userId,
			oldValues: log.oldValues,
			newValues: log.newValues,
			reason: log.reason,
			changedAt: log.changedAt,
		}));
}
