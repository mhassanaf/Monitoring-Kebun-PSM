import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ChevronRight, PackagePlus, Search, Warehouse } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	canRecordSupplyChain,
	formatIndonesianDate,
	formatKg,
	REVIEW_STATUS_LABELS,
} from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import { listStockIntakesFn } from "#/server/functions/inventory";

export const Route = createFileRoute("/stok/")({
	validateSearch: z.object({
		q: z.string().max(100).catch("").default(""),
		status: z.enum(["open", "closed", "all"]).catch("open").default("open"),
		page: z.coerce.number().int().min(1).catch(1).default(1),
	}),
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await listStockIntakesFn({ data: deps });
	},
	component: StockListPage,
});

function StockListPage() {
	const { session, intakes, total, page, pages } = Route.useLoaderData();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const [draft, setDraft] = useState({ key: search.q, value: search.q });
	const query = draft.key === search.q ? draft.value : search.q;
	const apply = (patch: Partial<typeof search>) =>
		navigate({ search: { ...search, q: query.trim(), page: 1, ...patch } });
	const canAdd = session.activeRole
		? canRecordSupplyChain(session.activeRole)
		: false;

	return (
		<WorkspaceShell
			title="Stok gudang"
			subtitle="Lihat saldo per kiriman dan rincian stok tiap grade."
			actions={
				canAdd && (
					<Link to="/stok/catat" className="ui-button ui-button--primary">
						<PackagePlus size={18} aria-hidden="true" />
						Terima kiriman
					</Link>
				)
			}
		>
			<form
				className="ui-panel stock-filters"
				aria-label="Pencarian stok"
				onSubmit={(event) => {
					event.preventDefault();
					void apply({});
				}}
			>
				<label className="ui-field">
					Cari stok
					<span className="ui-search">
						<Search size={17} aria-hidden="true" />
						<input
							type="search"
							maxLength={100}
							className="ui-input"
							placeholder="Kode kiriman atau batch"
							value={query}
							onChange={(event) =>
								setDraft({ key: search.q, value: event.target.value })
							}
						/>
					</span>
				</label>
				<label className="ui-field">
					Status stok
					<select
						className="ui-input"
						value={search.status}
						onChange={(event) =>
							void apply({ status: event.target.value as typeof search.status })
						}
					>
						<option value="open">Berjalan</option>
						<option value="closed">Selesai</option>
						<option value="all">Semua status</option>
					</select>
				</label>
				<button type="submit" className="ui-button ui-button--secondary">
					Cari
				</button>
			</form>
			<section className="grid gap-3" aria-labelledby="stock-intakes-heading">
				<div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
					<h2 className="font-semibold" id="stock-intakes-heading">
						Daftar stok per kiriman
					</h2>
					<p className="text-sm text-muted" aria-live="polite">
						{total} kelompok stok
					</p>
				</div>
				{total === 0 ? (
					<div className="ui-empty">
						<Warehouse
							className="mb-2 text-primary"
							size={22}
							aria-hidden="true"
						/>
						<h3>Tidak ada stok yang cocok</h3>
						<p className="text-sm">Ubah kata kunci atau pilih semua status.</p>
						<button
							type="button"
							className="ui-button ui-button--secondary mt-3"
							onClick={() => {
								setDraft({ key: search.q, value: "" });
								void apply({ q: "", status: "all" });
							}}
						>
							Reset pencarian
						</button>
					</div>
				) : (
					<div className="grid gap-2">
						{intakes.map((intake) => (
							<StockIntakeCard
								key={intake.id}
								intake={intake}
								expanded={intakes.length === 1}
							/>
						))}
					</div>
				)}
				{pages > 1 && (
					<nav
						className="flex flex-wrap items-center justify-between gap-2 text-sm"
						aria-label="Halaman stok"
					>
						<button
							type="button"
							className="ui-button ui-button--secondary"
							disabled={page === 1}
							onClick={() => void apply({ page: page - 1, q: search.q })}
						>
							Sebelumnya
						</button>
						<span className="text-muted">
							Halaman {page} dari {pages}
						</span>
						<button
							type="button"
							className="ui-button ui-button--secondary"
							disabled={page === pages}
							onClick={() => void apply({ page: page + 1, q: search.q })}
						>
							Berikutnya
						</button>
					</nav>
				)}
			</section>
		</WorkspaceShell>
	);
}

type StockIntake = Awaited<
	ReturnType<typeof listStockIntakesFn>
>["intakes"][number];

function StockIntakeCard({
	intake,
	expanded,
}: {
	intake: StockIntake;
	expanded: boolean;
}) {
	const grades = [...new Set(intake.batches.map((batch) => batch.gradeName))];
	const gradeSummary = [
		...grades.slice(0, 3),
		grades.length > 3 ? "+" + (grades.length - 3) + " grade" : "",
	]
		.filter(Boolean)
		.join(" · ");
	const gradeLink = (batch: StockIntake["batches"][number], mobile = false) => (
		<Link
			className={mobile ? "data-card-link" : "data-table-link"}
			to="/stok/$batchId"
			params={{ batchId: batch.id }}
		>
			{batch.gradeName}
			<ChevronRight size={16} aria-hidden="true" />
		</Link>
	);
	const reviewLabel = (batch: StockIntake["batches"][number]) =>
		batch.reviewStatus
			? REVIEW_STATUS_LABELS[batch.reviewStatus]
			: "Menunggu verifikasi";

	return (
		<details className="ui-disclosure stock-intake" open={expanded}>
			<summary className="stock-intake-summary">
				<span className="grid min-w-0 gap-1">
					<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<strong>{intake.code}</strong>
						<span
							className={
								intake.isClosed ? "ui-status ui-status--positive" : "ui-status"
							}
						>
							{intake.isClosed ? "Selesai" : "Berjalan"}
						</span>
						{intake.batches.some(
							(batch) => batch.reviewStatus === "rejected",
						) && (
							<span className="ui-status ui-status--error">
								Ada grade ditolak
							</span>
						)}
					</span>
					<span className="text-sm text-muted">{gradeSummary}</span>
					<span className="text-meta text-muted">
						{intake.warehouseLabel} · Petik{" "}
						{formatIndonesianDate(intake.harvestedOn)}
						{!intake.hasIntake && " · Batch mandiri"}
					</span>
				</span>
				<span className="stock-intake-balance">
					<span className="text-meta text-muted">Sisa gudang</span>
					<strong className="tabular-nums">
						{formatKg(intake.remainingKg)}
					</strong>
				</span>
			</summary>
			<div className="stock-intake-details">
				<DataTable
					caption={"Rincian grade " + intake.code}
					layout="metrics"
					mobileLayout="rows"
					columns={[
						{ label: "Grade dan kode batch" },
						{ label: "Stok awal", numeric: true },
						{ label: "Sisa gudang", numeric: true },
						{ label: "Status grade" },
					]}
					rows={intake.batches.map((batch) => ({
						id: batch.id,
						cells: [
							<span key="grade">
								{gradeLink(batch)}
								<span className="data-table-meta">{batch.code}</span>
							</span>,
							formatKg(batch.weightKg),
							<strong key="balance">{formatKg(batch.remainingKg)}</strong>,
							<span key="status">
								{batch.isClosed ? "Selesai" : "Berjalan"}
								<span className="data-table-meta">{reviewLabel(batch)}</span>
							</span>,
						],
					}))}
					mobileCards={intake.batches.map((batch) => (
						<DataCard
							key={batch.id}
							title={gradeLink(batch, true)}
							subtitle={batch.code}
							action={
								<span
									className={
										batch.isClosed
											? "ui-status ui-status--positive"
											: "ui-status"
									}
								>
									{batch.isClosed ? "Selesai" : "Berjalan"}
								</span>
							}
							facts={[
								{ label: "Stok awal", value: formatKg(batch.weightKg) },
								{ label: "Sisa gudang", value: formatKg(batch.remainingKg) },
							]}
							note={reviewLabel(batch)}
						/>
					))}
				/>
			</div>
		</details>
	);
}
