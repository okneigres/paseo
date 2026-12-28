import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PressHighlight } from "@/components/ui/press-highlight";
import { View, Text } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import X from "lucide-react-native/icons/x";
import RefreshCcw from "lucide-react-native/icons/refresh-ccw";
import Paperclip from "lucide-react-native/icons/paperclip";
import { useTranslation } from "react-i18next";
import { VolumeMeter } from "./volume-meter";
import { FOOTER_HEIGHT } from "@/constants/layout";
import type { DictationRecordingStatus } from "@/hooks/use-dictation-recording";
import type { Theme } from "@/styles/theme";

interface DictationControlsProps {
  volume: number;
  duration: number;
  isRecording: boolean;
  isProcessing: boolean;
  status: DictationRecordingStatus;
  onStart: () => void;
  onCancel: () => void;
  onAttach: () => void;
  onRetry?: () => void;
  onDiscard?: () => void;
  disabled?: boolean;
}

const accentForegroundColorMapping = (theme: Theme) => ({
  color: theme.colors.accentForeground,
});
const accentForegroundIconProps = (theme: Theme) => ({
  color: theme.colors.accentForeground,
  size: theme.iconSize.lg,
});
const accentIconProps = (theme: Theme) => ({
  color: theme.colors.accent,
  size: theme.iconSize.lg,
});

const ThemedX = withUnistyles(X);
const ThemedRefreshCcw = withUnistyles(RefreshCcw);
const ThemedPaperclip = withUnistyles(Paperclip);
const ThemedVolumeMeter = withUnistyles(VolumeMeter);
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function DictationOverlay({
  volume,
  duration,
  isRecording,
  isProcessing,
  status,
  errorText,
  onCancel,
  onAttach,
  onRetry,
  onDiscard,
}: Omit<DictationControlsProps, "onStart" | "disabled"> & { errorText?: string }) {
  const { t } = useTranslation();
  const isFailed = status === "failed";
  const showActiveState = isRecording || isProcessing || isFailed;
  const actionsDisabled = isProcessing;
  const handleCancel = isFailed && onDiscard ? onDiscard : onCancel;

  if (!showActiveState) {
    return null;
  }

  return (
    <View style={overlayStyles.container}>
      <PressHighlight
        onPress={handleCancel}
        disabled={actionsDisabled && !isFailed}
        accessibilityRole="button"
        accessibilityLabel={t("message.dictation.cancel")}
        style={[
          overlayStyles.cancelButton,
          actionsDisabled && !isFailed && overlayStyles.buttonDisabled,
        ]}
      >
        <ThemedX uniProps={accentForegroundIconProps} strokeWidth={2.5} />
      </PressHighlight>

      <View style={overlayStyles.centerContainer}>
        <View style={overlayStyles.meterRow}>
          <ThemedVolumeMeter
            volume={volume}
            isMuted={false}
            isSpeaking={false}
            orientation="horizontal"
            uniProps={accentForegroundColorMapping}
          />
          <Text style={overlayStyles.timerText}>{formatDuration(duration)}</Text>
        </View>
        {isFailed ? (
          <Text numberOfLines={2} style={overlayStyles.transcriptText}>
            {errorText
              ? t("message.dictation.failed", { error: errorText })
              : t("message.dictation.failedRetry")}
          </Text>
        ) : null}
      </View>

      <View style={overlayStyles.actionButtonsContainer}>
        {actionsDisabled ? (
          <View style={overlayStyles.loadingContainer}>
            <ThemedLoadingSpinner size="small" uniProps={accentForegroundColorMapping} />
          </View>
        ) : null}
        {!actionsDisabled && isFailed ? (
          <PressHighlight
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel={t("message.dictation.retry")}
            style={overlayStyles.retryButton}
          >
            <ThemedRefreshCcw uniProps={accentIconProps} strokeWidth={2.5} />
          </PressHighlight>
        ) : null}
        {!actionsDisabled && !isFailed ? (
          <PressHighlight
            onPress={onAttach}
            accessibilityRole="button"
            accessibilityLabel={t("message.dictation.attach")}
            style={overlayStyles.actionButton}
          >
            <ThemedPaperclip uniProps={accentForegroundIconProps} strokeWidth={2.5} />
          </PressHighlight>
        ) : null}
      </View>
    </View>
  );
}

const OVERLAY_BUTTON_SIZE = 44;
const OVERLAY_VERTICAL_PADDING = (FOOTER_HEIGHT - OVERLAY_BUTTON_SIZE) / 2;

const overlayStyles = StyleSheet.create((theme) => ({
  container: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    borderRadius: theme.borderRadius["2xl"],
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[4],
    paddingVertical: OVERLAY_VERTICAL_PADDING,
    height: FOOTER_HEIGHT,
    backgroundColor: theme.colors.accent,
  },
  cancelButton: {
    width: OVERLAY_BUTTON_SIZE,
    height: OVERLAY_BUTTON_SIZE,
    borderRadius: theme.borderRadius.full,
    backgroundColor: "rgba(0, 0, 0, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  centerContainer: {
    flex: 1,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[2],
  },
  meterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[4],
  },
  timerText: {
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
    color: theme.colors.accentForeground,
  },
  transcriptText: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
    textAlign: "center",
    paddingHorizontal: theme.spacing[2],
    opacity: 0.95,
    color: theme.colors.accentForeground,
  },
  actionButtonsContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  actionButton: {
    width: OVERLAY_BUTTON_SIZE,
    height: OVERLAY_BUTTON_SIZE,
    borderRadius: theme.borderRadius.full,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  retryButton: {
    width: OVERLAY_BUTTON_SIZE,
    height: OVERLAY_BUTTON_SIZE,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.accentForeground,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  loadingContainer: {
    width: OVERLAY_BUTTON_SIZE,
    height: OVERLAY_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
}));
