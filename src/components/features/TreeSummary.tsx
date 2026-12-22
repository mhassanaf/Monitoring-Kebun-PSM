import type { ReactNode } from "react";
import type { TreeMeasurementRow } from "#/db/types";
import {
	formatIndonesianDate,
	formatIndonesianNumber,
	formatTreeAge,
} from "#/lib/glossary";

export function TreeSummary({
	plantedOn,
	measurement,
	plantingAction,
}: {
	plantedOn: string | null;
	measurement: TreeMeasurementRow | null;
	plantingAction?: ReactNode;
}) {
	const values = measurement && [
		{
			label: "Diameter batang",
			value: `${formatIndonesianNumber(measurement.diameterCm)} cm`,
		},
		{
			label: "Tinggi",
			value: `${formatIndonesianNumber(measurement.heightM)} m`,
		},
		{ label: "Header", value: measurement.mainBranchCount },
		{ label: "Cabang", value: measurement.branchCount },
	];

	return (
		<aside className="ui-panel tree-summary" aria-label="Ringkasan pohon">
			<h2>Ringkasan pohon</h2>
			<dl className="tree-summary-facts">
				<div>
					<dt>Tanggal tanam</dt>
					<dd>
						{plantedOn ? (
							<time dateTime={plantedOn}>
								{formatIndonesianDate(plantedOn)}
							</time>
						) : (
							"Belum dicatat"
						)}
					</dd>
				</div>
				<div>
					<dt>Umur pohon</dt>
					<dd>{formatTreeAge(plantedOn)}</dd>
				</div>
			</dl>
			{plantingAction}
			<div className="tree-summary-measurement">
				<div className="tree-summary-measurement-heading">
					<h3 className="font-semibold">Ukuran terakhir</h3>
					{measurement && (
						<time dateTime={measurement.occurredOn}>
							{formatIndonesianDate(measurement.occurredOn)}
						</time>
					)}
				</div>
				{values ? (
					<dl className="tree-summary-facts">
						{values.map(({ label, value }) => (
							<div key={label}>
								<dt>{label}</dt>
								<dd>{value}</dd>
							</div>
						))}
					</dl>
				) : (
					<p className="tree-summary-empty">Belum ada pengukuran.</p>
				)}
			</div>
		</aside>
	);
}
