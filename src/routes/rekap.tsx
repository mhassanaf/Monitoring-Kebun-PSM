import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { Check, ChevronDown, Download } from "lucide-react";
import { useId, useState } from "react";
import { z } from "zod";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { LossDetails, type LossView } from "#/components/features/LossDetails";
import { RecapOverview } from "#/components/features/RecapOverview";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { formatAuditValues } from "#/lib/audit-values";
import {
	formatIndonesianDate,
	formatIndonesianMonth,
	formatIndonesianNumber,
	formatKg,
	PHASE_LABELS,
	PHASE_ORDER,
} from "#/lib/glossary";
import { visibleRecapLossStages } from "#/lib/recap-loss-stages";
import { getSessionFn } from "#/server/functions/auth";
import { getRecapFn } from "#/server/functions/recap";

export const Route = createFileRoute("/rekap")({
	validateSearch: z.object({
		blockId: z.string().default("all"),
		phase: z.string().default("all"),
		recorderId: z.string().optional(),
		treeQuery: z.string().max(80).optional(),
		tab: z
			.enum(["ringkasan", "pohon", "susut", "audit"])
			.optional()
			.catch(undefined),
		month: z.string().default("all"),
		closedOnly: z.boolean().default(false),
	}),
	loaderDeps: ({ search: { tab: _tab, ...filters } }) => filters,
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getRecapFn({ data: deps });
	},
	component: RecapPage,
});

const reportSections = [
	{ value: "ringkasan", label: "Ringkasan" },
	{ value: "pohon", label: "Laporan petugas" },
	{ value: "susut", label: "Pantau susut" },
	{ value: "audit", label: "Jejak perubahan" },
] as const;

const lossViews = [
	{ value: "total", label: "Keseluruhan" },
	{ value: "tree", label: "Per pohon" },
	{ value: "intake", label: "Kebun → gudang" },
	{ value: "delivery", label: "Gudang → toko" },
	{ value: "batch", label: "Per batch" },
] as const;

const batchStatuses = [
	{ value: "all", label: "Semua batch" },
	{ value: "closed", label: "Hanya batch selesai" },
] as const;

function RecapDropdown<Value extends string>({
	label,
	items,
	value,
	onChange,
}: {
	label: string;
	items: readonly { value: Value; label: string }[];
	value: Value;
	onChange: (value: Value) => void;
}) {
	const id = useId();
	const labelId = id + "-label";
	return (
		<div className="ui-field">
			<Select.Root<Value>
				items={items}
				value={value}
				onValueChange={(next) => {
					if (next != null && next !== value) onChange(next);
				}}
				modal={false}
			>
				<label id={labelId} htmlFor={id}>
					{label}
				</label>
				<Select.Trigger
					id={id}
					aria-labelledby={labelId}
					className="ui-input recap-select-trigger"
				>
					<Select.Value className="recap-select-value" />
					<Select.Icon className="recap-select-icon ui-popup-chevron">
						<ChevronDown aria-hidden="true" size={17} />
					</Select.Icon>
				</Select.Trigger>
				<Select.Portal>
					<Select.Positioner
						className="recap-select-positioner"
						align="start"
						sideOffset={6}
						collisionPadding={12}
						alignItemWithTrigger={false}
					>
						<Select.Popup className="recap-select-popup ui-popup-motion">
							<Select.List className="recap-select-list">
								{items.map((item) => (
									<Select.Item
										key={item.value}
										value={item.value}
										className="recap-select-item"
									>
										<Select.ItemText>{item.label}</Select.ItemText>
										<Select.ItemIndicator className="recap-select-indicator">
											<Check aria-hidden="true" size={16} />
										</Select.ItemIndicator>
									</Select.Item>
								))}
							</Select.List>
						</Select.Popup>
					</Select.Positioner>
				</Select.Portal>
			</Select.Root>
		</div>
	);
}

function formatFruit(value: number | null) {
	return value == null ? "—" : formatIndonesianNumber(value, 0);
}

function formatPercent(value: number | null) {
	return value == null ? "—" : `${formatIndonesianNumber(value, 2)}%`;
}

function RecapPage() {
	const data = Route.useLoaderData();
	const search = Route.useSearch();
	const router = useRouter();
	const activeTab = search.tab ?? "ringkasan";
	const fruitTotal = data.lossReport.fruitStages.at(-1);
	const { fruitStages, weightStages } = visibleRecapLossStages(data.lossReport);
	const [page, setPage] = useState(1);
	const [showFieldFilters, setShowFieldFilters] = useState(false);
	const [lossView, setLossView] = useState<LossView>("total");
	const periodLabel =
		search.month === "all"
			? "Semua periode"
			: formatIndonesianMonth(search.month);
	const treeLabel = search.treeQuery ?? "";
	const periods = [
		{ value: "all", label: "Semua periode" },
		...data.availableMonths.map((month) => ({
			value: month,
			label: formatIndonesianMonth(month),
		})),
	];
	if (!periods.some((period) => period.value === search.month))
		periods.push({ value: search.month, label: periodLabel });
	const pageSize = 6;

	const updateFilters = (patch: Partial<typeof search>) => {
		setPage(1);
		void router.navigate({
			to: "/rekap",
			search: { ...search, ...patch },
		});
	};

	const exportUrl = `/api/ekspor?blockId=${encodeURIComponent(search.blockId)}&phase=${encodeURIComponent(search.phase)}&month=${encodeURIComponent(search.month)}&closedOnly=${String(search.closedOnly)}&recorderId=${encodeURIComponent(search.recorderId ?? "all")}&treeQuery=${encodeURIComponent(treeLabel)}`;

	const totalRows = data.rows.length;
	const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
	const safePage = Math.min(page, totalPages);
	const startIdx = (safePage - 1) * pageSize;
	const visibleRows = data.rows.slice(startIdx, startIdx + pageSize);

	return (
		<WorkspaceShell
			title="Rekap kebun"
			actions={
				<Menu.Root>
					<Menu.Trigger className="ui-button ui-button--primary shrink-0">
						<Download aria-hidden="true" size={16} />
						Unduh Excel
						<ChevronDown
							aria-hidden="true"
							size={16}
							className="ui-popup-chevron"
						/>
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={6} className="z-50">
							<Menu.Popup className="ui-popup-motion recap-export-menu w-48 rounded-control border border-border bg-surface p-1 text-sm text-ink shadow-lg">
								{[
									["Rekap lengkap", exportUrl],
									["Laporan susut", `${exportUrl}&report=susut`],
									[
										"Laporan tagihan dan pembayaran",
										`${exportUrl}&report=penjualan`,
									],
								].map(([label, href]) => (
									<Menu.LinkItem
										key={label}
										href={href}
										closeOnClick
										className="flex min-h-11 items-center rounded-md px-3 data-highlighted:bg-selected data-highlighted:text-primary-dark"
									>
										{label}
									</Menu.LinkItem>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			}
		>
			<div className="ui-panel recap-select-group">
				<RecapDropdown
					label="Bagian laporan"
					items={reportSections}
					value={activeTab}
					onChange={(tab) => updateFilters({ tab })}
				/>
				<RecapDropdown
					label="Periode laporan"
					items={periods}
					value={search.month}
					onChange={(month) => updateFilters({ month })}
				/>
			</div>
			{activeTab === "ringkasan" && (
				<RecapOverview
					summary={data.summary}
					blockRows={data.blockRows}
					fieldTotal={data.fieldTotal}
					onShowRecords={(blockId) =>
						updateFilters({
							tab: "pohon",
							blockId: blockId ?? "all",
							phase: "all",
							recorderId: undefined,
							treeQuery: undefined,
						})
					}
				/>
			)}
			{activeTab === "ringkasan" && (
				<section
					aria-label="Susut keseluruhan"
					className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4"
				>
					<div>
						<h3 className="font-semibold">Susut keseluruhan</h3>
						<p className="mt-1 text-sm text-muted">
							{fruitTotal?.percent != null
								? `${fruitTotal.label} ${formatPercent(fruitTotal.percent)} (buah)`
								: "Data susut buah belum lengkap"}
							{" · "}
							{formatKg(
								data.lossReport.stages.find((stage) => stage.key === "total")
									?.lossKg,
							)}{" "}
							sejak petik
							{search.closedOnly && " · Hanya batch selesai"}
						</p>
					</div>
					<button
						type="button"
						className="min-h-11 px-2 text-sm font-semibold text-primary-dark underline underline-offset-4"
						onClick={() => updateFilters({ tab: "susut" })}
					>
						Lihat rincian susut
					</button>
				</section>
			)}
			{activeTab === "pohon" && (
				<section className="space-y-3" aria-labelledby="field-report-heading">
					<div>
						<h2 id="field-report-heading" className="text-lg font-semibold">
							Laporan petugas kebun
						</h2>
						<p className="mt-1 text-sm text-muted">
							Catatan fase dan pengukuran ditampilkan setelah disimpan oleh
							petugas.
						</p>
					</div>
					<button
						type="button"
						aria-expanded={showFieldFilters}
						aria-controls="field-report-filters"
						className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold sm:hidden"
						onClick={() => setShowFieldFilters((open) => !open)}
					>
						Filter catatan
						<ChevronDown
							size={16}
							aria-hidden="true"
							className="ui-popup-chevron"
						/>
					</button>
					<div
						id="field-report-filters"
						className={`${showFieldFilters ? "grid" : "hidden"} recap-field-filters grid-cols-1 gap-3 rounded-xl border border-border bg-surface p-3.5 sm:grid sm:grid-cols-2 xl:grid-cols-4`}
					>
						<label className="grid gap-1 text-sm font-semibold">
							Blok
							<select
								id="filter-blok"
								className="ui-input min-w-0"
								value={search.blockId}
								onChange={(event) =>
									updateFilters({ blockId: event.target.value })
								}
							>
								<option value="all">Semua blok</option>
								{data.blocks.map((block) => (
									<option key={block.id} value={block.id}>
										{block.name}
									</option>
								))}
							</select>
						</label>
						<label className="grid gap-1 text-sm font-semibold">
							Jenis catatan
							<select
								id="filter-fase"
								className="ui-input min-w-0"
								value={search.phase}
								onChange={(event) =>
									updateFilters({ phase: event.target.value })
								}
							>
								<option value="all">Semua jenis</option>
								{PHASE_ORDER.map((phase) => (
									<option key={phase} value={phase}>
										{PHASE_LABELS[phase]}
									</option>
								))}
								<option value="measurement">Pengukuran</option>
							</select>
						</label>
						<label className="grid gap-1 text-sm font-semibold">
							Pencatat
							<select
								className="ui-input min-w-0"
								value={search.recorderId ?? "all"}
								onChange={(event) =>
									updateFilters({ recorderId: event.target.value })
								}
							>
								<option value="all">Semua pencatat</option>
								{data.recorders.map((recorder) => (
									<option key={recorder.id} value={recorder.id}>
										{recorder.name}
									</option>
								))}
							</select>
						</label>
						<form
							key={treeLabel}
							className="grid gap-1 text-sm"
							onSubmit={(event) => {
								event.preventDefault();
								updateFilters({
									treeQuery: String(
										new FormData(event.currentTarget).get("q") ?? "",
									).trim(),
								});
							}}
						>
							<label htmlFor="filter-tree" className="font-semibold">
								Kode pohon
							</label>
							<div className="flex gap-1.5">
								<input
									id="filter-tree"
									name="q"
									maxLength={80}
									defaultValue={treeLabel}
									placeholder="Cari kode pohon"
									className="ui-input min-w-0 flex-1"
								/>
								<button
									type="submit"
									className="min-h-11 rounded-lg border border-border px-3 font-semibold text-primary-dark"
								>
									Cari
								</button>
							</div>
						</form>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<p className="text-sm text-muted" aria-live="polite">
							{totalRows} catatan
						</p>
						{(search.blockId !== "all" ||
							search.phase !== "all" ||
							(search.recorderId && search.recorderId !== "all") ||
							treeLabel) && (
							<button
								type="button"
								className="min-h-11 px-2 text-sm font-semibold text-primary-dark underline"
								onClick={() =>
									updateFilters({
										blockId: "all",
										phase: "all",
										recorderId: undefined,
										treeQuery: undefined,
									})
								}
							>
								Reset filter petugas
							</button>
						)}
					</div>
					<DataTable
						caption="Riwayat pencatatan kebun"
						mobileLayout="rows"
						mobileCards={visibleRows.map((row) => (
							<DataCard
								key={[row.kind, row.id].join(":")}
								title={
									data.session.isAdmin ||
									data.session.activeRole === "supervisor" ? (
										<Link
											className="data-card-link"
											to="/pohon/$treeId"
											params={{ treeId: row.treeId }}
										>
											{row.treeCode}
										</Link>
									) : (
										row.treeCode
									)
								}
								subtitle={row.blockName}
								action={<span className="ui-status">{row.label}</span>}
								facts={[
									{
										label: "Kegiatan",
										value: formatIndonesianDate(row.occurredOn),
									},
									{ label: "Pencatat", value: row.recorderName },
								]}
								note={
									<>
										{row.details.join(" · ")}
										<span className="block">
											Diinput {formatIndonesianDate(row.recordedAt)}
										</span>
									</>
								}
							/>
						))}
						columns={[
							"Pohon",
							"Jenis catatan",
							"Tanggal kegiatan",
							"Pencatat",
							"Rincian",
						].map((label) => ({ label }))}
						emptyMessage="Belum ada catatan yang cocok. Ubah periode atau filter petugas untuk melihat catatan lainnya."
						rows={visibleRows.map((row) => ({
							id: [row.kind, row.id].join(":"),
							cells: [
								<span key="tree">
									{data.session.isAdmin ||
									data.session.activeRole === "supervisor" ? (
										<Link
											className="data-table-link"
											to="/pohon/$treeId"
											params={{ treeId: row.treeId }}
										>
											{row.treeCode}
										</Link>
									) : (
										row.treeCode
									)}
									<span className="data-table-meta">{row.blockName}</span>
								</span>,
								row.label,
								formatIndonesianDate(row.occurredOn),
								<span key="recorder">
									{row.recorderName}
									<span className="data-table-meta">
										Input {formatIndonesianDate(row.recordedAt)}
									</span>
								</span>,
								row.details.join(" · ") || "—",
							],
						}))}
					/>
					{totalPages > 1 && (
						<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
							<button
								type="button"
								className="min-h-11 rounded-lg border border-border bg-surface px-3 disabled:opacity-50"
								disabled={safePage === 1}
								onClick={() => setPage(safePage - 1)}
							>
								Sebelumnya
							</button>
							<span>
								Halaman {safePage} dari {totalPages}
							</span>
							<button
								type="button"
								className="min-h-11 rounded-lg border border-border bg-surface px-3 disabled:opacity-50"
								disabled={safePage === totalPages}
								onClick={() => setPage(safePage + 1)}
							>
								Berikutnya
							</button>
						</div>
					)}
				</section>
			)}
			{activeTab === "susut" && (
				<div className="space-y-4">
					<section
						className="ui-panel grid gap-3"
						aria-labelledby="loss-scope-heading"
					>
						<div>
							<h2 id="loss-scope-heading" className="font-semibold">
								Susut per kebun
							</h2>
							<p className="mt-1 text-sm text-muted">
								{data.lossReport.closedBatchCount} batch selesai ·{" "}
								{data.lossReport.openBatchCount} batch masih berjalan pada
								periode petik ini.
							</p>
						</div>
						<div className="recap-select-group">
							<RecapDropdown
								label="Rincian susut"
								items={lossViews}
								value={lossView}
								onChange={setLossView}
							/>
							<RecapDropdown
								label="Status batch"
								items={batchStatuses}
								value={search.closedOnly ? "closed" : "all"}
								onChange={(value) =>
									updateFilters({ closedOnly: value === "closed" })
								}
							/>
						</div>
					</section>

					{lossView === "total" ? (
						<>
							<section
								className="space-y-3"
								aria-labelledby="susut-buah-heading"
							>
								<div>
									<h3 id="susut-buah-heading" className="font-semibold">
										Susut per fase dalam buah
									</h3>
									<details className="ui-disclosure mt-1 max-w-prose text-sm text-muted">
										<summary className="min-h-11 cursor-pointer py-2.5 font-semibold text-primary-dark">
											Cara membaca susut
										</summary>
										<p className="pb-2">
											Susut saat sortasi pentil dihitung dari selisih jumlah
											sebelum dan setelah sortasi pada periode ini. Susut
											berikutnya dihitung dari jumlah setelah sortasi dikurangi
											total petikan. Tandai Petikan terakhir pada pohon dan
											musim yang sesuai saat siklus selesai. Tanda — berarti
											data belum lengkap.
										</p>
									</details>
								</div>
								<DataTable
									caption="Susut per fase dalam buah"
									mobileLayout="rows"
									mobileCards={fruitStages.map((stage, index, stages) => (
										<DataCard
											key={stage.label}
											title={stage.label}
											total={index === stages.length - 1}
											subtitle={
												stage.percent == null ? "Data belum lengkap" : undefined
											}
											action={
												stage.percent != null && (
													<span className="data-card-rate">
														{formatPercent(stage.percent)}
														<span className="sr-only"> susut</span>
													</span>
												)
											}
											facts={[
												...(stage.base != null
													? [
															{
																label: "Buah awal",
																value: formatFruit(stage.base),
															},
														]
													: []),
												...(stage.lost != null
													? [
															{
																label: "Buah susut",
																value: formatFruit(stage.lost),
															},
														]
													: []),
											]}
										/>
									))}
									columns={[
										{ label: "Fase" },
										{ label: "Buah awal", numeric: true },
										{ label: "Buah susut", numeric: true },
										{ label: "Susut (%)", numeric: true },
									]}
									layout="phase"
									rows={fruitStages.map((stage, index, stages) => ({
										id: stage.label,
										total: index === stages.length - 1,
										cells: [
											stage.label,
											formatFruit(stage.base),
											formatFruit(stage.lost),
											formatPercent(stage.percent),
										],
									}))}
								/>
								{data.lossReport.fruitTotalBasis === "petik" && (
									<p className="text-sm text-muted">
										Total buah dihitung mulai petik karena rangkaian catatan
										dari pentil belum lengkap.
									</p>
								)}
								<p className="text-sm text-muted">
									{data.lossReport.receivedFruit == null
										? "Jumlah buah diterima toko belum tersedia."
										: "Diterima toko " +
											formatFruit(data.lossReport.receivedFruit) +
											" buah"}
								</p>
							</section>

							<section className="space-y-3" aria-labelledby="susut-kg-heading">
								<h3 id="susut-kg-heading" className="font-semibold">
									Susut setelah petik dalam kilogram
								</h3>
								<DataTable
									caption="Susut setelah petik dalam kilogram"
									mobileLayout="rows"
									mobileCards={weightStages.map((stage) => (
										<DataCard
											key={stage.key}
											title={stage.label}
											total={stage.key === "total"}
											action={
												<span className="data-card-rate">
													{formatPercent(stage.percent)}
													<span className="sr-only"> susut</span>
												</span>
											}
											facts={[
												{
													label: "Berat masuk",
													value: formatKg(stage.inputWeightKg),
												},
												{
													label: "Berat keluar",
													value: formatKg(stage.outputWeightKg),
												},
												{
													label: "Berat susut",
													value: formatKg(stage.lossKg),
												},
											]}
											note={stage.calculationNote}
										/>
									))}
									columns={[
										{ label: "Tahap" },
										...[
											"Berat masuk",
											"Berat keluar",
											"Susut (kg)",
											"Susut (%)",
										].map((label) => ({ label, numeric: true })),
									]}
									layout="phase"
									rows={weightStages.map((stage) => ({
										id: stage.key,
										total: stage.key === "total",
										cells: [
											<span key="stage">
												{stage.label}
												<span className="data-table-meta">
													{stage.calculationNote}
												</span>
											</span>,
											formatKg(stage.inputWeightKg),
											formatKg(stage.outputWeightKg),
											formatKg(stage.lossKg),
											formatPercent(stage.percent),
										],
									}))}
								/>
							</section>
						</>
					) : (
						<LossDetails
							key={lossView + search.month + search.closedOnly}
							report={data.lossReport}
							view={lossView}
						/>
					)}
				</div>
			)}

			{activeTab === "audit" && (
				<section className="space-y-3" aria-labelledby="audit-heading">
					<h2 id="audit-heading" className="font-semibold">
						Jejak perubahan
					</h2>
					<DataTable
						caption="Jejak perubahan catatan"
						mobileLayout="rows"
						mobileCards={data.auditLogs.map((log) => (
							<DataCard
								key={log.id}
								title={log.tableLabel}
								subtitle={
									<>
										{formatIndonesianDate(log.changedAt)} · {log.userName}
									</>
								}
								facts={[
									{
										label: "Nilai lama",
										value: formatAuditValues(log.oldValues),
									},
									{
										label: "Nilai baru",
										value: formatAuditValues(log.newValues),
									},
								]}
								note={log.reason}
							/>
						))}
						columns={[
							"Catatan",
							"Nilai lama",
							"Nilai baru",
							"Alasan koreksi",
						].map((label) => ({ label }))}
						emptyMessage="Belum ada catatan koreksi."
						rows={data.auditLogs.map((log) => ({
							id: log.id,
							cells: [
								<span key="record">
									{log.tableLabel}
									<span className="data-table-meta">
										{formatIndonesianDate(log.changedAt)} · {log.userName}
									</span>
								</span>,
								formatAuditValues(log.oldValues),
								formatAuditValues(log.newValues),
								log.reason,
							],
						}))}
					/>
				</section>
			)}
		</WorkspaceShell>
	);
}
