import { IconArrowBackUp, IconLoader2, IconTrash } from "@tabler/icons-react";
import { type UseMutationOptions, useMutation } from "@tanstack/react-query";
import { createElement, type ReactNode, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/shared/components/ui/button";
import { Toast, type ToastVariant } from "@/shared/components/ui/sonner";
import { isConcurrentChange, trpcErrorCode } from "@/shared/lib/query-failure";

interface Feedback {
	description?: string;
	icon?: ReactNode;
	onUndo?: () => void;
	title: string;
	variant: ToastVariant;
}

const UNDO_WINDOW_MS = 6000;
const FEEDBACK_DURATION_MS = 6000;

const NEUTRAL_ICON_CLASS = "size-4 text-muted-foreground";

const SAVING: Feedback = {
	icon: createElement(IconLoader2, {
		className: `${NEUTRAL_ICON_CLASS} animate-spin`,
	}),
	title: "Saving…",
	variant: "neutral",
};

const SAVE_FAILED: Feedback = {
	description: "Your input is still in the form. Try again.",
	title: "Couldn't save changes",
	variant: "destructive",
};

const DELETE_FAILED: Feedback = {
	title: "Couldn't delete",
	variant: "destructive",
};

function showFeedback(
	id: string | number | undefined,
	{ onUndo, ...feedback }: Feedback,
	duration: number
) {
	const action = onUndo
		? createElement(
				Button,
				{ onClick: onUndo, size: "sm", type: "button", variant: "ghost" },
				createElement(IconArrowBackUp, { "aria-hidden": true }),
				"Undo"
			)
		: undefined;
	return toast.custom(() => createElement(Toast, { ...feedback, action }), {
		classNames: {
			content: "!w-full",
			toast: "!border-0 !bg-transparent !p-0 !shadow-[none]",
		},
		duration,
		id,
		unstyled: true,
	});
}

interface FeedbackText<TData, TError, TVariables> {
	describe?: (variables: TVariables, data: TData) => string | undefined;
	failure?: (
		error: TError,
		variables: TVariables
	) => { description?: string; title: string } | undefined;
	failureTitle?: string;
	message: string;
}

type UndoOptions<TData, TError, TVariables, TContext> = FeedbackText<
	TData,
	TError,
	TVariables
> &
	(
		| { destructive: true }
		| {
				destructive?: false;
				inverse: (
					variables: TVariables,
					data: TData,
					context: TContext | undefined
				) => Promise<unknown>;
		  }
	);

export function useUndoableMutation<TData, TError, TVariables, TContext>(
	options: UseMutationOptions<TData, TError, TVariables, TContext>,
	feedback: UndoOptions<TData, TError, TVariables, TContext>
) {
	const defaultFailure = feedback.destructive ? DELETE_FAILED : SAVE_FAILED;
	const failure = feedback.failureTitle
		? { ...defaultFailure, title: feedback.failureTitle }
		: defaultFailure;
	const withdrawLiveOffer = useRef<(() => void) | null>(null);
	const undoMutation = useMutation({
		mutationFn: (inverse: () => Promise<unknown>) => inverse(),
	});
	const mutation = useMutation<
		TData,
		TError,
		TVariables,
		{ original: TContext | undefined; id: string | number }
	>({
		...options,
		onError: async (error, variables, context, mutationContext) => {
			if (context) {
				const specific = feedback.failure?.(error, variables);
				if (specific) {
					showFeedback(
						context.id,
						{ ...specific, variant: "destructive" },
						FEEDBACK_DURATION_MS
					);
				} else if (isConcurrentChange(error)) {
					toast.dismiss(context.id);
				} else {
					showFeedback(context.id, failure, FEEDBACK_DURATION_MS);
				}
			}
			await options.onError?.(
				error,
				variables,
				context?.original,
				mutationContext
			);
		},
		onMutate: async (variables, mutationContext) => {
			withdrawLiveOffer.current?.();
			const id = showFeedback(undefined, SAVING, Number.POSITIVE_INFINITY);
			try {
				const original = await options.onMutate?.(variables, mutationContext);
				return { id, original };
			} catch (error) {
				showFeedback(id, failure, FEEDBACK_DURATION_MS);
				throw error;
			}
		},
		onSettled: async (data, error, variables, context, mutationContext) => {
			await options.onSettled?.(
				data,
				error,
				variables,
				context?.original,
				mutationContext
			);
		},
		onSuccess: async (data, variables, context, mutationContext) => {
			await options.onSuccess?.(
				data,
				variables,
				context?.original as TContext,
				mutationContext
			);
			if (!context) {
				return;
			}
			const description = feedback.describe?.(variables, data);
			if (feedback.destructive) {
				showFeedback(
					context.id,
					{
						description,
						icon: createElement(IconTrash, { className: NEUTRAL_ICON_CLASS }),
						title: feedback.message,
						variant: "neutral",
					},
					FEEDBACK_DURATION_MS
				);
				return;
			}
			const { inverse } = feedback;
			const closeOffer = () => {
				clearTimeout(expiryTimer);
				if (withdrawLiveOffer.current === withdraw) {
					withdrawLiveOffer.current = null;
				}
			};
			const withdraw = () => {
				closeOffer();
				toast.dismiss(context.id);
			};
			const expiryTimer = setTimeout(withdraw, UNDO_WINDOW_MS);
			const onUndo = () => {
				if (withdrawLiveOffer.current !== withdraw) {
					return;
				}
				closeOffer();
				showFeedback(context.id, SAVING, Number.POSITIVE_INFINITY);
				undoMutation
					.mutateAsync(() => inverse(variables, data, context.original))
					.then(
						() =>
							showFeedback(
								context.id,
								{
									icon: createElement(IconArrowBackUp, {
										className: NEUTRAL_ICON_CLASS,
									}),
									title: "Change undone",
									variant: "neutral",
								},
								FEEDBACK_DURATION_MS
							),
						(error: unknown) => {
							if (isConcurrentChange(error)) {
								toast.dismiss(context.id);
								return;
							}
							showFeedback(
								context.id,
								{
									description:
										trpcErrorCode(error) === "CONFLICT"
											? "It changed again after your edit. Nothing was reverted."
											: "Nothing was reverted.",
									title: "Couldn't undo",
									variant: "warning",
								},
								FEEDBACK_DURATION_MS
							);
						}
					);
			};
			withdrawLiveOffer.current = withdraw;
			showFeedback(
				context.id,
				{ description, onUndo, title: feedback.message, variant: "success" },
				Number.POSITIVE_INFINITY
			);
		},
	});
	return {
		error: mutation.error,
		isPending: mutation.isPending || undoMutation.isPending,
		mutateAsync: mutation.mutateAsync,
	};
}
