import { handTag, handTagLink } from "@sapphire2/db/schema/hand-tag";
import {
	createTagRouter,
	type Tag,
	tagCreateInputSchema,
	tagSelection,
	tagUpdateInputSchema,
} from "./tag-router";

export const handTagRouter = createTagRouter<
	Tag,
	typeof tagCreateInputSchema,
	typeof tagUpdateInputSchema
>({
	createInputSchema: tagCreateInputSchema,
	link: handTagLink,
	nameIndex: "hand_tag_name_uq",
	selection: tagSelection(handTag),
	table: handTag,
	updateInputSchema: tagUpdateInputSchema,
});
