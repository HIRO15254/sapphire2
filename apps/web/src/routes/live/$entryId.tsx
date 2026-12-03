import { createFileRoute } from "@tanstack/react-router";
import { LiveCockpitPage } from "@/features/live/pages/live-cockpit-page";

export const Route = createFileRoute("/live/$entryId")({
	component: RouteComponent,
});

function RouteComponent() {
	const { entryId } = Route.useParams();
	return <LiveCockpitPage entryId={entryId} />;
}
