import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import {
	DateQuickPicker,
	getTodayIso,
} from "#/components/features/DateQuickPicker";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { TreeSaveActions } from "#/components/features/TreeSaveActions";
import { TreeSummary } from "#/components/features/TreeSummary";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import type { JsonRecord, Phase } from "#/db/types";
import { PHASE_LABELS, PHASE_ORDER } from "#/lib/glossary";
import { PHASE_DETAIL_KEYS } from "#/lib/phase-details";
import { phaseRecordInputSchema } from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import { createPhaseRecordFn, getTreeDetailFn } from "#/server/functions/trees";

export const Route = createFileRoute("/pohon/$treeId/catat-fase")({
	validateSearch: z.object({
		phase: z.enum(["planting", "flowering", "fruit_set", "harvest"]).optional(),
	}),
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getTreeDetailFn({ data: { treeId: params.treeId } });
	},
	component: RecordPhasePage,
});

function RecordPhasePage() {
	const { tree, nextTree, latestMeasurement } = Route.useLoaderData();
	const search = Route.useSearch();
	const router = useRouter();

	const [phase, setPhase] = useState<Phase>(search.phase ?? "harvest");
	const [occurredOn, setOccurredOn] = useState<string>(
		search.phase === "planting" && tree.plantedOn
			? tree.plantedOn
			: getTodayIso(),
	);
	const [season, setSeason] = useState("");

	// Harvest fields
	const [fruitCount, setFruitCount] = useState("");
	const [finalPick, setFinalPick] = useState(false);
	const [weightKg, setWeightKg] = useState<string>("");

	// Flowering fields
	const [flowerCount, setFlowerCount] = useState("");
	const [floweringHarvestEstimate, setFloweringHarvestEstimate] =
		useState<string>("");

	// Fruit set and young fruit fields
	const [beforeSortCount, setBeforeSortCount] = useState<string>("");
	const [afterSortCount, setAfterSortCount] = useState<string>("");
	const [youngFruitCount, setYoungFruitCount] = useState<string>("");
	const [fruitSetHarvestEstimate, setFruitSetHarvestEstimate] =
		useState<string>("");

	// Planting fields
	const [plantingNotes, setPlantingNotes] = useState<string>("");

	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	const submitRecord = async (goToNextTree: boolean) => {
		if (saving) return;
		setError(null);
		let details: JsonRecord | null = null;
		let finalFruitCount: number | null = null;
		let finalWeightKg: number | null = null;

		if (phase === "harvest") {
			finalFruitCount = fruitCount ? Number(fruitCount) : null;
			details = { [PHASE_DETAIL_KEYS.finalPick]: finalPick };
			finalWeightKg = weightKg ? Number(weightKg) : null;
		} else if (phase === "fruit_set") {
			const sortedFruitCount = afterSortCount ? Number(afterSortCount) : null;
			finalFruitCount = sortedFruitCount;
			details = {
				[PHASE_DETAIL_KEYS.beforeSortCount]: beforeSortCount
					? Number(beforeSortCount)
					: null,
				[PHASE_DETAIL_KEYS.afterSortCount]: sortedFruitCount,
				[PHASE_DETAIL_KEYS.youngFruitCount]: youngFruitCount
					? Number(youngFruitCount)
					: null,
				[PHASE_DETAIL_KEYS.fruitSetHarvestEstimate]:
					fruitSetHarvestEstimate || null,
			};
		} else if (phase === "flowering") {
			details = {
				[PHASE_DETAIL_KEYS.floweringHarvestEstimate]:
					floweringHarvestEstimate || null,
				[PHASE_DETAIL_KEYS.flowerCount]: flowerCount
					? Number(flowerCount)
					: null,
			};
		} else if (phase === "planting") {
			details = plantingNotes
				? { [PHASE_DETAIL_KEYS.plantingNotes]: plantingNotes }
				: null;
		}

		const parsed = phaseRecordInputSchema.safeParse({
			treeId: tree.id,
			phase,
			occurredOn,
			season,
			fruitCount: finalFruitCount,
			weightKg: finalWeightKg,
			details,
		});

		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Isian belum valid.");
			return;
		}

		setSaving(true);
		try {
			await createPhaseRecordFn({ data: parsed.data });
			await router.invalidate();
			if (goToNextTree && nextTree) {
				setFinalPick(false);
				setFlowerCount("");
				setFloweringHarvestEstimate("");
				setFruitSetHarvestEstimate("");
				setPlantingNotes("");
				setFruitCount("");
				setWeightKg("");
				setBeforeSortCount("");
				setAfterSortCount("");
				setYoungFruitCount("");
				await router.navigate({
					to: "/pohon/$treeId/catat-fase",
					params: { treeId: nextTree.id },
					search: { phase },
				});
			} else {
				await router.navigate({
					to: "/pohon/$treeId",
					params: { treeId: tree.id },
				});
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menyimpan fase.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<WorkspaceShell
			title="Catat fase"
			footer={
				<TreeSaveActions
					formId="tree-phase-record"
					saving={saving}
					nextTreeCode={nextTree?.code}
				/>
			}
		>
			<div className="tree-layout">
				<div className="tree-grid">
					<form
						id="tree-phase-record"
						className="tree-form"
						noValidate
						onSubmit={(event) => {
							event.preventDefault();
							const submitter = (event.nativeEvent as SubmitEvent).submitter;
							void submitRecord(
								submitter instanceof HTMLButtonElement &&
									submitter.value === "next",
							);
						}}
					>
						<FormErrorBox message={error} focusOnError />

						<section className="ui-panel ui-form-panel tree-form-panel tree-form-controls">
							<fieldset className="min-w-0">
								<legend className="mb-1.5 text-sm font-semibold">Fase</legend>
								<div className="tree-options">
									{PHASE_ORDER.map((ph) => (
										<button
											key={ph}
											type="button"
											onClick={() => setPhase(ph)}
											aria-pressed={phase === ph}
											className="ui-choice"
										>
											{PHASE_LABELS[ph]}
										</button>
									))}
								</div>
							</fieldset>

							<DateQuickPicker
								label="Tanggal kejadian"
								value={occurredOn}
								onChange={setOccurredOn}
							/>
						</section>
						<section
							className="ui-panel ui-form-panel tree-form-panel"
							aria-labelledby="tree-phase-fields-heading"
						>
							<h2 id="tree-phase-fields-heading">
								{phase === "harvest"
									? "Hasil petik"
									: phase === "fruit_set"
										? "Data pentil"
										: phase === "flowering"
											? "Data bunga"
											: "Penanaman"}
							</h2>
							<div className="tree-fields">
								{phase === "harvest" && (
									<>
										<div className="ui-field">
											<label htmlFor="counter-value">Jumlah buah dipetik</label>
											<div className="tree-counter">
												<button
													type="button"
													className="ui-button ui-button--secondary"
													aria-label="Kurangi jumlah buah"
													onClick={() =>
														setFruitCount((count) =>
															String(Math.max(0, Number(count) - 1)),
														)
													}
												>
													−
												</button>
												<input
													id="counter-value"
													className="ui-input"
													type="number"
													inputMode="numeric"
													min={0}
													placeholder="0"
													value={fruitCount}
													onChange={(event) =>
														setFruitCount(event.target.value)
													}
												/>
												<button
													type="button"
													className="ui-button ui-button--secondary"
													aria-label="Tambah jumlah buah"
													onClick={() =>
														setFruitCount((count) => String(Number(count) + 1))
													}
												>
													+
												</button>
											</div>
										</div>
										<label className="ui-field" htmlFor="harvest-weight">
											Berat petik (kg)
											<input
												id="harvest-weight"
												className="ui-input"
												type="number"
												inputMode="decimal"
												step="0.1"
												value={weightKg}
												onChange={(event) => setWeightKg(event.target.value)}
											/>
										</label>
										<label className="col-span-full flex cursor-pointer items-start gap-2 rounded-control border border-border bg-canvas p-2.5">
											<input
												type="checkbox"
												className="mt-0.5 size-[1.125rem] shrink-0 accent-primary"
												aria-labelledby="final-pick-label"
												aria-describedby="final-pick-help"
												checked={finalPick}
												onChange={(event) => setFinalPick(event.target.checked)}
											/>
											<span className="grid gap-0.5">
												<span
													className="text-sm font-semibold"
													id="final-pick-label"
												>
													Petikan terakhir
												</span>
												<span
													className="text-meta text-muted"
													id="final-pick-help"
												>
													Centang jika semua petikan dari catatan pentil ini
													sudah selesai. Pakai nama musim yang sama jika diisi
													pada catatan pentil.
												</span>
											</span>
										</label>
									</>
								)}
								{phase === "fruit_set" && (
									<>
										<div className="ui-field">
											<label htmlFor="before-sort">
												Jumlah sebelum sortasi (buah)
											</label>
											<input
												id="before-sort"
												type="number"
												inputMode="numeric"
												min={0}
												step={1}
												value={beforeSortCount}
												onChange={(event) =>
													setBeforeSortCount(event.target.value)
												}
												className="ui-input"
												aria-describedby="before-sort-help"
											/>
											<p
												className="text-meta font-normal text-muted"
												id="before-sort-help"
											>
												Isi jumlah ini agar susut saat sortasi muncul di Rekap.
											</p>
										</div>
										<label className="ui-field" htmlFor="after-sort">
											Jumlah setelah sortasi (buah)
											<input
												id="after-sort"
												type="number"
												inputMode="numeric"
												min={0}
												step={1}
												value={afterSortCount}
												onChange={(event) =>
													setAfterSortCount(event.target.value)
												}
												className="ui-input"
											/>
										</label>
										<label className="ui-field" htmlFor="young-fruit">
											Jumlah buah muda (opsional)
											<input
												id="young-fruit"
												type="number"
												inputMode="numeric"
												value={youngFruitCount}
												onChange={(event) =>
													setYoungFruitCount(event.target.value)
												}
												placeholder="Isi jika ada pengecekan buah muda"
												className="ui-input"
											/>
										</label>
										<label className="ui-field" htmlFor="est-harvest">
											Estimasi panen (opsional)
											<input
												id="est-harvest"
												type="date"
												value={fruitSetHarvestEstimate}
												onChange={(event) =>
													setFruitSetHarvestEstimate(event.target.value)
												}
												className="ui-input"
											/>
										</label>
									</>
								)}
								{phase === "flowering" && (
									<>
										<label className="ui-field">
											Jumlah bunga (opsional)
											<input
												className="ui-input"
												type="number"
												inputMode="numeric"
												min="0"
												value={flowerCount}
												onChange={(event) => setFlowerCount(event.target.value)}
											/>
										</label>
										<label className="ui-field" htmlFor="flower-est">
											Perkiraan panen (opsional)
											<input
												id="flower-est"
												type="date"
												value={floweringHarvestEstimate}
												onChange={(event) =>
													setFloweringHarvestEstimate(event.target.value)
												}
												className="ui-input"
											/>
										</label>
									</>
								)}
								{phase === "planting" && (
									<label className="ui-field" htmlFor="plant-note">
										Catatan penanaman (opsional)
										<input
											id="plant-note"
											type="text"
											value={plantingNotes}
											onChange={(event) => setPlantingNotes(event.target.value)}
											placeholder="Contoh: Bibit sambung pucuk"
											className="ui-input"
										/>
									</label>
								)}
								<label className="ui-field" htmlFor="season-input">
									Musim (opsional)
									<input
										id="season-input"
										type="text"
										value={season}
										onChange={(event) => setSeason(event.target.value)}
										className="ui-input"
									/>
								</label>
							</div>
						</section>
					</form>
					<TreeSummary
						plantedOn={tree.plantedOn}
						measurement={latestMeasurement}
					/>
				</div>
			</div>
		</WorkspaceShell>
	);
}
