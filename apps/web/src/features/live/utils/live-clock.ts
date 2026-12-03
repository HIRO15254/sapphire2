import { formatHoursMinutes } from "@/utils/format-elapsed-time";

const CLOCK_TIME = /^(?<hours>\d{1,2}):(?<minutes>\d{2})$/u;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const STALE_AFTER_MINUTES = 20;
const CRITICAL_AFTER_MINUTES = 45;

export type StackFreshness = "critical" | "fresh" | "stale";

function pad(value: number): string {
	return String(value).padStart(2, "0");
}

export function clockTime(date: Date): string {
	return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function clockTimeOnDay(text: string, day: Date): Date | null {
	const match = CLOCK_TIME.exec(text.trim());
	const hours = Number(match?.groups?.hours);
	const minutes = Number(match?.groups?.minutes);
	if (!match || hours > 23 || minutes > 59) {
		return null;
	}
	const date = new Date(day);
	date.setHours(hours, minutes, 0, 0);
	return date;
}

export function minutesSince(at: Date | string, now: number): number {
	return Math.max(
		0,
		Math.floor((now - new Date(at).getTime()) / MS_PER_MINUTE)
	);
}

export function stackFreshness(minutesAgo: number): StackFreshness {
	if (minutesAgo >= CRITICAL_AFTER_MINUTES) {
		return "critical";
	}
	return minutesAgo >= STALE_AFTER_MINUTES ? "stale" : "fresh";
}

export function formatAgo(minutesAgo: number): string {
	return minutesAgo === 0 ? "now" : `${formatHoursMinutes(minutesAgo)} ago`;
}

export function formatStopwatch(since: Date | string, now: number): string {
	const total = Math.max(
		0,
		Math.floor((now - new Date(since).getTime()) / MS_PER_SECOND)
	);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = pad(total % 60);
	return hours > 0
		? `${hours}:${pad(minutes)}:${seconds}`
		: `${minutes}:${seconds}`;
}
