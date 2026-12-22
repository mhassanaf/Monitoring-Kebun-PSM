import { and, asc, count, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "#/db";
import { block, tree } from "#/db/schema";
import type { farmTreeSearchSchema } from "#/lib/validation/schemas";
import { loadState } from "./store";

const PAGE_SIZE = 10;

function pagination(total: number, requestedPage: number) {
	const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const page = Math.min(requestedPage, pages);
	return { total, pages, page, offset: (page - 1) * PAGE_SIZE };
}

export async function loadFarmTreeDirectory(
	farmId: string,
	filters: z.output<typeof farmTreeSearchSchema>,
) {
	const db = getDb();
	if (!db) {
		const state = await loadState(null);
		const blocks = state.blocks
			.filter((entry) => entry.farmId === farmId)
			.map((entry) => ({ ...entry, treeCount: 0 }))
			.sort((a, b) => a.code.localeCompare(b.code));
		const blocksById = new Map(blocks.map((entry) => [entry.id, entry]));
		const blockId = blocksById.has(filters.blockId) ? filters.blockId : "";
		const query = filters.q.toLowerCase();
		const matching = state.trees
			.filter((entry) => {
				const owner = blocksById.get(entry.blockId);
				if (!owner) return false;
				owner.treeCount++;
				return (
					(!blockId || entry.blockId === blockId) &&
					entry.code.toLowerCase().includes(query)
				);
			})
			.sort((a, b) => a.code.localeCompare(b.code));
		const result = pagination(matching.length, filters.page);
		return {
			blocks,
			blockId,
			trees: matching.slice(result.offset, result.offset + PAGE_SIZE),
			...result,
		};
	}

	return db.transaction(
		async (tx) => {
			const farmScope = eq(block.farmId, farmId);
			const blocks = await tx
				.select({
					id: block.id,
					farmId: block.farmId,
					code: block.code,
					name: block.name,
					treeCount: count(tree.id),
				})
				.from(block)
				.leftJoin(tree, eq(block.id, tree.blockId))
				.where(farmScope)
				.groupBy(block.id)
				.orderBy(asc(block.code), asc(block.id));
			const selected = blocks.find((entry) => entry.id === filters.blockId);
			const scope = and(
				farmScope,
				selected ? eq(tree.blockId, selected.id) : undefined,
				filters.q
					? sql`strpos(lower(${tree.code}), lower(${filters.q})) > 0`
					: undefined,
			);
			let total =
				selected?.treeCount ??
				blocks.reduce((sum, entry) => sum + entry.treeCount, 0);
			if (filters.q) {
				const [matches] = await tx
					.select({ total: count() })
					.from(tree)
					.innerJoin(block, eq(block.id, tree.blockId))
					.where(scope);
				total = matches.total;
			}
			const result = pagination(total, filters.page);
			const trees = total
				? await tx
						.select({
							id: tree.id,
							code: tree.code,
							blockId: tree.blockId,
							plantedOn: tree.plantedOn,
							isActive: tree.isActive,
						})
						.from(tree)
						.innerJoin(block, eq(block.id, tree.blockId))
						.where(scope)
						.orderBy(asc(tree.code))
						.limit(PAGE_SIZE)
						.offset(result.offset)
				: [];

			return { blocks, blockId: selected?.id ?? "", trees, ...result };
		},
		{ isolationLevel: "repeatable read", accessMode: "read only" },
	);
}
