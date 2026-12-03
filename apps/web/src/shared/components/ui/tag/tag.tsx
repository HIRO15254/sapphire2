import type * as React from "react";

import { cn } from "@/lib/utils";

function Tag({
	children,
	className,
	color,
	...props
}: React.ComponentProps<"span"> & { color?: string }) {
	return (
		<span
			className={cn(
				"border-border bg-card text-foreground inline-flex h-6 items-center gap-[5px] rounded-md border px-2 text-xs font-medium whitespace-nowrap",
				className
			)}
			data-slot="tag"
			{...props}
		>
			{color ? (
				<span
					aria-hidden
					className="size-2 shrink-0 rounded-full"
					style={{ background: color }}
				/>
			) : null}
			{children}
		</span>
	);
}

export { Tag };
