import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { zodValidator } from "#/lib/validation/schemas";
import { requireFarmRole } from "#/server/services/auth-session";
import {
	buildFarmRecap,
	buildRecapAudit,
	buildRecapLoss,
} from "#/server/services/recap";
import { loadFarmTransactions } from "#/server/services/store";

export const getRecapFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(
			z.object({
				blockId: z.string().default("all"),
				phase: z.string().default("all"),
				recorderId: z.string().default("all"),
				treeQuery: z.string().trim().max(80).default(""),
				month: z.string().default("all"),
				closedOnly: z.boolean().default(false),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor", "management"]);
		const state = await loadFarmTransactions(ctx.activeFarm.id);

		const recap = buildFarmRecap(state, ctx.activeFarm.id, data);
		const farmAuditLogs = buildRecapAudit(state, ctx.activeFarm.id, "all");
		const auditLogs =
			data.month === "all"
				? farmAuditLogs
				: farmAuditLogs.filter((log) => log.changedAt.startsWith(data.month));
		const lossReport = buildRecapLoss(
			state,
			ctx.activeFarm.id,
			data.month,
			data.closedOnly,
		);

		return {
			session: ctx,
			...recap,
			availableMonths: Array.from(
				new Set([
					...recap.availableMonths,
					...farmAuditLogs.map((log) => log.changedAt.slice(0, 7)),
				]),
			).sort((a, b) => b.localeCompare(a)),
			lossReport,
			auditLogs,
		};
	});
