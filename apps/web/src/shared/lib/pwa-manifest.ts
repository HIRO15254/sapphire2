import type { ManifestOptions } from "vite-plugin-pwa";

export const pwaManifest: Partial<ManifestOptions> = {
	background_color: "#08090a",
	description: "Track sessions, stats and balances in one place.",
	name: "sapphire2",
	short_name: "sapphire2",
	start_url: "/",
	theme_color: "#08090a",
};
