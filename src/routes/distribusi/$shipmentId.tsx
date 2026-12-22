import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { TransactionReviewBadge } from "#/components/features/TransactionReviewBadge";
import { FormPanel } from "#/components/features/FormPanel";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	canRecordSupplyChain,
	canVerifyAndCorrect,
	formatIndonesianDate,
	formatKg,
	formatRupiah,
} from "#/lib/glossary";
import {
	getReceivedPrice,
	getShipmentReceiptVersion,
} from "#/lib/shipment-pricing";
import { getSessionFn } from "#/server/functions/auth";
import { getDistributionFn } from "#/server/functions/distribution";
import { updateShipmentReceivedFn } from "#/server/functions/inventory";

export const Route = createFileRoute("/distribusi/$shipmentId")({
	loader: async ({ params }) => {
		if (!(await getSessionFn())) throw redirect({ to: "/login" });
		return getDistributionFn({ data: params });
	},
	component: DistributionDetail,
});

function DistributionDetail() {
	const {
		session,
		shipment,
		buyerName,
		lines,
		amounts,
		receiptComplete,
		review,
		paymentHold,
		invoices,
	} = Route.useLoaderData();
	const router = useRouter();
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState(false);
	const [edit, setEdit] = useState<{
		shipmentId: string;
		version: string;
	} | null>(null);
	const currentVersion = getShipmentReceiptVersion(lines);
	const formVersion =
		edit?.shipmentId === shipment.id ? edit.version : currentVersion;
	const canEdit =
		!!session.activeRole && canRecordSupplyChain(session.activeRole);
	const editableReceipt =
		canEdit && !invoices.some((invoice) => invoice.fromShipmentReceipt);
	const pending = receiptComplete && !review;

	useEffect(() => {
		if (!pending || saving) return;
		const refresh = () => {
			if (!document.hidden) void router.invalidate().catch(() => {});
		};
		const timer = window.setInterval(refresh, 12000);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [pending, saving, router]);

	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving) return;
		setError(null);
		setNotice(false);
		const data = new FormData(event.currentTarget);
		const items = [];
		for (const line of lines) {
			const kg = data.get("kg-" + line.id);
			const count = data.get("count-" + line.id);
			const price = data.get("price-" + line.id);
			if (!kg) {
				if (count) {
					setError("Isi berat diterima untuk " + line.label + ".");
					return;
				}
				continue;
			}
			if (line.fruitCount != null && !count) {
				setError("Isi jumlah buah diterima untuk " + line.label + ".");
				return;
			}
			const enteredPrice = price ? Number(price) : null;
			items.push({
				shipmentItemId: line.id,
				receivedKg: Number(kg),
				receivedFruitCount: count ? Number(count) : undefined,
				finalPricePerKg:
					enteredPrice === line.quotedPricePerKg ? null : enteredPrice,
			});
		}
		if (!items.length) {
			setError("Isi penerimaan minimal satu baris.");
			return;
		}
		setSaving(true);
		try {
			await updateShipmentReceivedFn({
				data: { shipmentId: shipment.id, expectedVersion: formVersion, items },
			});
			await router.invalidate();
			setEdit(null);
			setNotice(true);
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Penerimaan belum tersimpan.",
			);
		} finally {
			setSaving(false);
		}
	}

	return (
		<WorkspaceShell
			title={shipment.deliveryNoteNo}
			subtitle={buyerName + " · " + formatIndonesianDate(shipment.shippedOn)}
			actions={
				receiptComplete &&
				canEdit &&
				!paymentHold &&
				!invoices.length &&
				lines.some(
					(line) =>
						(line.receivedKg ?? 0) > 0 || (line.receivedFruitCount ?? 0) > 0,
				) && (
					<Link
						to="/penjualan/catat"
						search={{ shipmentId: shipment.id }}
						className="ui-button ui-button--primary"
					>
						Catat pembayaran
					</Link>
				)
			}
		>
			<section
				className="ui-panel ui-form-panel"
				aria-label="Ringkasan surat jalan"
			>
				<div>
					<TransactionReviewBadge
						status={review?.status}
						awaitingReceipt={!receiptComplete}
					/>
				</div>
				<dl className="ui-form-grid">
					<div>
						<dt className="text-meta text-muted">Nilai surat jalan</dt>
						<dd className="font-semibold">
							{amounts.quotedAmount == null
								? "—"
								: formatRupiah(amounts.quotedAmount)}
						</dd>
					</div>
					<div>
						<dt className="text-meta text-muted">Nilai setelah penerimaan</dt>
						<dd className="font-semibold">
							{amounts.receivedAmount == null
								? "—"
								: formatRupiah(amounts.receivedAmount)}
						</dd>
					</div>
				</dl>
				{session.activeRole &&
					canVerifyAndCorrect(session.activeRole) &&
					receiptComplete &&
					shipment.recordedBy !== session.user.id && (
						<Link
							to="/verifikasi/$tableName/$recordId/koreksi"
							params={{ tableName: "shipment", recordId: shipment.id }}
							className="ui-button ui-button--secondary justify-self-start"
						>
							Koreksi surat jalan
						</Link>
					)}
				{invoices.map((invoice) => (
					<Link
						key={invoice.id}
						to="/penjualan/$saleId/pembayaran"
						params={{ saleId: invoice.id }}
						className="ui-button ui-button--secondary justify-self-start"
					>
						Lihat tagihan {invoice.invoiceNo}
					</Link>
				))}
			</section>
			<form
				key={JSON.stringify([shipment.id, formVersion])}
				className="ui-form-stack"
				onChange={() =>
					setEdit((draft) =>
						draft?.shipmentId === shipment.id
							? draft
							: { shipmentId: shipment.id, version: currentVersion },
					)
				}
				onSubmit={save}
			>
				<h2 className="font-semibold">Penerimaan toko</h2>
				{editableReceipt && (
					<p className="text-sm text-muted">
						Isi berat dan jumlah buah yang tiba. Sesuaikan harga per kg jika ada
						kesepakatan baru dengan toko.
					</p>
				)}
				<FormErrorBox message={error} />
				{notice && (
					<output className="ui-panel text-sm">Penerimaan tersimpan.</output>
				)}
				{lines.map((line) => (
					<FormPanel key={line.id} title={line.label} disabled={saving} compact>
						<p className="text-sm text-muted">
							Dikirim {formatKg(line.sentKg, 2)}
							{line.fruitCount != null && <> · {line.fruitCount} buah</>}
							{line.quotedPricePerKg != null && (
								<> · {formatRupiah(line.quotedPricePerKg)}/kg</>
							)}
						</p>
						{editableReceipt ? (
							<div className="ui-form-grid">
								{line.fruitCount != null && (
									<label className="ui-field">
										Buah diterima
										<input
											className="ui-input"
											type="number"
											inputMode="numeric"
											name={"count-" + line.id}
											min={0}
											max={line.fruitCount}
											step={1}
											defaultValue={line.receivedFruitCount ?? ""}
										/>
									</label>
								)}
								<label className="ui-field">
									Berat diterima (kg)
									<input
										className="ui-input"
										type="number"
										inputMode="decimal"
										name={"kg-" + line.id}
										min={0}
										max={line.sentKg}
										step="0.01"
										defaultValue={line.receivedKg ?? ""}
									/>
								</label>
								<label className="ui-field">
									Harga akhir (Rp/kg)
									<input
										className="ui-input"
										type="number"
										inputMode="decimal"
										name={"price-" + line.id}
										min="0.01"
										max="9999999999.99"
										step="0.01"
										defaultValue={getReceivedPrice(line) ?? ""}
									/>
								</label>
							</div>
						) : (
							<p className="text-sm">
								{line.receivedKg == null
									? "Belum diterima"
									: `Diterima ${formatKg(line.receivedKg, 2)}`}
								{line.receivedFruitCount != null && (
									<> · {line.receivedFruitCount} buah</>
								)}
								{getReceivedPrice(line) != null && (
									<> · {formatRupiah(getReceivedPrice(line))}/kg</>
								)}
							</p>
						)}
					</FormPanel>
				))}
				{editableReceipt && (
					<button
						type="submit"
						className="ui-button ui-button--primary sm:justify-self-start"
						disabled={saving}
					>
						{saving ? "Menyimpan…" : "Simpan penerimaan"}
					</button>
				)}
			</form>
		</WorkspaceShell>
	);
}
