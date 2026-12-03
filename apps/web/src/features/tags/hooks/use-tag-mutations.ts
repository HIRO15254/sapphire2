import type { TagColor } from "@sapphire2/db/constants/player-tag-colors";
import type { TagKind } from "@/features/tags/utils/tags";
import { useUndoableMutation } from "@/shared/hooks/use-undoable-mutation";
import { trpcClient } from "@/utils/trpc";
import { useInvalidateTags } from "./use-tags";

export interface TagValues {
	color?: TagColor;
	name: string;
}

interface CreatedTag {
	id: string;
	name: string;
}

const TAG_CLIENTS = {
	entry: trpcClient.entryTag,
	hand: trpcClient.handTag,
	player: trpcClient.playerTag,
	tournament: trpcClient.tournamentTag,
} as const;

function createTag(kind: TagKind, { color, name }: TagValues) {
	if (kind === "player") {
		return trpcClient.playerTag.create.mutate({ color: color ?? "gray", name });
	}
	return TAG_CLIENTS[kind].create.mutate({ name });
}

function updateTag(kind: TagKind, id: string, { color, name }: TagValues) {
	if (kind === "player") {
		return trpcClient.playerTag.update.mutate({ color, id, name });
	}
	return TAG_CLIENTS[kind].update.mutate({ id, name });
}

function useTagFeedback(kind: TagKind) {
	const invalidate = useInvalidateTags(kind);
	return {
		invalidate,
		undo: async (run: () => Promise<unknown>) => {
			try {
				await run();
			} finally {
				await invalidate(true);
			}
		},
	};
}

export function useCreateTag(kind: TagKind, onRemoved: (id: string) => void) {
	const { invalidate, undo } = useTagFeedback(kind);
	return useUndoableMutation<CreatedTag, Error, TagValues, unknown>(
		{
			mutationFn: (values) => createTag(kind, values),
			onSettled: () => invalidate(false),
		},
		{
			inverse: (_values, tag) =>
				undo(async () => {
					await TAG_CLIENTS[kind].delete.mutate({ id: tag.id });
					onRemoved(tag.id);
				}),
			message: "Tag added",
		}
	);
}

interface UpdateTagVariables {
	id: string;
	next: TagValues;
	previous: TagValues;
}

export function useUpdateTag(kind: TagKind) {
	const { invalidate, undo } = useTagFeedback(kind);
	return useUndoableMutation<unknown, Error, UpdateTagVariables, unknown>(
		{
			mutationFn: ({ id, next }) => updateTag(kind, id, next),
			onSettled: () => invalidate(true),
		},
		{
			inverse: ({ id, previous }) => undo(() => updateTag(kind, id, previous)),
			message: "Tag updated",
		}
	);
}

export function useDeleteTag(kind: TagKind, onRemoved: (id: string) => void) {
	const { invalidate } = useTagFeedback(kind);
	return useUndoableMutation<unknown, Error, string, unknown>(
		{
			mutationFn: (id) => TAG_CLIENTS[kind].delete.mutate({ id }),
			onSettled: () => invalidate(true),
			onSuccess: (_result, id) => onRemoved(id),
		},
		{ destructive: true, message: "Tag deleted" }
	);
}

interface ReorderTagsVariables {
	ids: string[];
	previous: string[];
}

export function useReorderTags(kind: TagKind) {
	const { invalidate, undo } = useTagFeedback(kind);
	return useUndoableMutation<unknown, Error, ReorderTagsVariables, unknown>(
		{
			mutationFn: ({ ids }) => TAG_CLIENTS[kind].reorder.mutate({ ids }),
			onSettled: () => invalidate(true),
		},
		{
			inverse: ({ previous }) =>
				undo(() => TAG_CLIENTS[kind].reorder.mutate({ ids: previous })),
			message: "Tags reordered",
		}
	);
}
