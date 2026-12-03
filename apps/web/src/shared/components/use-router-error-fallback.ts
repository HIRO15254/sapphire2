import { useRouter } from "@tanstack/react-router";

export function useRouterErrorFallback() {
	const router = useRouter();
	return { onRetry: () => router.invalidate() };
}
