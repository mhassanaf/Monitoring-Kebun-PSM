// biome-ignore-all lint/a11y/useSemanticElements: Keep table semantics in browsers that alter them when the rows switch to grid.
// biome-ignore-all lint/a11y/noRedundantRoles: Keep table semantics in the stacked layout.
import type { ReactNode } from "react";

interface DataTableProps {
	caption: string;
	columns: { label: string; numeric?: boolean; width?: string }[];
	rows: { id: string; cells: ReactNode[]; total?: boolean }[];
	layout?: "detail" | "metrics" | "phase" | "compact";
	emptyMessage?: string;
	mobileCards?: ReactNode;
	mobileLayout?: "cards" | "rows";
}

export function DataTable({
	caption,
	columns,
	rows,
	layout = "detail",
	emptyMessage = "Belum ada data.",
	mobileCards,
	mobileLayout = "cards",
}: DataTableProps) {
	if (!rows.length) return <p className="ui-empty text-sm">{emptyMessage}</p>;

	return (
		<div
			className="data-table-frame"
			data-cards={mobileCards ? true : undefined}
			data-mobile-layout={mobileCards ? mobileLayout : undefined}
		>
			<table className="data-table" data-layout={layout} role="table">
				<caption className="sr-only">{caption}</caption>
				<thead role="rowgroup">
					<tr role="row">
						{columns.map(({ label, numeric, width }) => (
							<th
								key={label}
								scope="col"
								role="columnheader"
								style={width ? { width } : undefined}
								className={numeric ? "data-table-number" : undefined}
							>
								{label}
							</th>
						))}
					</tr>
				</thead>
				<tbody role="rowgroup">
					{rows.map((row) => (
						<tr
							key={row.id}
							role="row"
							className={row.total ? "data-table-total" : undefined}
						>
							<th scope="row" role="rowheader">
								{row.cells[0]}
							</th>
							{columns.slice(1).map(({ label, numeric }, index) => (
								<td
									key={label}
									role="cell"
									className={numeric ? "data-table-number" : undefined}
								>
									<span className="data-table-label" aria-hidden="true">
										{label}
									</span>
									<div>{row.cells[index + 1]}</div>
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
			{mobileCards && (
				<ul className="data-table-cards" role="list" aria-label={caption}>
					{mobileCards}
				</ul>
			)}
		</div>
	);
}

interface DataCardProps {
	title: ReactNode;
	subtitle?: ReactNode;
	action?: ReactNode;
	facts?: { label: string; value: ReactNode }[];
	note?: ReactNode;
	total?: boolean;
}

export function DataCard({
	title,
	subtitle,
	action,
	facts,
	note,
	total,
}: DataCardProps) {
	return (
		<li className="data-card" data-total={total || undefined}>
			<div className="data-card-header">
				<div className="min-w-0">
					<p className="data-card-title">{title}</p>
					{subtitle && <div className="data-card-subtitle">{subtitle}</div>}
				</div>
				{action && <div className="data-card-action">{action}</div>}
			</div>
			{facts && facts.length > 0 && (
				<dl
					className="data-card-facts"
					data-many={facts.length > 3 || undefined}
				>
					{facts.map(({ label, value }) => (
						<div key={label}>
							<dt>{label}</dt>
							<dd>{value}</dd>
						</div>
					))}
				</dl>
			)}
			{note && <div className="data-card-note">{note}</div>}
		</li>
	);
}
