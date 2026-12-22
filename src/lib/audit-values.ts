import type { ReviewStatus } from "#/db/types";
import { REVIEW_STATUS_LABELS } from "./glossary";

export function formatAuditValues(values: Record<string, unknown>): string {
	const entries = Object.entries(values);
	if (!entries.length) return "-";
	return entries
		.map(([key, value]) => {
			if (key === "reviewStatus")
				return (
					"Verifikasi: " +
					(REVIEW_STATUS_LABELS[value as ReviewStatus] ?? "Menunggu verifikasi")
				);
			return key + ": " + (value == null ? "-" : String(value));
		})
		.join(" · ");
}
