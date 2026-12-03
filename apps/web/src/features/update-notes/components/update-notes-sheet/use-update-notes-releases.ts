import { UPDATE_NOTES } from "@/features/update-notes/constants";
import { useUpdateNotesSheet } from "./use-update-notes-sheet";

export function useUpdateNotesReleases() {
	const { expandedVersions, isOpen, newVersions, setIsOpen, toggleRelease } =
		useUpdateNotesSheet();

	return {
		isOpen,
		onOpenChange: setIsOpen,
		releases: UPDATE_NOTES.map((note) => ({
			...note,
			isExpanded: expandedVersions.has(note.version),
			isNew: newVersions.has(note.version),
			onToggle: () => toggleRelease(note.version),
			releasedOn: note.releasedAt.replaceAll("-", "/"),
		})),
	};
}
