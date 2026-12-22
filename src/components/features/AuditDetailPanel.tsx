import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { ArrowUpRight, ChevronDown, History, X } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import {
	AUDIT_ACTIONS,
	type AuditEntry,
	auditEntityLabel,
} from "#/lib/admin-audit";
import {
	PAYMENT_STATUS_LABELS,
	REVIEW_STATUS_LABELS,
	ROLE_LABELS,
} from "#/lib/glossary";
import { getAuditEventFn } from "#/server/functions/admin-audit";

const auditDate = new Intl.DateTimeFormat("id-ID", {
	dateStyle: "medium",
	timeZone: "Asia/Jakarta",
});
const auditTime = new Intl.DateTimeFormat("id-ID", {
	timeStyle: "medium",
	timeZone: "Asia/Jakarta",
});
export function AuditTimestamp({ value }: { value: string }) {
	const date = new Date(value);
	return (
		<time className="audit-timestamp" dateTime={value}>
			<span>{auditDate.format(date)}</span>
			<span>{auditTime.format(date)} WIB</span>
		</time>
	);
}

export function AuditActionBadge({ action }: { action: AuditEntry["action"] }) {
	return (
		<span className="audit-action" data-action={action}>
			{AUDIT_ACTIONS[action]}
		</span>
	);
}

const fields: Record<string, string> = {
	value: "Nilai",
	status: "Status",
	reviewStatus: "Status verifikasi",
	id: "ID",
	code: "Kode",
	name: "Nama",
	type: "Jenis",
	commodity: "Komoditas",
	size_spec: "Spesifikasi ukuran",
	batch_code: "Kode batch",
	delivery_note_no: "Nomor surat jalan",
	invoice_no: "Nomor tagihan",
	planted_on: "Tanggal tanam",
	harvested_on: "Tanggal petik",
	shipped_on: "Tanggal kirim",
	occurred_on: "Tanggal kejadian",
	recorded_at: "Waktu pencatatan",
	recorded_by: "ID pencatat",
	tree_id: "ID pohon",
	farm_id: "ID kebun",
	block_id: "ID blok",
	grade_id: "ID grade",
	warehouse_id: "ID gudang",
	buyer_id: "ID pembeli",
	stock_batch_id: "ID batch",
	shipment_id: "ID surat jalan",
	sale_id: "ID tagihan",
	harvest_dispatch_id: "ID kiriman petik",
	fruit_count: "Jumlah buah",
	received_fruit_count: "Buah diterima",
	weight_kg: "Berat (kg)",
	sent_kg: "Berat dikirim (kg)",
	received_kg: "Berat diterima (kg)",
	quoted_price_per_kg: "Harga awal (Rp/kg)",
	final_price_per_kg: "Harga akhir (Rp/kg)",
	amount: "Nominal (Rp)",
	total_amount: "Total tagihan (Rp)",
	payment_status: "Status pembayaran",
	receipt: "Penerimaan",
	losses: "Catatan susut",
	method: "Metode pembayaran",
};

function fieldLabel(field: string, access: boolean, status: boolean) {
	if (access && field === "value") return status ? "Status akun" : "Peran";
	if (fields[field]) return fields[field];
	const spaced = field.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function AuditValue({
	field,
	value,
	access,
}: {
	field: string;
	value: unknown;
	access: boolean;
}) {
	if (value === undefined) return <span className="text-muted">—</span>;
	if (value === null)
		return (
			<span className="text-muted">
				{access && field === "value" ? "Tanpa penugasan" : "Kosong"}
			</span>
		);
	if (typeof value === "object")
		return <pre>{JSON.stringify(value, null, 2)}</pre>;
	if (typeof value === "boolean") return value ? "Aktif" : "Nonaktif";
	if (access && field === "value" && typeof value === "string")
		return ROLE_LABELS[value as keyof typeof ROLE_LABELS] ?? value;
	if (["reviewStatus", "status"].includes(field) && typeof value === "string")
		return (
			REVIEW_STATUS_LABELS[value as keyof typeof REVIEW_STATUS_LABELS] ?? value
		);
	if (
		["paymentStatus", "payment_status"].includes(field) &&
		typeof value === "string"
	)
		return (
			PAYMENT_STATUS_LABELS[value as keyof typeof PAYMENT_STATUS_LABELS] ??
			value
		);
	return String(value);
}

type DetailResponse = NonNullable<Awaited<ReturnType<typeof getAuditEventFn>>>;
type DetailEntry = DetailResponse["entry"];
function Changes({ entry }: { entry: DetailEntry }) {
	const access = entry.tableName === "admin_access";
	const before: Record<string, unknown> = entry.oldValues;
	const after: Record<string, unknown> = entry.newValues;
	const keys = Array.from(
		new Set([...Object.keys(before), ...Object.keys(after)]),
	).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
	const status =
		typeof before.value === "boolean" || typeof after.value === "boolean";
	return (
		<>
			{keys.length > 0 ? (
				<div className="audit-diff">
					{keys.map((field) => (
						<dl className="audit-diff-row" key={field}>
							<div className="audit-diff-label">
								<dt>Kolom</dt>
								<dd>{fieldLabel(field, access, status)}</dd>
							</div>
							<div className="audit-diff-before">
								<dt>Sebelum</dt>
								<dd>
									<AuditValue
										field={field}
										value={before[field]}
										access={access}
									/>
								</dd>
							</div>
							<div className="audit-diff-after">
								<dt>Sesudah</dt>
								<dd>
									<AuditValue
										field={field}
										value={after[field]}
										access={access}
									/>
								</dd>
							</div>
						</dl>
					))}
				</div>
			) : (
				<p className="ui-empty">Catatan ini tidak memiliki perubahan nilai.</p>
			)}
			<details className="audit-raw">
				<summary>
					<ChevronDown size={16} aria-hidden="true" /> Data asli (JSON)
				</summary>
				<pre>
					{JSON.stringify({ old_values: before, new_values: after }, null, 2)}
				</pre>
			</details>
		</>
	);
}

function DetailContent({
	selected,
	select,
}: {
	selected: AuditEntry;
	select: (entry: AuditEntry) => void;
}) {
	const [detail, setDetail] = useState<DetailResponse>();
	const [missing, setMissing] = useState(false);
	const [error, setError] = useState(false);
	const [request, setRequest] = useState({ id: selected.id, trailPage: 1 });
	const [moreError, setMoreError] = useState(false);
	const [morePending, setMorePending] = useState(false);
	const [trailPage, setTrailPage] = useState(1);
	useEffect(() => {
		let current = true;
		getAuditEventFn({ data: request })
			.then((response) => {
				if (!current) return;
				if (response) setDetail(response);
				else setMissing(true);
			})
			.catch(() => {
				if (current) setError(true);
			});
		return () => {
			current = false;
		};
	}, [request]);

	async function loadMore() {
		setMorePending(true);
		setMoreError(false);
		try {
			const response = await getAuditEventFn({
				data: { id: selected.id, trailPage: trailPage + 1 },
			});
			if (!response) throw new Error("Audit entry unavailable");
			setDetail((prev) => {
				if (!prev) return response;
				const seen = new Set(prev.trail.map((row) => row.id));
				return {
					...response,
					trail: [
						...prev.trail,
						...response.trail.filter((row) => !seen.has(row.id)),
					],
				};
			});
			setTrailPage((page) => page + 1);
		} catch {
			setMoreError(true);
		} finally {
			setMorePending(false);
		}
	}

	if (missing) return <p className="ui-empty">Catatan ini tidak tersedia.</p>;
	if (error)
		return (
			<div className="audit-message">
				<p role="alert">Detail belum bisa dimuat. Periksa koneksi Anda.</p>
				<button
					type="button"
					className="ui-button ui-button--secondary"
					onClick={() => {
						setError(false);
						setRequest({ id: selected.id, trailPage: 1 });
					}}
				>
					Coba lagi
				</button>
			</div>
		);
	if (!detail) return <output className="audit-message">Memuat detail…</output>;
	const { entry } = detail;
	const farmName = entry.newValues.farmName ?? entry.oldValues.farmName;
	const email = entry.newValues.targetEmail ?? entry.oldValues.targetEmail;
	return (
		<Tabs.Root defaultValue="change" className="audit-detail">
			<dl className="audit-detail-meta">
				<div>
					<dt>Waktu</dt>
					<dd>
						<AuditTimestamp value={entry.changedAt} />
					</dd>
				</div>
				<div>
					<dt>Diubah oleh</dt>
					<dd>
						{entry.actor}
						<code>{entry.actorId}</code>
					</dd>
				</div>
				<div>
					<dt>Data terdampak</dt>
					<dd>
						{auditEntityLabel(entry.tableName)}
						{entry.target && <strong>{entry.target}</strong>}
						{typeof email === "string" && <span>{email}</span>}
						{typeof farmName === "string" && <span>{farmName}</span>}
					</dd>
				</div>
				<div>
					<dt>ID data</dt>
					<dd>
						<code>{entry.recordId}</code>
					</dd>
				</div>
				<div>
					<dt>ID audit</dt>
					<dd>
						<code>{entry.id}</code>
					</dd>
				</div>
				<div>
					<dt>Tabel database</dt>
					<dd>
						<code>{entry.tableName}</code>
					</dd>
				</div>
			</dl>
			<Tabs.List aria-label="Informasi audit" className="audit-detail-tabs">
				<Tabs.Tab value="change">Sebelum & sesudah</Tabs.Tab>
				<Tabs.Tab value="trail">Audit trail</Tabs.Tab>
			</Tabs.List>
			<Tabs.Panel value="change" className="audit-detail-tab">
				<Changes entry={entry} />
			</Tabs.Panel>
			<Tabs.Panel value="trail" className="audit-detail-tab">
				<p className="audit-trail-caption">
					{entry.tableName === "admin_access"
						? "Kronologi perubahan akses akun ini."
						: "Kronologi perubahan untuk data yang sama."}{" "}
					Urutan terbaru lebih dahulu.
				</p>
				<ol className="audit-trail">
					{detail.trail.map((row) => (
						<li key={row.id} data-current={row.id === entry.id || undefined}>
							<div>
								<AuditActionBadge action={row.action} />
								<AuditTimestamp value={row.changedAt} />
							</div>
							<strong>{row.reason}</strong>
							<span>
								{row.actor}
								{row.id === entry.id && " · Sedang dilihat"}
							</span>
							{row.id !== entry.id && (
								<button
									type="button"
									className="audit-trail-open"
									onClick={() => select(row)}
								>
									Buka catatan <ArrowUpRight size={14} aria-hidden="true" />
								</button>
							)}
						</li>
					))}
				</ol>
				{moreError && (
					<p role="alert" className="text-error">
						Riwayat berikutnya belum bisa dimuat.
					</p>
				)}
				{detail.hasMore && (
					<button
						type="button"
						className="ui-button ui-button--secondary"
						disabled={morePending}
						onClick={() => void loadMore()}
					>
						{morePending ? "Memuat…" : "Muat riwayat berikutnya"}
					</button>
				)}
			</Tabs.Panel>
		</Tabs.Root>
	);
}

export function AuditDetailPanel({
	open,
	close,
	selected,
	select,
	returnFocus,
}: {
	open: boolean;
	close: () => void;
	selected: AuditEntry | null;
	select: (entry: AuditEntry) => void;
	returnFocus: RefObject<HTMLButtonElement | null>;
}) {
	const [pane, setPane] = useState<HTMLDivElement | null>(null);
	useEffect(() => {
		if (selected) pane?.scrollTo({ top: 0 });
	}, [selected, pane]);
	return (
		<Dialog.Root
			open={open}
			onOpenChange={(value) => {
				if (!value) close();
			}}
		>
			<Dialog.Portal>
				<Dialog.Backdrop className="ui-dialog-backdrop" />
				<Dialog.Viewport className="audit-drawer-viewport">
					<Dialog.Popup
						finalFocus={returnFocus}
						className="audit-drawer ui-dialog-panel"
					>
						{selected && (
							<>
								<header className="audit-drawer-heading">
									<div className="audit-drawer-icon">
										<History size={20} aria-hidden="true" />
									</div>
									<div>
										<Dialog.Title>Detail audit</Dialog.Title>
									</div>
									<Dialog.Close
										className="ui-button ui-button--secondary audit-icon-button"
										aria-label="Tutup detail audit"
									>
										<X size={20} aria-hidden="true" />
									</Dialog.Close>
								</header>
								<div className="audit-drawer-body" ref={setPane}>
									<AuditActionBadge action={selected.action} />
									<Dialog.Description className="audit-drawer-reason">
										{selected.reason}
									</Dialog.Description>
									<DetailContent
										key={selected.id}
										selected={selected}
										select={select}
									/>
								</div>
							</>
						)}
					</Dialog.Popup>
				</Dialog.Viewport>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
