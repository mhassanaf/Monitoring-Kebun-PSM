import { z } from "zod";
import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";

export function zodValidator<T extends z.ZodType>(schema: T) {
	return (input: z.input<T>): z.output<T> => schema.parse(input);
}

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const jsonPrimitiveSchema = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.null(),
]);

export const measurementInputSchema = z.object({
	treeId: z.string().min(1, "ID pohon wajib dipilih."),
	occurredOn: z
		.string()
		.regex(isoDateRegex, "Tanggal ukur harus berformat YYYY-MM-DD."),
	diameterCm: z.coerce
		.number({ message: "Diameter batang harus berupa angka." })
		.min(0.5, "Diameter batang minimal 0,5 cm.")
		.max(
			200,
			"Diameter batang tidak wajar (maksimal 200 cm). Periksa kembali angka.",
		),
	heightM: z.coerce
		.number({ message: "Tinggi pohon harus berupa angka." })
		.min(0.2, "Tinggi pohon minimal 0,2 m.")
		.max(
			20,
			"Tinggi pohon tidak wajar (maksimal 20 m). Periksa kembali angka yang dimasukkan.",
		),
	mainBranchCount: z.coerce
		.number({ message: "Jumlah header harus berupa angka bulat." })
		.int("Jumlah header harus angka bulat.")
		.min(0, "Jumlah header tidak boleh negatif.")
		.max(50, "Jumlah header maksimal 50."),
	branchCount: z.coerce
		.number({ message: "Jumlah cabang harus berupa angka bulat." })
		.int("Jumlah cabang harus angka bulat.")
		.min(0, "Jumlah cabang tidak boleh negatif.")
		.max(500, "Jumlah cabang maksimal 500."),
});

export const phaseRecordInputSchema = z
	.object({
		treeId: z.string().min(1, "ID pohon wajib dipilih."),
		phase: z.enum(["planting", "flowering", "fruit_set", "harvest"], {
			message: "Fase tidak valid.",
		}),
		occurredOn: z
			.string()
			.regex(isoDateRegex, "Tanggal kejadian harus berformat YYYY-MM-DD."),
		season: z.string().trim().max(40).nullable().optional(),
		fruitCount: z.coerce
			.number()
			.int("Jumlah buah harus angka bulat.")
			.min(0, "Jumlah buah tidak boleh negatif.")
			.max(10000, "Jumlah buah terlalu besar.")
			.nullable()
			.optional(),
		weightKg: z.coerce
			.number()
			.min(0, "Berat (kg) tidak boleh negatif.")
			.max(5000, "Berat per pohon tidak wajar.")
			.nullable()
			.optional(),
		details: z.record(z.string(), jsonPrimitiveSchema).nullable().optional(),
	})
	.superRefine((val, ctx) => {
		const beforeSortCount = val.details?.[PHASE_DETAIL_KEYS.beforeSortCount];
		const flowerCount = val.details?.[PHASE_DETAIL_KEYS.flowerCount];

		if (
			val.phase === "fruit_set" &&
			(val.fruitCount == null ||
				(beforeSortCount != null &&
					(typeof beforeSortCount !== "number" ||
						!Number.isSafeInteger(beforeSortCount) ||
						beforeSortCount < val.fruitCount)))
		)
			ctx.addIssue({
				code: "custom",
				message:
					"Isi jumlah pentil setelah sortasi, maksimal sebanyak jumlah sebelum sortasi.",
			});
		if (
			val.phase === "flowering" &&
			flowerCount != null &&
			(typeof flowerCount !== "number" ||
				!Number.isSafeInteger(flowerCount) ||
				flowerCount < 0)
		)
			ctx.addIssue({
				code: "custom",
				message: "Jumlah bunga harus berupa bilangan bulat positif atau nol.",
			});
		if (val.phase === "harvest") {
			if (
				val.details?.[PHASE_DETAIL_KEYS.finalPick] === true &&
				val.fruitCount === 0 &&
				val.weightKg === 0
			)
				return;
			if (!val.fruitCount || val.fruitCount <= 0) {
				ctx.addIssue({
					code: "custom",
					path: ["fruitCount"],
					message: "Jumlah buah dipetik wajib lebih dari 0.",
				});
			}
			if (!val.weightKg || val.weightKg <= 0) {
				ctx.addIssue({
					code: "custom",
					path: ["weightKg"],
					message: "Berat petik (kg) wajib diisi untuk perhitungan susut.",
				});
			}
		}
	});

export const harvestReceiptInputSchema = z
	.object({
		lotId: z.string().min(1).max(100),
		warehouseId: z.string().min(1),
		fruitCount: z.number().int().min(0),
		weightKg: z.number().multipleOf(0.01).min(0),
		confirmAllRejected: z.boolean().optional(),
		grades: z
			.array(
				z.object({
					gradeId: z.string().min(1),
					fruitCount: z.number().int().positive(),
					weightKg: z.number().multipleOf(0.01).positive(),
				}),
			)
			.max(100),
	})
	.refine((input) => (input.fruitCount === 0) === (input.weightKg === 0), {
		message:
			"Isi jumlah buah dan berat yang tiba, atau isi keduanya dengan 0 jika tidak ada buah yang tiba.",
	})
	.refine(
		(input) =>
			input.fruitCount === 0 ||
			input.grades.length > 0 ||
			input.confirmAllRejected,
		{
			message:
				"Tambahkan hasil sortir, atau konfirmasi bahwa semua buah tidak lolos.",
		},
	);

const shipmentFields = z.object({
	buyerId: z.string().min(1, "Tujuan pengiriman wajib dipilih."),
	shippedOn: z
		.string()
		.regex(isoDateRegex, "Tanggal kirim harus berformat YYYY-MM-DD."),
	stockBatchId: z.string().min(1, "Batch stok wajib dipilih."),
	sentKg: z.coerce
		.number({ message: "Berat kirim (kg) harus berupa angka." })
		.multipleOf(0.01, "Maksimal dua angka desimal.")
		.positive("Berat kirim harus lebih dari 0 kg."),
	receivedKg: z.coerce
		.number()
		.multipleOf(0.01)
		.min(0, "Berat diterima tidak boleh negatif.")
		.nullable()
		.optional(),
	fruitCount: z.coerce
		.number()
		.int("Jumlah buah harus angka bulat.")
		.min(0)
		.nullable()
		.optional(),
});
export const shipmentLineSchema = shipmentFields
	.pick({
		stockBatchId: true,
		sentKg: true,
		receivedKg: true,
		fruitCount: true,
	})
	.extend({ receivedFruitCount: z.number().int().min(0).nullable().optional() })
	.superRefine((val, ctx) => {
		if (
			val.receivedFruitCount != null &&
			(val.fruitCount == null ||
				val.receivedFruitCount > val.fruitCount ||
				val.receivedKg == null)
		)
			ctx.addIssue({
				code: "custom",
				message: "Periksa jumlah buah kirim dan berat diterima.",
			});
		if (
			val.receivedKg !== null &&
			val.receivedKg !== undefined &&
			val.receivedKg > val.sentKg
		) {
			ctx.addIssue({
				code: "custom",
				path: ["receivedKg"],
				message: "Jumlah diterima tidak boleh melebihi jumlah kirim.",
			});
		}
	});

export const pricePerKgSchema = z
	.number()
	.positive("Harga per kg harus lebih dari Rp 0.")
	.multipleOf(0.01)
	.max(9999999999.99);

export const shipmentInputSchema = shipmentFields
	.pick({ buyerId: true, shippedOn: true })
	.extend({
		requestId: z.string().uuid(),
		items: z
			.array(
				z.intersection(
					shipmentLineSchema,
					z.object({
						quotedPricePerKg: pricePerKgSchema,
					}),
				),
			)
			.min(1)
			.max(100),
	});

export const warehouseWeighingInputSchema = z.object({
	batchId: z.string().min(1),
	expectedRemainingKg: z.number().nonnegative().multipleOf(0.01),
	weighedKg: z.number().nonnegative().multipleOf(0.01),
	fruitCount: z.number().int().nonnegative().default(0),
	reason: z.string().trim().max(250).default(""),
});

export const paymentInputSchema = z.object({
	requestId: z.string().uuid().optional(),
	saleId: z.string().min(1, "ID penjualan wajib diisi."),
	paidOn: z
		.string()
		.regex(isoDateRegex, "Tanggal bayar harus berformat YYYY-MM-DD."),
	amount: z.coerce
		.number({ message: "Nominal pembayaran harus berupa angka." })
		.multipleOf(0.01, "Maksimal dua angka desimal.")
		.positive("Nominal pembayaran harus lebih dari Rp 0."),
	method: z.enum(["transfer", "tunai"], {
		message: "Metode pembayaran harus transfer atau tunai.",
	}),
});

export const supplyChainReviewTableSchema = z.enum([
	"stock_batch",
	"shipment",
	"sale",
	"payment",
]);

export const correctionInputSchema = z.object({
	tableName: supplyChainReviewTableSchema,
	recordId: z.string().min(1),
	reason: z
		.string()
		.trim()
		.min(3, "Alasan koreksi wajib diisi minimal 3 karakter.")
		.max(300),
	newValues: z.record(z.string(), jsonPrimitiveSchema),
});

export const createFarmSchema = z.object({
	code: z.string().trim().min(2, "Kode kebun minimal 2 karakter.").max(12),
	name: z.string().trim().min(3, "Nama kebun wajib diisi.").max(100),
	commodity: z.string().trim().min(2, "Komoditas wajib diisi.").max(40),
});

export const createBlockSchema = z.object({
	farmId: z.string().min(1, "Kebun wajib dipilih."),
	code: z.string().trim().min(2, "Kode blok wajib diisi.").max(16),
	name: z.string().trim().min(2, "Nama blok wajib diisi.").max(60),
});

export const deleteMasterRecordSchema = z.object({
	kind: z.enum(["farm", "block", "tree", "warehouse", "grade", "buyer"]),
	id: z.guid("ID data tidak valid."),
});

export type MasterRecordKind = z.infer<typeof deleteMasterRecordSchema>["kind"];

export const farmTreeSearchSchema = z.object({
	blockId: z.string().max(64).catch("").default(""),
	q: z.string().trim().max(80).catch("").default(""),
	page: z.coerce.number().int().min(1).max(1_000_000).catch(1).default(1),
});

export const createTreesSchema = z.object({
	blockId: z.string().min(1, "Blok wajib dipilih."),
	prefix: z.string().trim().min(2, "Prefix ID pohon wajib diisi.").max(24),
	startNumber: z.coerce.number().int().min(1).max(9999),
	endNumber: z.coerce.number().int().min(1).max(9999),
	plantedOn: z
		.string()
		.regex(isoDateRegex, "Tanggal tanam harus berformat YYYY-MM-DD.")
		.nullable()
		.optional(),
});

export const createWarehouseSchema = z.object({
	code: z.string().trim().min(2, "Kode gudang wajib diisi.").max(16),
	name: z.string().trim().min(2, "Nama gudang wajib diisi.").max(80),
});

export const createGradeSchema = z.object({
	commodity: z.string().trim().min(2, "Komoditas wajib diisi.").max(40),
	code: z.string().trim().min(1, "Kode grade wajib diisi.").max(16),
	name: z.string().trim().min(2, "Nama grade wajib diisi.").max(80),
	sizeSpec: z.string().trim().max(80).nullable().optional(),
});

export const createBuyerSchema = z.object({
	name: z.string().trim().min(2, "Nama pembeli wajib diisi.").max(100),
	type: z.string().trim().min(2, "Tipe pembeli wajib diisi.").max(40),
});

export const upsertAssignmentSchema = z.object({
	userId: z.string().min(1, "Karyawan wajib dipilih."),
	farmId: z.string().min(1, "Kebun wajib dipilih."),
	role: z.enum([
		"field_officer",
		"recording_officer",
		"supervisor",
		"management",
	]),
});
