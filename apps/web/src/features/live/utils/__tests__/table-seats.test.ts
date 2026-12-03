import { describe, expect, it } from "vitest";
import {
	buildSeats,
	type SeatedPlayer,
	seatCount,
} from "@/features/live/utils/table-seats";

function seated(
	seatPosition: number | null,
	player: Partial<SeatedPlayer["player"]> = {},
	isActive = true
): SeatedPlayer {
	return {
		isActive,
		player: {
			isSelf: false,
			isTemporary: false,
			name: "Kenji",
			tags: [],
			...player,
		},
		seatPosition,
	};
}

describe("seatCount", () => {
	it("uses the rule's table size from 2 to 10 and falls back to 9 otherwise", () => {
		expect(seatCount(2)).toBe(2);
		expect(seatCount(10)).toBe(10);
		expect(seatCount(null)).toBe(9);
		expect(seatCount(1)).toBe(9);
		expect(seatCount(11)).toBe(9);
	});
});

describe("buildSeats", () => {
	it("places active players by zero-based seat position and ignores players who left", () => {
		const seats = buildSeats(
			[
				seated(0, { isSelf: true, name: "Me" }),
				seated(2, { name: "Gone" }, false),
				seated(2, { isTemporary: true, name: "Seat 3" }),
				seated(4, { tags: [{ color: "red", id: "t1", name: "Reg" }] }),
				seated(null, { name: "Standing" }),
			],
			6
		);

		expect(seats.map((seat) => seat.label)).toEqual([
			"Seat 1, you",
			"Seat 2, empty",
			"Seat 3, Seat 3",
			"Seat 4, empty",
			"Seat 5, Kenji",
			"Seat 6, empty",
		]);
		expect(seats.map((seat) => seat.kind)).toEqual([
			"hero",
			"empty",
			"temporary",
			"empty",
			"player",
			"empty",
		]);
		expect(seats[4]?.color).toBe("var(--tag-red, var(--border))");
	});
});
