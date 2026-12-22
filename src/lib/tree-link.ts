export function treePath(code: string): string {
	return `/p/${encodeURIComponent(code)}`;
}

// Only a canonical tree path may be carried through the login callback.
export function treeReturnPath(value: unknown): string | undefined {
	if (typeof value !== "string" || !/^\/p\/[^/?#]+$/.test(value)) return;
	try {
		const code = decodeURIComponent(value.slice(3));
		if (
			code === "." ||
			code === ".." ||
			!code.trim() ||
			treePath(code) !== value
		)
			return;
		return value;
	} catch {
		return;
	}
}
