import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Modal, SettingsAction, SettingsCard, SettingsSection, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import type { Bot, BotGroup } from "../../shared/bot";
import { addImportedBots } from "../../shared/library";
import { exportTeamRpc, importTeamRpc } from "../../shared/rpc";
import { errorText } from "../native";
import { Button, CardNote, FormTextArea, SheetActions } from "../panel/controls";
import { useBotSettings } from "../useBotSettings";
import { useStrings } from "../i18n";
import { teamStrings } from "../i18n/teams";

type Colors = PluginTheme["colors"];

export function TeamFileDialog({ colors, onClose }: { colors: Colors; onClose(): void }) {
  const t = useStrings(teamStrings);
  const { settings, commit } = useBotSettings();
  return <Modal title={t("teamFile")} open onOpenChange={(open) => !open && onClose()}>
    <Modal.Content>
      {settings.status === "ready" ? <TeamFileForm colors={colors} bots={settings.values.bots.filter((bot) => !bot.archived)} groups={settings.values.groups ?? []} commit={commit} /> : <CardNote colors={colors} text={settings.status === "loading" ? t("file.loadingBots") : t("file.unreadable")} loading={settings.status === "loading"} />}
    </Modal.Content>
  </Modal>;
}

/** A team file: every bot that isn't archived and the teams they're on, in one file; and adding those of one. */
function TeamFileForm({ colors, bots, groups, commit }: { colors: Colors; bots: Bot[]; groups: BotGroup[]; commit: ReturnType<typeof useBotSettings>["commit"] }) {
  const t = useStrings(teamStrings);
  const exportTeam = useRpc(exportTeamRpc);
  const importTeam = useRpc(importTeamRpc);
  const toast = useToast();
  const [includeMemory, setIncludeMemory] = useState(false);
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState<"export" | "import" | null>(null);

  const copyTeam = async () => {
    setBusy("export");
    try {
      const file = await exportTeam({ bots, groups, includeMemory });
      await copyText(file.json);
      toast.show(t("file.copied", { count: bots.length }), { variant: "success" });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const addTeam = async () => {
    setBusy("import");
    try {
      const imported = await importTeam({ json });
      if (await commit((current) => addImportedBots(current, imported.bots, imported.teams))) {
        setJson("");
        const teams = imported.teams.length ? t("file.andTeams", { count: imported.teams.length }) : "";
        toast.show(t("file.added", { count: imported.bots.length, teams }), { variant: "success" });
      }
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection title={t("teamFile")} info={t("file.info")}>
      <SettingsCard>
        <SettingsSwitch label={t("file.includeMemory")} hint={t("file.includeMemoryHint")} value={includeMemory} onValueChange={setIncludeMemory} />
        <SettingsAction
          label={t("file.copyTitle")}
          hint={bots.length ? t("file.copyHint", { count: bots.length, teams: groups.length ? t("file.onTeams", { count: groups.length }) : "" }) : t("file.nothingToShare")}
          actionLabel={busy === "export" ? t("file.copying") : t("file.copy")}
          disabled={!bots.length || busy !== null}
          onPress={() => void copyTeam()}
        />
      </SettingsCard>
      <FormTextArea colors={colors} monospace accessibilityLabel={t("file.importLabel")} value={json} onChangeText={setJson} autoCapitalize="none" autoCorrect={false} minHeight={120} placeholder='{"format": "paseo-bots-team", …}' />
      <SheetActions>
        <Button colors={colors} variant="default" label={busy === "import" ? t("file.adding") : t("file.addBots")} loading={busy === "import"} disabled={!json.trim() || busy !== null} onPress={() => void addTeam()} />
      </SheetActions>
    </SettingsSection>
  );
}
