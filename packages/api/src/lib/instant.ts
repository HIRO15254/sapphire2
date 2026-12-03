import z from "zod";

export const EVENT_CLOCK_SKEW_SECONDS = 60;

export const instantSchema = z.number().int().min(0).max(253_402_300_799);

export const pastInstantSchema = instantSchema.refine(
	(seconds) =>
		seconds <= Math.floor(Date.now() / 1000) + EVENT_CLOCK_SKEW_SECONDS,
	`A time cannot be more than ${EVENT_CLOCK_SKEW_SECONDS} seconds in the future`
);
