import {
	TAG_COLOR_NAMES,
	type TagColor,
} from "@sapphire2/db/constants/player-tag-colors";

export type TagKind = "entry" | "hand" | "player" | "tournament";

export interface TagRow {
	color?: TagColor;
	id: string;
	name: string;
	usageCount: number;
}

export const MAX_TAG_NAME_LENGTH = 50;

export const DUPLICATE_TAG_NAME = "A tag with this name already exists";

const USAGE_NOUNS = {
	entry: "session",
	hand: "hand",
	player: "player",
	tournament: "tournament",
} as const satisfies Record<TagKind, string>;

export function usageLabel(kind: TagKind, count: number): string {
	return `${count} ${USAGE_NOUNS[kind]}${count === 1 ? "" : "s"}`;
}

export function usageMeta(kind: TagKind, count: number): string {
	return count > 0 ? usageLabel(kind, count) : "Unused";
}

export function deleteDescription(kind: TagKind, count: number): string {
	const removed =
		count > 0 ? `It is removed from ${usageLabel(kind, count)}. ` : "";
	return `${removed}This can’t be undone.`;
}

export function tagColorValue(color: TagColor | undefined) {
	return color ? `var(--tag-${color})` : undefined;
}

export const TAG_COLORS = TAG_COLOR_NAMES.map((color) => ({
	color,
	label: `${color.charAt(0).toUpperCase()}${color.slice(1)}`,
	value: `var(--tag-${color})`,
}));

function nameKey(name: string) {
	return name.trim().toLowerCase();
}

export function hasTagNamed(
	tags: readonly TagRow[],
	name: string,
	exceptId: string | null = null
): boolean {
	const key = nameKey(name);
	return tags.some((tag) => tag.id !== exceptId && nameKey(tag.name) === key);
}

export function matchTags(tags: readonly TagRow[], query: string): TagRow[] {
	const key = nameKey(query);
	return key
		? tags.filter((tag) => nameKey(tag.name).includes(key))
		: [...tags];
}
