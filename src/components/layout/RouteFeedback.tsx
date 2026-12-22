function RouteFeedback({ missing = false }: { missing?: boolean }) {
	return (
		<div className="login-layout">
			<main className="ui-panel login-card grid gap-4">
				<h1>
					{missing ? "Halaman tidak ditemukan" : "Halaman belum bisa dibuka"}
				</h1>
				<p>
					{missing
						? "Periksa alamat halaman atau kembali ke beranda."
						: "Periksa koneksi Anda lalu coba muat halaman ini kembali."}
				</p>
				{!missing && (
					<button
						type="button"
						className="ui-button ui-button--primary"
						onClick={() => window.location.reload()}
					>
						Muat ulang
					</button>
				)}
				<a href="/" className="ui-button ui-button--secondary">
					Ke beranda
				</a>
			</main>
		</div>
	);
}

export function RouteError() {
	return <RouteFeedback />;
}

export function RouteNotFound() {
	return <RouteFeedback missing />;
}
