import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import {
	DateQuickPicker,
	getTodayIso,
} from "#/components/features/DateQuickPicker";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { TreeSaveActions } from "#/components/features/TreeSaveActions";
import { TreeSummary } from "#/components/features/TreeSummary";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { measurementInputSchema } from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	createTreeMeasurementFn,
	getTreeDetailFn,
} from "#/server/functions/trees";

export const Route = createFileRoute("/pohon/$treeId/catat-pengukuran")({
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getTreeDetailFn({ data: { treeId: params.treeId } });
	},
	component: RecordMeasurementPage,
});

function RecordMeasurementPage() {
	const { tree } = Route.useLoaderData();
	const [occurredOn, setOccurredOn] = useState(getTodayIso);

	return (
		<RecordMeasurementForm
			key={tree.id}
			occurredOn={occurredOn}
			setOccurredOn={setOccurredOn}
		/>
	);
}

function RecordMeasurementForm({
	occurredOn,
	setOccurredOn,
}: {
	occurredOn: string;
	setOccurredOn: (value: string) => void;
}) {
	const { tree, nextTree, latestMeasurement } = Route.useLoaderData();
	const router = useRouter();

	const [diameterCm, setDiameterCm] = useState<string>(
		latestMeasurement ? String(latestMeasurement.diameterCm) : "18.6",
	);
	const [heightM, setHeightM] = useState<string>(
		latestMeasurement ? String(latestMeasurement.heightM) : "3.8",
	);
	const [mainBranchCount, setMainBranchCount] = useState<string>(
		latestMeasurement ? String(latestMeasurement.mainBranchCount) : "3",
	);
	const [branchCount, setBranchCount] = useState<string>(
		latestMeasurement ? String(latestMeasurement.branchCount) : "12",
	);

	const [error, setError] = useState<string | null>(null);
	const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
	const [saving, setSaving] = useState(false);

	const submitMeasurement = async (goToNextTree: boolean) => {
		if (saving) return;
		setError(null);
		setFieldErrors({});

		const parsed = measurementInputSchema.safeParse({
			treeId: tree.id,
			occurredOn,
			diameterCm,
			heightM,
			mainBranchCount,
			branchCount,
		});

		if (!parsed.success) {
			const nextFieldErrors: Record<string, string> = {};
			for (const issue of parsed.error.issues) {
				const key = String(issue.path[0] ?? "");
				if (key && !nextFieldErrors[key]) {
					nextFieldErrors[key] = issue.message;
				}
			}
			setFieldErrors(nextFieldErrors);
			setError(
				parsed.error.issues[0]?.message ?? "Periksa kembali angka input.",
			);
			return;
		}

		setSaving(true);
		try {
			await createTreeMeasurementFn({ data: parsed.data });
			if (goToNextTree && nextTree) {
				await router.navigate({
					to: "/pohon/$treeId/catat-pengukuran",
					params: { treeId: nextTree.id },
				});
			} else {
				await router.navigate({
					to: "/pohon/$treeId",
					params: { treeId: tree.id },
				});
			}
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal menyimpan pengukuran.",
			);
		} finally {
			setSaving(false);
		}
	};

	const fields = [
		{
			key: "diameterCm",
			label: "Diameter batang (cm)",
			value: diameterCm,
			update: setDiameterCm,
			step: "0.1",
		},
		{
			key: "heightM",
			label: "Tinggi (m)",
			value: heightM,
			update: setHeightM,
			step: "0.1",
		},
		{
			key: "mainBranchCount",
			label: "Header",
			value: mainBranchCount,
			update: setMainBranchCount,
			step: "1",
		},
		{
			key: "branchCount",
			label: "Cabang",
			value: branchCount,
			update: setBranchCount,
			step: "1",
		},
	];
	return (
		<WorkspaceShell
			title="Catat pengukuran"
			footer={
				<TreeSaveActions
					formId="tree-measurement-record"
					saving={saving}
					nextTreeCode={nextTree?.code}
				/>
			}
		>
			<div className="tree-layout">
				<div className="tree-grid">
					<form
						id="tree-measurement-record"
						className="tree-form"
						noValidate
						onSubmit={(event) => {
							event.preventDefault();
							const submitter = (event.nativeEvent as SubmitEvent).submitter;
							void submitMeasurement(
								submitter instanceof HTMLButtonElement &&
									submitter.value === "next",
							);
						}}
					>
						<FormErrorBox message={error} focusOnError />
						<div className="ui-panel ui-form-panel tree-form-panel">
							<DateQuickPicker
								label="Tanggal ukur"
								value={occurredOn}
								onChange={setOccurredOn}
							/>
						</div>
						<section
							className="ui-panel ui-form-panel tree-form-panel"
							aria-labelledby="tree-measurement-heading"
						>
							<h2 id="tree-measurement-heading">Hasil pengukuran</h2>
							<div className="tree-fields tree-measurement-fields">
								{fields.map((field) => (
									<div className="ui-field" key={field.key}>
										<label htmlFor={field.key}>{field.label}</label>
										<input
											className="ui-input"
											id={field.key}
											aria-invalid={Boolean(fieldErrors[field.key])}
											aria-describedby={
												fieldErrors[field.key]
													? `${field.key}-error`
													: undefined
											}
											type="number"
											inputMode={field.step === "1" ? "numeric" : "decimal"}
											step={field.step}
											value={field.value}
											onChange={(event) => field.update(event.target.value)}
										/>
										{fieldErrors[field.key] && (
											<span
												id={`${field.key}-error`}
												className="text-meta text-error"
											>
												{fieldErrors[field.key]}
											</span>
										)}
									</div>
								))}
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
