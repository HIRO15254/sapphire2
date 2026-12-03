import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useActiveLive } from "./use-live-queries";

const LAUNCH_PATH =
	typeof window === "undefined" ? "" : window.location.pathname;

export function useLiveLanding() {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const { data: active, isFetching, isPending, isSuccess } = useActiveLive();
	const settled = useRef(LAUNCH_PATH !== "/");

	useEffect(() => {
		if (settled.current || isFetching || isPending) {
			return;
		}
		settled.current = true;
		if (isSuccess && active && pathname === "/") {
			navigate({
				params: { entryId: active.id },
				replace: true,
				to: "/live/$entryId",
			});
		}
	}, [active, isFetching, isPending, isSuccess, navigate, pathname]);
}
