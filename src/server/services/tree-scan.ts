import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "#/db";
import { block, tree } from "#/db/schema";
import { canRecordTree } from "#/lib/glossary";
import { treePath } from "#/lib/tree-link";
import { getSessionContext, setActiveFarmCookie } from "./auth-session";
import { loadState } from "./store";

async function findAssignedTree(code: string, farmIds: string[]) {
	if (!farmIds.length) return;
	const db = getDb();
	if (db) {
		const [row] = await db
			.select({ id: tree.id, farmId: block.farmId })
			.from(tree)
			.innerJoin(block, eq(tree.blockId, block.id))
			.where(
				and(
					eq(tree.code, code),
					eq(tree.isActive, true),
					inArray(block.farmId, farmIds),
				),
			)
			.limit(1);
		return row;
	}
	const state = await loadState();
	const target = state.trees.find((t) => t.code === code && t.isActive);
	const parent =
		target &&
		state.blocks.find(
			(b) => b.id === target.blockId && farmIds.includes(b.farmId),
		);
	return parent && { id: target.id, farmId: parent.farmId };
}

export async function openScannedTree(code: string): Promise<Response> {
	const headers = new Headers({ "Cache-Control": "private, no-store" });
	const session = await getSessionContext();
	if (!session) {
		headers.set(
			"Location",
			`/login?${new URLSearchParams({ next: treePath(code) })}`,
		);
		return new Response(null, { status: 302, headers });
	}
	const farmIds = session.assignments
		.filter((a) => canRecordTree(a.role) || a.role === "supervisor")
		.map((a) => a.farm.id);
	const target = await findAssignedTree(code, farmIds);
	if (!target) {
		headers.set("Content-Type", "text/plain; charset=utf-8");
		return new Response("Pohon tidak tersedia untuk akun ini.", {
			status: 404,
			headers,
		});
	}
	if (target.farmId !== session.activeFarm?.id)
		setActiveFarmCookie(target.farmId);
	headers.set("Location", `/pohon/${encodeURIComponent(target.id)}`);
	return new Response(null, { status: 302, headers });
}
