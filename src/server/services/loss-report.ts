import type {
	BlockRow,
	BuyerRow,
	HarvestDispatchRow,
	PhaseRecordRow,
	SaleItemRow,
	SaleRow,
	ShipmentItemRow,
	ShipmentRow,
	StockBatchRow,
	TreeRow,
} from "#/db/types";
import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";
import { repeatedShipmentLabels } from "./distribution";

export interface WeightLossStage {
	key: "penyimpanan" | "petik_ke_gudang" | "pengiriman" | "penjualan" | "total";
	label: string;
	calculationNote: string;
	inputWeightKg: number;
	outputWeightKg: number;
	lossKg: number;
	percent: number;
}

export interface MeasurementLoss {
	start: number | null;
	end: number | null;
	lost: number | null;
	percent: number | null;
}

export interface BatchSourceLoss {
	id: string;
	code: string;
	sort: MeasurementLoss;
	picking: MeasurementLoss;
}

export interface LossReport {
	farmId: string;
	month: string; // "all" or "YYYY-MM"
	closedOnly: boolean;
	totalBatchCount: number;
	closedBatchCount: number;
	openBatchCount: number;
	stages: WeightLossStage[];
	soldFruit: number | null;
	remainingShopFruit: number | null;
	receivedFruit: number | null;
	treeRows: {
		id: string;
		code: string;
		picked: number | null;
		closedCycles: number;
		fruits: MeasurementLoss;
	}[];
	intakeRows: {
		id: string;
		code: string;
		date: string;
		fruits: MeasurementLoss;
		weight: MeasurementLoss;
		sortFruit: number | null;
		sortKg: number | null;
	}[];
	deliveryRows: {
		id: string;
		code: string;
		buyer: string;
		date: string;
		fruits: MeasurementLoss;
		weight: MeasurementLoss;
		pending: boolean;
	}[];
	fruitTotalBasis: "pentil" | "petik" | null;
	fruitStages: {
		label: string;
		base: number | null;
		lost: number | null;
		percent: number | null;
	}[];
	batchRows: {
		batchId: string;
		batchCode: string;
		harvestedOn: string;
		isClosed: boolean;
		initialStockKg: number;
		warehouseLossKg: number;
		pendingReceipts: number;
		batchFruits: MeasurementLoss;
		sentKg: number;
		receivedKg: number;
		soldKg: number;
		deliveryLossKg: number;
		batchLossKg: number;
		batchLossPercent: number | null;
		shopLossKg: number;
		sourceDispatch: BatchSourceLoss | null;
	}[];
}

function round2(n: number): number {
	return Math.round(n * 100) / 100;
}

function pct(diff: number, base: number): number {
	if (base <= 0) return 0;
	return round2((diff / base) * 100);
}

function measureLoss(
	start: number | null,
	end: number | null,
): MeasurementLoss {
	const lost =
		start != null && end != null && end <= start ? round2(start - end) : null;
	return {
		start,
		end,
		lost,
		percent: start && lost != null ? pct(lost, start) : null,
	};
}

function fruitSetSort(record: PhaseRecordRow): MeasurementLoss {
	const before = record.details?.[PHASE_DETAIL_KEYS.beforeSortCount];
	const after = record.fruitCount;
	return typeof before === "number" &&
		Number.isSafeInteger(before) &&
		before >= 0 &&
		after != null &&
		Number.isSafeInteger(after) &&
		after >= 0 &&
		after <= before
		? measureLoss(before, after)
		: measureLoss(null, null);
}

export function calculateFarmLoss(params: {
	farmId: string;
	month: string;
	closedOnly: boolean;
	blocks: BlockRow[];
	trees: TreeRow[];
	phaseRecords: PhaseRecordRow[];
	stockBatches: StockBatchRow[];
	harvestDispatches?: HarvestDispatchRow[];
	shipmentItems: ShipmentItemRow[];
	shipments?: ShipmentRow[];
	buyers?: BuyerRow[];
	saleItems: SaleItemRow[];
	sales?: SaleRow[];
}): LossReport {
	const {
		farmId,
		month,
		closedOnly,
		blocks,
		trees,
		phaseRecords,
		stockBatches,
		shipmentItems,
		saleItems,
	} = params;

	const farmBlockIds = new Set(
		blocks.filter((b) => b.farmId === farmId).map((b) => b.id),
	);
	const farmTreeIds = new Set(
		trees.filter((t) => farmBlockIds.has(t.blockId)).map((t) => t.id),
	);

	const harvestMatchesMonth = (dateStr: string) =>
		month === "all" || dateStr.startsWith(month);

	const farmBatches = stockBatches.filter(
		(b) => b.farmId === farmId && harvestMatchesMonth(b.harvestedOn),
	);
	const closedBatchCount = farmBatches.filter((b) => b.isClosed).length;
	const openBatchCount = farmBatches.length - closedBatchCount;

	const countedBatches = closedOnly
		? farmBatches.filter((b) => b.isClosed)
		: farmBatches;
	const countedBatchIds = new Set(countedBatches.map((b) => b.id));

	const legacyBatchDates = new Set(
		countedBatches
			.filter((batch) => !batch.harvestDispatchId)
			.map((batch) => batch.harvestedOn),
	);
	const openDispatchIds = new Set(
		farmBatches
			.filter((batch) => !batch.isClosed)
			.map((batch) => batch.harvestDispatchId),
	);
	const farmDispatches = (params.harvestDispatches ?? []).filter(
		(dispatch) =>
			dispatch.farmId === farmId && harvestMatchesMonth(dispatch.harvestedOn),
	);
	const receivedDispatches = farmDispatches.filter(
		(dispatch) =>
			dispatch.receipt && (!closedOnly || !openDispatchIds.has(dispatch.id)),
	);
	const receivedDispatchIds = new Set(
		receivedDispatches.map((dispatch) => dispatch.id),
	);
	const inPeriod = (record: PhaseRecordRow) =>
		harvestMatchesMonth(record.occurredOn) &&
		(!closedOnly ||
			(record.harvestDispatchId
				? receivedDispatchIds.has(record.harvestDispatchId)
				: legacyBatchDates.has(record.occurredOn)));
	const harvestedWeightKg = round2(
		phaseRecords
			.filter(
				(record) =>
					record.phase === "harvest" &&
					farmTreeIds.has(record.treeId) &&
					inPeriod(record),
			)
			.reduce((sum, record) => sum + (record.weightKg ?? 0), 0),
	);

	const intakeWeightKg = round2(
		countedBatches.reduce((sum, b) => sum + b.weightKg, 0),
	);

	const relevantShipmentItems = shipmentItems.filter((si) =>
		countedBatchIds.has(si.stockBatchId),
	);
	const receivedWeightKg = round2(
		relevantShipmentItems.reduce((sum, si) => sum + (si.receivedKg ?? 0), 0),
	);

	const relevantSaleItems = saleItems.filter((si) =>
		countedBatchIds.has(si.stockBatchId),
	);
	const directSales = new Set(
		params.sales?.filter((s) => !s.shipmentId).map((s) => s.id),
	);
	const intakeByDate = new Map<string, StockBatchRow[]>();
	for (const b of countedBatches) {
		if (b.harvestDispatchId) continue;
		const day = intakeByDate.get(b.harvestedOn) ?? [];
		day.push(b);
		intakeByDate.set(b.harvestedOn, day);
	}
	const harvestByDate = new Map<string, { kg: number; count: number }>();
	for (const p of phaseRecords) {
		if (
			p.phase !== "harvest" ||
			!farmTreeIds.has(p.treeId) ||
			p.harvestDispatchId
		)
			continue;
		const day = harvestByDate.get(p.occurredOn) ?? { kg: 0, count: 0 };
		day.kg += p.weightKg ?? 0;
		day.count += p.fruitCount ?? 0;
		harvestByDate.set(p.occurredOn, day);
	}
	for (const dispatch of farmDispatches) {
		if (!dispatch.legacy || !dispatch.receipt) continue;
		const day = harvestByDate.get(dispatch.harvestedOn);
		if (!day) continue;
		day.kg -= dispatch.weightKg;
		day.count -= dispatch.fruitCount;
	}
	let intakeKg = 0;
	let intakeCount = 0;
	let intakeBaseKg = 0;
	let intakeBaseCount = 0;
	for (const dispatch of receivedDispatches) {
		if (!dispatch.receipt) continue;
		intakeBaseKg += dispatch.weightKg;
		intakeBaseCount += dispatch.fruitCount;
		intakeKg += dispatch.weightKg - dispatch.receipt.gradedWeightKg;
		intakeCount += dispatch.fruitCount - dispatch.receipt.gradedFruitCount;
	}
	for (const [date, batches] of intakeByDate) {
		const day = harvestByDate.get(date);
		const allLegacy = batches.every((b) => b.intakeLoss == null);
		if (
			allLegacy &&
			day &&
			(!closedOnly ||
				farmBatches.every(
					(b) => b.harvestDispatchId || b.harvestedOn !== date || b.isClosed,
				))
		) {
			intakeBaseKg += day.kg;
			intakeBaseCount += day.count;
			intakeKg += Math.max(
				0,
				day.kg - batches.reduce((sum, b) => sum + b.weightKg, 0),
			);
			intakeCount += Math.max(
				0,
				day.count - batches.reduce((sum, b) => sum + b.fruitCount, 0),
			);
		} else {
			intakeBaseKg += batches.reduce(
				(sum, batch) =>
					sum + batch.weightKg + (batch.intakeLoss?.weightKg ?? 0),
				0,
			);
			intakeBaseCount += batches.reduce(
				(sum, batch) =>
					sum + batch.fruitCount + (batch.intakeLoss?.fruitCount ?? 0),
				0,
			);
			intakeKg += batches.reduce(
				(n, b) => n + (b.intakeLoss?.weightKg ?? 0),
				0,
			);
			intakeCount += batches.reduce(
				(n, b) => n + (b.intakeLoss?.fruitCount ?? 0),
				0,
			);
		}
	}
	const intakeLossKg = round2(intakeKg);
	const confirmedSent = relevantShipmentItems.reduce(
		(sum, i) => sum + (i.receivedKg === null ? 0 : i.sentKg),
		0,
	);
	const deliveryLossKg = round2(confirmedSent - receivedWeightKg);
	const storageLoss = round2(
		countedBatches.reduce(
			(sum, b) =>
				sum +
				(b.losses ?? [])
					.filter((l) => !l.shipmentId)
					.reduce((n, l) => n + l.weightKg, 0),
			0,
		),
	);
	const retailLoss = (batch: StockBatchRow) =>
		(batch.losses ?? [])
			.filter((l) => l.shipmentId)
			.reduce((sum, l) => sum + l.weightKg, 0);
	const shopLossKg = round2(
		countedBatches.reduce((sum, b) => {
			if (!b.isClosed || b.completedByDistribution || b.losses != null)
				return sum + retailLoss(b);
			const received = relevantShipmentItems
				.filter((i) => i.stockBatchId === b.id)
				.reduce((n, i) => n + (i.receivedKg ?? 0), 0);
			const sold = relevantSaleItems
				.filter((i) => i.stockBatchId === b.id && !directSales.has(i.saleId))
				.reduce((n, i) => n + i.weightKg, 0);
			return sum + Math.max(0, received - sold);
		}, 0),
	);
	const totalLossKg = round2(
		intakeLossKg + storageLoss + deliveryLossKg + shopLossKg,
	);

	// Read earlier fruit-set records when their picking cycle ends inside the report period.
	const farmPhases = phaseRecords
		.filter((p) => farmTreeIds.has(p.treeId))
		.sort(
			(a, b) =>
				a.occurredOn.localeCompare(b.occurredOn) ||
				a.recordedAt.localeCompare(b.recordedAt),
		);
	const cycles = new Map<
		string,
		{ fruitSet: PhaseRecordRow; harvests: PhaseRecordRow[] }
	>();
	const sources = new Map<
		string,
		{
			picked: number;
			sorted: number;
			beforeSort: number;
			sortComplete: boolean;
			records: number;
		}
	>();
	const sortThisPeriod = { before: 0, after: 0, records: 0 };
	let sortedFruitCount = 0,
		completedPicked = 0;
	const harvests = farmPhases.filter(
		(p) => p.phase === "harvest" && inPeriod(p),
	);
	const selectedHarvests = new Set(harvests.map((p) => p.id));
	const pickedPerTree = new Map<string, number | null>();
	for (const harvest of harvests) {
		const previous = pickedPerTree.get(harvest.treeId);
		pickedPerTree.set(
			harvest.treeId,
			previous === null || harvest.fruitCount == null
				? null
				: (previous ?? 0) + harvest.fruitCount,
		);
	}
	const closedPerTree = new Map<
		string,
		{ base: number; picked: number; cycles: number }
	>();
	for (const p of farmPhases) {
		const key = JSON.stringify([p.treeId, p.season || ""]);
		if (p.phase === "fruit_set") {
			const sort = fruitSetSort(p);
			if (
				harvestMatchesMonth(p.occurredOn) &&
				sort.start != null &&
				sort.end != null
			) {
				sortThisPeriod.before += sort.start;
				sortThisPeriod.after += sort.end;
				sortThisPeriod.records += 1;
			}
			cycles.set(key, { fruitSet: p, harvests: [] });
			continue;
		}
		const cycle = cycles.get(key);
		if (!cycle || p.phase !== "harvest") continue;
		cycle.harvests.push(p);
		if (p.details?.[PHASE_DETAIL_KEYS.finalPick] !== true) continue;
		cycles.delete(key);

		const base = cycle.fruitSet.fruitCount;
		const cyclePicked = cycle.harvests.reduce(
			(sum, row) => sum + (row.fruitCount ?? 0),
			0,
		);
		if (
			base == null ||
			cyclePicked > base ||
			cycle.harvests.some((row) => row.fruitCount == null)
		)
			continue;

		if (
			selectedHarvests.has(p.id) &&
			cycle.harvests.every(
				(row) => !row.fruitCount || selectedHarvests.has(row.id),
			)
		) {
			sortedFruitCount += base;
			completedPicked += cyclePicked;
			const previous = closedPerTree.get(p.treeId) ?? {
				base: 0,
				picked: 0,
				cycles: 0,
			};
			closedPerTree.set(p.treeId, {
				base: previous.base + base,
				picked: previous.picked + cyclePicked,
				cycles: previous.cycles + 1,
			});
		}

		// A cycle shared by different dispatches has no single source total.
		const positiveHarvests = cycle.harvests.filter(
			(row) => (row.fruitCount ?? 0) > 0,
		);
		const dispatchId = positiveHarvests[0]?.harvestDispatchId;
		if (
			dispatchId &&
			positiveHarvests.every((row) => row.harvestDispatchId === dispatchId)
		) {
			const source = sources.get(dispatchId) ?? {
				picked: 0,
				sorted: 0,
				beforeSort: 0,
				sortComplete: true,
				records: 0,
			};
			const sort = fruitSetSort(cycle.fruitSet);
			source.picked += cyclePicked;
			source.sorted += base;
			source.records += positiveHarvests.length;
			if (sort.start == null) source.sortComplete = false;
			else source.beforeSort += sort.start;
			sources.set(dispatchId, source);
		}
	}
	const picked = harvests.reduce((n, p) => n + (p.fruitCount ?? 0), 0);
	const stocked = countedBatches.reduce((n, b) => n + b.fruitCount, 0);
	const accepted = relevantShipmentItems.filter((i) => i.receivedKg != null);
	const completeCounts = accepted.every(
		(i) => i.fruitCount != null && i.receivedFruitCount != null,
	);
	const sent = accepted.reduce((n, i) => n + (i.fruitCount ?? 0), 0);
	const received = accepted.reduce(
		(n, i) => n + (i.receivedFruitCount ?? 0),
		0,
	);
	const losses = countedBatches.flatMap((b) => b.losses ?? []);
	const storeLost = losses
		.filter((l) => !l.shipmentId)
		.reduce((n, l) => n + l.fruitCount, 0);
	const shopLost = losses
		.filter((l) => l.shipmentId)
		.reduce((n, l) => n + l.fruitCount, 0);
	const stage = (label: string, base: number | null, lost: number | null) => ({
		label,
		base,
		lost,
		percent: base && lost != null ? pct(lost, base) : null,
	});
	const reconciled =
		(countedBatches.length > 0 || receivedDispatches.length > 0) &&
		stocked <= picked &&
		harvests.every((record) =>
			record.harvestDispatchId
				? receivedDispatchIds.has(record.harvestDispatchId)
				: legacyBatchDates.has(record.occurredOn),
		) &&
		countedBatches.every((batch) =>
			batch.harvestDispatchId
				? receivedDispatchIds.has(batch.harvestDispatchId)
				: harvestByDate.has(batch.harvestedOn) &&
					(!closedOnly ||
						farmBatches.every(
							(other) =>
								other.harvestDispatchId ||
								other.harvestedOn !== batch.harvestedOn ||
								other.isClosed,
						)),
		);
	const beforeWarehouse =
		countedBatches.length || receivedDispatches.length ? intakeCount : null;
	const hasPickedCounts = harvests.every((record) => record.fruitCount != null);
	const completePostHarvest =
		hasPickedCounts &&
		reconciled &&
		beforeWarehouse != null &&
		picked === stocked + beforeWarehouse &&
		accepted.length === relevantShipmentItems.length &&
		completeCounts;
	const completeOrchardLoss =
		sortedFruitCount > 0 &&
		completedPicked === 0 &&
		harvests.length > 0 &&
		hasPickedCounts &&
		picked === 0 &&
		!countedBatches.length;
	const completeTotal =
		completeOrchardLoss ||
		(completedPicked === picked && sortedFruitCount > 0 && completePostHarvest);
	const knownShippingLoss = accepted.reduce(
		(total, item) =>
			item.fruitCount != null && item.receivedFruitCount != null
				? total + item.fruitCount - item.receivedFruitCount
				: total,
		0,
	);
	const knownPostHarvestLoss =
		(beforeWarehouse ?? 0) + storeLost + knownShippingLoss + shopLost;
	const fruitTotalBasis = completeTotal
		? "pentil"
		: hasPickedCounts &&
				picked > 0 &&
				stocked <= picked &&
				beforeWarehouse != null &&
				knownPostHarvestLoss >= 0 &&
				knownPostHarvestLoss <= picked
			? "petik"
			: null;
	const settlements = new Set(
		(params.sales ?? [])
			.filter((invoice) => invoice.fromShipmentReceipt)
			.map((invoice) => invoice.id),
	);
	const historicalSaleItems = relevantSaleItems.filter(
		(line) => !settlements.has(line.saleId),
	);
	const soldFruit = historicalSaleItems.every((i) => i.fruitCount != null)
		? historicalSaleItems.reduce((sum, i) => sum + (i.fruitCount ?? 0), 0)
		: null;
	const retailSales = historicalSaleItems.filter(
		(i) => !directSales.has(i.saleId),
	);
	const remainingShopFruit =
		completeCounts &&
		settlements.size === 0 &&
		retailSales.every((i) => i.fruitCount != null)
			? received -
				retailSales.reduce((sum, i) => sum + (i.fruitCount ?? 0), 0) -
				shopLost
			: null;
	const fruitStages = [
		stage(
			"Pentil sebelum → setelah sortasi",
			sortThisPeriod.records ? sortThisPeriod.before : null,
			sortThisPeriod.records
				? sortThisPeriod.before - sortThisPeriod.after
				: null,
		),
		stage(
			"Pentil setelah sortasi → petik",
			sortedFruitCount || null,
			sortedFruitCount ? sortedFruitCount - completedPicked : null,
		),
		stage("Petik → masuk gudang", intakeBaseCount || null, beforeWarehouse),
		stage("Penyimpanan di gudang", stocked || null, storeLost),
		stage(
			"Pengiriman → diterima toko",
			accepted.length && completeCounts ? sent : null,
			accepted.length && completeCounts ? sent - received : null,
		),
		stage(
			"Penyimpanan di toko",
			accepted.length && completeCounts ? received : null,
			shopLost,
		),
		fruitTotalBasis === "petik"
			? stage(
					completePostHarvest
						? "Keseluruhan sejak petik"
						: "Susut tercatat sejak petik",
					picked,
					knownPostHarvestLoss,
				)
			: stage(
					"Keseluruhan sejak pentil setelah sortasi",
					completeTotal ? sortedFruitCount : null,
					completeTotal
						? sortedFruitCount - completedPicked + knownPostHarvestLoss
						: null,
				),
	];

	const stages: WeightLossStage[] = [
		{
			key: "petik_ke_gudang",
			label: "Petik ke gudang",
			calculationNote:
				"Selisih kiriman yang sudah diterima dan stok hasil sortir, termasuk susut perjalanan",
			inputWeightKg: round2(intakeBaseKg),
			outputWeightKg: round2(intakeBaseKg - intakeLossKg),
			lossKg: intakeLossKg,
			percent: pct(intakeLossKg, intakeBaseKg),
		},
		{
			key: "penyimpanan",
			label: "Penyimpanan di gudang",
			calculationNote: "Kerusakan tercatat selama penyimpanan",
			inputWeightKg: intakeWeightKg,
			outputWeightKg: round2(intakeWeightKg - storageLoss),
			lossKg: storageLoss,
			percent: pct(storageLoss, intakeWeightKg),
		},
		{
			key: "pengiriman",
			label: "Pengiriman",
			calculationNote: "Kirim dengan penerimaan tercatat − jumlah diterima",
			inputWeightKg: round2(confirmedSent),
			outputWeightKg: receivedWeightKg,
			lossKg: deliveryLossKg,
			percent: pct(deliveryLossKg, confirmedSent),
		},
		{
			key: "penjualan",
			label: "Penyimpanan di toko",
			calculationNote: "Kerusakan tercatat atau selisih akhir batch lama",
			inputWeightKg: receivedWeightKg,
			outputWeightKg: round2(receivedWeightKg - shopLossKg),
			lossKg: shopLossKg,
			percent: pct(shopLossKg, receivedWeightKg),
		},
		{
			key: "total",
			label: "Total",
			calculationNote: "Jumlah susut seluruh tahap setelah petik",
			inputWeightKg: harvestedWeightKg,
			outputWeightKg: round2(harvestedWeightKg - totalLossKg),
			lossKg: totalLossKg,
			percent: pct(totalLossKg, harvestedWeightKg),
		},
	];

	const shipItemsByBatch = new Map<string, ShipmentItemRow[]>();
	for (const si of relevantShipmentItems) {
		const list = shipItemsByBatch.get(si.stockBatchId);
		if (list) list.push(si);
		else shipItemsByBatch.set(si.stockBatchId, [si]);
	}
	const saleItemsByBatch = new Map<string, SaleItemRow[]>();
	for (const si of relevantSaleItems) {
		const list = saleItemsByBatch.get(si.stockBatchId);
		if (list) list.push(si);
		else saleItemsByBatch.set(si.stockBatchId, [si]);
	}

	const treeRows = trees
		.filter((tree) => pickedPerTree.has(tree.id))
		.map((tree) => {
			const completed = closedPerTree.get(tree.id);
			return {
				id: tree.id,
				code: tree.code,
				picked: pickedPerTree.get(tree.id) ?? null,
				closedCycles: completed?.cycles ?? 0,
				fruits: measureLoss(completed?.base ?? null, completed?.picked ?? null),
			};
		})
		.sort((a, b) => a.code.localeCompare(b.code, "id", { numeric: true }));
	const intakeRows = (closedOnly ? receivedDispatches : farmDispatches)
		.map((dispatch) => ({
			id: dispatch.id,
			code: dispatch.code,
			date: dispatch.harvestedOn,
			fruits: measureLoss(
				dispatch.fruitCount,
				dispatch.receipt?.fruitCount ?? null,
			),
			weight: measureLoss(
				dispatch.weightKg,
				dispatch.receipt?.weightKg ?? null,
			),
			sortFruit: measureLoss(
				dispatch.receipt?.fruitCount ?? null,
				dispatch.receipt?.gradedFruitCount ?? null,
			).lost,
			sortKg: measureLoss(
				dispatch.receipt?.weightKg ?? null,
				dispatch.receipt?.gradedWeightKg ?? null,
			).lost,
		}))
		.sort(
			(a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code),
		);
	const relevantShipmentIds = new Set(
		relevantShipmentItems.map((line) => line.shipmentId),
	);
	const allFarmBatchIds = new Set(
		stockBatches
			.filter((batch) => batch.farmId === farmId)
			.map((batch) => batch.id),
	);
	const linesByShipment = new Map<string, ShipmentItemRow[]>();
	for (const line of shipmentItems) {
		if (
			!relevantShipmentIds.has(line.shipmentId) ||
			!allFarmBatchIds.has(line.stockBatchId)
		)
			continue;
		const group = linesByShipment.get(line.shipmentId);
		if (group) group.push(line);
		else linesByShipment.set(line.shipmentId, [line]);
	}
	const relevantShipments = (params.shipments ?? []).filter((shipment) =>
		linesByShipment.has(shipment.id),
	);
	const referenceLabels = repeatedShipmentLabels(relevantShipments);
	const buyerNames = new Map(
		(params.buyers ?? []).map((buyer) => [buyer.id, buyer.name]),
	);
	const deliveryRows = relevantShipments
		.map((shipment) => {
			const lines = linesByShipment.get(shipment.id) ?? [];
			const completeKg = lines.every((line) => line.receivedKg != null);
			const knownCount = lines.every((line) => line.fruitCount != null);
			const completeFruit =
				knownCount && lines.every((line) => line.receivedFruitCount != null);
			return {
				id: shipment.id,
				code: [shipment.deliveryNoteNo, referenceLabels.get(shipment.id)]
					.filter(Boolean)
					.join(" · "),
				date: shipment.shippedOn,
				buyer: buyerNames.get(shipment.buyerId) ?? "—",
				pending:
					!completeKg ||
					lines.some(
						(line) =>
							line.fruitCount != null && line.receivedFruitCount == null,
					),
				fruits: measureLoss(
					knownCount
						? lines.reduce((sum, line) => sum + (line.fruitCount ?? 0), 0)
						: null,
					completeKg && completeFruit
						? lines.reduce(
								(sum, line) => sum + (line.receivedFruitCount ?? 0),
								0,
							)
						: null,
				),
				weight: measureLoss(
					round2(lines.reduce((sum, line) => sum + line.sentKg, 0)),
					completeKg
						? round2(
								lines.reduce((sum, line) => sum + (line.receivedKg ?? 0), 0),
							)
						: null,
				),
			};
		})
		.sort(
			(a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code),
		);

	const positiveByDispatch = new Map<string, number>();
	for (const harvest of farmPhases) {
		if (
			harvest.phase !== "harvest" ||
			!harvest.harvestDispatchId ||
			(harvest.fruitCount ?? 0) <= 0
		)
			continue;
		const id = harvest.harvestDispatchId;
		positiveByDispatch.set(id, (positiveByDispatch.get(id) ?? 0) + 1);
	}
	const sourceLosses = new Map<string, BatchSourceLoss>();
	for (const dispatch of farmDispatches) {
		const source = sources.get(dispatch.id);
		const complete =
			!dispatch.legacy &&
			source &&
			source.records === positiveByDispatch.get(dispatch.id) &&
			source.picked === dispatch.fruitCount;
		sourceLosses.set(dispatch.id, {
			id: dispatch.id,
			code: dispatch.code,
			sort:
				complete && source.sortComplete
					? measureLoss(source.beforeSort, source.sorted)
					: measureLoss(null, null),
			picking: complete
				? measureLoss(source.sorted, source.picked)
				: measureLoss(null, null),
		});
	}

	const batchRows = countedBatches.map((b) => {
		const bShip = shipItemsByBatch.get(b.id) ?? [];
		const bSale = saleItemsByBatch.get(b.id) ?? [];
		const sentKg = round2(bShip.reduce((s, si) => s + si.sentKg, 0));
		const receivedKg = round2(
			bShip.reduce((s, si) => s + (si.receivedKg ?? 0), 0),
		);
		const soldKg = round2(bSale.reduce((s, si) => s + si.weightKg, 0));
		const confirmedLoss = round2(
			bShip.reduce(
				(sum, item) =>
					sum + (item.receivedKg === null ? 0 : item.sentKg - item.receivedKg),
				0,
			),
		);
		const warehouse = (b.losses ?? []).filter((loss) => !loss.shipmentId);
		const warehouseLossKg = round2(
			warehouse.reduce((sum, loss) => sum + loss.weightKg, 0),
		);
		const warehouseLossCount = warehouse.reduce(
			(sum, loss) => sum + loss.fruitCount,
			0,
		);
		const countedIncoming = bShip.filter((line) => line.receivedKg != null);
		const pendingReceipts = bShip.length - countedIncoming.length;
		const transitLossCount = countedIncoming.every(
			(line) => line.fruitCount != null && line.receivedFruitCount != null,
		)
			? countedIncoming.reduce(
					(sum, line) =>
						sum + (line.fruitCount ?? 0) - (line.receivedFruitCount ?? 0),
					0,
				)
			: null;
		const batchFruits = measureLoss(
			b.fruitCount,
			transitLossCount == null
				? null
				: b.fruitCount - transitLossCount - warehouseLossCount,
		);
		const explicitLoss = (b.losses ?? []).reduce((n, l) => n + l.weightKg, 0);
		const batchLossKg =
			b.isClosed && !b.completedByDistribution && b.losses == null
				? round2(b.weightKg - soldKg)
				: round2(confirmedLoss + explicitLoss);
		return {
			batchLossKg,
			batchLossPercent: b.weightKg > 0 ? pct(batchLossKg, b.weightKg) : null,
			batchId: b.id,
			batchCode: b.batchCode,
			sourceDispatch: sourceLosses.get(b.harvestDispatchId ?? "") ?? null,
			harvestedOn: b.harvestedOn,
			isClosed: b.isClosed,
			initialStockKg: round2(b.weightKg),
			warehouseLossKg,
			pendingReceipts,
			batchFruits,
			sentKg,
			receivedKg,
			soldKg,
			deliveryLossKg: confirmedLoss,
			shopLossKg:
				!b.isClosed || b.completedByDistribution || b.losses != null
					? retailLoss(b)
					: round2(
							receivedKg -
								bSale.reduce(
									(sum, i) =>
										sum + (directSales.has(i.saleId) ? 0 : i.weightKg),
									0,
								),
						),
		};
	});

	return {
		farmId,
		month,
		closedOnly,
		totalBatchCount: farmBatches.length,
		closedBatchCount,
		openBatchCount,
		stages,
		soldFruit,
		remainingShopFruit,
		receivedFruit: accepted.length && completeCounts ? received : null,
		treeRows,
		intakeRows,
		deliveryRows,
		fruitStages,
		fruitTotalBasis,
		batchRows,
	};
}
