import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { zodValidator } from "#/lib/validation/schemas";
import { requireFarmRole } from "#/server/services/auth-session";
import { pendingHarvestEntries } from "#/server/services/harvest-dispatch";
import { createHarvestDispatch, loadState } from "#/server/services/store";

export const getHarvestDispatchesFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const ctx = await requireFarmRole(["field_officer", "recording_officer"]);
		const state = await loadState();
		const entries = pendingHarvestEntries(state, ctx.activeFarm.id).sort(
			(a, b) =>
				b.date.localeCompare(a.date) ||
				a.blockName.localeCompare(b.blockName) ||
				a.treeCode.localeCompare(b.treeCode),
		);
		const recent = (state.harvestDispatches ?? [])
			.filter(
				(dispatch) => dispatch.farmId === ctx.activeFarm.id && !dispatch.legacy,
			)
			.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
			.slice(0, 20)
			.map(({ id, code, harvestedOn, fruitCount, weightKg, receipt }) => ({
				id,
				code,
				harvestedOn,
				fruitCount,
				weightKg,
				received: Boolean(receipt),
			}));
		return { entries, recent };
	},
);

export const createHarvestDispatchFn = createServerFn({ method: "POST" })
	.validator(
		zodValidator(z.object({ phaseIds: z.array(z.guid()).min(1).max(3000) })),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["field_officer", "recording_officer"]);
		const dispatch = await createHarvestDispatch({
			farmId: ctx.activeFarm.id,
			phaseIds: data.phaseIds,
			recordedBy: ctx.user.id,
		});
		return { code: dispatch.code };
	});
