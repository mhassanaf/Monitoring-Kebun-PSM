import { Calendar } from "lucide-react";
import { useId, useState } from "react";

interface DateQuickPickerProps {
	label: string;
	value: string; // YYYY-MM-DD
	onChange: (nextDate: string) => void;
}

function toIsoLocal(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function getTodayIso(): string {
	return toIsoLocal(new Date());
}

export function getYesterdayIso(): string {
	const d = new Date();
	d.setDate(d.getDate() - 1);
	return toIsoLocal(d);
}

export function DateQuickPicker({
	label,
	value,
	onChange,
}: DateQuickPickerProps) {
	const titleId = useId();
	const today = getTodayIso();
	const yesterday = getYesterdayIso();
	const [showCustomInput, setShowCustomInput] = useState(
		value !== today && value !== yesterday,
	);

	const isToday = !showCustomInput && value === today;
	const isYesterday = !showCustomInput && value === yesterday;
	const isCustom = showCustomInput || (!isToday && !isYesterday);

	return (
		<fieldset className="flex min-w-0 flex-col">
			<legend
				id={titleId}
				className="mb-1.5 block text-sm font-semibold text-ink"
			>
				{label}
			</legend>
			<div className="grid grid-cols-3 gap-2 w-full">
				<button
					type="button"
					aria-pressed={isToday}
					onClick={() => {
						setShowCustomInput(false);
						onChange(today);
					}}
					className="ui-choice"
				>
					Hari ini
				</button>
				<button
					type="button"
					aria-pressed={isYesterday}
					onClick={() => {
						setShowCustomInput(false);
						onChange(yesterday);
					}}
					className="ui-choice"
				>
					Kemarin
				</button>
				<button
					type="button"
					aria-pressed={isCustom}
					aria-label="Pilihan tanggal lainnya"
					onClick={() => setShowCustomInput(true)}
					className="ui-choice"
				>
					<Calendar
						aria-hidden="true"
						className="hidden w-4 h-4 shrink-0 sm:block"
						strokeWidth={2}
					/>
					<span>Lainnya</span>
				</button>
			</div>
			{isCustom && (
				<input
					type="date"
					aria-labelledby={titleId}
					value={value}
					onChange={(e) => {
						if (e.target.value) onChange(e.target.value);
					}}
					className="ui-input mt-2 w-full"
				/>
			)}
		</fieldset>
	);
}
