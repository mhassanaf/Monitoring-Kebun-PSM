import { expect, it } from "vitest";
import { createSeedState } from "#/db/seed-data";
import { listStockIntakes } from "#/server/services/inventory";

it("counts several grades as one dispatch and preserves details in search results", () => {
	const state = createSeedState();
	const batch = state.stockBatches[0];
	const [gradeA, gradeB] = state.grades;
	const dispatch = {
		id: "kiriman-1",
		code: "KRM-20261216-001",
		farmId: batch.farmId,
		harvestedOn: "2026-12-16",
		fruitCount: 90,
		weightKg: 90,
		legacy: false,
		receipt: null,
		recordedAt: "2026-12-16T10:00:00Z",
		recordedBy: batch.recordedBy,
	};
	state.harvestDispatches = [
		dispatch,
		{ ...dispatch, id: "kiriman-2", code: "KRM-20261216-002" },
	];
	const template = {
		...batch,
		harvestedOn: dispatch.harvestedOn,
		isClosed: false,
		fruitCount: 45,
		weightKg: 45,
	};
	state.stockBatches = [
		{
			...template,
			id: "grade-a",
			batchCode: "BCH-GRADE-A",
			gradeId: gradeA.id,
			harvestDispatchId: dispatch.id,
		},
		{
			...template,
			id: "grade-b",
			batchCode: "BCH-GRADE-B",
			gradeId: gradeB.id,
			harvestDispatchId: dispatch.id,
		},
		{
			...template,
			id: "kiriman-lain",
			batchCode: "BCH-LAIN",
			harvestDispatchId: "kiriman-2",
		},
		{
			...template,
			id: "batch-mandiri",
			batchCode: "BCH-MANDIRI",
			harvestDispatchId: null,
		},
	];
	const matching = listStockIntakes(state, {
		q: "BCH-GRADE-B",
		status: "all",
		page: 1,
	});
	expect(matching.total).toBe(1);
	expect(matching.intakes[0]).toMatchObject({
		code: dispatch.code,
		remainingKg: 90,
	});
	expect(matching.intakes[0].batches.map((row) => row.code)).toEqual([
		"BCH-GRADE-A",
		"BCH-GRADE-B",
	]);

	state.stockBatches[1].isClosed = true;
	const open = listStockIntakes(state, { q: "", status: "open", page: 1 });
	expect(open.total).toBe(3);
	expect(open.intakes.find((row) => row.code === dispatch.code)).toMatchObject({
		remainingKg: 45,
		batches: [
			{ code: "BCH-GRADE-A", isClosed: false },
			{ code: "BCH-GRADE-B", isClosed: true },
		],
	});
	expect(
		listStockIntakes(state, { q: dispatch.code, status: "closed", page: 1 })
			.total,
	).toBe(0);
});
