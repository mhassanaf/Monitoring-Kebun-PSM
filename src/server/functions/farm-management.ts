import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
	createBlockSchema,
	createBuyerSchema,
	createFarmSchema,
	createGradeSchema,
	createTreesSchema,
	createWarehouseSchema,
	deleteMasterRecordSchema,
	farmTreeSearchSchema,
	upsertAssignmentSchema,
	zodValidator,
} from "#/lib/validation/schemas";
import { requireAdmin, requireFarmRole } from "#/server/services/auth-session";
import { loadFarmTreeDirectory } from "#/server/services/farm-tree-directory";
import {
	deleteMasterRecord,
	insertBlock,
	insertBuyer,
	insertFarm,
	insertGrade,
	insertTreesBulk,
	insertWarehouse,
	loadAccessDirectory,
	loadAdminHistory,
	loadState,
	removeFarmAssignment,
	saveFarmAssignment,
	setUserActiveStatus,
} from "#/server/services/store";
import { labelOrigin, makeTreeLabel } from "#/server/services/tree-label";

export const getFarmManagementFn = createServerFn({ method: "GET" })
	.validator(zodValidator(farmTreeSearchSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer", "supervisor"]);
		return {
			session: ctx,
			farms: ctx.assignments.map((a) => a.farm),
			...(await loadFarmTreeDirectory(ctx.activeFarm.id, data)),
		};
	});

export const createFarmFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createFarmSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor", "recording_officer"]);
		return await insertFarm(data, ctx.user.id);
	});

export const createBlockFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createBlockSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor", "recording_officer"]);
		return await insertBlock(
			{
				...data,
				farmId: ctx.activeFarm.id,
			},
			ctx.user.id,
		);
	});

export const createTreesFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createTreesSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor", "recording_officer"]);
		const state = await loadState();
		const targetBlock = state.blocks.find(
			(b) => b.id === data.blockId && b.farmId === ctx.activeFarm.id,
		);
		if (!targetBlock) {
			throw new Error("Blok tujuan bukan bagian dari kebun aktif.");
		}
		return await insertTreesBulk(data, ctx.user.id);
	});

export const getLabelDataFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(
			z.object({
				blockId: z.string().default("all"),
				page: z.number().int().positive().default(1),
				pageSize: z.number().int().min(1).max(24).default(24),
				limit: z.number().int().positive().optional(),
				codeFrom: z.string().trim().max(80).default(""),
				codeTo: z.string().trim().max(80).default(""),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadState();
		const farmBlocks = state.blocks.filter(
			(b) => b.farmId === ctx.activeFarm.id,
		);
		const blockMap = new Map(farmBlocks.map((b) => [b.id, b]));
		const { compare } = new Intl.Collator("id", {
			numeric: true,
			sensitivity: "base",
		});
		const filteredTrees = state.trees
			.filter((t) => {
				if (!blockMap.has(t.blockId) || !t.isActive) return false;
				if (data.blockId !== "all" && t.blockId !== data.blockId) return false;
				if (data.codeFrom && compare(t.code, data.codeFrom) < 0) return false;
				if (data.codeTo && compare(t.code, data.codeTo) > 0) return false;
				return true;
			})
			.sort((a, b) => compare(a.code, b.code))
			.slice(0, data.limit);
		const pages = Math.max(1, Math.ceil(filteredTrees.length / data.pageSize));
		const page = Math.min(data.page, pages);
		const origin = labelOrigin();

		const labels = await Promise.all(
			filteredTrees
				.slice((page - 1) * data.pageSize, page * data.pageSize)
				.map(async (t) => {
					const qrDataUrl = await makeTreeLabel(origin, t.code);
					const blk = blockMap.get(t.blockId);
					return {
						id: t.id,
						code: t.code,
						blockName: blk?.name ?? "-",
						farmName: ctx.activeFarm.name,
						qrDataUrl,
					};
				}),
		);

		return {
			session: ctx,
			blocks: farmBlocks,
			page,
			pages,
			labels,
			total: filteredTrees.length,
		};
	});

export const getMasterDataFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const ctx = await requireFarmRole(["supervisor"]);
		const state = await loadState();
		return {
			session: ctx,
			warehouses: state.warehouses,
			grades: state.grades,
			buyers: state.buyers,
		};
	},
);

export const createWarehouseFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createWarehouseSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		return await insertWarehouse(data, ctx.user.id);
	});

export const createGradeFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createGradeSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		return await insertGrade(data, ctx.user.id);
	});

export const createBuyerFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createBuyerSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		return await insertBuyer(data, ctx.user.id);
	});

export const deleteMasterRecordFn = createServerFn({ method: "POST" })
	.validator(zodValidator(deleteMasterRecordSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		await deleteMasterRecord({
			...data,
			farmId: data.kind === "farm" ? data.id : ctx.activeFarm.id,
			userId: ctx.user.id,
			isAdmin: ctx.isAdmin,
		});
		return { ok: true };
	});

export const getAssignmentsFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const ctx = await requireAdmin();
		const state = await loadAccessDirectory();
		return {
			session: ctx,
			users: state.users,
			farms: state.farms,
			assignments: state.farmAssignments,
		};
	},
);

export const upsertAssignmentFn = createServerFn({ method: "POST" })
	.validator(zodValidator(upsertAssignmentSchema))
	.handler(async ({ data }) => {
		const ctx = await requireAdmin();
		return await saveFarmAssignment(data, ctx.user.id);
	});

export const deleteAssignmentFn = createServerFn({ method: "POST" })
	.validator(zodValidator(z.object({ id: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireAdmin();
		await removeFarmAssignment(data.id, ctx.user.id);
		return { ok: true };
	});

export const toggleUserActiveFn = createServerFn({ method: "POST" })
	.validator(
		zodValidator(
			z.object({
				userId: z.string().min(1),
				isActive: z.boolean(),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireAdmin();
		if (data.userId === ctx.user.id && !data.isActive) {
			throw new Error("Tidak dapat menonaktifkan akun Anda sendiri.");
		}
		await setUserActiveStatus(data.userId, data.isActive, ctx.user.id);
		return { ok: true };
	});

export const getAdminHistoryFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(z.object({ page: z.number().int().min(1).max(1000000) })),
	)
	.handler(async ({ data }) => {
		const session = await requireAdmin();
		return { session, ...(await loadAdminHistory(data.page)) };
	});
