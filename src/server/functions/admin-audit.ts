import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { auditFilters } from "#/lib/admin-audit";
import { zodValidator } from "#/lib/validation/schemas";
import { findAuditEvent, listAuditLog } from "#/server/services/admin-audit";
import { requireAdmin } from "#/server/services/auth-session";

export const listAuditLogFn = createServerFn({ method: "GET" })
	.validator(zodValidator(auditFilters))
	.handler(async ({ data }) => {
		const session = await requireAdmin();
		return { session, ...(await listAuditLog(data)) };
	});

export const getAuditEventFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(
			z.object({
				id: z.uuid(),
				trailPage: z.number().int().min(1).max(1000000),
			}),
		),
	)
	.handler(async ({ data }) => {
		await requireAdmin();
		return findAuditEvent(data.id, data.trailPage);
	});
