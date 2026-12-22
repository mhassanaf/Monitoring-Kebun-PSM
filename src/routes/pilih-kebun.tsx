import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { COMMODITY_LABELS, ROLE_LABELS } from "#/lib/glossary";
import { getSessionFn, selectFarmFn } from "#/server/functions/auth";

import {
	canSetupFirstFarmFn,
	setupFirstFarmFn,
} from "#/server/functions/farm-setup";

export const Route = createFileRoute("/pilih-kebun")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) {
			throw redirect({ to: "/login" });
		}
		return {
			session,
			canSetup: !session.assignments.length && (await canSetupFirstFarmFn()),
		};
	},
	component: SelectFarmPage,
});

function SelectFarmPage() {
	const { session, canSetup } = Route.useLoaderData();
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);

	const handleSelect = async (farmId: string) => {
		setError(null);
		try {
			await selectFarmFn({ data: { farmId } });
			await router.navigate({ to: "/" });
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal memilih kebun.");
		}
	};

	if (canSetup) return <FirstFarmForm userName={session.user.name} />;

	return (
		<WorkspaceShell title="Pilih kebun" subtitle={session.user.name} standalone>
			<p className="text-sm font-normal text-muted">
				Pilih kebun yang akan dikerjakan pada sesi ini. Peran akun mengikuti
				penugasan per kebun.
			</p>

			<FormErrorBox message={error} />

			<div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
				{session.assignments.map((item) => {
					const isSelected = session.activeFarm?.id === item.farm.id;
					return (
						<button
							key={item.farm.id}
							type="button"
							onClick={() => void handleSelect(item.farm.id)}
							className={`w-full bg-surface rounded-panel p-4 sm:p-5 flex items-center justify-between text-left border cursor-pointer transition-colors ${
								isSelected
									? "border-primary bg-selected"
									: "border-border hover:border-primary/60 hover:bg-canvas active:bg-selected"
							}`}
						>
							<div className="flex flex-col gap-0.5 min-w-0 pr-3">
								<span className="text-base font-semibold text-ink truncate">
									{item.farm.name}
								</span>
								<span className="text-meta font-normal text-muted">
									Komoditas{" "}
									{COMMODITY_LABELS[item.farm.commodity] ?? item.farm.commodity}{" "}
									· {ROLE_LABELS[item.role]}
								</span>
							</div>
							<ChevronRight className="w-5 h-5 text-muted shrink-0" />
						</button>
					);
				})}
				{session.assignments.length === 0 && (
					<div className="sm:col-span-2 ui-panel text-sm text-muted">
						Akun Anda belum memiliki penugasan kebun. Hubungi admin.
					</div>
				)}
			</div>
		</WorkspaceShell>
	);
}

function FirstFarmForm({ userName }: { userName: string }) {
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	return (
		<WorkspaceShell title="Buat kebun pertama" subtitle={userName} standalone>
			<form
				className="ui-panel ui-form-panel"
				onSubmit={async (event) => {
					event.preventDefault();
					if (busy) return;
					const values = new FormData(event.currentTarget);
					setBusy(true);
					setError(null);
					try {
						await setupFirstFarmFn({
							data: {
								code: String(values.get("code") ?? ""),
								name: String(values.get("name") ?? ""),
								commodity: String(values.get("commodity") ?? ""),
							},
						});
						window.location.assign("/admin/penugasan");
					} catch (err) {
						setError(
							err instanceof Error ? err.message : "Gagal membuat kebun.",
						);
						setBusy(false);
					}
				}}
			>
				<FormErrorBox message={error} />
				<div className="ui-form-grid">
					{[
						{ name: "code", label: "Kode kebun", min: 2, max: 12 },
						{ name: "name", label: "Nama kebun", min: 3, max: 100 },
					].map((field) => (
						<label key={field.name} className="ui-field">
							{field.label}
							<input
								name={field.name}
								required
								minLength={field.min}
								maxLength={field.max}
								className="ui-input"
							/>
						</label>
					))}
					<label className="ui-field">
						Komoditas
						<input
							maxLength={40}
							placeholder="Nama komoditas"
							name="commodity"
							required
							defaultValue=""
							className="ui-input"
						/>
					</label>
				</div>
				<button
					type="submit"
					disabled={busy}
					className="ui-button ui-button--primary justify-self-start"
				>
					{busy ? "Menyimpan…" : "Buat Kebun"}
				</button>
			</form>
		</WorkspaceShell>
	);
}
