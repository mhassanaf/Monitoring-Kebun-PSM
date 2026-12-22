import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ChevronRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import type { PaymentStatus, ReviewStatus } from "#/db/types";
import {
	canRecordSupplyChain,
	formatIndonesianDate,
	formatKg,
	formatRupiah,
	PAYMENT_STATUS_LABELS,
} from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import { listSalesFn } from "#/server/functions/sales";

export const Route = createFileRoute("/penjualan/")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await listSalesFn();
	},
	component: SalesListPage,
});

type SaleFilter = "all" | PaymentStatus;

function PaymentReviewNote({ status }: { status: ReviewStatus | null }) {
	if (status === "rejected")
		return <span className="text-error">Tagihan ditolak</span>;
	return status ? "Verifikasi selesai" : "Menunggu verifikasi";
}

function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
	return (
		<span
			className={
				status === "paid" ? "ui-status ui-status--positive" : "ui-status"
			}
		>
			{PAYMENT_STATUS_LABELS[status]}
		</span>
	);
}

function SalesListPage() {
	const { session, sales } = Route.useLoaderData();
	const [filter, setFilter] = useState<SaleFilter>("all");
	const canAdd = session.activeRole
		? canRecordSupplyChain(session.activeRole)
		: false;

	const filtered = useMemo(() => {
		if (filter === "all") return sales;
		return sales.filter((s) => s.paymentStatus === filter);
	}, [sales, filter]);

	return (
		<WorkspaceShell
			title="Pembayaran"
			subtitle="Lihat faktur, status verifikasi, dan pembayaran dari toko."
			actions={
				canAdd && (
					<Link to="/penjualan/catat" className="ui-button ui-button--primary">
						<Plus size={18} aria-hidden="true" />
						Catat pembayaran
					</Link>
				)
			}
		>
			<section
				className="flex flex-wrap items-center justify-between gap-3"
				aria-label="Filter pembayaran"
			>
				<div className="flex flex-wrap gap-2">
					{(["all", "unpaid", "partial", "paid"] as const).map((status) => (
						<button
							type="button"
							key={status}
							aria-pressed={filter === status}
							className="ui-filter"
							onClick={() => setFilter(status)}
						>
							{status === "all" ? "Semua" : PAYMENT_STATUS_LABELS[status]}
						</button>
					))}
				</div>
				<p className="text-sm text-muted" aria-live="polite">
					{filtered.length} faktur
				</p>
			</section>
			<DataTable
				caption="Daftar tagihan dan pembayaran"
				mobileLayout="rows"
				columns={[
					{ label: "Faktur", width: "23%" },
					{ label: "Pembeli", width: "22%" },
					{ label: "Tanggal", width: "14%" },
					{ label: "Berat", numeric: true, width: "10%" },
					{ label: "Total", numeric: true, width: "14%" },
					{ label: "Status", width: "17%" },
				]}
				emptyMessage="Belum ada transaksi untuk filter ini."
				mobileCards={filtered.map((sale) => (
					<DataCard
						key={sale.id}
						title={
							<Link
								className="data-card-link"
								to="/penjualan/$saleId/pembayaran"
								params={{ saleId: sale.id }}
							>
								{sale.invoiceNo}
								<ChevronRight size={16} aria-hidden="true" />
							</Link>
						}
						subtitle={
							<>
								{sale.buyerName} · {formatIndonesianDate(sale.soldOn)}
							</>
						}
						action={<PaymentStatusBadge status={sale.paymentStatus} />}
						facts={[
							{ label: "Total faktur", value: formatRupiah(sale.totalAmount) },
							{ label: "Berat", value: formatKg(sale.totalKg) },
						]}
						note={<PaymentReviewNote status={sale.reviewStatus} />}
					/>
				))}
				rows={filtered.map((sale) => ({
					id: sale.id,
					cells: [
						<Link
							key="invoice"
							className="data-table-link"
							to="/penjualan/$saleId/pembayaran"
							params={{ saleId: sale.id }}
						>
							{sale.invoiceNo}
							<ChevronRight size={16} aria-hidden="true" />
						</Link>,
						sale.buyerName,
						formatIndonesianDate(sale.soldOn),
						formatKg(sale.totalKg),
						formatRupiah(sale.totalAmount),
						<span key="status">
							<PaymentStatusBadge status={sale.paymentStatus} />
							<span className="data-table-meta">
								<PaymentReviewNote status={sale.reviewStatus} />
							</span>
						</span>,
					],
				}))}
			/>
		</WorkspaceShell>
	);
}
