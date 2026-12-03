import { PreviewAutoLogin } from "@/features/auth/pages/login-page/preview-auto-login";
import SignInForm from "@/features/auth/pages/login-page/sign-in-form";
import SignUpForm from "@/features/auth/pages/login-page/sign-up-form";
import { useLoginPage } from "./use-login-page";

export function LoginPage() {
	const { headingRef, showSignIn, onSwitchToSignIn, onSwitchToSignUp } =
		useLoginPage();

	return (
		<div className="bg-background text-foreground min-h-svh">
			<PreviewAutoLogin />
			{showSignIn ? (
				<SignInForm
					headingRef={headingRef}
					onSwitchToSignUp={onSwitchToSignUp}
				/>
			) : (
				<SignUpForm
					headingRef={headingRef}
					onSwitchToSignIn={onSwitchToSignIn}
				/>
			)}
		</div>
	);
}
