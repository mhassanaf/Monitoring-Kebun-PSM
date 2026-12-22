import type {
	AppRole,
	FarmRole,
	PaymentStatus,
	Phase,
	ReviewableTable,
	ReviewStatus,
} from "#/db/types";

export const PHASE_ORDER: readonly Phase[] = [
	"planting",
	"flowering",
	"fruit_set",
	"harvest",
];

export const PHASE_LABELS: Record<Phase, string> = {
	planting: "Tanam",
	flowering: "Berbunga",
	fruit_set: "Pentil",
	harvest: "Petik",
};

export const NEXT_PHASE: Record<Phase, Phase | null> = {
	planting: "flowering",
	flowering: "fruit_set",
	fruit_set: "harvest",
	harvest: null,
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
	unpaid: "Belum bayar",
	partial: "Sebagian",
	paid: "Lunas",
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
	verified: "Terverifikasi",
	corrected: "Dikoreksi",
	rejected: "Ditolak",
};

export const ROLE_LABELS: Record<FarmRole | AppRole, string> = {
	field_officer: "Petugas Kebun",
	recording_officer: "Petugas Pencatatan",
	supervisor: "Supervisor",
	management: "Manajemen PSM",
	dtds: "Penugasan lama",
	admin: "Admin",
};

export const TABLE_LABELS: Record<ReviewableTable, string> = {
	phase_record: "Catatan Fase",
	tree_measurement: "Pengukuran Pohon",
	stock_batch: "Stok Batch",
	shipment: "Distribusi",
	sale: "Penjualan",
	payment: "Pembayaran",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
	transfer: "Transfer",
	tunai: "Tunai",
};

export const COMMODITY_LABELS: Record<string, string> = {
	alpukat: "Alpukat",
	durian: "Durian",
	kopi: "Kopi",
};

const SHORT_MONTHS_ID = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"Mei",
	"Jun",
	"Jul",
	"Agu",
	"Sep",
	"Okt",
	"Nov",
	"Des",
];

const LONG_MONTHS_ID = [
	"Januari",
	"Februari",
	"Maret",
	"April",
	"Mei",
	"Juni",
	"Juli",
	"Agustus",
	"September",
	"Oktober",
	"November",
	"Desember",
];

export function formatIndonesianDate(
	isoDate: string | null | undefined,
): string {
	if (!isoDate) return "-";
	const datePart = isoDate.slice(0, 10);
	const parts = datePart.split("-");
	if (parts.length !== 3) return isoDate;
	const year = Number(parts[0]);
	const month = Number(parts[1]) - 1;
	const day = Number(parts[2]);
	if (
		Number.isNaN(year) ||
		Number.isNaN(month) ||
		Number.isNaN(day) ||
		month < 0 ||
		month > 11
	) {
		return isoDate;
	}
	return `${day} ${SHORT_MONTHS_ID[month]} ${year}`;
}

export function formatIndonesianMonth(yyyyMm: string): string {
	const [y, m] = yyyyMm.split("-");
	const idx = Number(m) - 1;
	if (!y || Number.isNaN(idx) || idx < 0 || idx > 11) return yyyyMm;
	return `${LONG_MONTHS_ID[idx]} ${y}`;
}

export function formatIndonesianNumber(
	value: number | null | undefined,
	decimals = 1,
): string {
	if (value === null || value === undefined || Number.isNaN(value)) return "-";
	return value.toLocaleString("id-ID", {
		minimumFractionDigits: Number.isInteger(value) ? 0 : decimals,
		maximumFractionDigits: decimals,
	});
}

export function formatKg(
	value: number | null | undefined,
	decimals = 1,
): string {
	if (value === null || value === undefined || Number.isNaN(value)) return "-";
	return `${formatIndonesianNumber(value, decimals)} kg`;
}

export function formatRupiah(value: number | null | undefined): string {
	if (value === null || value === undefined || Number.isNaN(value))
		return "Rp 0";
	return `Rp ${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })}`;
}

const treeAgeDateFormatter = new Intl.DateTimeFormat("sv-SE", {
	timeZone: "Asia/Jakarta",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
});

export function formatTreeAge(
	plantedOn: string | null | undefined,
	refDate = new Date(),
): string {
	if (!plantedOn) return "Belum bisa dihitung";
	const dateOnly = plantedOn.slice(0, 10);
	const plantingDate = new Date(`${dateOnly}T00:00:00Z`);
	if (
		Number.isNaN(plantingDate.getTime()) ||
		plantingDate.toISOString().slice(0, 10) !== dateOnly
	)
		return "Belum bisa dihitung";

	const today = new Date(`${treeAgeDateFormatter.format(refDate)}T00:00:00Z`);
	if (plantingDate > today) return "Tanggal tanam belum tiba";

	const currentYear = today.getUTCFullYear();
	const currentMonth = today.getUTCMonth();
	const lastDayOfMonth = new Date(
		Date.UTC(currentYear, currentMonth + 1, 0),
	).getUTCDate();
	const anniversaryDay = Math.min(plantingDate.getUTCDate(), lastDayOfMonth);
	const months =
		(currentYear - plantingDate.getUTCFullYear()) * 12 +
		currentMonth -
		plantingDate.getUTCMonth() -
		Number(today.getUTCDate() < anniversaryDay);
	if (months === 0) {
		const days = (today.getTime() - plantingDate.getTime()) / 86_400_000;
		return `${days} hari`;
	}

	const years = Math.floor(months / 12);
	const remMonths = months % 12;
	if (years === 0) return `${remMonths} bulan`;
	if (remMonths === 0) return `${years} tahun`;
	return `${years} tahun ${remMonths} bulan`;
}

export function canRecordTree(role: AppRole): boolean {
	return (
		role === "admin" || role === "field_officer" || role === "recording_officer"
	);
}

export function canRecordSupplyChain(role: AppRole): boolean {
	return role === "admin" || role === "recording_officer";
}

export function canManageTrees(role: AppRole): boolean {
	return (
		role === "admin" || role === "recording_officer" || role === "supervisor"
	);
}

export function canPrintLabels(role: AppRole): boolean {
	return (
		role === "admin" || role === "recording_officer" || role === "supervisor"
	);
}

export function canManageMasterData(role: AppRole): boolean {
	return role === "admin" || role === "supervisor";
}

export function canVerifyAndCorrect(role: AppRole): boolean {
	return role === "admin" || role === "supervisor";
}

export function canViewRecap(role: AppRole): boolean {
	return role === "admin" || role === "supervisor" || role === "management";
}

export function canManageAssignments(role: AppRole): boolean {
	return role === "admin";
}
