import { useUpdateNotesSheet } from "@/features/update-notes/components/update-notes-sheet";
import {
	LATEST_VERSION,
	UPDATE_NOTES,
} from "@/features/update-notes/constants";

export function useAboutSection() {
	const { isViewedListLoaded, open, viewedVersions } = useUpdateNotesSheet();

	return {
		hasUnviewedNotes:
			isViewedListLoaded &&
			UPDATE_NOTES.some((note) => !viewedVersions.has(note.version)),
		onViewUpdateNotes: open,
		version: LATEST_VERSION,
	};
}
