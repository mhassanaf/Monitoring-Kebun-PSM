import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { formatIndonesianDate, TABLE_LABELS } from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import {
	approveRecordFn,
	listVerificationQueueFn,
	rejectRecordFn,
	type VerificationQueueItem,
} from "#/server/functions/verification";

export const Route = createFileRoute("/verifikasi/")({
	validateSearch: (search): { finished?: boolean } =>
		search.finished === true ? { finished: true } : {},
	loaderDeps: ({ search }) => ({ finished: search.finished === true }),
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await listVerificationQueueFn({ data: deps });
	},
	component: VerificationQueuePage,
});

type ReviewTable = VerificationQueueItem["tableName"];
type CategoryFilter = "all" | ReviewTable;

const FILTER_OPTIONS: { key: CategoryFilter; label: string }[] = [
	{ key: "all", label: "Semua" },
	{ key: "stock_batch", label: "Stok" },
	{ key: "shipment", label: "Distribusi" },
	{ key: "sale", label: "Tagihan" },
	{ key: "payment", label: "Pembayaran" },
];

function VerificationQueuePage() {
	const { queue } = Route.useLoaderData();
	const { finished } = Route.useSearch();
	const router = useRouter();
	const [filter, setFilter] = useState<CategoryFilter>("all");
	const [error, setError] = useState<string | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);
	const [rejectingId, setRejectingId] = useState<string | null>(null);
	const [reason, setReason] = useState("");
	const reasonField = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		if (rejectingId) reasonField.current?.focus();
	}, [rejectingId]);

	const filtered = useMemo(() => {
		if (filter === "all") return queue;
		return queue.filter((q) => q.tableName === filter);
	}, [queue, filter]);

	async function decide(item: (typeof queue)[number], reject: boolean) {
		if (busyId) return;
		setError(null);
		setBusyId(item.recordId);
		const data = {
			tableName: item.tableName,
			recordId: item.recordId,
			expectedVersion: item.expectedVersion,
		};
		try {
			if (reject) await rejectRecordFn({ data: { ...data, reason } });
			else await approveRecordFn({ data });
			await router.invalidate();
			setRejectingId(null);
			setReason("");
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Keputusan belum tersimpan.",
			);
		} finally {
			setBusyId(null);
		}
	}

	return (
		<WorkspaceShell
			title="Verifikasi"
			subtitle={
				finished
					? `${queue.length} catatan selesai diperiksa`
					: `${queue.length} catatan perlu diperiksa`
			}
			backTo="/"
		>
			<nav className="flex flex-wrap gap-2" aria-label="Status catatan">
				<Link
					to="/verifikasi"
					search={{}}
					aria-current={finished ? undefined : "page"}
					className={
						finished
							? "ui-button ui-button--secondary"
							: "ui-button ui-button--primary"
					}
				>
					Perlu diperiksa
				</Link>
				<Link
					to="/verifikasi"
					search={{ finished: true }}
					aria-current={finished ? "page" : undefined}
					className={
						finished
							? "ui-button ui-button--primary"
							: "ui-button ui-button--secondary"
					}
				>
					Selesai
				</Link>
			</nav>
			<FormErrorBox message={error} focusOnError />

			<fieldset
				className="flex flex-wrap gap-2"
				aria-label="Kategori verifikasi"
			>
				{FILTER_OPTIONS.map((opt) => (
					<button
						key={opt.key}
						type="button"
						aria-pressed={filter === opt.key}
						onClick={() => setFilter(opt.key)}
						className="ui-filter"
					>
						{opt.label}
					</button>
				))}
			</fieldset>

			<div className="ui-record-grid verification-records">
				{filtered.map((item) => (
					<div
						key={`${item.tableName}-${item.recordId}`}
						className="ui-panel flex min-w-0 flex-col justify-between gap-3 wrap-anywhere"
					>
						<div>
							<p className="text-meta font-semibold text-muted">
								{item.tableName === "shipment"
									? item.subtitle
									: TABLE_LABELS[item.tableName]}
							</p>
							<h2 className="text-base font-semibold text-ink leading-snug mt-0.5">
								{item.title}
							</h2>
							<p className="text-meta font-normal text-muted mt-1 leading-snug">
								Kejadian {formatIndonesianDate(item.occurredOn)} · Diinput{" "}
								{formatIndonesianDate(item.recordedAt)} oleh{" "}
								{item.recordedByName}
							</p>
						</div>

						{item.rejectionReason && (
							<div className="ui-alert ui-alert--error">
								<p>
									<strong>Ditolak</strong> · {item.rejectionReason}
								</p>
							</div>
						)}
						{item.awaitingReceipt && (
							<p className="text-sm text-muted">
								Verifikasi dan koreksi tersedia setelah penerimaan semua grade
								tercatat.
							</p>
						)}
						{item.isOwnRecord ? (
							<p className="ui-alert ui-alert--pending">
								Catatan Anda perlu diperiksa oleh akun lain.
							</p>
						) : rejectingId === item.recordId ? (
							<form
								className="ui-form-fields ui-form-enter"
								onSubmit={(event) => {
									event.preventDefault();
									void decide(item, true);
								}}
							>
								<label className="ui-field">
									Alasan penolakan
									<textarea
										ref={reasonField}
										className="ui-input"
										rows={3}
										required
										minLength={3}
										maxLength={300}
										value={reason}
										onChange={(event) => setReason(event.target.value)}
									/>
								</label>
								<p className="text-sm text-muted">
									Penolakan menahan transaksi lanjutan terkait. Data yang sudah
									tercatat tetap tersimpan.
								</p>
								<div className="flex flex-wrap gap-2">
									<button
										type="submit"
										className="ui-button ui-button--danger"
										disabled={busyId !== null || reason.trim().length < 3}
									>
										{busyId ? "Menyimpan…" : "Konfirmasi tolak"}
									</button>
									<button
										type="button"
										className="ui-button ui-button--secondary"
										disabled={busyId !== null}
										onClick={() => setRejectingId(null)}
									>
										Batal
									</button>
								</div>
							</form>
						) : (
							<div className="flex flex-wrap gap-2 pt-1">
								{!item.awaitingReceipt && (
									<>
										{!finished && (
											<button
												type="button"
												disabled={busyId !== null}
												onClick={() => void decide(item, false)}
												className="ui-button ui-button--primary"
											>
												{item.rejectionReason
													? "Verifikasi ulang"
													: "Verifikasi"}
											</button>
										)}
										<Link
											to="/verifikasi/$tableName/$recordId/koreksi"
											params={{
												tableName: item.tableName,
												recordId: item.recordId,
											}}
											className="ui-button ui-button--secondary"
										>
											Koreksi
										</Link>
									</>
								)}
								<button
									type="button"
									disabled={busyId !== null}
									onClick={() => {
										setError(null);
										setReason("");
										setRejectingId(item.recordId);
									}}
									className="ui-button ui-button--secondary"
								>
									{item.rejectionReason ? "Ubah alasan" : "Tolak"}
								</button>
							</div>
						)}
					</div>
				))}

				{filtered.length === 0 && (
					<div className="col-span-full ui-empty text-sm">
						{finished
							? "Belum ada catatan yang selesai diperiksa pada kategori ini."
							: "Tidak ada catatan yang perlu diperiksa pada kategori ini."}
					</div>
				)}
			</div>
		</WorkspaceShell>
	);
}
