import type { AppRouter } from "@sapphire2/api/routers/index";
import type { inferRouterOutputs } from "@trpc/server";

type Outputs = inferRouterOutputs<AppRouter>;

export type LiveEntry = Outputs["live"]["list"]["items"][number];
export type LiveEntryDetail = Outputs["live"]["getById"];
export type LiveEvent = LiveEntryDetail["events"][number];
export type TablePlayer = Outputs["tablePlayer"]["list"]["items"][number];
export type LiveKind = LiveEntry["kind"];
type PlaySession = LiveEntry["playSessions"][number];

const WHOLE_NUMBER = /^\d{1,3}(?:,?\d{3})*$/u;

export function parseWholeNumber(text: string): number | null {
	const trimmed = text.trim();
	return WHOLE_NUMBER.test(trimmed)
		? Number(trimmed.replaceAll(",", ""))
		: null;
}

export function currentPlay(
	entry: Pick<LiveEntry, "playSessions">
): PlaySession | null {
	return entry.playSessions.find((play) => play.status !== "ended") ?? null;
}

export function findActiveLive(items: readonly LiveEntry[]): LiveEntry | null {
	return items.find((entry) => currentPlay(entry) !== null) ?? null;
}

export function isCockpitPath(pathname: string): boolean {
	return pathname.startsWith("/live/") && pathname !== "/live/new";
}

function isLater(event: LiveEvent, than: LiveEvent): boolean {
	const time = new Date(event.occurredAt).getTime();
	const thanTime = new Date(than.occurredAt).getTime();
	return time === thanTime ? event.sortOrder > than.sortOrder : time > thanTime;
}

export function latestEvent(
	events: readonly LiveEvent[],
	eventType: string
): LiveEvent | null {
	let latest: LiveEvent | null = null;
	for (const event of events) {
		if (event.eventType === eventType && (!latest || isLater(event, latest))) {
			latest = event;
		}
	}
	return latest;
}

export function currentStack(detail: LiveEntryDetail): number | null {
	if (detail.kind === "tournament") {
		return detail.progress?.currentStack ?? null;
	}
	const amount = latestEvent(detail.events, "update_stack")?.payload
		.stackAmount;
	return typeof amount === "number" ? amount : null;
}

export function liveTitle(
	entry: Pick<LiveEntry, "kind" | "title">,
	masterName: string | null
): string {
	if (entry.title) {
		return entry.title;
	}
	if (masterName) {
		return masterName;
	}
	return entry.kind === "cash" ? "Cash game" : "Tournament";
}
