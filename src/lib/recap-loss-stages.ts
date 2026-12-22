import type { LossReport } from "#/server/services/loss-report";

export function visibleRecapLossStages(report: LossReport) {
	return {
		fruitStages: report.fruitStages.filter(
			(stage) => stage.label !== "Penyimpanan di toko" || (stage.lost ?? 0) > 0,
		),
		weightStages: report.stages.filter(
			(stage) => stage.key !== "penjualan" || stage.lossKg > 0,
		),
	};
}
