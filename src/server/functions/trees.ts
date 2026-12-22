import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getDb } from "#/db";
import type { Phase } from "#/db/types";
import { PHASE_ORDER } from "#/lib/glossary";
import {
	measurementInputSchema,
	phaseRecordInputSchema,
	zodValidator,
} from "#/lib/validation/schemas";
import { requireFarmRole } from "#/server/services/auth-session";
import {
	insertPhaseRecord,
	insertTreeMeasurement,
	loadState,
	scopeTransactions,
} from "#/server/services/store";

import { pendingTransactionReviews } from "#/server/services/verification";

function latestPhaseForTree(
	phaseRecords: {
		treeId: string;
		phase: Phase;
		occurredOn: string;
		recordedAt: string;
	}[],
	treeId: string,
): Phase | null {
	const list = phaseRecords
		.filter((pr) => pr.treeId === treeId)
		.sort((a, b) => {
			if (a.occurredOn !== b.occurredOn) {
				return b.occurredOn.localeCompare(a.occurredOn);
			}
			const recCmp = b.recordedAt.localeCompare(a.recordedAt);
			if (recCmp !== 0) return recCmp;
			return PHASE_ORDER.indexOf(b.phase) - PHASE_ORDER.indexOf(a.phase);
		});
	return list[0]?.phase ?? null;
}

export const getTreeHomeFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const ctx = await requireFarmRole([
			"field_officer",
			"recording_officer",
			"supervisor",
		]);
		const state = await loadState();
		const farmBlocks = state.blocks.filter(
			(b) => b.farmId === ctx.activeFarm.id,
		);
		const blockIds = new Set(farmBlocks.map((b) => b.id));
		const farmTrees = state.trees.filter(
			(t) => blockIds.has(t.blockId) && t.isActive,
		);
		const treeIds = new Set(farmTrees.map((t) => t.id));

		const localDay = new Intl.DateTimeFormat("sv-SE", {
			timeZone: "Asia/Jakarta",
		});
		const todayStr = localDay.format(new Date());
		const treesRecordedToday = new Set<string>();
		for (const pr of state.phaseRecords) {
			if (
				treeIds.has(pr.treeId) &&
				localDay.format(new Date(pr.recordedAt)) === todayStr
			) {
				treesRecordedToday.add(pr.treeId);
			}
		}
		for (const tm of state.treeMeasurements) {
			if (
				treeIds.has(tm.treeId) &&
				localDay.format(new Date(tm.recordedAt)) === todayStr
			) {
				treesRecordedToday.add(tm.treeId);
			}
		}

		const recordedTreeIds = new Set<string>([
			...state.phaseRecords.map((p) => p.treeId),
			...state.treeMeasurements.map((m) => m.treeId),
		]);

		const blocks = farmBlocks.map((b) => {
			const bTrees = farmTrees.filter((t) => t.blockId === b.id);
			const recordedCount = bTrees.filter((t) =>
				recordedTreeIds.has(t.id),
			).length;
			return {
				id: b.id,
				code: b.code,
				name: b.name,
				totalTrees: bTrees.length,
				recordedCount,
			};
		});

		const pending =
			ctx.isAdmin || ctx.activeRole === "supervisor"
				? pendingTransactionReviews(scopeTransactions(state, ctx.activeFarm.id))
				: null;
		const pendingVerificationCount = pending
			? pending.stockBatches.length +
				pending.shipments.length +
				pending.sales.length +
				pending.payments.length
			: 0;
		return {
			session: ctx,
			recordedTodayCount: treesRecordedToday.size,
			totalTrees: farmTrees.length,
			blocks,
			pendingVerificationCount,
		};
	},
);

export const getBlockTreesFn = createServerFn({ method: "GET" })
	.validator(zodValidator(z.object({ blockId: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole([
			"field_officer",
			"recording_officer",
			"supervisor",
		]);
		const state = await loadState(getDb(), [
			"blocks",
			"trees",
			"phaseRecords",
			"treeMeasurements",
		]);
		const blockObj = state.blocks.find(
			(b) => b.id === data.blockId && b.farmId === ctx.activeFarm.id,
		);
		if (!blockObj) {
			throw new Error("Blok tidak ditemukan pada kebun aktif.");
		}
		const { compare } = new Intl.Collator("id", { numeric: true });
		const blockTrees = state.trees
			.filter((t) => t.blockId === blockObj.id && t.isActive)
			.sort((a, b) => compare(a.code, b.code));

		const treeIds = new Set(blockTrees.map((t) => t.id));
		const phaseByTree = new Map<string, typeof state.phaseRecords>();
		for (const pr of state.phaseRecords) {
			if (!treeIds.has(pr.treeId)) continue;
			const list = phaseByTree.get(pr.treeId);
			if (list) list.push(pr);
			else phaseByTree.set(pr.treeId, [pr]);
		}
		const measuredTreeIds = new Set(
			state.treeMeasurements.map((m) => m.treeId),
		);

		const trees = blockTrees.map((t) => {
			const treePhases = phaseByTree.get(t.id) ?? [];
			const lastPhase =
				treePhases.length > 0 ? latestPhaseForTree(treePhases, t.id) : null;
			const hasAnyRecord = lastPhase !== null || measuredTreeIds.has(t.id);
			return {
				id: t.id,
				code: t.code,
				plantedOn: t.plantedOn,
				lastPhase,
				hasAnyRecord,
			};
		});

		return {
			session: ctx,
			block: blockObj,
			trees,
		};
	});

export const findTreeByCodeFn = createServerFn({ method: "GET" })
	.validator(zodValidator(z.object({ code: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole([
			"field_officer",
			"recording_officer",
			"supervisor",
		]);
		const state = await loadState();
		const needle = data.code.trim().toUpperCase();
		const farmBlockIds = new Set(
			state.blocks
				.filter((b) => b.farmId === ctx.activeFarm.id)
				.map((b) => b.id),
		);
		const exact = state.trees.find(
			(t) => farmBlockIds.has(t.blockId) && t.code.toUpperCase() === needle,
		);
		if (exact)
			return { found: true as const, treeId: exact.id, code: exact.code };

		const partial = state.trees.find(
			(t) =>
				farmBlockIds.has(t.blockId) && t.code.toUpperCase().includes(needle),
		);
		if (partial) {
			return { found: true as const, treeId: partial.id, code: partial.code };
		}
		return { found: false as const };
	});

export const getTreeDetailFn = createServerFn({ method: "GET" })
	.validator(zodValidator(z.object({ treeId: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole([
			"field_officer",
			"recording_officer",
			"supervisor",
		]);
		const state = await loadState();
		const treeObj = state.trees.find((t) => t.id === data.treeId);
		if (!treeObj) throw new Error("Pohon tidak ditemukan.");
		const blockObj = state.blocks.find((b) => b.id === treeObj.blockId);
		if (!blockObj || blockObj.farmId !== ctx.activeFarm.id) {
			throw new Error("Pohon bukan bagian dari kebun aktif.");
		}
		const farmObj = state.farms.find((f) => f.id === blockObj.farmId);
		if (!farmObj) throw new Error("Kebun tidak ditemukan.");

		const blockTrees = state.trees
			.filter((t) => t.blockId === blockObj.id && t.isActive)
			.sort((a, b) => a.code.localeCompare(b.code));
		const curIdx = blockTrees.findIndex((t) => t.id === treeObj.id);
		const nextTree =
			curIdx >= 0 && curIdx + 1 < blockTrees.length
				? blockTrees[curIdx + 1]
				: null;

		const completedPhases = Array.from(
			new Set(
				state.phaseRecords
					.filter((pr) => pr.treeId === treeObj.id)
					.map((pr) => pr.phase),
			),
		);

		const measurements = state.treeMeasurements
			.filter((m) => m.treeId === treeObj.id)
			.sort((a, b) => {
				if (a.occurredOn !== b.occurredOn) {
					return b.occurredOn.localeCompare(a.occurredOn);
				}
				return b.recordedAt.localeCompare(a.recordedAt);
			});
		const latestMeasurement = measurements[0] ?? null;

		const userMap = new Map(state.users.map((u) => [u.id, u.name]));
		const dispatchCodes = new Map(
			(state.harvestDispatches ?? []).map((dispatch) => [
				dispatch.id,
				dispatch.code,
			]),
		);
		const phaseHistory = state.phaseRecords
			.filter((pr) => pr.treeId === treeObj.id)
			.map((pr) => {
				const logs = state.auditLogs.filter(
					(al) => al.tableName === "phase_record" && al.recordId === pr.id,
				);
				return {
					kind: "phase" as const,
					id: pr.id,
					phase: pr.phase,
					occurredOn: pr.occurredOn,
					recordedAt: pr.recordedAt,
					recordedByName: userMap.get(pr.recordedBy) ?? pr.recordedBy,
					fruitCount: pr.fruitCount,
					weightKg: pr.weightKg,
					shipmentCode: dispatchCodes.get(pr.harvestDispatchId ?? "") ?? null,
					details: pr.details,
					auditLogs: logs.map((l) => ({
						...l,
						userName: userMap.get(l.userId) ?? l.userId,
					})),
				};
			});

		const measurementHistory = measurements.map((m) => {
			const logs = state.auditLogs.filter(
				(al) => al.tableName === "tree_measurement" && al.recordId === m.id,
			);
			return {
				kind: "measurement" as const,
				id: m.id,
				occurredOn: m.occurredOn,
				recordedAt: m.recordedAt,
				recordedByName: userMap.get(m.recordedBy) ?? m.recordedBy,
				diameterCm: m.diameterCm,
				heightM: m.heightM,
				mainBranchCount: m.mainBranchCount,
				branchCount: m.branchCount,
				auditLogs: logs.map((l) => ({
					...l,
					userName: userMap.get(l.userId) ?? l.userId,
				})),
			};
		});

		const history = [...phaseHistory, ...measurementHistory].sort((a, b) => {
			if (a.occurredOn !== b.occurredOn) {
				return b.occurredOn.localeCompare(a.occurredOn);
			}
			return b.recordedAt.localeCompare(a.recordedAt);
		});

		return {
			session: ctx,
			farm: farmObj,
			block: blockObj,
			tree: treeObj,
			nextTree: nextTree ? { id: nextTree.id, code: nextTree.code } : null,
			completedPhases,
			latestMeasurement,
			history,
		};
	});

export const createPhaseRecordFn = createServerFn({ method: "POST" })
	.validator(zodValidator(phaseRecordInputSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["field_officer", "recording_officer"]);
		const state = await loadState();
		const treeObj = state.trees.find((t) => t.id === data.treeId);
		if (!treeObj) throw new Error("Pohon tidak ditemukan.");
		const blockObj = state.blocks.find((b) => b.id === treeObj.blockId);
		if (!blockObj || blockObj.farmId !== ctx.activeFarm.id) {
			throw new Error("Pohon bukan bagian dari kebun aktif.");
		}

		const created = await insertPhaseRecord({
			treeId: data.treeId,
			phase: data.phase,
			occurredOn: data.occurredOn,
			season: data.season ?? null,
			fruitCount: data.fruitCount ?? null,
			weightKg: data.weightKg ?? null,
			details: data.details ?? null,
			recordedBy: ctx.user.id,
		});
		return created;
	});

export const createTreeMeasurementFn = createServerFn({ method: "POST" })
	.validator(zodValidator(measurementInputSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["field_officer", "recording_officer"]);
		const state = await loadState();
		const treeObj = state.trees.find((t) => t.id === data.treeId);
		if (!treeObj) throw new Error("Pohon tidak ditemukan.");
		const blockObj = state.blocks.find((b) => b.id === treeObj.blockId);
		if (!blockObj || blockObj.farmId !== ctx.activeFarm.id) {
			throw new Error("Pohon bukan bagian dari kebun aktif.");
		}

		const created = await insertTreeMeasurement({
			treeId: data.treeId,
			diameterCm: data.diameterCm,
			heightM: data.heightM,
			mainBranchCount: data.mainBranchCount,
			branchCount: data.branchCount,
			occurredOn: data.occurredOn,
			recordedBy: ctx.user.id,
		});
		return created;
	});
