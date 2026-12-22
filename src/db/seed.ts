import { config } from "dotenv";
import { closeDb, getDb } from "./index";
import {
	auditLog,
	block,
	buyer,
	farm,
	farmAssignment,
	grade,
	payment,
	phaseRecord,
	recordReview,
	sale,
	saleItem,
	shipment,
	shipmentItem,
	stockBatch,
	tree,
	treeMeasurement,
	user,
	warehouse,
} from "./schema";
import { createSeedState } from "./seed-data";

config({ path: [".env.local", ".env"] });

async function main() {
	const db = getDb();
	if (!db) {
		throw new Error(
			"DATABASE_URL belum diatur. Isi .env.local atau gunakan mode penyimpanan lokal otomatis.",
		);
	}

	const seed = createSeedState();

	await db
		.insert(user)
		.values(
			seed.users.map((u) => ({
				...u,
				createdAt: new Date(u.createdAt),
				updatedAt: new Date(u.updatedAt),
			})),
		)
		.onConflictDoNothing();

	await db.insert(farm).values(seed.farms).onConflictDoNothing();
	await db.insert(block).values(seed.blocks).onConflictDoNothing();
	await db.insert(tree).values(seed.trees).onConflictDoNothing();
	await db.insert(warehouse).values(seed.warehouses).onConflictDoNothing();
	await db.insert(grade).values(seed.grades).onConflictDoNothing();
	await db.insert(buyer).values(seed.buyers).onConflictDoNothing();
	await db
		.insert(farmAssignment)
		.values(seed.farmAssignments)
		.onConflictDoNothing();

	await db
		.insert(treeMeasurement)
		.values(
			seed.treeMeasurements.map((m) => ({
				...m,
				diameterCm: String(m.diameterCm),
				heightM: String(m.heightM),
				recordedAt: new Date(m.recordedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(phaseRecord)
		.values(
			seed.phaseRecords.map((p) => ({
				...p,
				weightKg: p.weightKg !== null ? String(p.weightKg) : null,
				recordedAt: new Date(p.recordedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(stockBatch)
		.values(
			seed.stockBatches.map((s) => ({
				...s,
				weightKg: String(s.weightKg),
				recordedAt: new Date(s.recordedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(shipment)
		.values(
			seed.shipments.map((s) => ({
				...s,
				recordedAt: new Date(s.recordedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(shipmentItem)
		.values(
			seed.shipmentItems.map((si) => ({
				...si,
				sentKg: String(si.sentKg),
				quotedPricePerKg:
					si.quotedPricePerKg == null ? null : String(si.quotedPricePerKg),
				finalPricePerKg:
					si.finalPricePerKg == null ? null : String(si.finalPricePerKg),
				receivedKg: si.receivedKg !== null ? String(si.receivedKg) : null,
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(sale)
		.values(
			seed.sales.map((s) => ({
				...s,
				totalAmount: String(s.totalAmount),
				recordedAt: new Date(s.recordedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(saleItem)
		.values(
			seed.saleItems.map((si) => ({
				...si,
				weightKg: String(si.weightKg),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(payment)
		.values(
			seed.payments.map((p) => ({
				...p,
				amount: String(p.amount),
				recordedAt: new Date(p.recordedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(recordReview)
		.values(
			seed.recordReviews.map((r) => ({
				...r,
				reviewedAt: new Date(r.reviewedAt),
			})),
		)
		.onConflictDoNothing();

	await db
		.insert(auditLog)
		.values(
			seed.auditLogs.map((a) => ({
				...a,
				changedAt: new Date(a.changedAt),
			})),
		)
		.onConflictDoNothing();

	console.log("Seed Sistem Pencatatan Kebun PSM selesai.");
	await closeDb();
}

main().catch(async (err) => {
	console.error(err);
	await closeDb();
	process.exit(1);
});
