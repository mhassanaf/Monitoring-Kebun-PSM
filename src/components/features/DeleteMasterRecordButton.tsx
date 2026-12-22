import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { MasterRecordKind } from "#/lib/validation/schemas";
import { deleteMasterRecordFn } from "#/server/functions/farm-management";
import { FormErrorBox } from "./FormErrorBox";

const labels: Record<MasterRecordKind, string> = {
	farm: "kebun",
	block: "blok",
	tree: "pohon",
	warehouse: "gudang",
	grade: "grade",
	buyer: "pembeli",
};

export function DeleteMasterRecordButton({
	kind,
	id,
	name,
	disabled,
	onDeleted,
}: {
	kind: MasterRecordKind;
	id: string;
	name: string;
	disabled?: boolean;
	onDeleted: () => void | Promise<void>;
}) {
	const [open, setOpen] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const cancelButton = useRef<HTMLButtonElement>(null);
	const busy = useRef(false);
	const label = labels[kind];

	async function remove() {
		if (busy.current) return;
		busy.current = true;
		setDeleting(true);
		setError(null);
		try {
			await deleteMasterRecordFn({ data: { kind, id } });
			setOpen(false);
			await onDeleted();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menghapus data.");
		} finally {
			busy.current = false;
			setDeleting(false);
		}
	}

	return (
		<AlertDialog.Root
			open={open}
			onOpenChange={(nextOpen) => {
				if (busy.current) return;
				setOpen(nextOpen);
				if (nextOpen) setError(null);
			}}
		>
			<AlertDialog.Trigger
				className="ui-button ui-button--delete shrink-0"
				disabled={disabled}
				aria-label={`Hapus ${label} ${name}`}
			>
				<Trash2 size={16} aria-hidden="true" /> Hapus
			</AlertDialog.Trigger>
			<AlertDialog.Portal>
				<AlertDialog.Backdrop className="ui-dialog-backdrop" />
				<AlertDialog.Viewport className="ui-dialog-viewport">
					<AlertDialog.Popup
						className="ui-dialog-panel grid w-full max-w-sm gap-3 rounded-panel border border-border bg-surface p-4 shadow-lg sm:p-5"
						initialFocus={cancelButton}
					>
						<AlertDialog.Title className="text-base font-semibold text-ink">
							Hapus {label}?
						</AlertDialog.Title>
						<AlertDialog.Description className="break-words text-sm text-muted">
							<strong className="text-ink">{name}</strong> akan dihapus secara
							permanen.
							{kind === "farm" && " Penugasan pada kebun ini ikut dihapus."}
						</AlertDialog.Description>
						<FormErrorBox message={error} />
						<div className="grid grid-cols-2 gap-2">
							<AlertDialog.Close
								ref={cancelButton}
								className="ui-button ui-button--secondary"
								disabled={deleting}
							>
								Batal
							</AlertDialog.Close>
							<button
								type="button"
								className="ui-button ui-button--danger"
								disabled={deleting}
								onClick={() => void remove()}
							>
								{deleting ? "Menghapus…" : "Hapus"}
							</button>
						</div>
					</AlertDialog.Popup>
				</AlertDialog.Viewport>
			</AlertDialog.Portal>
		</AlertDialog.Root>
	);
}
