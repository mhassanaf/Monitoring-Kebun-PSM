import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { isLocalRuntime } from "./runtime";
import * as schema from "./schema";

let cachedDb: NodePgDatabase<typeof schema> | null = null;
let cachedPool: Pool | null = null;

export function getDb(): NodePgDatabase<typeof schema> | null {
	const connectionString = process.env.DATABASE_URL?.trim();
	if (!connectionString) {
		if (
			!isLocalRuntime() ||
			(process.env.PSM_ENABLE_LOCAL_STORE !== "true" &&
				!(process.env.NODE_ENV === "test" && process.env.PSM_LOCAL_STORE_PATH))
		) {
			throw new Error("DATABASE_URL wajib diisi untuk menjalankan PSM.");
		}
		return null;
	}
	if (!cachedDb) {
		cachedPool = new Pool({ connectionString, connectionTimeoutMillis: 10000 });
		cachedPool.on("error", (error) => {
			console.error("Idle PostgreSQL connection failed", error.name);
		});
		cachedDb = drizzle(cachedPool, { schema });
	}
	return cachedDb;
}

export async function closeDb(): Promise<void> {
	if (cachedPool) {
		await cachedPool.end();
		cachedPool = null;
		cachedDb = null;
	}
}

export async function setAuditActor(
	db: Pick<NodePgDatabase<typeof schema>, "execute">,
	actorId: string,
) {
	await db.execute(
		sql`select set_config('psm.audit_actor_id', ${actorId}, true)`,
	);
}
