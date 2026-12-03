import { useNavigate } from "@tanstack/react-router";
import { useUndoableMutation } from "@/shared/hooks/use-undoable-mutation";
import { trpcErrorCode } from "@/shared/lib/query-failure";
import { trpc, trpcClient } from "@/utils/trpc";
import { useInvalidateLive } from "./use-live-queries";

export function useStartLive() {
	const navigate = useNavigate();
	const invalidate = useInvalidateLive();
	return useUndoableMutation(
		trpc.live.create.mutationOptions({ onSettled: invalidate }),
		{
			failure: (error) =>
				trpcErrorCode(error) === "CONFLICT"
					? {
							description: "End it before you start another one.",
							title: "A live session is already running",
						}
					: undefined,
			inverse: async (_variables, entry) => {
				try {
					await trpcClient.live.discard.mutate({ id: entry.id });
					await navigate({ replace: true, to: "/" });
				} finally {
					await invalidate();
				}
			},
			message: "Live session started",
		}
	);
}

function usePlayEventMutation(message: string) {
	const invalidate = useInvalidateLive();
	return useUndoableMutation(
		trpc.playEvent.create.mutationOptions({ onSettled: invalidate }),
		{
			inverse: async (_variables, event) => {
				try {
					await trpcClient.playEvent.delete.mutate({ id: event.id });
				} finally {
					await invalidate();
				}
			},
			message,
		}
	);
}

export function useRecordStack() {
	return usePlayEventMutation("Stack updated");
}

export function usePauseLive() {
	return usePlayEventMutation("Session paused");
}

export function useResumeLive() {
	return usePlayEventMutation("Session resumed");
}
