import { useUndoableMutation } from "@/shared/hooks/use-undoable-mutation";
import { trpc, trpcClient } from "@/utils/trpc";
import { useInvalidateLive } from "./use-live-queries";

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
