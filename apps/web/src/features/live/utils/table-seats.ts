import type { TablePlayer } from "./live-entry";

export type SeatedPlayer = Pick<TablePlayer, "isActive" | "seatPosition"> & {
	player: Pick<
		TablePlayer["player"],
		"isSelf" | "isTemporary" | "name" | "tags"
	>;
};

export interface SeatPoint {
	x: number;
	y: number;
}

export type SeatKind = "empty" | "hero" | "player" | "temporary";

export interface SeatView {
	color: string;
	kind: SeatKind;
	label: string;
	name: string;
	number: number;
	point: SeatPoint;
	position: number;
}

const point = (x: number, y: number): SeatPoint => ({ x, y });

const DEFAULT_SEAT_COUNT = 9;
const MIN_SEAT_COUNT = 2;
const MAX_SEAT_COUNT = 10;
const DEALER_PULL = 0.36;

const SEAT_LAYOUTS: Record<number, SeatPoint[]> = {
	2: [point(14.5, 49), point(85.5, 49)],
	3: [point(26, 85.8), point(50, 14.2), point(74, 85.8)],
	4: [point(26, 85.8), point(31, 14.2), point(69, 14.2), point(74, 85.8)],
	5: [
		point(26, 85.8),
		point(14.5, 49),
		point(50, 14.2),
		point(85.5, 49),
		point(74, 85.8),
	],
	6: [
		point(26, 85.8),
		point(14.5, 49),
		point(31, 14.2),
		point(69, 14.2),
		point(85.5, 49),
		point(74, 85.8),
	],
	7: [
		point(26, 85.8),
		point(14.5, 63),
		point(14.5, 35),
		point(50, 14.2),
		point(85.5, 35),
		point(85.5, 63),
		point(74, 85.8),
	],
	8: [
		point(26, 85.8),
		point(14.5, 63),
		point(14.5, 35),
		point(38, 14.2),
		point(62, 14.2),
		point(85.5, 35),
		point(85.5, 63),
		point(74, 85.8),
	],
	9: [
		point(26, 85.8),
		point(14.5, 63),
		point(14.5, 35),
		point(31, 14.2),
		point(50, 14.2),
		point(69, 14.2),
		point(85.5, 35),
		point(85.5, 63),
		point(74, 85.8),
	],
	10: [
		point(26, 85.8),
		point(14.5, 70),
		point(14.5, 49),
		point(20, 27),
		point(38, 14.2),
		point(62, 14.2),
		point(80, 27),
		point(85.5, 49),
		point(85.5, 70),
		point(74, 85.8),
	],
};

export function seatCount(tableSize: number | null): number {
	return tableSize !== null &&
		tableSize >= MIN_SEAT_COUNT &&
		tableSize <= MAX_SEAT_COUNT
		? tableSize
		: DEFAULT_SEAT_COUNT;
}

function seatColor(player: SeatedPlayer): string {
	if (player.player.isSelf) {
		return "var(--primary)";
	}
	if (player.player.isTemporary) {
		return "var(--warning-text)";
	}
	const [tag] = player.player.tags;
	return tag ? `var(--tag-${tag.color}, var(--border))` : "var(--border)";
}

function seatKind(player: SeatedPlayer): SeatKind {
	if (player.player.isSelf) {
		return "hero";
	}
	return player.player.isTemporary ? "temporary" : "player";
}

export function buildSeats(
	players: readonly SeatedPlayer[],
	count: number
): SeatView[] {
	const layout = SEAT_LAYOUTS[count] ?? SEAT_LAYOUTS[DEFAULT_SEAT_COUNT] ?? [];
	return layout.map((seatPoint, position) => {
		const number = position + 1;
		const seated = players.find(
			(player) => player.isActive && player.seatPosition === position
		);
		if (!seated) {
			return {
				color: "var(--border)",
				kind: "empty",
				label: `Seat ${number}, empty`,
				name: "",
				number,
				point: seatPoint,
				position,
			};
		}
		const kind = seatKind(seated);
		const name = kind === "hero" ? "You" : seated.player.name;
		return {
			color: seatColor(seated),
			kind,
			label: `Seat ${number}, ${kind === "hero" ? "you" : name}`,
			name,
			number,
			point: seatPoint,
			position,
		};
	});
}

export function dealerPoint(seat: SeatPoint): SeatPoint {
	return {
		x: seat.x + (50 - seat.x) * DEALER_PULL,
		y: seat.y + (50 - seat.y) * DEALER_PULL,
	};
}
