import { IconUser, IconUserQuestion, IconUserStar } from "@tabler/icons-react";
import type { SeatPoint, SeatView } from "@/features/live/utils/table-seats";

export interface LiveTableProps {
	dealer: { label: string; point: SeatPoint } | null;
	detail: string | null;
	seats: SeatView[];
	stack: string;
	standing: { label: string; value: string } | null;
}

const SEAT_ICONS = {
	hero: IconUserStar,
	player: IconUser,
	temporary: IconUserQuestion,
} as const;

const SEAT_TEXT = {
	hero: "var(--primary-text)",
	player: "var(--foreground)",
	temporary: "var(--warning-text)",
} as const;

function Seat({ seat }: { seat: SeatView }) {
	if (seat.kind === "empty") {
		return (
			<span
				aria-label={seat.label}
				className="border-border bg-background text-muted-foreground flex size-7 items-center justify-center rounded-full border border-dashed font-mono text-[11px]"
				role="img"
			>
				<span aria-hidden>{seat.number}</span>
			</span>
		);
	}
	const SeatIcon = SEAT_ICONS[seat.kind];
	const color = SEAT_TEXT[seat.kind];
	return (
		<span aria-label={seat.label} className="relative flex" role="img">
			<span
				className="flex size-10 items-center justify-center rounded-full border"
				style={{
					background: `color-mix(in oklab, ${seat.color} 14%, var(--background))`,
					borderColor: seat.color,
					color,
				}}
			>
				<SeatIcon aria-hidden className="size-[18px]" />
			</span>
			<span
				aria-hidden
				className="border-border bg-card absolute -bottom-2 left-1/2 max-w-[68px] -translate-x-1/2 truncate rounded-full border px-1 text-[8px] leading-[11px] whitespace-nowrap"
				style={{ color, fontWeight: seat.kind === "hero" ? 600 : 400 }}
			>
				{seat.name}
			</span>
		</span>
	);
}

export function LiveTable({
	dealer,
	detail,
	seats,
	stack,
	standing,
}: LiveTableProps) {
	return (
		<div className="relative mx-3 h-60 flex-none">
			<div className="border-border bg-card absolute inset-x-[46px] inset-y-[34px] flex flex-col items-center justify-center gap-px rounded-[48px] border">
				<span className="font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums">
					{stack}
				</span>
				{detail ? (
					<span className="text-muted-foreground font-mono text-[length:var(--m-text-footnote)] tabular-nums">
						{detail}
					</span>
				) : null}
				{standing ? (
					<span className="text-muted-foreground text-[length:var(--m-text-footnote)]">
						{standing.label}{" "}
						<span className="font-mono tabular-nums">{standing.value}</span>
					</span>
				) : null}
			</div>
			{seats.map((seat) => (
				<div
					className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
					key={seat.position}
					style={{ left: `${seat.point.x}%`, top: `${seat.point.y}%` }}
				>
					<Seat seat={seat} />
				</div>
			))}
			{dealer ? (
				<span
					aria-label={dealer.label}
					className="bg-foreground text-background absolute flex size-[18px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[10px] font-bold"
					role="img"
					style={{ left: `${dealer.point.x}%`, top: `${dealer.point.y}%` }}
				>
					D
				</span>
			) : null}
		</div>
	);
}
