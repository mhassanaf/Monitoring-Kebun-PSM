import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ChevronRight, Search, Truck } from "lucide-react";
import { z } from "zod";
import { TransactionReviewBadge } from "#/components/features/TransactionReviewBadge";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	canRecordSupplyChain,
	formatIndonesianDate,
	formatKg,
} from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import { listDistributionsFn } from "#/server/functions/distribution";

export const Route = createFileRoute("/distribusi/")({
	validateSearch: z.object({
		q: z.string().max(100).catch("").default(""),
		batchId: z.string().optional(),
		page: z.coerce.number().int().min(1).catch(1).default(1),
	}),
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		if (!(await getSessionFn())) throw redirect({ to: "/login" });
		return listDistributionsFn({ data: deps });
	},
	component: DistributionPage,
});

type DistributionRow = Awaited<
	ReturnType<typeof listDistributionsFn>
>["rows"][number];

function deliveryLink(row: DistributionRow, mobile = false) {
	return (
		<Link
			to="/distribusi/$shipmentId"
			params={{ shipmentId: row.id }}
			className={mobile ? "data-card-link" : "data-table-link"}
		>
			{row.deliveryNoteNo}
			<ChevronRight size={16} aria-hidden="true" />
		</Link>
	);
}

function DistributionPage() {
	const { session, rows, total, page, pages } = Route.useLoaderData();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<WorkspaceShell
			title="Distribusi"
			subtitle="Kelola surat jalan dan penerimaan toko."
			actions={
				session.activeRole &&
				canRecordSupplyChain(session.activeRole) && (
					<Link
						to="/distribusi/catat"
						search={{ batchId: search.batchId }}
						className="ui-button ui-button--primary"
					>
						<Truck size={18} aria-hidden="true" /> Catat distribusi
					</Link>
				)
			}
		>
			<form
				className="ui-panel stock-filters"
				key={search.q}
				onSubmit={(event) => {
					event.preventDefault();
					const q = String(
						new FormData(event.currentTarget).get("q") ?? "",
					).trim();
					void navigate({ search: { ...search, q, page: 1 } });
				}}
			>
				<label className="ui-field">
					Cari pengiriman
					<span className="ui-search">
						<Search size={17} aria-hidden="true" />
						<input
							className="ui-input"
							type="search"
							name="q"
							maxLength={100}
							placeholder="Nomor surat jalan atau toko"
							defaultValue={search.q}
						/>
					</span>
				</label>
				<button className="ui-button ui-button--secondary" type="submit">
					Cari
				</button>
				{search.batchId && (
					<Link to="/distribusi" className="ui-button ui-button--secondary">
						Semua batch
					</Link>
				)}
			</form>
			<p className="text-sm text-muted">{total} surat jalan</p>
			{rows.length ? (
				<DataTable
					caption="Daftar surat jalan"
					mobileLayout="rows"
					mobileCards={rows.map((row) => (
						<DataCard
							key={row.id}
							title={deliveryLink(row, true)}
							subtitle={row.buyerName}
							action={
								<TransactionReviewBadge
									status={row.reviewStatus}
									awaitingReceipt={!row.receiptComplete}
								/>
							}
							facts={[
								{
									label: "Tanggal kirim",
									value: formatIndonesianDate(row.shippedOn),
								},
								{ label: "Berat kirim", value: formatKg(row.sentKg, 2) },
							]}
							note={row.entryLabel}
						/>
					))}
					columns={[
						{ label: "Surat jalan", width: "20%" },
						{ label: "Toko" },
						{ label: "Tanggal kirim", width: "17%" },
						{ label: "Berat kirim", numeric: true, width: "15%" },
						{ label: "Status", width: "22%" },
					]}
					rows={rows.map((row) => ({
						id: row.id,
						cells: [
							<span key="delivery">
								{deliveryLink(row)}
								{row.entryLabel && (
									<span className="data-table-meta">{row.entryLabel}</span>
								)}
							</span>,
							row.buyerName,
							formatIndonesianDate(row.shippedOn),
							formatKg(row.sentKg, 2),
							<TransactionReviewBadge
								key="status"
								status={row.reviewStatus}
								awaitingReceipt={!row.receiptComplete}
							/>,
						],
					}))}
				/>
			) : (
				<p className="ui-empty">Belum ada surat jalan yang cocok.</p>
			)}
			{pages > 1 && (
				<nav
					aria-label="Halaman surat jalan"
					className="flex flex-wrap items-center gap-2"
				>
					{page > 1 && (
						<Link
							to="/distribusi"
							search={{ ...search, page: page - 1 }}
							className="ui-button ui-button--secondary"
						>
							Sebelumnya
						</Link>
					)}
					<span className="text-sm">
						Halaman {page} dari {pages}
					</span>
					{page < pages && (
						<Link
							to="/distribusi"
							search={{ ...search, page: page + 1 }}
							className="ui-button ui-button--secondary"
						>
							Berikutnya
						</Link>
					)}
				</nav>
			)}
		</WorkspaceShell>
	);
}
