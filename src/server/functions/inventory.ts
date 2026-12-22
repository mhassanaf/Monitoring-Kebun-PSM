import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
	harvestReceiptInputSchema,
	pricePerKgSchema,
	shipmentInputSchema,
	warehouseWeighingInputSchema,
	zodValidator,
} from "#/lib/validation/schemas";
import {
	requireFarmRole,
	setActiveFarmCookie,
} from "#/server/services/auth-session";
import { readyHarvestIntakes } from "#/server/services/harvest-dispatch";
import {
	groupStockIntakes,
	listStockIntakes,
} from "#/server/services/inventory";
import {
	computeBatchMetrics,
	insertShipmentLines,
	loadFarmTransactions,
	loadState,
	receiveHarvestDispatch,
	recordStockLoss,
	saveShipmentReceipts,
} from "#/server/services/store";

import { indexRecordReviews } from "#/server/services/verification";

export const listStockIntakesFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(
			z.object({
				q: z.string().max(100),
				status: z.enum(["open", "closed", "all"]),
				page: z.number().int().min(1),
			}),
		),
	)
	.handler(async ({ data }) => {
		const session = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadFarmTransactions(session.activeFarm.id);
		return { session, ...listStockIntakes(state, data) };
	});

export const getShipmentFormOptionsFn = createServerFn({
	method: "GET",
}).handler(async () => {
	const session = await requireFarmRole(["recording_officer"]);
	const state = await loadFarmTransactions(session.activeFarm.id);
	const grades = new Map(state.grades.map((grade) => [grade.id, grade.name]));
	const warehouses = new Map(
		state.warehouses.map((warehouse) => [warehouse.id, warehouse.name]),
	);
	const reviews = indexRecordReviews(state.recordReviews);
	const groups = groupStockIntakes(state).flatMap((group) => {
		const batches = group.batches.flatMap((batch) => {
			if (
				batch.isClosed ||
				reviews.get("stock_batch:" + batch.id) === "rejected"
			)
				return [];
			const balance = computeBatchMetrics(state, batch);
			const requireFruitCount = Boolean(batch.intakeLoss);
			if (
				balance.remainingStockKg <= 0 ||
				(requireFruitCount && balance.remainingFruitCount <= 0)
			)
				return [];
			return [
				{
					id: batch.id,
					code: batch.batchCode,
					grade: grades.get(batch.gradeId) ?? "—",
					warehouse: warehouses.get(batch.warehouseId) ?? "—",
					remainingKg: balance.remainingStockKg,
					remainingFruit: Math.max(0, balance.remainingFruitCount),
					requireFruitCount,
				},
			];
		});
		return batches.length
			? [
					{
						id: group.id,
						label: group.hasIntake ? group.code : "Batch " + group.code,
						batches: batches.sort(
							(a, b) =>
								a.grade.localeCompare(b.grade, "id", { numeric: true }) ||
								a.code.localeCompare(b.code),
						),
					},
				]
			: [];
	});
	return { session, groups, buyers: state.buyers };
});

export const getStockFormOptionsFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const ctx = await requireFarmRole(["recording_officer"]);
		const state = await loadState();
		const farmIds = new Set(
			ctx.assignments
				.filter((assignment) => assignment.role === "recording_officer")
				.map((assignment) => assignment.farm.id),
		);
		const farms = new Map(state.farms.map((farm) => [farm.id, farm]));
		const lots = readyHarvestIntakes(state, farmIds).map(
			({ id, code, harvestedOn, fruitCount, weightKg, farmId }) => ({
				id,
				code,
				harvestedOn,
				fruitCount,
				weightKg,
				commodity: farms.get(farmId)?.commodity ?? "",
			}),
		);
		const recentReceipts = (state.harvestDispatches ?? [])
			.flatMap((dispatch) => {
				if (!dispatch.receipt || !farmIds.has(dispatch.farmId)) return [];
				const {
					fruitCount,
					weightKg,
					gradedFruitCount,
					gradedWeightKg,
					receivedAt,
				} = dispatch.receipt;
				return [
					{
						code: dispatch.code,
						fruitCount,
						weightKg,
						gradedFruitCount,
						gradedWeightKg,
						receivedAt,
					},
				];
			})
			.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
			.slice(0, 10);
		return {
			lots,
			recentReceipts,
			warehouses: state.warehouses,
			grades: state.grades,
		};
	},
);

export const receiveHarvestDispatchFn = createServerFn({ method: "POST" })
	.validator(zodValidator(harvestReceiptInputSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer"]);
		const farmIds = new Set(
			ctx.assignments
				.filter((assignment) => assignment.role === "recording_officer")
				.map((assignment) => assignment.farm.id),
		);
		const { dispatch, batches } = await receiveHarvestDispatch({
			...data,
			farmIds,
			recordedBy: ctx.user.id,
		});
		setActiveFarmCookie(dispatch.farmId);
		return { code: dispatch.code, batchCount: batches.length };
	});

export const getBatchDetailFn = createServerFn({ method: "GET" })
	.validator(zodValidator(z.object({ batchId: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadFarmTransactions(ctx.activeFarm.id);
		const batch = state.stockBatches.find(
			(b) => b.id === data.batchId && b.farmId === ctx.activeFarm.id,
		);
		if (!batch) throw new Error("Batch stok tidak ditemukan.");

		const warehouseObj = state.warehouses.find(
			(w) => w.id === batch.warehouseId,
		);
		const gradeObj = state.grades.find((g) => g.id === batch.gradeId);
		const metrics = computeBatchMetrics(state, batch);
		return {
			session: ctx,
			batch,
			farmName: ctx.activeFarm.name,
			intakeCode:
				(state.harvestDispatches ?? []).find(
					(dispatch) => dispatch.id === batch.harvestDispatchId,
				)?.code ?? null,
			warehouseName: warehouseObj?.name ?? "-",
			gradeName: gradeObj?.name ?? "-",
			metrics,
			review: state.recordReviews.find(
				(row) => row.tableName === "stock_batch" && row.recordId === batch.id,
			),
		};
	});

export const createShipmentFn = createServerFn({ method: "POST" })
	.validator(zodValidator(shipmentInputSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer"]);
		return await insertShipmentLines({
			...data,
			farmId: ctx.activeFarm.id,
			recordedBy: ctx.user.id,
		});
	});

export const updateShipmentReceivedFn = createServerFn({ method: "POST" })
	.validator(
		zodValidator(
			z.object({
				shipmentId: z.string().min(1),
				expectedVersion: z.string().min(1).max(32000),
				items: z
					.array(
						z.object({
							shipmentItemId: z.string().min(1),
							finalPricePerKg: pricePerKgSchema.nullable().optional(),
							receivedFruitCount: z.number().int().min(0).optional(),
							receivedKg: z.number().multipleOf(0.01).min(0),
						}),
					)
					.min(1)
					.max(100),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer"]);
		return await saveShipmentReceipts({
			...data,
			farmId: ctx.activeFarm.id,
			actorId: ctx.user.id,
		});
	});

export const recordWarehouseWeighingFn = createServerFn({ method: "POST" })
	.validator(zodValidator(warehouseWeighingInputSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer"]);
		return await recordStockLoss({
			...data,
			reason: data.reason || "Timbang ulang stok gudang",
			shipmentId: null,
			farmId: ctx.activeFarm.id,
			recordedBy: ctx.user.id,
		});
	});
