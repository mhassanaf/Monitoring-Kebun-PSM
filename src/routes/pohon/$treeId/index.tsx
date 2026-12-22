import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Check, Circle } from "lucide-react";
import { TreeSummary } from "#/components/features/TreeSummary";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	COMMODITY_LABELS,
	canRecordTree,
	formatIndonesianDate,
	formatIndonesianNumber,
	formatKg,
	NEXT_PHASE,
	PHASE_LABELS,
	PHASE_ORDER,
} from "#/lib/glossary";
import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";
import { getSessionFn } from "#/server/functions/auth";
import { getTreeDetailFn } from "#/server/functions/trees";

export const Route = createFileRoute("/pohon/$treeId/")({
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getTreeDetailFn({ data: { treeId: params.treeId } });
	},
	component: TreeDetailPage,
});

type TreeHistoryItem = Awaited<
	ReturnType<typeof getTreeDetailFn>
>["history"][number];

function historyValues(item: TreeHistoryItem) {
	if (item.kind === "measurement") {
		return [
			`Diameter ${formatIndonesianNumber(item.diameterCm)} cm`,
			`Tinggi ${formatIndonesianNumber(item.heightM)} m`,
		];
	}

	const values: string[] = [];
	const flowerCount = item.details?.[PHASE_DETAIL_KEYS.flowerCount];
	if (item.phase === "flowering" && typeof flowerCount === "number") {
		values.push(`${formatIndonesianNumber(flowerCount)} bunga`);
	} else if (item.fruitCount != null) {
		values.push(`${formatIndonesianNumber(item.fruitCount)} buah`);
	}
	if (item.phase === "harvest") {
		if (item.weightKg != null) values.push(formatKg(item.weightKg));
		if (item.shipmentCode) values.push(`Kiriman ${item.shipmentCode}`);
	}
	return values;
}

function TreeDetailPage() {
	const { session, farm, tree, completedPhases, latestMeasurement, history } =
		Route.useLoaderData();

	const canEdit = session.activeRole
		? canRecordTree(session.activeRole)
		: false;
	const completedSet = new Set(completedPhases);
	const highestCompletedIdx = PHASE_ORDER.reduce(
		(max, phase, index) => (completedSet.has(phase) ? index : max),
		-1,
	);
	const highestPhase =
		highestCompletedIdx >= 0 ? PHASE_ORDER[highestCompletedIdx] : null;
	const nextPhase = highestPhase ? NEXT_PHASE[highestPhase] : "planting";
	const subtitle = COMMODITY_LABELS[farm.commodity] ?? farm.commodity;

	return (
		<WorkspaceShell
			title={tree.code}
			subtitle={subtitle}
			actions={
				canEdit && (
					<div className="tree-detail-actions">
						<Link
							to="/pohon/$treeId/catat-fase"
							params={{ treeId: tree.id }}
							search={{ phase: nextPhase ?? "harvest" }}
							className="ui-button ui-button--primary"
						>
							{nextPhase
								? `Catat fase ${PHASE_LABELS[nextPhase].toLowerCase()}`
								: "Catat fase baru"}
						</Link>
						<Link
							to="/pohon/$treeId/catat-pengukuran"
							params={{ treeId: tree.id }}
							className="ui-button ui-button--secondary"
						>
							Catat pengukuran
						</Link>
					</div>
				)
			}
		>
			<div className="tree-layout tree-detail-layout">
				<div className="tree-grid">
					<section
						className="ui-panel tree-growth"
						aria-labelledby="tree-phase-heading"
					>
						<h2 id="tree-phase-heading">Fase pertumbuhan</h2>
						<ol className="tree-phases">
							{PHASE_ORDER.map((phase) => {
								const done = completedSet.has(phase);
								const Icon = done ? Check : Circle;
								return (
									<li key={phase} data-recorded={done}>
										<Icon size={13} aria-hidden="true" />
										<span>{PHASE_LABELS[phase]}</span>
										<span className="sr-only">
											{done ? " sudah tercatat" : " belum tercatat"}
										</span>
									</li>
								);
							})}
						</ol>
					</section>
					<TreeSummary
						plantedOn={tree.plantedOn}
						measurement={latestMeasurement}
						plantingAction={
							canEdit && (
								<Link
									className="ui-text-action"
									to="/pohon/$treeId/catat-fase"
									params={{ treeId: tree.id }}
									search={{ phase: "planting" }}
								>
									Ubah tanggal tanam
								</Link>
							)
						}
					/>
					<section
						className="ui-panel tree-history"
						aria-labelledby="tree-history-heading"
					>
						<h2 id="tree-history-heading">Riwayat</h2>
						{history.length ? (
							<ol>
								{history.map((item) => {
									const heading =
										item.kind === "phase"
											? PHASE_LABELS[item.phase]
											: "Pengukuran";
									const values = historyValues(item);
									const occurred = formatIndonesianDate(item.occurredOn);
									const recorded = formatIndonesianDate(item.recordedAt);
									return (
										<li
											key={`${item.kind}-${item.id}`}
											className="tree-history-entry"
										>
											<time
												className="tree-history-date"
												dateTime={item.occurredOn}
											>
												<span className="sr-only">Tanggal kejadian </span>
												{occurred}
											</time>
											<div className="tree-history-content">
												<p className="tree-history-event">
													<strong>{heading}</strong>
													{values.length > 0 && (
														<span>{values.join(" · ")}</span>
													)}
												</p>
												<p className="tree-history-meta">
													Dicatat
													{occurred !== recorded && (
														<>
															{" "}
															<time dateTime={item.recordedAt}>{recorded}</time>
														</>
													)}{" "}
													oleh {item.recordedByName}
												</p>
												{item.auditLogs.length > 0 && (
													<ul className="tree-history-corrections">
														{item.auditLogs.map((log) => (
															<li key={log.id}>
																Dikoreksi oleh {log.userName} pada{" "}
																<time dateTime={log.changedAt}>
																	{formatIndonesianDate(log.changedAt)}
																</time>
																<p>{log.reason}</p>
															</li>
														))}
													</ul>
												)}
											</div>
										</li>
									);
								})}
							</ol>
						) : (
							<p className="tree-history-meta">
								Belum ada catatan fase atau pengukuran untuk pohon ini.
							</p>
						)}
					</section>
				</div>
			</div>
		</WorkspaceShell>
	);
}
