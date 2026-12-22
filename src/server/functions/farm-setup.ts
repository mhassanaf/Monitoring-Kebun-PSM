import { createServerFn } from "@tanstack/react-start";
import { eq, sql } from "drizzle-orm";
import { getDb, setAuditActor } from "#/db";
import { farm, user } from "#/db/schema";
import { createFarmSchema, zodValidator } from "#/lib/validation/schemas";
import {
	getBetterAuthAccess,
	setActiveFarmCookie,
} from "#/server/services/auth-session";

async function getSetupAdmin() {
	const { session, accessError, isAdmin } = await getBetterAuthAccess();
	if (session && !accessError && isAdmin) return session.user.id;
}

export const canSetupFirstFarmFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const adminId = await getSetupAdmin();
		const db = adminId && getDb();
		if (!adminId || !db) return false;
		const [admin] = await db
			.select({ active: user.isActive })
			.from(user)
			.where(eq(user.id, adminId));
		if (!admin?.active) return false;
		const [existing] = await db.select({ id: farm.id }).from(farm).limit(1);
		return !existing;
	},
);

export const setupFirstFarmFn = createServerFn({ method: "POST" })
	.validator(zodValidator(createFarmSchema))
	.handler(async ({ data }) => {
		const adminId = await getSetupAdmin();
		const db = adminId && getDb();
		if (!adminId || !db) throw new Error("Akses setup kebun ditolak.");
		const id = await db.transaction(async (tx) => {
			await tx.execute(sql`lock table farm in share row exclusive mode`);
			const [admin] = await tx
				.select({ active: user.isActive })
				.from(user)
				.where(eq(user.id, adminId))
				.for("update");
			if (!admin?.active) throw new Error("Akses setup kebun ditolak.");
			const [existing] = await tx.select({ id: farm.id }).from(farm).limit(1);
			if (existing) throw new Error("Kebun pertama sudah dibuat.");
			await setAuditActor(tx, adminId);
			const [created] = await tx
				.insert(farm)
				.values({
					code: data.code.toUpperCase(),
					name: data.name,
					commodity: data.commodity.toLowerCase(),
				})
				.returning({ id: farm.id });
			return created.id;
		});
		setActiveFarmCookie(id);
	});
