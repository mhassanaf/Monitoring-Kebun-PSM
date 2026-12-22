import type { ReviewStatus } from "#/db/types";

export function TransactionReviewBadge({
	status,
	awaitingReceipt,
}: {
	status?: ReviewStatus | null;
	awaitingReceipt?: boolean;
}) {
	if (status === "rejected")
		return <span className="ui-status ui-status--error">Ditolak</span>;
	const completed = Boolean(status) && !awaitingReceipt;
	return (
		<span
			className={
				completed
					? "ui-status ui-status--positive"
					: "ui-status ui-status--pending"
			}
		>
			{awaitingReceipt
				? "Menunggu penerimaan"
				: completed
					? "Selesai"
					: "Menunggu verifikasi"}
		</span>
	);
}
