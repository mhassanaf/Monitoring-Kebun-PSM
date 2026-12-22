import { Dialog } from "@base-ui/react/dialog";
import jsQR from "jsqr";
import { CameraOff, ImageUp, QrCode, X } from "lucide-react";
import {
	type RefObject,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
} from "react";

interface QrScannerModalProps {
	open: boolean;
	triggerRef: RefObject<HTMLButtonElement | null>;
	onClose: () => void;
	onDetected: (code: string, signal: AbortSignal) => Promise<void>;
}

function decodeQrFromImageElement(img: HTMLImageElement): string | null {
	const maxDim = 800;
	const scale = Math.min(
		1,
		maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
	);
	const drawW = Math.max(1, Math.round((img.naturalWidth || 300) * scale));
	const drawH = Math.max(1, Math.round((img.naturalHeight || 300) * scale));
	const pad = 24;

	const canvas = document.createElement("canvas");
	canvas.width = drawW + pad * 2;
	canvas.height = drawH + pad * 2;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return null;

	// Fill the background so transparent PNGs keep a high-contrast QR quiet zone.
	ctx.fillStyle = "#FFFFFF";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(img, pad, pad, drawW, drawH);

	const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
		inversionAttempts: "attemptBoth",
	});
	return decoded?.data?.trim() || null;
}

type CameraState =
	| { kind: "starting" }
	| { kind: "scanning" }
	| { kind: "unavailable"; message: string };

type ScanTask = "image" | "lookup";

async function readQrImage(file: File, signal: AbortSignal) {
	const objectUrl = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = objectUrl;
		try {
			await image.decode();
		} catch {
			throw new Error("Gagal membaca file gambar yang dipilih.");
		}
		return signal.aborted ? null : decodeQrFromImageElement(image);
	} finally {
		URL.revokeObjectURL(objectUrl);
	}
}

export function QrScannerModal({
	open,
	triggerRef,
	onClose,
	onDetected,
}: QrScannerModalProps) {
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const operationRef = useRef<AbortController | null>(null);
	const [manualCode, setManualCode] = useState("");
	const [camera, setCamera] = useState<CameraState>({ kind: "starting" });
	const [task, setTask] = useState<ScanTask | null>(null);
	const [error, setError] = useState<string | null>(null);
	const busy = task !== null;
	const loading = busy || camera.kind === "starting";

	const status =
		task === "image"
			? "Membaca gambar QR…"
			: task === "lookup"
				? "Membuka data pohon…"
				: (error ??
					(camera.kind === "starting"
						? "Mengaktifkan kamera…"
						: camera.kind === "scanning"
							? "Arahkan label QR pohon ke dalam bingkai."
							: camera.message));

	async function scan(input: string | File) {
		if (operationRef.current) return;

		const operation = new AbortController();
		operationRef.current = operation;
		const { signal } = operation;
		setError(null);
		setTask(typeof input === "string" ? "lookup" : "image");

		try {
			const code =
				typeof input === "string" ? input : await readQrImage(input, signal);
			if (signal.aborted) return;
			if (!code) {
				throw new Error(
					"Kode QR tidak terbaca. Pastikan gambar jelas dan tidak terpotong.",
				);
			}

			setTask("lookup");
			// Keep the loading state until the dialog closes or navigation replaces the page.
			await onDetected(code, signal);
		} catch (err) {
			if (!signal.aborted) {
				operationRef.current = null;
				setTask(null);
				setError(err instanceof Error ? err.message : "Gagal membaca kode QR.");
			}
		}
	}

	const scanCameraCode = useEffectEvent((code: string) => void scan(code));

	useEffect(() => {
		if (!open) {
			setCamera({ kind: "starting" });
			setTask(null);
			setError(null);
			return;
		}

		return () => {
			operationRef.current?.abort();
			operationRef.current = null;
		};
	}, [open]);

	useEffect(() => {
		if (!open || !video) return;
		setCamera({ kind: "starting" });

		let active = true;
		let readingFrame = false;
		let lastCode = "";
		let stream: MediaStream | null = null;
		let intervalId: ReturnType<typeof setInterval> | null = null;

		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d", { willReadFrequently: true });

		const start = async () => {
			if (!navigator.mediaDevices?.getUserMedia) {
				setCamera({
					kind: "unavailable",
					message:
						"Kamera tidak tersedia di browser ini. Anda bisa unggah gambar QR atau ketik ID pohon.",
				});
				return;
			}
			try {
				try {
					stream = await navigator.mediaDevices.getUserMedia({
						video: { facingMode: { ideal: "environment" } },
					});
				} catch {
					if (!active) return;
					stream = await navigator.mediaDevices.getUserMedia({
						video: true,
					});
				}

				if (!active) {
					for (const track of stream.getTracks()) track.stop();
					return;
				}
				video.srcObject = stream;
				await video.play();
				if (!active) return;

				const Detector = (
					window as unknown as {
						BarcodeDetector?: new (opts: {
							formats: string[];
						}) => {
							detect: (
								source: HTMLVideoElement,
							) => Promise<{ rawValue?: string }[]>;
						};
					}
				).BarcodeDetector;

				const nativeDetector = Detector
					? new Detector({ formats: ["qr_code"] })
					: null;

				setCamera({ kind: "scanning" });

				intervalId = setInterval(async () => {
					if (
						!active ||
						readingFrame ||
						operationRef.current ||
						video.readyState < 2 ||
						video.videoWidth === 0 ||
						video.videoHeight === 0
					) {
						return;
					}

					readingFrame = true;
					try {
						let raw = "";
						if (nativeDetector) {
							try {
								const results = await nativeDetector.detect(video);
								raw = results[0]?.rawValue?.trim() ?? "";
							} catch {
								// Fall back to jsQR when native scanning fails.
							}
						}

						if (!active || operationRef.current) return;

						if (!raw && ctx) {
							const targetW = Math.min(520, video.videoWidth);
							const scale = targetW / video.videoWidth;
							const targetH = Math.max(
								1,
								Math.round(video.videoHeight * scale),
							);
							if (canvas.width !== targetW || canvas.height !== targetH) {
								canvas.width = targetW;
								canvas.height = targetH;
							}
							ctx.drawImage(video, 0, 0, targetW, targetH);
							const imageData = ctx.getImageData(0, 0, targetW, targetH);
							const code = jsQR(imageData.data, targetW, targetH, {
								inversionAttempts: "attemptBoth",
							});
							raw = code?.data?.trim() ?? "";
						}

						if (raw && raw !== lastCode) scanCameraCode(raw);
						lastCode = raw;
					} finally {
						readingFrame = false;
					}
				}, 300);
			} catch {
				if (active) {
					for (const track of stream?.getTracks() ?? []) track.stop();
					video.srcObject = null;
					setCamera({
						kind: "unavailable",
						message:
							"Izin kamera ditolak atau kamera tidak ditemukan. Unggah gambar QR atau ketik ID pohon.",
					});
				}
			}
		};

		void start();

		return () => {
			active = false;
			if (intervalId) clearInterval(intervalId);
			for (const track of stream?.getTracks() ?? []) track.stop();
			video.srcObject = null;
		};
	}, [open, video]);

	const handleImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = "";
		if (file) void scan(file);
	};

	return (
		<Dialog.Root
			open={open}
			disablePointerDismissal
			onOpenChange={(next) => {
				if (!next) {
					operationRef.current?.abort();
					onClose();
				}
			}}
		>
			<Dialog.Portal>
				<Dialog.Backdrop className="ui-dialog-backdrop" />
				<Dialog.Viewport className="ui-dialog-viewport">
					<Dialog.Popup
						className="ui-dialog-panel w-full max-w-[440px] bg-surface border border-border rounded-panel p-4 sm:p-5 flex flex-col gap-3 shadow-lg"
						finalFocus={triggerRef}
					>
						<div className="flex items-center justify-between">
							<Dialog.Title className="text-section font-semibold text-ink">
								Pindai QR pohon
							</Dialog.Title>
							<Dialog.Close
								aria-label="Tutup pemindai"
								className="ui-icon-button"
							>
								<X className="w-5 h-5" aria-hidden="true" />
							</Dialog.Close>
						</div>

						<div
							className="qr-camera"
							data-preview={camera.kind === "scanning"}
						>
							<video
								ref={setVideo}
								playsInline
								muted
								className="qr-camera-video"
							/>
							{loading ? (
								<div className="qr-camera-overlay" aria-hidden="true">
									<span className="qr-scan-loader">
										<QrCode size={24} />
									</span>
								</div>
							) : camera.kind === "scanning" ? (
								<div className="qr-scan-guide" aria-hidden="true">
									<span className="qr-scan-sweep" />
								</div>
							) : (
								<CameraOff
									aria-hidden="true"
									className="text-muted"
									size={30}
								/>
							)}
						</div>

						<output
							className={
								error && !busy ? "text-meta text-error" : "text-meta text-muted"
							}
						>
							{status}
						</output>

						<div>
							<input
								ref={fileInputRef}
								type="file"
								accept="image/*"
								onChange={handleImageUpload}
								disabled={busy}
								className="hidden"
							/>
							<button
								type="button"
								onClick={() => fileInputRef.current?.click()}
								disabled={busy}
								className="ui-button ui-button--secondary w-full"
							>
								<ImageUp className="w-4 h-4" strokeWidth={2} />
								<span>Unggah gambar QR</span>
							</button>
						</div>

						<form
							onSubmit={(e) => {
								e.preventDefault();
								if (manualCode.trim()) void scan(manualCode.trim());
							}}
							className="flex flex-col gap-2 pt-2 border-t border-border"
						>
							<label
								htmlFor="qr-manual-input"
								className="text-meta font-semibold text-ink"
							>
								ID pohon
							</label>
							<input
								id="qr-manual-input"
								type="text"
								value={manualCode}
								disabled={busy}
								onChange={(e) => setManualCode(e.target.value)}
								placeholder="ARJ-B03-127"
								className="ui-input w-full"
							/>
							<button
								type="submit"
								disabled={busy}
								className="ui-button ui-button--primary w-full"
							>
								Cari Pohon
							</button>
						</form>
					</Dialog.Popup>
				</Dialog.Viewport>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
