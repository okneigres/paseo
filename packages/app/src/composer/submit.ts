import { DaemonConnectionError } from "@getpaseo/client/internal/daemon-client";

import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import { i18n } from "@/i18n/i18next";

export type AgentInputSubmitResult = "noop" | "queued" | "submitted" | "failed";

/**
 * The speaker a message is attributed to, as the transcript keeps it: their name on a line of its
 * own, then what they said. An empty speaker returns the message untouched, and so does an empty
 * message — a bare prefix with nothing behind it says nothing about who spoke.
 */
export function withSpeakerPrefix(message: string, speaker: string | null): string {
  if (!speaker || message.length === 0) {
    return message;
  }
  // A line that opens with `/` is a command for the agent, not something someone said, so it goes
  // through as written.
  if (message.trimStart().startsWith("/")) {
    return message;
  }
  // A queued message carries its prefix from the moment it is queued, and comes back with it when
  // it is pulled back for editing; it must not gain a second one on the way out again.
  if (message.startsWith(`${speaker}:\n`)) {
    return message;
  }
  return `${speaker}:\n${message}`;
}

/** Undoes {@link withSpeakerPrefix}, for a message moved back into the composer to be edited. */
export function withoutSpeakerPrefix(message: string, speaker: string | null): string {
  if (!speaker) {
    return message;
  }
  const prefix = `${speaker}:\n`;
  return message.startsWith(prefix) ? message.slice(prefix.length) : message;
}

function collectManagedAttachmentIds(attachments: readonly unknown[]): string[] {
  const ids: string[] = [];
  for (const attachment of attachments) {
    if (typeof attachment !== "object" || attachment === null || !("kind" in attachment)) {
      continue;
    }
    if (
      attachment.kind === "image" &&
      "metadata" in attachment &&
      typeof attachment.metadata === "object" &&
      attachment.metadata !== null &&
      "id" in attachment.metadata &&
      typeof attachment.metadata.id === "string"
    ) {
      ids.push(attachment.metadata.id);
      continue;
    }
    if (
      attachment.kind === "browser_element" &&
      "attachment" in attachment &&
      typeof attachment.attachment === "object" &&
      attachment.attachment !== null &&
      "screenshot" in attachment.attachment &&
      typeof attachment.attachment.screenshot === "object" &&
      attachment.attachment.screenshot !== null &&
      "id" in attachment.attachment.screenshot &&
      typeof attachment.attachment.screenshot.id === "string"
    ) {
      ids.push(attachment.attachment.screenshot.id);
    }
  }
  return ids;
}

export interface AgentInputSubmitActionInput<TAttachment> {
  message: string;
  attachments: TAttachment[];
  hasExternalContent?: boolean;
  allowEmptySubmit?: boolean;
  submitBehavior?: "clear" | "preserve-and-lock";
  forceSend?: boolean;
  isAgentRunning: boolean;
  canSubmit: boolean;
  /** Resolves once the host has the message in its queue. */
  queueMessage: (input: { message: string; attachments: TAttachment[] }) => Promise<void>;
  submitMessage: (input: { message: string; attachments: TAttachment[] }) => Promise<void>;
  clearDraft: (lifecycle: "sent" | "abandoned") => void;
  setUserInput: (text: string) => void;
  setAttachments: (attachments: TAttachment[]) => void;
  getDraftRevision: () => number;
  setSendError: (message: string | null) => void;
  setIsProcessing: (isProcessing: boolean) => void;
  onSubmitError?: (error: unknown) => void;
  failedToSendMessage?: string;
}

export async function submitAgentInput<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
): Promise<AgentInputSubmitResult> {
  const trimmedMessage = input.message.trim();
  const attachments = input.attachments;
  const shouldClearOnSubmit = input.submitBehavior !== "preserve-and-lock";

  if (
    !trimmedMessage &&
    attachments.length === 0 &&
    !input.hasExternalContent &&
    !input.allowEmptySubmit
  ) {
    return "noop";
  }

  if (!input.canSubmit) {
    return "noop";
  }

  const shouldQueue = input.isAgentRunning && !input.forceSend;

  // Retain local attachment files before clearing the draft so scheduled GC cannot
  // delete them while delivery is in flight (especially queued sends that add no
  // timeline row) or before a failed send restores them to the composer.
  const releaseAttachments = collectManagedAttachmentIds(attachments).map((id) =>
    retainAttachmentForGarbageCollection(id),
  );

  try {
    // Clear immediately so the submitted timeline row and composer state stay in sync.
    if (shouldClearOnSubmit) {
      input.setUserInput("");
      input.setAttachments([]);
    }
    const submittedRevision = shouldClearOnSubmit ? input.getDraftRevision() : null;
    input.setSendError(null);
    input.setIsProcessing(true);

    try {
      const deliver = shouldQueue ? input.queueMessage : input.submitMessage;
      await deliver({ message: trimmedMessage, attachments });
      if (!shouldClearOnSubmit || input.getDraftRevision() === submittedRevision) {
        input.clearDraft("sent");
      }
      input.setIsProcessing(false);
      return shouldQueue ? "queued" : "submitted";
    } catch (error) {
      input.onSubmitError?.(error);
      if (shouldClearOnSubmit && input.getDraftRevision() === submittedRevision) {
        input.setUserInput(trimmedMessage);
        input.setAttachments(attachments);
      }
      if (!(error instanceof SubmitErrorShownByCaller)) {
        input.setSendError(describeSendError(error, input.failedToSendMessage));
      }
      input.setIsProcessing(false);
      return "failed";
    }
  } finally {
    for (const release of releaseAttachments) {
      release();
    }
  }
}

/**
 * A rejection whose message the caller already shows through the composer's `error` prop. The
 * composer restores the draft and keeps no copy of the message.
 */
export class SubmitErrorShownByCaller extends Error {}

function describeSendError(error: unknown, fallback?: string): string {
  if (error instanceof DaemonConnectionError && error.code === "DAEMON_CONNECTION_LOST") {
    return i18n.t("composer.errors.sendConnectionLost");
  }
  return error instanceof Error
    ? error.message
    : (fallback ?? i18n.t("composer.errors.failedToSend"));
}
