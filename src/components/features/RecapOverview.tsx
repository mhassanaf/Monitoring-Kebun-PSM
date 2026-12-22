import { ChevronRight } from "lucide-react";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { formatIndonesianNumber, formatRupiah } from "#/lib/glossary";
import type { buildFarmRecap, RecapMetricUnit } from "#/server/services/recap";

type OverviewData = Pick<
	ReturnType<typeof buildFarmRecap>,
	"summary" | "blockRows" | "fieldTotal"
>;

function formatMetric(value: number, unit?: RecapMetricUnit) {
	if (unit === "rupiah") return formatRupiah(value);
	if (unit === "kg") return `${formatIndonesianNumber(value, 2)} kg`;
	return formatIndonesianNumber(value, 0);
}

function BlockActivityCard({
	block,
	onShowRecords,
}: {
	block: OverviewData["fieldTotal"];
	onShowRecords: (blockId: string) => void;
}) {
	const total = block.id === "all";

	return (
		<DataCard
			total={total}
			title={
				total ? (
					block.name
				) : (
					<button
						type="button"
						className="data-card-link"
						aria-label={`Lihat laporan ${block.name}`}
						onClick={() => onShowRecords(block.id)}
					>
						{block.name}
						<ChevronRight size={16} aria-hidden="true" />
					</button>
				)
			}
			subtitle={
				<div className="recap-block-coverage">
					<span>
						Pohon aktif tercatat{" "}
						<strong>
							{formatIndonesianNumber(block.recordedTrees, 0)} dari{" "}
							{formatIndonesianNumber(block.activeTrees, 0)}
						</strong>
					</span>
					<progress
						className="recap-block-progress"
						max={Math.max(block.activeTrees, 1)}
						value={block.recordedTrees}
						aria-hidden="true"
					/>
				</div>
			}
			facts={[
				{ label: "Fase", value: formatIndonesianNumber(block.phases, 0) },
				{
					label: "Pengukuran",
					value: formatIndonesianNumber(block.measurements, 0),
				},
				{
					label: "Dipetik",
					value: (
						<>
							{formatIndonesianNumber(block.harvestedFruit, 0)} buah
							<span className="data-table-meta">
								{formatMetric(block.harvestedKg, "kg")}
							</span>
						</>
					),
				},
			]}
		/>
	);
}

export function RecapOverview({
	summary,
	blockRows,
	fieldTotal,
	onShowRecords,
}: OverviewData & {
	onShowRecords: (blockId?: string) => void;
}) {
	const blocks = [...blockRows, fieldTotal];

	return (
		<div className="space-y-5">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="font-semibold">Total kebun</h2>
				<button
					type="button"
					className="ui-text-action"
					onClick={() => onShowRecords()}
				>
					Lihat laporan petugas
				</button>
			</div>
			<div className="recap-groups">
				{summary.map((group) => (
					<section key={group.label} className="recap-group">
						<h3 className="text-base font-semibold">{group.label}</h3>
						<p className="mt-1 text-xs leading-relaxed text-muted">
							{group.period}
						</p>
						<dl className="mt-2 divide-y divide-border">
							{group.metrics.map((metric) => (
								<div
									key={metric.label}
									className="flex items-baseline justify-between gap-2 py-1.5 text-sm"
								>
									<dt className="text-muted">{metric.label}</dt>
									<dd className="text-right font-semibold tabular-nums text-primary-dark">
										{formatMetric(metric.value, metric.unit)}
									</dd>
								</div>
							))}
						</dl>
					</section>
				))}
			</div>
			<section
				className="recap-blocks"
				aria-labelledby="block-activity-heading"
			>
				<h3 id="block-activity-heading" className="text-base font-semibold">
					Kegiatan per blok
				</h3>
				<DataTable
					caption="Jumlah kegiatan berdasarkan blok"
					mobileLayout="rows"
					mobileCards={blocks.map((block) => (
						<BlockActivityCard
							key={block.id}
							block={block}
							onShowRecords={onShowRecords}
						/>
					))}
					columns={[
						{ label: "Blok" },
						...["Pohon aktif", "Tercatat", "Fase", "Ukur", "Dipetik"].map(
							(label) => ({ label, numeric: true }),
						),
					]}
					layout="metrics"
					rows={blocks.map((block) => ({
						id: block.id,
						total: block.id === "all",
						cells: [
							block.id === "all" ? (
								block.name
							) : (
								<button
									key="block"
									type="button"
									className="data-table-link"
									onClick={() => onShowRecords(block.id)}
								>
									{block.name}
								</button>
							),
							formatIndonesianNumber(block.activeTrees, 0),
							formatIndonesianNumber(block.recordedTrees, 0),
							formatIndonesianNumber(block.phases, 0),
							formatIndonesianNumber(block.measurements, 0),
							<span key="harvest">
								{formatIndonesianNumber(block.harvestedFruit, 0)} buah
								<span className="data-table-meta">
									{formatMetric(block.harvestedKg, "kg")}
								</span>
							</span>,
						],
					}))}
				/>
			</section>
		</div>
	);
}
