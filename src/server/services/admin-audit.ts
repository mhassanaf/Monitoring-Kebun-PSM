import { and, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { getDb } from "#/db";
import { auditLog, user } from "#/db/schema";
import type { JsonRecord } from "#/db/types";
import type { AuditAction, AuditEntry, AuditFilters } from "#/lib/admin-audit";
import { loadState } from "./store";

const PAGE_SIZE = 20;
const TRAIL_SIZE = 8;

const actor = sql<string>`coalesce(${auditLog.newValues}->>'actorName', ${user.name}, ${auditLog.userId})`;
const action = sql<AuditAction>`case
	when ${auditLog.operation} is not null then ${auditLog.operation}
	when ${auditLog.tableName} = 'admin_access' then case
		when ${auditLog.oldValues}->>'value' is null then 'insert'
		when ${auditLog.newValues}->>'value' is null then 'delete'
		else 'update'
	end
	when ${auditLog.newValues}->>'reviewStatus' = 'verified' then 'verify'
	when ${auditLog.newValues}->>'reviewStatus' = 'rejected' then 'reject'
	else 'correct'
end`;

const actorTarget = sql<
	string | null
>`coalesce(${auditLog.newValues}->>'targetId', ${auditLog.oldValues}->>'targetId')`;
const target = sql<string | null>`coalesce(
	${auditLog.recordLabel}, ${auditLog.newValues}->>'targetName', ${auditLog.oldValues}->>'targetName',
	case ${auditLog.tableName}
		when 'stock_batch' then (select batch_code from public.stock_batch where id = ${auditLog.recordId})
		when 'shipment' then (select delivery_note_no from public.shipment where id = ${auditLog.recordId})
		when 'sale' then (select invoice_no from public.sale where id = ${auditLog.recordId})
		when 'payment' then (select s.invoice_no from public.payment p join public.sale s on s.id = p.sale_id where p.id = ${auditLog.recordId})
		when 'tree_measurement' then (select t.code from public.tree_measurement m join public.tree t on t.id = m.tree_id where m.id = ${auditLog.recordId})
		when 'phase_record' then (select t.code from public.phase_record p join public.tree t on t.id = p.tree_id where p.id = ${auditLog.recordId})
	end
)`;
const entryColumns = {
	id: auditLog.id,
	recordId: auditLog.recordId,
	tableName: auditLog.tableName,
	actorId: auditLog.userId,
	actor,
	target,
	action,
	reason: auditLog.reason,
	changedAt: auditLog.changedAt,
};
const detailColumns = {
	...entryColumns,
	oldValues: auditLog.oldValues,
	newValues: auditLog.newValues,
};
const newest = [desc(auditLog.changedAt), desc(auditLog.id)] as const;

function isoEntry<T extends { changedAt: Date }>(row: T) {
	const { changedAt, ...summary } = row;
	return { ...summary, changedAt: changedAt.toISOString() };
}

function dateInJakarta(date: string, next = false) {
	const value = new Date(date + "T00:00:00+07:00");
	if (next) value.setTime(value.getTime() + 86400000);
	return value;
}

function localAction(
	tableName: string,
	oldValues: JsonRecord,
	newValues: JsonRecord,
): AuditAction {
	if (tableName === "admin_access") {
		if (oldValues.value == null) return "insert";
		if (newValues.value == null) return "delete";
		return "update";
	}
	if (newValues.reviewStatus === "verified") return "verify";
	if (newValues.reviewStatus === "rejected") return "reject";
	return "correct";
}

type AuditDetailEntry = AuditEntry & {
	oldValues: JsonRecord;
	newValues: JsonRecord;
};

function localSummary({
	oldValues: _before,
	newValues: _after,
	...summary
}: AuditDetailEntry): AuditEntry {
	return summary;
}

async function localAudit() {
	const state = await loadState(null);
	const people = state.users.map(({ id, name }) => ({ id, name }));
	const names = new Map(people.map(({ id, name }) => [id, name]));
	const stored = [
		...state.auditLogs,
		...(state.adminAccessEvents ?? []).map((row) => ({
			...row,
			tableName: "admin_access",
		})),
	];
	const rows: AuditDetailEntry[] = stored.map((row) => ({
		id: row.id,
		recordId: row.recordId,
		tableName: row.tableName,
		actorId: row.userId,
		actor: String(
			row.newValues.actorName ?? names.get(row.userId) ?? row.userId,
		),
		target:
			typeof row.newValues.targetName === "string"
				? row.newValues.targetName
				: null,
		action: localAction(row.tableName, row.oldValues, row.newValues),
		reason: row.reason,
		changedAt: new Date(row.changedAt).toISOString(),
		oldValues: row.oldValues,
		newValues: row.newValues,
	}));
	rows.sort(
		(a, b) =>
			b.changedAt.localeCompare(a.changedAt) || b.id.localeCompare(a.id),
	);
	return {
		rows,
		people: people.sort((a, b) => a.name.localeCompare(b.name, "id")),
	};
}

export async function listAuditLog(filters: AuditFilters) {
	const db = getDb();
	const from = filters.from ? dateInJakarta(filters.from) : null;
	const to = filters.to ? dateInJakarta(filters.to, true) : null;
	const bounds = (total: number) => {
		const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
		const page = Math.min(filters.page, pages);
		return { page, pages, offset: (page - 1) * PAGE_SIZE, total };
	};
	if (!db) {
		const { rows, people } = await localAudit();
		const search = filters.q.toLowerCase();
		const found = rows.filter(
			(row) =>
				(!filters.entity || row.tableName === filters.entity) &&
				(!filters.action || row.action === filters.action) &&
				(!filters.actor || row.actorId === filters.actor) &&
				(!from || new Date(row.changedAt) >= from) &&
				(!to || new Date(row.changedAt) < to) &&
				(!search ||
					[
						row.id,
						row.recordId,
						row.actor,
						row.actorId,
						row.reason,
						row.target,
						JSON.stringify(row.oldValues),
						JSON.stringify(row.newValues),
					]
						.join(" ")
						.toLowerCase()
						.includes(search)),
		);
		const page = bounds(found.length);
		const items = found
			.slice(page.offset, page.offset + PAGE_SIZE)
			.map(localSummary);
		return { ...page, items, people };
	}

	const pattern = "%" + filters.q.replace(/[\\%_]/g, "\\$&") + "%";
	const condition = and(
		filters.entity ? eq(auditLog.tableName, filters.entity) : undefined,
		filters.action ? sql`${action} = ${filters.action}` : undefined,
		filters.actor ? eq(auditLog.userId, filters.actor) : undefined,
		from ? gte(auditLog.changedAt, from) : undefined,
		to ? lt(auditLog.changedAt, to) : undefined,
		filters.q
			? sql`concat_ws(' ', ${auditLog.id}, ${auditLog.recordId}, ${auditLog.tableName}, ${auditLog.userId}, ${actor}, ${target}, ${auditLog.reason}, ${auditLog.oldValues}, ${auditLog.newValues}) ilike ${pattern}`
			: undefined,
	);
	return db.transaction(
		async (tx) => {
			const [summary] = await tx
				.select({ total: count() })
				.from(auditLog)
				.leftJoin(user, eq(user.id, auditLog.userId))
				.where(condition);
			const page = bounds(summary.total);
			const rows = await tx
				.select(entryColumns)
				.from(auditLog)
				.leftJoin(user, eq(user.id, auditLog.userId))
				.where(condition)
				.orderBy(...newest)
				.limit(PAGE_SIZE)
				.offset(page.offset);
			const people = await tx
				.select({ id: user.id, name: user.name })
				.from(user)
				.orderBy(user.name, user.id);
			return { ...page, items: rows.map(isoEntry), people };
		},
		{ isolationLevel: "repeatable read", accessMode: "read only" },
	);
}

export async function findAuditEvent(
	id: string,
	trailPage: number,
): Promise<{
	entry: AuditDetailEntry;
	trail: AuditEntry[];
	hasMore: boolean;
} | null> {
	const db = getDb();
	const offset = (trailPage - 1) * TRAIL_SIZE;
	if (!db) {
		const { rows } = await localAudit();
		const entry = rows.find((row) => row.id === id);
		if (!entry) return null;
		const targetId = entry.newValues.targetId ?? entry.oldValues.targetId;
		const trail = rows
			.filter(
				(row) =>
					row.tableName === entry.tableName &&
					(entry.tableName === "admin_access" && typeof targetId === "string"
						? (row.newValues.targetId ?? row.oldValues.targetId) === targetId
						: row.recordId === entry.recordId),
			)
			.slice(offset, offset + TRAIL_SIZE + 1);
		return {
			entry,
			trail: trail.slice(0, TRAIL_SIZE).map(localSummary),
			hasMore: trail.length > TRAIL_SIZE,
		};
	}
	const [entry] = await db
		.select(detailColumns)
		.from(auditLog)
		.leftJoin(user, eq(user.id, auditLog.userId))
		.where(eq(auditLog.id, id));
	if (!entry) return null;
	const targetId = entry.newValues.targetId ?? entry.oldValues.targetId;
	const related =
		entry.tableName === "admin_access" && typeof targetId === "string"
			? sql`${actorTarget} = ${targetId}`
			: eq(auditLog.recordId, entry.recordId);
	const trail = await db
		.select(entryColumns)
		.from(auditLog)
		.leftJoin(user, eq(user.id, auditLog.userId))
		.where(and(eq(auditLog.tableName, entry.tableName), related))
		.orderBy(...newest)
		.limit(TRAIL_SIZE + 1)
		.offset(offset);
	return {
		entry: isoEntry(entry),
		trail: trail.slice(0, TRAIL_SIZE).map(isoEntry),
		hasMore: trail.length > TRAIL_SIZE,
	};
}
