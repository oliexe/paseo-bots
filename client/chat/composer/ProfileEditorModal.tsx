import type { PluginTheme } from "@getpaseo/plugin";
import { Modal, SettingsCard, SettingsSection, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { defaultModel } from "../../../shared/bot";
import { newUuid } from "../../../shared/uuid";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import { errorText } from "../../native";
import { Button, InputField, SheetActions, SheetFooter } from "../../panel/controls";
import { SelectRow } from "../../ui/Select";
import type { PickerAgentProfile, ProviderCatalogEntry } from "./controls-logic";

type Colors = PluginTheme["colors"];

export interface ProfileEditorModalProps {
  colors: Colors;
  profile: PickerAgentProfile | null;
  providers: readonly ProviderCatalogEntry[];
  defaultProvider: string;
  onSave(profile: PickerAgentProfile): Promise<void>;
  onDelete?(profileId: string): Promise<void>;
  onClose(): void;
}

/**
 * Paseo-style modal sheet for creating, editing, or deleting an Agent Profile directly from the
 * composer picker, persisting through `host.api.config.patch({ agentProfiles })`.
 */
export function ProfileEditorModal({
  colors,
  profile,
  providers,
  defaultProvider,
  onSave,
  onDelete,
  onClose,
}: ProfileEditorModalProps) {
  const t = useStrings(chatStrings);
  const toast = useToast();
  const isNew = profile === null;

  const [name, setName] = useState(profile?.name ?? "");
  const [provider, setProvider] = useState(profile?.provider || defaultProvider || providers[0]?.provider || "");
  const [model, setModel] = useState(profile?.model ?? "");
  const [thinkingOptionId, setThinkingOptionId] = useState(profile?.thinkingOptionId ?? "");
  const [modeId, setModeId] = useState(profile?.modeId ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(profile?.name ?? "");
    setProvider(profile?.provider || defaultProvider || providers[0]?.provider || "");
    setModel(profile?.model ?? "");
    setThinkingOptionId(profile?.thinkingOptionId ?? "");
    setModeId(profile?.modeId ?? "");
  }, [profile, defaultProvider, providers]);

  const providerEntry = providers.find((entry) => entry.provider === provider);
  const models = useMemo(
    () => (providerEntry?.models ?? []).filter((entry) => entry.isSelectable !== false),
    [providerEntry],
  );
  const fallbackModel = useMemo(() => defaultModel(models)?.model ?? null, [models]);
  const activeModel = (model ? models.find((entry) => entry.id === model) : undefined) ?? fallbackModel;
  const thinkingOptions = activeModel?.thinkingOptions ?? [];
  const modes = providerEntry?.modes ?? [];

  const busy = saving || deleting;
  const trimmedName = name.trim();
  const canSave = trimmedName.length > 0 && provider.length > 0 && !busy;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave({
        ...(profile ?? {}),
        id: profile?.id ?? newUuid(),
        name: trimmedName,
        provider,
        model: model || null,
        thinkingOptionId: thinkingOptionId || null,
        modeId: modeId || null,
      });
      onClose();
    } catch (error) {
      toast.error(t("composer.controls.profileSaveError", { error: errorText(error) }));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!profile || !onDelete || busy) return;
    setDeleting(true);
    try {
      await onDelete(profile.id);
      onClose();
    } catch (error) {
      toast.error(t("composer.controls.profileSaveError", { error: errorText(error) }));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      title={isNew ? t("composer.controls.createProfile") : t("composer.controls.editProfile")}
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Modal.Content>
        <SettingsSection title={t("composer.controls.profiles")}>
          <SettingsCard>
            <InputField
              colors={colors}
              label={t("composer.controls.profileName")}
              initialValue={profile?.name ?? ""}
              placeholder={t("composer.controls.profileNamePlaceholder")}
              disabled={busy}
              onChangeText={setName}
            />
            <SelectRow
              colors={colors}
              inModal
              label={t("composer.controls.provider")}
              value={provider}
              disabled={busy || providers.length === 0}
              options={providers.map((entry) => ({
                label: entry.label ?? entry.provider,
                value: entry.provider,
              }))}
              onValueChange={(nextProvider) => {
                setProvider(nextProvider);
                setModel("");
                setThinkingOptionId("");
                setModeId("");
              }}
            />
            <SelectRow
              colors={colors}
              inModal
              label={t("composer.controls.model")}
              value={model}
              disabled={busy || models.length === 0}
              options={[
                {
                  label: fallbackModel
                    ? `${t("composer.controls.defaultModel")} (${fallbackModel.label})`
                    : t("composer.controls.defaultModel"),
                  value: "",
                },
                ...models.map((entry) => ({ label: entry.label, value: entry.id })),
              ]}
              onValueChange={(nextModel) => {
                setModel(nextModel);
                setThinkingOptionId("");
              }}
            />
            {thinkingOptions.length > 0 ? (
              <SelectRow
                colors={colors}
                inModal
                label={t("composer.controls.thinking")}
                value={thinkingOptionId}
                disabled={busy}
                options={[
                  { label: t("composer.controls.defaultModel"), value: "" },
                  ...thinkingOptions.map((option) => ({ label: option.label, value: option.id })),
                ]}
                onValueChange={setThinkingOptionId}
              />
            ) : null}
            {modes.length > 0 ? (
              <SelectRow
                colors={colors}
                inModal
                label={t("composer.controls.mode")}
                value={modeId}
                disabled={busy}
                options={[
                  { label: t("composer.controls.defaultModel"), value: "" },
                  ...modes.map((mode) => ({ label: mode.label, value: mode.id })),
                ]}
                onValueChange={setModeId}
              />
            ) : null}
          </SettingsCard>
        </SettingsSection>

        {!isNew && onDelete ? (
          <SheetActions>
            <Button
              colors={colors}
              label={deleting ? t("composer.controls.deletingProfile") : t("composer.controls.deleteProfile")}
              variant="outline"
              size="sm"
              loading={deleting}
              disabled={busy}
              icon="Trash2"
              onPress={() => void remove()}
            />
          </SheetActions>
        ) : null}

        <SheetFooter>
          <Button
            colors={colors}
            label={t("common.cancel")}
            variant="secondary"
            size="md"
            disabled={busy}
            style={{ flex: 1 }}
            onPress={onClose}
          />
          <Button
            colors={colors}
            label={saving ? t("composer.controls.savingProfile") : t("composer.controls.saveProfile")}
            variant="default"
            size="md"
            loading={saving}
            disabled={!canSave}
            style={{ flex: 1 }}
            onPress={() => void save()}
          />
        </SheetFooter>
      </Modal.Content>
    </Modal>
  );
}
