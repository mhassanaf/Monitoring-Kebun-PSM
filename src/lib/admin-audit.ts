import { z } from "zod";

export const AUDIT_ACTIONS = {
	insert: "Ditambahkan",
	update: "Diubah",
	delete: "Dihapus",
	verify: "Diverifikasi",
	reject: "Ditolak",
	correct: "Dikoreksi",
} as const;

export const AUDIT_ENTITIES = {
	admin_access: { label: "Akses pengguna", group: "Administrasi" },
	farm: { label: "Kebun", group: "Master data" },
	block: { label: "Blok", group: "Master data" },
	tree: { label: "Pohon", group: "Master data" },
	warehouse: { label: "Gudang", group: "Master data" },
	grade: { label: "Grade", group: "Master data" },
	buyer: { label: "Pembeli", group: "Master data" },
	phase_record: { label: "Fase pohon", group: "Operasional" },
	tree_measurement: { label: "Pengukuran pohon", group: "Operasional" },
	harvest_dispatch: { label: "Kiriman petik", group: "Operasional" },
	stock_batch: { label: "Stok batch", group: "Operasional" },
	shipment: { label: "Surat jalan", group: "Operasional" },
	shipment_item: { label: "Rincian distribusi", group: "Operasional" },
	sale: { label: "Tagihan", group: "Operasional" },
	sale_item: { label: "Rincian tagihan", group: "Operasional" },
	payment: { label: "Pembayaran", group: "Operasional" },
	record_review: { label: "Status verifikasi", group: "Verifikasi" },
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;
export type AuditEntity = keyof typeof AUDIT_ENTITIES;
export type AuditEntry = {
	id: string;
	recordId: string;
	tableName: string;
	actorId: string;
	actor: string;
	target: string | null;
	action: AuditAction;
	reason: string;
	changedAt: string;
};

export const auditFilters = z.object({
	q: z.string().trim().max(120).catch("").default(""),
	entity: z
		.string()
		.regex(/^[a-z_]{0,40}$/)
		.catch("")
		.default(""),
	action: z
		.enum(["", "insert", "update", "delete", "verify", "reject", "correct"])
		.catch("")
		.default(""),
	actor: z.string().max(160).catch("").default(""),
	from: z
		.union([z.iso.date(), z.literal("")])
		.catch("")
		.default(""),
	to: z
		.union([z.iso.date(), z.literal("")])
		.catch("")
		.default(""),
	page: z.coerce.number().int().min(1).max(1000000).catch(1).default(1),
});
export type AuditFilters = z.output<typeof auditFilters>;

export function auditEntityLabel(entity: string) {
	return AUDIT_ENTITIES[entity as AuditEntity]?.label ?? entity;
}
