export function isLocalRuntime(): boolean {
	return (
		["development", "test"].includes(process.env.NODE_ENV ?? "") &&
		(!process.env.PSM_ENV || process.env.PSM_ENV === "local")
	);
}

export function isSimulationAuthAllowed(): boolean {
	return isLocalRuntime() && process.env.PSM_ENABLE_DEMO === "true";
}
