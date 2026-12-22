import QRCode from "qrcode";
import { isLocalRuntime } from "#/db/runtime";
import { treePath } from "#/lib/tree-link";

export function labelOrigin(): string {
	const configured =
		process.env.APP_BASE_URL?.trim() || process.env.BETTER_AUTH_URL?.trim();
	if (!configured)
		throw new Error(
			"Atur APP_BASE_URL ke alamat aplikasi yang dapat dibuka dari HP.",
		);
	const url = new URL(configured);
	if (
		(url.protocol !== "https:" &&
			!(isLocalRuntime() && url.protocol === "http:")) ||
		url.username ||
		url.password ||
		url.search ||
		url.hash ||
		url.pathname !== "/"
	) {
		throw new Error(
			"APP_BASE_URL harus berupa alamat dasar aplikasi. Gunakan HTTPS di staging.",
		);
	}
	return url.origin;
}

export async function makeTreeLabel(
	origin: string,
	code: string,
): Promise<string> {
	const svg = await QRCode.toString(origin + treePath(code), {
		type: "svg",
		errorCorrectionLevel: "H",
		margin: 4,
	});
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
