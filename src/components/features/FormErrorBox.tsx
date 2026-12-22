import { CircleAlert } from "lucide-react";
import { useEffect, useRef } from "react";

interface FormErrorBoxProps {
	message?: string | null;
	focusOnError?: boolean;
}

export function FormErrorBox({
	message,
	focusOnError = false,
}: FormErrorBoxProps) {
	const alertRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (message && focusOnError) alertRef.current?.focus();
	}, [message, focusOnError]);

	if (!message) return null;
	return (
		<div
			ref={alertRef}
			role="alert"
			tabIndex={focusOnError ? -1 : undefined}
			className="ui-alert ui-alert--error"
		>
			<CircleAlert size={17} aria-hidden="true" />
			<span>{message}</span>
		</div>
	);
}
