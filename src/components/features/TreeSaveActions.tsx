export function TreeSaveActions({
	formId,
	saving,
	nextTreeCode,
}: {
	formId: string;
	saving: boolean;
	nextTreeCode?: string;
}) {
	return (
		<div className="tree-save-actions">
			<button
				type="submit"
				form={formId}
				disabled={saving}
				className="ui-button ui-button--primary"
			>
				{saving ? "Menyimpan…" : "Simpan"}
			</button>
			{nextTreeCode && (
				<button
					type="submit"
					form={formId}
					value="next"
					disabled={saving}
					className="ui-button ui-button--secondary"
				>
					<span>
						Simpan & lanjut{" "}
						<span className="block text-xs font-medium">{nextTreeCode}</span>
					</span>
				</button>
			)}
		</div>
	);
}
