import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";
import type { PsmDatabaseState } from "./types";

const uid = (group: string, num: number) =>
	`00000000-0000-4000-${group}-${String(num).padStart(12, "0")}`;

export function createSeedState(): PsmDatabaseState {
	const demoFieldId = "demo-field";
	const demoClerkId = "demo-clerk";
	const demoSupervisorId = "demo-supervisor";
	const demoManagementId = "demo-management";
	const demoAdminId = "demo-admin";

	const farmArj = uid("a001", 1);
	const farmCwd = uid("a001", 2);

	const blkArj01 = uid("b001", 1);
	const blkArj02 = uid("b001", 2);
	const blkArj03 = uid("b001", 3);
	const blkArj04 = uid("b001", 4);
	const blkCwd01 = uid("b001", 5);
	const blkCwd02 = uid("b001", 6);

	const whA = uid("c001", 1);
	const whB = uid("c001", 2);
	const whC = uid("c001", 3);

	const gradeA = uid("d001", 1);
	const gradeB = uid("d001", 2);
	const gradeC = uid("d001", 3);
	const gradeAfk = uid("d001", 4);

	const buyerSegar = uid("e001", 1);
	const buyerBerkah = uid("e001", 2);
	const buyerLaris = uid("e001", 3);
	const buyerBandung = uid("e001", 4);

	const trees = [
		// Block 01 (6 trees)
		...Array.from({ length: 6 }, (_, i) => ({
			id: uid("f001", i + 1),
			code: `ARJ-B01-${String(i + 1).padStart(3, "0")}`,
			blockId: blkArj01,
			plantedOn: "2021-03-15",
			isActive: true,
		})),
		// Block 02 (5 trees)
		...Array.from({ length: 5 }, (_, i) => ({
			id: uid("f001", 20 + i),
			code: `ARJ-B02-${String(i + 1).padStart(3, "0")}`,
			blockId: blkArj02,
			plantedOn: "2020-11-10",
			isActive: true,
		})),
		// Block 03 (trees 125–132)
		...Array.from({ length: 8 }, (_, i) => ({
			id: uid("f001", 40 + i),
			code: `ARJ-B03-${String(125 + i)}`,
			blockId: blkArj03,
			plantedOn: "2022-01-20",
			isActive: true,
		})),
		// Block 04 (5 trees)
		...Array.from({ length: 5 }, (_, i) => ({
			id: uid("f001", 60 + i),
			code: `ARJ-B04-${String(13 + i).padStart(3, "0")}`,
			blockId: blkArj04,
			plantedOn: "2023-02-08",
			isActive: true,
		})),
		// Lembah Sari blocks 01 and 02
		...Array.from({ length: 4 }, (_, i) => ({
			id: uid("f001", 80 + i),
			code: `CWD-B01-${String(i + 1).padStart(3, "0")}`,
			blockId: blkCwd01,
			plantedOn: "2022-06-12",
			isActive: true,
		})),
		...Array.from({ length: 3 }, (_, i) => ({
			id: uid("f001", 90 + i),
			code: `CWD-B02-${String(i + 1).padStart(3, "0")}`,
			blockId: blkCwd02,
			plantedOn: "2023-01-14",
			isActive: true,
		})),
	];

	const t127 = uid("f001", 42); // ARJ-B03-127
	const t128 = uid("f001", 43); // ARJ-B03-128
	const t129 = uid("f001", 44); // ARJ-B03-129
	const t130 = uid("f001", 45); // ARJ-B03-130
	const t131 = uid("f001", 46); // ARJ-B03-131
	const tB01_1 = uid("f001", 1);
	const tB01_2 = uid("f001", 2);
	const tB02_4 = uid("f001", 23); // ARJ-B02-004
	const tB02_5 = uid("f001", 24); // ARJ-B02-005
	const tB04_15 = uid("f001", 62); // ARJ-B04-015
	const tCwd_1 = uid("f001", 80);

	// Phase records
	const tree127PlantingId = uid("1001", 1);
	const tree127FloweringId = uid("1001", 2);
	const tree127FruitSetId = uid("1001", 3);
	const tree127HarvestId = uid("1001", 4); // pending verification
	const tree128HarvestId = uid("1001", 5); // pending verification
	const tree129FruitSetId = uid("1001", 6);
	const tree130HarvestId = uid("1001", 7);
	const tree131PlantingId = uid("1001", 8);
	const prB02_4 = uid("1001", 9);
	const prB02_5 = uid("1001", 10);
	const prB04_15 = uid("1001", 11);
	const prB01_1 = uid("1001", 12);
	const prB01_2 = uid("1001", 13);
	const prCwd_1 = uid("1001", 14);

	// Measurements
	const m127Old = uid("2001", 1);
	const m127Cur = uid("2001", 2);
	const m128Cur = uid("2001", 3); // pending verification
	const mB01_1 = uid("2001", 4);

	// Stock batches
	const batchA = uid("3001", 1); // BCH-2026-05-A
	const batchB = uid("3001", 2); // BCH-2026-05-B
	const batchC = uid("3001", 3); // BCH-2026-05-C
	const batchCwd = uid("3001", 4); // BCH-CWD-2026-05-A

	// Shipments & items
	const ship1 = uid("4001", 1);
	const ship2 = uid("4001", 2);
	const ship3 = uid("4001", 3);

	// Sales & items
	const sale1 = uid("5001", 1); // unpaid
	const sale2 = uid("5001", 2); // partial
	const sale3 = uid("5001", 3); // paid

	// Payments
	const pay2 = uid("6001", 1);
	const pay3 = uid("6001", 2);

	return {
		users: [
			{
				id: demoFieldId,
				name: "Damar Prakoso",
				email: "field@example.test",
				emailVerified: true,
				image: null,
				isActive: true,
				createdAt: "2026-01-05T08:00:00.000Z",
				updatedAt: "2026-01-05T08:00:00.000Z",
			},
			{
				id: demoClerkId,
				name: "Bayu Anggara",
				email: "clerk@example.test",
				emailVerified: true,
				image: null,
				isActive: true,
				createdAt: "2026-01-05T08:00:00.000Z",
				updatedAt: "2026-01-05T08:00:00.000Z",
			},
			{
				id: demoSupervisorId,
				name: "Raka Mahendra",
				email: "supervisor@example.test",
				emailVerified: true,
				image: null,
				isActive: true,
				createdAt: "2026-01-05T08:00:00.000Z",
				updatedAt: "2026-01-05T08:00:00.000Z",
			},
			{
				id: demoManagementId,
				name: "Galih Aditya",
				email: "management@example.test",
				emailVerified: true,
				image: null,
				isActive: true,
				createdAt: "2026-01-05T08:00:00.000Z",
				updatedAt: "2026-01-05T08:00:00.000Z",
			},
			{
				id: demoAdminId,
				name: "Sinta Lestari",
				email: "admin@example.test",
				emailVerified: true,
				image: null,
				isActive: true,
				createdAt: "2026-01-05T08:00:00.000Z",
				updatedAt: "2026-01-05T08:00:00.000Z",
			},
		],
		farms: [
			{
				id: farmArj,
				code: "ARJ",
				name: "Kebun Bukit Hijau",
				commodity: "alpukat",
			},
			{
				id: farmCwd,
				code: "CWD",
				name: "Kebun Lembah Sari",
				commodity: "alpukat",
			},
		],
		blocks: [
			{ id: blkArj01, farmId: farmArj, code: "B01", name: "Blok 01" },
			{ id: blkArj02, farmId: farmArj, code: "B02", name: "Blok 02" },
			{ id: blkArj03, farmId: farmArj, code: "B03", name: "Blok 03" },
			{ id: blkArj04, farmId: farmArj, code: "B04", name: "Blok 04" },
			{ id: blkCwd01, farmId: farmCwd, code: "B01", name: "Blok 01" },
			{ id: blkCwd02, farmId: farmCwd, code: "B02", name: "Blok 02" },
		],
		trees,
		treeMeasurements: [
			{
				id: m127Old,
				treeId: t127,
				diameterCm: 17.9,
				mainBranchCount: 3,
				branchCount: 10,
				heightM: 3.6,
				occurredOn: "2026-02-14",
				recordedAt: "2026-02-14T09:10:00.000Z",
				recordedBy: demoFieldId,
			},
			{
				id: m127Cur,
				treeId: t127,
				diameterCm: 18.4,
				mainBranchCount: 3,
				branchCount: 12,
				heightM: 3.8,
				occurredOn: "2026-05-14",
				recordedAt: "2026-05-14T08:40:00.000Z",
				recordedBy: demoFieldId,
			},
			{
				id: m128Cur,
				treeId: t128,
				diameterCm: 19.1,
				mainBranchCount: 4,
				branchCount: 14,
				heightM: 4.1,
				occurredOn: "2026-05-24",
				recordedAt: "2026-05-24T09:15:00.000Z",
				recordedBy: demoFieldId,
			},
			{
				id: mB01_1,
				treeId: tB01_1,
				diameterCm: 20.5,
				mainBranchCount: 4,
				branchCount: 15,
				heightM: 4.3,
				occurredOn: "2026-05-10",
				recordedAt: "2026-05-10T10:00:00.000Z",
				recordedBy: demoFieldId,
			},
		],
		phaseRecords: [
			{
				id: tree127PlantingId,
				treeId: t127,
				phase: "planting",
				occurredOn: "2022-01-20",
				recordedAt: "2026-01-06T08:00:00.000Z",
				season: "2022",
				fruitCount: null,
				weightKg: null,
				details: { [PHASE_DETAIL_KEYS.plantingNotes]: "Bibit sambung pucuk" },
				recordedBy: demoFieldId,
			},
			{
				id: tree127FloweringId,
				treeId: t127,
				phase: "flowering",
				occurredOn: "2026-01-10",
				recordedAt: "2026-01-10T09:20:00.000Z",
				season: "2026-M1",
				fruitCount: null,
				weightKg: null,
				details: { [PHASE_DETAIL_KEYS.floweringHarvestEstimate]: "2026-05-24" },
				recordedBy: demoFieldId,
			},
			{
				id: tree127FruitSetId,
				treeId: t127,
				phase: "fruit_set",
				occurredOn: "2026-02-22",
				recordedAt: "2026-02-22T10:05:00.000Z",
				season: "2026-M1",
				fruitCount: 42,
				weightKg: null,
				details: {
					[PHASE_DETAIL_KEYS.beforeSortCount]: 50,
					[PHASE_DETAIL_KEYS.afterSortCount]: 42,
					[PHASE_DETAIL_KEYS.youngFruitCount]: 38,
					[PHASE_DETAIL_KEYS.fruitSetHarvestEstimate]: "2026-05-24",
				},
				recordedBy: demoFieldId,
			},
			{
				id: tree127HarvestId,
				treeId: t127,
				phase: "harvest",
				occurredOn: "2026-05-24",
				recordedAt: "2026-05-24T11:30:00.000Z",
				season: "2026-M1",
				fruitCount: 28,
				weightKg: 14.5,
				details: null,
				recordedBy: demoClerkId,
			},
			{
				id: tree128HarvestId,
				treeId: t128,
				phase: "harvest",
				occurredOn: "2026-05-24",
				recordedAt: "2026-05-24T11:45:00.000Z",
				season: "2026-M1",
				fruitCount: 34,
				weightKg: 17.5,
				details: null,
				recordedBy: demoClerkId,
			},
			{
				id: tree129FruitSetId,
				treeId: t129,
				phase: "fruit_set",
				occurredOn: "2026-05-23",
				recordedAt: "2026-05-23T09:00:00.000Z",
				season: "2026-M1",
				fruitCount: 36,
				weightKg: null,
				details: {
					[PHASE_DETAIL_KEYS.beforeSortCount]: 40,
					[PHASE_DETAIL_KEYS.afterSortCount]: 36,
				},
				recordedBy: demoFieldId,
			},
			{
				id: tree130HarvestId,
				treeId: t130,
				phase: "harvest",
				occurredOn: "2026-05-20",
				recordedAt: "2026-05-20T14:20:00.000Z",
				season: "2026-M1",
				fruitCount: 180,
				weightKg: 92,
				details: null,
				recordedBy: demoFieldId,
			},
			{
				id: tree131PlantingId,
				treeId: t131,
				phase: "planting",
				occurredOn: "2022-01-20",
				recordedAt: "2026-05-19T08:00:00.000Z",
				season: "2022",
				fruitCount: null,
				weightKg: null,
				details: null,
				recordedBy: demoFieldId,
			},
			{
				id: prB02_4,
				treeId: tB02_4,
				phase: "flowering",
				occurredOn: "2026-05-21",
				recordedAt: "2026-05-22T07:50:00.000Z",
				season: "2026-M1",
				fruitCount: null,
				weightKg: null,
				details: { [PHASE_DETAIL_KEYS.floweringHarvestEstimate]: "2026-08-15" },
				recordedBy: demoFieldId,
			},
			{
				id: prB02_5,
				treeId: tB02_5,
				phase: "harvest",
				occurredOn: "2026-05-20",
				recordedAt: "2026-05-21T08:15:00.000Z",
				season: "2026-M1",
				fruitCount: 310,
				weightKg: 162,
				details: null,
				recordedBy: demoFieldId,
			},
			{
				id: prB04_15,
				treeId: tB04_15,
				phase: "harvest",
				occurredOn: "2026-05-22",
				recordedAt: "2026-05-22T15:10:00.000Z",
				season: "2026-M1",
				fruitCount: 410,
				weightKg: 215,
				details: null,
				recordedBy: demoFieldId,
			},
			{
				id: prB01_1,
				treeId: tB01_1,
				phase: "harvest",
				occurredOn: "2026-05-24",
				recordedAt: "2026-05-24T10:30:00.000Z",
				season: "2026-M1",
				fruitCount: 470,
				weightKg: 235,
				details: null,
				recordedBy: demoFieldId,
			},
			{
				id: prB01_2,
				treeId: tB01_2,
				phase: "fruit_set",
				occurredOn: "2026-05-18",
				recordedAt: "2026-05-18T11:00:00.000Z",
				season: "2026-M1",
				fruitCount: 55,
				weightKg: null,
				details: {
					[PHASE_DETAIL_KEYS.beforeSortCount]: 62,
					[PHASE_DETAIL_KEYS.afterSortCount]: 55,
				},
				recordedBy: demoFieldId,
			},
			{
				id: prCwd_1,
				treeId: tCwd_1,
				phase: "harvest",
				occurredOn: "2026-05-19",
				recordedAt: "2026-05-19T13:00:00.000Z",
				season: "2026-M1",
				fruitCount: 150,
				weightKg: 80,
				details: null,
				recordedBy: demoFieldId,
			},
		],
		warehouses: [
			{ id: whA, code: "GDG-A", name: "Gudang A" },
			{ id: whB, code: "GDG-B", name: "Gudang B" },
			{ id: whC, code: "GDG-C", name: "Gudang C" },
		],
		grades: [
			{
				id: gradeA,
				commodity: "alpukat",
				code: "A",
				name: "Grade 1 (A)",
				sizeSpec: "300–450 g/buah",
			},
			{
				id: gradeB,
				commodity: "alpukat",
				code: "B",
				name: "Grade 2 (B)",
				sizeSpec: "200–299 g/buah",
			},
			{
				id: gradeC,
				commodity: "alpukat",
				code: "C",
				name: "Grade 3 (C)",
				sizeSpec: "150–199 g/buah",
			},
			{
				id: gradeAfk,
				commodity: "alpukat",
				code: "AFK",
				name: "Afkir",
				sizeSpec: "Sortasi bawah / cacat kulit",
			},
		],
		buyers: [
			{ id: buyerSegar, name: "Toko Demo Melati", type: "ritel" },
			{ id: buyerBerkah, name: "Mitra Demo Tani", type: "pengepul" },
			{ id: buyerLaris, name: "Supermarket Demo", type: "supermarket" },
			{
				id: buyerBandung,
				name: "Gudang Distribusi Demo",
				type: "distributor",
			},
		],
		stockBatches: [
			{
				id: batchA,
				batchCode: "BCH-2026-05-A",
				farmId: farmArj,
				warehouseId: whA,
				gradeId: gradeA,
				harvestedOn: "2026-05-24",
				fruitCount: 520,
				weightKg: 260,
				isClosed: false,
				recordedAt: "2026-05-24T13:00:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: batchB,
				batchCode: "BCH-2026-05-B",
				farmId: farmArj,
				warehouseId: whA,
				gradeId: gradeB,
				harvestedOn: "2026-05-22",
				fruitCount: 480,
				weightKg: 210,
				isClosed: true,
				recordedAt: "2026-05-22T16:00:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: batchC,
				batchCode: "BCH-2026-05-C",
				farmId: farmArj,
				warehouseId: whB,
				gradeId: gradeA,
				harvestedOn: "2026-05-20",
				fruitCount: 385,
				weightKg: 245,
				isClosed: true,
				recordedAt: "2026-05-20T16:30:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: batchCwd,
				batchCode: "BCH-CWD-2026-05-A",
				farmId: farmCwd,
				warehouseId: whC,
				gradeId: gradeA,
				harvestedOn: "2026-05-19",
				fruitCount: 150,
				weightKg: 78,
				isClosed: true,
				recordedAt: "2026-05-19T16:00:00.000Z",
				recordedBy: demoClerkId,
			},
		],
		shipments: [
			{
				id: ship1,
				buyerId: buyerSegar,
				deliveryNoteNo: "SJ-2026-05-001",
				shippedOn: "2026-05-24",
				recordedAt: "2026-05-24T14:30:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: ship2,
				buyerId: buyerBerkah,
				deliveryNoteNo: "SJ-2026-05-002",
				shippedOn: "2026-05-23",
				recordedAt: "2026-05-23T09:30:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: ship3,
				buyerId: buyerLaris,
				deliveryNoteNo: "SJ-2026-05-003",
				shippedOn: "2026-05-21",
				recordedAt: "2026-05-21T10:15:00.000Z",
				recordedBy: demoClerkId,
			},
		],
		shipmentItems: [
			{
				id: uid("4101", 1),
				shipmentId: ship1,
				stockBatchId: batchA,
				sentKg: 155,
				receivedKg: 150,
				fruitCount: 300,
			},
			{
				id: uid("4101", 2),
				shipmentId: ship2,
				stockBatchId: batchB,
				sentKg: 210,
				receivedKg: 204,
				fruitCount: 480,
			},
			{
				id: uid("4101", 3),
				shipmentId: ship3,
				stockBatchId: batchC,
				sentKg: 245,
				receivedKg: 240,
				fruitCount: 385,
			},
		],
		sales: [
			{
				id: sale1,
				shipmentId: ship1,
				buyerId: buyerSegar,
				invoiceNo: "INV-2026-05-001",
				soldOn: "2026-05-24",
				totalAmount: 5250000,
				paymentStatus: "unpaid",
				recordedAt: "2026-05-24T16:00:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: sale2,
				shipmentId: ship2,
				buyerId: buyerBerkah,
				invoiceNo: "INV-2026-05-002",
				soldOn: "2026-05-23",
				totalAmount: 8400000,
				paymentStatus: "partial",
				recordedAt: "2026-05-23T15:00:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: sale3,
				shipmentId: ship3,
				buyerId: buyerLaris,
				invoiceNo: "INV-2026-05-003",
				soldOn: "2026-05-22",
				totalAmount: 16100000,
				paymentStatus: "paid",
				recordedAt: "2026-05-22T16:00:00.000Z",
				recordedBy: demoClerkId,
			},
		],
		saleItems: [
			{
				id: uid("5101", 1),
				saleId: sale1,
				stockBatchId: batchA,
				weightKg: 148,
			},
			{
				id: uid("5101", 2),
				saleId: sale2,
				stockBatchId: batchB,
				weightKg: 200,
			},
			{
				id: uid("5101", 3),
				saleId: sale3,
				stockBatchId: batchC,
				weightKg: 236,
			},
		],
		payments: [
			{
				id: pay2,
				saleId: sale2,
				paidOn: "2026-05-23",
				amount: 4200000,
				method: "transfer",
				recordedAt: "2026-05-23T17:00:00.000Z",
				recordedBy: demoClerkId,
			},
			{
				id: pay3,
				saleId: sale3,
				paidOn: "2026-05-22",
				amount: 16100000,
				method: "transfer",
				recordedAt: "2026-05-22T17:30:00.000Z",
				recordedBy: demoClerkId,
			},
		],
		farmAssignments: [
			{
				id: uid("7001", 1),
				userId: demoFieldId,
				farmId: farmArj,
				role: "field_officer",
			},
			{
				id: uid("7001", 2),
				userId: demoFieldId,
				farmId: farmCwd,
				role: "field_officer",
			},
			{
				id: uid("7001", 3),
				userId: demoClerkId,
				farmId: farmArj,
				role: "recording_officer",
			},
			{
				id: uid("7001", 4),
				userId: demoClerkId,
				farmId: farmCwd,
				role: "recording_officer",
			},
			{
				id: uid("7001", 5),
				userId: demoSupervisorId,
				farmId: farmArj,
				role: "supervisor",
			},
			{
				id: uid("7001", 6),
				userId: demoSupervisorId,
				farmId: farmCwd,
				role: "supervisor",
			},
			{
				id: uid("7001", 7),
				userId: demoManagementId,
				farmId: farmArj,
				role: "management",
			},
			{
				id: uid("7001", 8),
				userId: demoManagementId,
				farmId: farmCwd,
				role: "management",
			},
			{ id: uid("7001", 9), userId: demoAdminId, farmId: farmArj, role: "dtds" },
			{ id: uid("7001", 10), userId: demoAdminId, farmId: farmCwd, role: "dtds" },
		],
		recordReviews: [
			{
				id: uid("8001", 1),
				tableName: "phase_record",
				recordId: tree127PlantingId,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-01-07T08:00:00.000Z",
			},
			{
				id: uid("8001", 2),
				tableName: "phase_record",
				recordId: tree127FruitSetId,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-02-23T08:00:00.000Z",
			},
			{
				id: uid("8001", 3),
				tableName: "tree_measurement",
				recordId: m127Cur,
				reviewedBy: demoSupervisorId,
				status: "corrected",
				note: "Perbaikan salah ketik diameter batang",
				reviewedAt: "2026-05-15T09:00:00.000Z",
			},
			{
				id: uid("8001", 4),
				tableName: "phase_record",
				recordId: tree130HarvestId,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-21T08:00:00.000Z",
			},
			{
				id: uid("8001", 5),
				tableName: "phase_record",
				recordId: prB02_5,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-21T10:00:00.000Z",
			},
			{
				id: uid("8001", 6),
				tableName: "phase_record",
				recordId: prB04_15,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-23T08:00:00.000Z",
			},
			{
				id: uid("8001", 7),
				tableName: "phase_record",
				recordId: prB01_1,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-24T12:00:00.000Z",
			},
			{
				id: uid("8001", 8),
				tableName: "stock_batch",
				recordId: batchB,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-23T08:00:00.000Z",
			},
			{
				id: uid("8001", 9),
				tableName: "stock_batch",
				recordId: batchC,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-21T08:00:00.000Z",
			},
			{
				id: uid("8001", 10),
				tableName: "sale",
				recordId: sale3,
				reviewedBy: demoSupervisorId,
				status: "verified",
				note: null,
				reviewedAt: "2026-05-23T09:00:00.000Z",
			},
		],
		auditLogs: [
			{
				id: uid("9001", 1),
				userId: demoSupervisorId,
				tableName: "tree_measurement",
				recordId: m127Cur,
				oldValues: { diameterCm: 184 },
				newValues: { diameterCm: 18.4 },
				reason: "Salah ketik koma desimal pada pengukuran batang",
				changedAt: "2026-05-15T09:00:00.000Z",
			},
		],
	};
}
