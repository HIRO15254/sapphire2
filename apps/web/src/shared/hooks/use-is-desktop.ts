import { useMediaQuery } from "@/shared/hooks/use-media-query";

const DESKTOP_QUERY = "(min-width: 768px) and (min-height: 500px)";

export function useIsDesktop(): boolean {
	return useMediaQuery(DESKTOP_QUERY);
}
