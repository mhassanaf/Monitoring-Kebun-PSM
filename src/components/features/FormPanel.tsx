import type { ReactNode } from "react";

interface FormPanelProps {
	title: string;
	children: ReactNode;
	actions?: ReactNode;
	disabled?: boolean;
	compact?: boolean;
}

export function FormPanel({
	title,
	children,
	actions,
	disabled,
	compact,
}: FormPanelProps) {
	return (
		<fieldset
			className={compact ? "entry-panel entry-panel--compact" : "entry-panel"}
			disabled={disabled}
		>
			<legend className="sr-only">{title}</legend>
			<div className="entry-panel-heading">
				<p className="entry-panel-title" aria-hidden="true">
					{title}
				</p>
				{actions}
			</div>
			{children}
		</fieldset>
	);
}
