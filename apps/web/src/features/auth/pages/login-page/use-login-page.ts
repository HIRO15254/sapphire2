import { useCallback, useRef, useState } from "react";

export function useLoginPage() {
	const [showSignIn, setShowSignIn] = useState(true);
	const focusNextHeading = useRef(false);

	const switchMode = (signIn: boolean) => () => {
		focusNextHeading.current = true;
		setShowSignIn(signIn);
	};
	const headingRef = useCallback((node: HTMLHeadingElement | null) => {
		if (node && focusNextHeading.current) {
			focusNextHeading.current = false;
			node.focus();
		}
	}, []);

	return {
		headingRef,
		onSwitchToSignIn: switchMode(true),
		onSwitchToSignUp: switchMode(false),
		showSignIn,
	};
}
