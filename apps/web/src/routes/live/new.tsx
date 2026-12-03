import { createFileRoute } from "@tanstack/react-router";
import { LiveStartPage } from "@/features/live/pages/live-start-page";

export const Route = createFileRoute("/live/new")({
	component: LiveStartPage,
});
