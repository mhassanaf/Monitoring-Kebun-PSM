import type { PsmDatabaseState, StockBatchRow } from "#/db/types";
import { computeBatchMetrics } from "./store";
import { indexRecordReviews } from "./verification";

export function groupStockIntakes(
	state: Pick<PsmDatabaseState, "harvestDispatches" | "stockBatches">,
) {
	const dispatches = new Map(
		(state.harvestDispatches ?? []).map((dispatch) => [dispatch.id, dispatch]),
	);
	const groups = new Map<
		string,
		{
			id: string;
			code: string;
			hasIntake: boolean;
			harvestedOn: string;
			batches: StockBatchRow[];
		}
	>();
	for (const batch of state.stockBatches) {
		const dispatch = dispatches.get(batch.harvestDispatchId ?? "");
		const id = dispatch ? "intake:" + dispatch.id : "batch:" + batch.id;
		const group = groups.get(id);
		if (group) {
			group.batches.push(batch);
		} else {
			groups.set(id, {
				id,
				code: dispatch?.code ?? batch.batchCode,
				hasIntake: Boolean(dispatch),
				harvestedOn: dispatch?.harvestedOn ?? batch.harvestedOn,
				batches: [batch],
			});
		}
	}
	return Array.from(groups.values()).sort(
		(a, b) =>
			b.harvestedOn.localeCompare(a.harvestedOn) ||
			b.code.localeCompare(a.code, "id", { numeric: true }),
	);
}

export function listStockIntakes(
	state: PsmDatabaseState,
	query: {
		q: string;
		status: "open" | "closed" | "all";
		page: number;
	},
) {
	const warehouses = new Map(state.warehouses.map((row) => [row.id, row.name]));
	const grades = new Map(state.grades.map((row) => [row.id, row.name]));
	const reviews = indexRecordReviews(state.recordReviews);
	const search = query.q.trim().toLocaleLowerCase("id");
	const matching = groupStockIntakes(state).filter((group) => {
		const closed = group.batches.every((batch) => batch.isClosed);
		if (query.status !== "all" && closed !== (query.status === "closed"))
			return false;
		return group.batches.some((batch) =>
			[
				group.code,
				group.harvestedOn,
				batch.batchCode,
				warehouses.get(batch.warehouseId),
				grades.get(batch.gradeId),
			]
				.join(" ")
				.toLocaleLowerCase("id")
				.includes(search),
		);
	});
	const pageSize = 12;
	const pages = Math.max(1, Math.ceil(matching.length / pageSize));
	const page = Math.min(query.page, pages);
	const intakes = matching
		.slice((page - 1) * pageSize, page * pageSize)
		.map((group) => {
			const batches = group.batches
				.map((batch) => ({
					id: batch.id,
					code: batch.batchCode,
					gradeName: grades.get(batch.gradeId) ?? "—",
					weightKg: batch.weightKg,
					isClosed: batch.isClosed,
					remainingKg: batch.isClosed
						? 0
						: computeBatchMetrics(state, batch).remainingStockKg,
					reviewStatus: reviews.get("stock_batch:" + batch.id) ?? null,
				}))
				.sort(
					(a, b) =>
						a.gradeName.localeCompare(b.gradeName, "id", { numeric: true }) ||
						a.code.localeCompare(b.code),
				);
			return {
				...group,
				warehouseLabel: [
					...new Set(
						group.batches.map(
							(batch) => warehouses.get(batch.warehouseId) ?? "—",
						),
					),
				].join(", "),
				isClosed: batches.every((batch) => batch.isClosed),
				remainingKg:
					batches.reduce(
						(sum, batch) => sum + Math.round(batch.remainingKg * 100),
						0,
					) / 100,
				batches,
			};
		});
	return { intakes, total: matching.length, page, pages };
}
