import type { PluginTheme } from "@getpaseo/plugin";
import { Component, type ReactNode } from "react";
import { Text, View } from "react-native";
import { AppBlockView, SpecBlockView } from "paseo-plugin-genui/client/live-ui";
import { openWorkspaceFile } from "paseo-plugin-genui/client/web";
import { ui } from "../../typography";
import type { StreamRow } from "./model";
import { useStrings } from "../../i18n";
import { chatStrings, chatText } from "../../i18n/chat";

type GenuiRow = Extract<StreamRow, { kind: "genui" }>;

export interface GenuiBlockProps {
  row: GenuiRow;
  theme: PluginTheme;
  compact: boolean;
  platform: "ios" | "android" | "web";
  agentId: string | null;
  send: (text: string) => Promise<void>;
  playAudio: ((dataUrl: string) => Promise<void>) | null;
}

/** One bad card must not blank the whole stream. */
class GenuiErrorBoundary extends Component<{ theme: PluginTheme; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return <Text style={{ color: this.props.theme.colors.statusDanger, fontSize: ui(12.5) }}>{chatText("genui.renderFailed")}</Text>;
    }
    return this.props.children;
  }
}

/** A ```ui/```app fence the model left in the stream, rendered by the genui package. */
export function GenuiBlock(props: GenuiBlockProps) {
  return (
    <GenuiErrorBoundary theme={props.theme}>
      <GenuiBlockContent {...props} />
    </GenuiErrorBoundary>
  );
}

function GenuiBlockContent({ row, theme, compact, platform, agentId, send, playAudio }: GenuiBlockProps) {
  const t = useStrings(chatStrings);
  if (agentId === null) {
    // SpecBlockView needs a real agent id for its scope and send; outside an open chat there is nothing to send to.
    return (
      <View style={{ paddingVertical: 12 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: ui(14) }}>{t("genui.openChat")}</Text>
      </View>
    );
  }
  if (row.language === "app") {
    return <AppBlockView html={row.code} complete={row.complete} theme={theme} />;
  }
  // The same state key scheme as genui's own TimelineBlockItem.
  const stateKey = `paseo.genui:${agentId}:${row.messageId ?? row.timestamp}:${row.fenceIndex}`;
  return (
    <SpecBlockView
      code={row.code}
      complete={row.complete}
      stateKey={stateKey}
      scope={{ agentId }}
      send={send}
      openFile={platform === "web" ? openWorkspaceFile : null}
      playAudio={playAudio}
      theme={theme}
      compact={compact}
      platform={platform}
    />
  );
}
