import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { DeleteMasterRecordButton } from "#/components/features/DeleteMasterRecordButton";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { COMMODITY_LABELS } from "#/lib/glossary";
import {
	createBuyerSchema,
	createGradeSchema,
	createWarehouseSchema,
} from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	createBuyerFn,
	createGradeFn,
	createWarehouseFn,
	getMasterDataFn,
} from "#/server/functions/farm-management";

export const Route = createFileRoute("/kelola/master-data")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getMasterDataFn();
	},
	component: MasterDataPage,
});

function MasterDataPage() {
	const { warehouses, grades, buyers } = Route.useLoaderData();
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const [whCode, setWhCode] = useState("");
	const [whName, setWhName] = useState("");

	const [gradeCommodity, setGradeCommodity] = useState("");
	const [gradeCode, setGradeCode] = useState("");
	const [gradeName, setGradeName] = useState("");
	const [gradeSize, setGradeSize] = useState("");

	const [buyerName, setBuyerName] = useState("");
	const [buyerType, setBuyerType] = useState("ritel");

	async function afterDelete(label: string) {
		setError(null);
		setNotice(`${label} berhasil dihapus.`);
		await router.invalidate();
	}

	const handleWarehouse = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice(null);
		const parsed = createWarehouseSchema.safeParse({
			code: whCode,
			name: whName,
		});
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Data gudang belum valid.");
			return;
		}
		setBusy(true);
		try {
			await createWarehouseFn({ data: parsed.data });
			setWhCode("");
			setWhName("");
			setNotice("Gudang berhasil ditambahkan.");
			await router.invalidate();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menambah gudang.");
		} finally {
			setBusy(false);
		}
	};

	const handleGrade = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice(null);
		const parsed = createGradeSchema.safeParse({
			commodity: gradeCommodity,
			code: gradeCode,
			name: gradeName,
			sizeSpec: gradeSize || null,
		});
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Data grade belum valid.");
			return;
		}
		setBusy(true);
		try {
			await createGradeFn({ data: parsed.data });
			setGradeCode("");
			setGradeName("");
			setGradeSize("");
			setNotice("Grade berhasil ditambahkan.");
			await router.invalidate();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menambah grade.");
		} finally {
			setBusy(false);
		}
	};

	const handleBuyer = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice(null);
		const parsed = createBuyerSchema.safeParse({
			name: buyerName,
			type: buyerType,
		});
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Data pembeli belum valid.");
			return;
		}
		setBusy(true);
		try {
			await createBuyerFn({ data: parsed.data });
			setBuyerName("");
			setNotice("Pembeli berhasil ditambahkan.");
			await router.invalidate();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menambah pembeli.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<WorkspaceShell
			title="Master data"
			subtitle="Kelola gudang, grade komoditas, dan pembeli."
		>
			<FormErrorBox message={error} />
			{notice && (
				<output className="block ui-alert ui-alert--success">{notice}</output>
			)}

			<div className="ui-record-grid">
				<section className="ui-panel ui-form-panel">
					<h2 className="text-base font-semibold text-ink">Gudang</h2>
					<form onSubmit={handleWarehouse} className="ui-form-fields">
						<label className="ui-field">
							Kode gudang
							<input
								type="text"
								value={whCode}
								onChange={(e) => setWhCode(e.target.value)}
								placeholder="Contoh GDG-D"
								className="ui-input w-full"
							/>
						</label>
						<label className="ui-field">
							Nama gudang
							<input
								type="text"
								value={whName}
								onChange={(e) => setWhName(e.target.value)}
								className="ui-input w-full"
							/>
						</label>
						<button
							type="submit"
							disabled={busy}
							className="ui-button ui-button--primary w-full"
						>
							Tambah gudang
						</button>
					</form>
					<div className="divide-y divide-border pt-2">
						{warehouses.map((w) => (
							<div
								key={w.id}
								className="flex items-center justify-between gap-3 py-2 text-meta"
							>
								<div className="min-w-0 break-words">
									<p className="font-semibold text-ink">{w.name}</p>
									<p className="text-muted">{w.code}</p>
								</div>
								<DeleteMasterRecordButton
									kind="warehouse"
									id={w.id}
									name={`${w.name} (${w.code})`}
									disabled={busy}
									onDeleted={() => afterDelete("Gudang")}
								/>
							</div>
						))}
					</div>
				</section>

				<section className="ui-panel ui-form-panel">
					<h2 className="text-base font-semibold text-ink">Grade komoditas</h2>
					<form onSubmit={handleGrade} className="ui-form-fields">
						<label className="ui-field">
							Komoditas grade
							<input
								maxLength={40}
								value={gradeCommodity}
								onChange={(e) => setGradeCommodity(e.target.value)}
								className="ui-input w-full"
							/>
						</label>
						<label className="ui-field">
							Kode grade
							<input
								type="text"
								value={gradeCode}
								onChange={(e) => setGradeCode(e.target.value)}
								placeholder="Contoh A atau B"
								className="ui-input w-full"
							/>
						</label>
						<label className="ui-field">
							Nama grade
							<input
								type="text"
								value={gradeName}
								onChange={(e) => setGradeName(e.target.value)}
								className="ui-input w-full"
							/>
						</label>
						<label className="ui-field">
							Spesifikasi ukuran grade
							<input
								type="text"
								value={gradeSize}
								onChange={(e) => setGradeSize(e.target.value)}
								placeholder="Contoh 300–450 g/buah"
								className="ui-input w-full"
							/>
						</label>
						<button
							type="submit"
							disabled={busy}
							className="ui-button ui-button--primary w-full"
						>
							Tambah grade
						</button>
					</form>
					<div className="divide-y divide-border pt-2">
						{grades.map((g) => (
							<div
								key={g.id}
								className="flex items-center justify-between gap-3 py-2 text-meta"
							>
								<div className="min-w-0 break-words">
									<p className="font-semibold text-ink">{g.name}</p>
									<p className="text-muted">
										{COMMODITY_LABELS[g.commodity] ?? g.commodity} · {g.code}
									</p>
									{g.sizeSpec && <p className="text-muted">{g.sizeSpec}</p>}
								</div>
								<DeleteMasterRecordButton
									kind="grade"
									id={g.id}
									name={`${g.name} · ${COMMODITY_LABELS[g.commodity] ?? g.commodity} (${g.code})`}
									disabled={busy}
									onDeleted={() => afterDelete("Grade")}
								/>
							</div>
						))}
					</div>
				</section>

				<section className="ui-panel ui-form-panel">
					<h2 className="text-base font-semibold text-ink">Pembeli</h2>
					<form onSubmit={handleBuyer} className="ui-form-fields">
						<label className="ui-field">
							Nama pembeli atau distributor
							<input
								type="text"
								value={buyerName}
								onChange={(e) => setBuyerName(e.target.value)}
								className="ui-input w-full"
							/>
						</label>
						<label className="ui-field">
							Tipe pembeli
							<select
								value={buyerType}
								onChange={(e) => setBuyerType(e.target.value)}
								className="ui-input w-full"
							>
								<option value="ritel">Ritel</option>
								<option value="pengepul">Pengepul</option>
								<option value="supermarket">Supermarket</option>
								<option value="distributor">Distributor</option>
							</select>
						</label>
						<button
							type="submit"
							disabled={busy}
							className="ui-button ui-button--primary w-full"
						>
							Tambah pembeli
						</button>
					</form>
					<div className="divide-y divide-border pt-2">
						{buyers.map((b) => (
							<div
								key={b.id}
								className="flex items-center justify-between gap-3 py-2 text-meta"
							>
								<div className="min-w-0 break-words">
									<p className="font-semibold text-ink">{b.name}</p>
									<p className="text-muted capitalize">{b.type}</p>
								</div>
								<DeleteMasterRecordButton
									kind="buyer"
									id={b.id}
									name={b.name}
									disabled={busy}
									onDeleted={() => afterDelete("Pembeli")}
								/>
							</div>
						))}
					</div>
				</section>
			</div>
		</WorkspaceShell>
	);
}
