import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	correctionInputSchema,
	supplyChainReviewTableSchema,
} from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	getRecordForCorrectionFn,
	submitCorrectionFn,
} from "#/server/functions/verification";

export const Route = createFileRoute(
	"/verifikasi/$tableName/$recordId/koreksi",
)({
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		const tableName = supplyChainReviewTableSchema.safeParse(params.tableName);
		if (!tableName.success) throw redirect({ to: "/verifikasi" });
		return await getRecordForCorrectionFn({
			data: {
				tableName: tableName.data,
				recordId: params.recordId,
			},
		});
	},
	component: () => {
		const { recordId } = Route.useParams();
		return <CorrectRecordPage key={recordId} />;
	},
});

function CorrectRecordPage() {
	const data = Route.useLoaderData();
	const { tableName, recordId, subtitle, fields, rejectionReason } = data;
	const quantitiesLocked = "quantitiesLocked" in data && data.quantitiesLocked;
	const [expectedVersion] = useState(data.expectedVersion);
	const priceLocked = "priceLocked" in data && data.priceLocked;
	const isLocked = (key: string) =>
		key.startsWith("finalPricePerKg:") ? priceLocked : quantitiesLocked;
	const router = useRouter();

	const [drafts, setDrafts] = useState<Record<string, string>>(() => {
		const init: Record<string, string> = {};
		for (const f of fields) {
			init[f.key] = String(f.oldValue);
		}
		return init;
	});
	const [reason, setReason] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	const handleSubmit = async (e?: React.FormEvent) => {
		if (e) e.preventDefault();
		if (saving) return;
		setError(null);

		const newValues: Record<string, number> = {};
		for (const f of fields) {
			if (isLocked(f.key) || drafts[f.key] === String(f.oldValue)) continue;
			const val = Number(drafts[f.key]);
			if (drafts[f.key]?.trim() === "") {
				setError("Isi nilai baru untuk " + f.label + ".");
				return;
			}
			if (val === f.oldValue) continue;
			if (Number.isNaN(val) || val < 0) {
				setError(`${f.label} harus berupa angka yang valid.`);
				return;
			}
			newValues[f.key] = val;
		}

		if (!Object.keys(newValues).length) {
			setError(
				"Ubah setidaknya satu nilai atau pilih Verifikasi jika datanya sudah benar.",
			);
			return;
		}
		const parsed = correctionInputSchema.safeParse({
			tableName,
			recordId,
			reason,
			newValues,
		});

		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Isian koreksi belum valid.");
			return;
		}

		setSaving(true);
		try {
			await submitCorrectionFn({
				data: { ...parsed.data, expectedVersion, newValues },
			});
			await router.navigate({ to: "/verifikasi" });
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menyimpan koreksi.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<WorkspaceShell
			title="Koreksi data"
			subtitle={subtitle}
			backTo="/verifikasi"
			footer={
				<button
					type="submit"
					form="correction-record"
					disabled={saving}
					className="ui-button ui-button--primary w-full"
				>
					{saving ? "Menyimpan..." : "Simpan koreksi"}
				</button>
			}
		>
			<FormErrorBox message={error} focusOnError />
			{rejectionReason && (
				<p className="ui-alert ui-alert--error">
					<strong>Ditolak</strong> · {rejectionReason}
				</p>
			)}
			{quantitiesLocked && (
				<p className="ui-alert ui-alert--pending">
					Jumlah kirim dan terima terkunci karena sudah menjadi dasar tagihan.{" "}
					{priceLocked
						? "Untuk surat jalan lama ini, koreksi nilai di tagihan yang terpisah."
						: "Perubahan harga yang valid akan memperbarui tagihan."}
				</p>
			)}
			{tableName === "payment" && rejectionReason && (
				<p className="text-sm text-muted">
					Isi 0 jika pembayaran yang ditolak ternyata tidak pernah diterima.
				</p>
			)}

			<form
				id="correction-record"
				onSubmit={handleSubmit}
				className="ui-panel ui-form-panel"
			>
				{fields.map((f) => (
					<div key={f.key} className="ui-form-grid">
						<div className="ui-field">
							<label htmlFor={`old-${f.key}`}>
								Nilai lama ({f.label} · {f.unit})
							</label>
							<input
								id={`old-${f.key}`}
								type="text"
								readOnly
								tabIndex={-1}
								value={String(f.oldValue)}
								className="ui-input w-full cursor-default"
							/>
						</div>
						<div className="ui-field">
							<label htmlFor={`new-${f.key}`}>
								Nilai baru ({f.label} · {f.unit})
							</label>
							<input
								id={`new-${f.key}`}
								type={f.type}
								step={f.unit === "buah" ? 1 : 0.01}
								min={0}
								disabled={isLocked(f.key)}
								value={drafts[f.key] ?? ""}
								onChange={(e) =>
									setDrafts((prev) => ({ ...prev, [f.key]: e.target.value }))
								}
								placeholder="Masukkan nilai baru"
								className="ui-input w-full"
							/>
						</div>
					</div>
				))}

				<div className="ui-field">
					<label htmlFor="reason">Alasan koreksi</label>
					<textarea
						id="reason"
						rows={3}
						value={reason}
						onChange={(e) => setReason(e.target.value)}
						placeholder="Tuliskan alasan perubahan data"
						className="ui-input resize-y"
					/>
				</div>

				<p className="text-meta font-normal text-muted leading-[18px]">
					Koreksi tercatat di jejak perubahan: nama, waktu, nilai lama, nilai
					baru.
				</p>
			</form>
		</WorkspaceShell>
	);
}
