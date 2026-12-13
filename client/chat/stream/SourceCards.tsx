import type { PluginTheme } from "@getpaseo/plugin";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import type { ToolSource } from "../../../shared/tool-results";
import { errorText } from "../../native";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";

export function SourceCards({ sources }: { colors: PluginTheme["colors"]; sources: ToolSource[] }) {
  const t = useStrings(chatStrings);
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? sources : sources.slice(0, 3);
  return <SettingsSection title={t("sources.title")}><SettingsCard>
    {shown.map((source) => <SettingsAction key={source.url} label={source.title} hint={[source.domain, source.description].filter(Boolean).join(" · ")} actionLabel={t("common.open")} onPress={() => void openExternalUrl(source.url).catch((error) => toast.error(t("sources.openFailed", { error: errorText(error) })))} />)}
    {sources.length > 3 ? <SettingsAction label={t("sources.count", { number: sources.length })} actionLabel={expanded ? t("sources.showFewer") : t("sources.showAll")} onPress={() => setExpanded((value) => !value)} /> : null}
  </SettingsCard></SettingsSection>;
}
