import { Modal, SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, SettingsSwitch, useToast, type SettingsInputHandle } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { randomSeed } from "../../shared/avatar";
import { avatarStyle, AVATAR_STYLE_OPTIONS } from "../../shared/avatar-options";
import { FRAMELESS } from "../../shared/blob-avatar";
import type { Bot, BotAvatar, BotVoice } from "../../shared/bot";
import { Avatar } from "../Avatar";
import type { PanelProps } from "./BotPanel";
import { errorText, nativeTokens } from "../native";
import { canSpeak, speak, useVoices } from "../speech";
import { canPickFiles } from "../web";
import { Button, DrillRow, InputField, SheetActions, TextAreaField } from "./controls";
import { ColourRow, pickPicture, PictureSource } from "./picture";
import { SelectRow } from "../ui/Select";
import { tr, useStrings } from "../i18n";
import { panelStrings } from "../i18n/panel";

const DESCRIPTION_MAX = 4000;

export function IdentitySection({ colors, bot, onPatch }: PanelProps) {
  const avatar = useRef(bot.avatar);
  avatar.current = bot.avatar;
  const setAvatar = (patch: Partial<BotAvatar>) => {
    avatar.current = { ...avatar.current, ...patch };
    onPatch({ avatar: avatar.current });
  };
  const [sheet, setSheet] = useState(false);
  const [nameEmpty, setNameEmpty] = useState(!bot.name.trim());
  const length = bot.description.length;
  const t = useStrings(panelStrings);

  return (
    <>
      <SettingsSection title={t("identity.avatar")}>
        <SettingsCard>
          <DrillRow colors={colors} label={t("identity.picture")} hint={pictureHint(bot)} hintLines={2} trailing={<Avatar avatar={bot.avatar} size={40} />} onPress={() => setSheet(true)} />
        </SettingsCard>
      </SettingsSection>
      {sheet ? <AvatarEditor colors={colors} bot={bot} setAvatar={setAvatar} onClose={() => setSheet(false)} /> : null}
      <SettingsSection title={t("identity.profile")}>
        <SettingsCard>
          <InputField colors={colors}
            label={t("common.name")}
            error={nameEmpty ? t("identity.nameRequired") : null}
            initialValue={bot.name}
            placeholder={t("identity.namePlaceholder")}
            onChangeText={(name) => {
              setNameEmpty(!name.trim());
              onPatch({ name: name.replace(/\n/g, " ").slice(0, 100) });
            }}
          />
          <InputField colors={colors}
            label={t("identity.title")}
            hint={t("identity.titleHint")}
            initialValue={bot.title}
            placeholder={t("identity.titlePlaceholder")}
            onChangeText={(title) => onPatch({ title: title.replace(/\n/g, " ").slice(0, 200) })}
          />
          <TextAreaField
            colors={colors}
            label={t("identity.blurb")}
            hint={t("identity.blurbHint")}
            error={length >= DESCRIPTION_MAX ? t("identity.blurbLimit", { max: DESCRIPTION_MAX }) : null}
            defaultValue={bot.description}
            maxLength={DESCRIPTION_MAX}
            onChangeText={(description) => onPatch({ description: description.slice(0, DESCRIPTION_MAX) })}
            placeholder={t("identity.blurbPlaceholder")}
          />
        </SettingsCard>
      </SettingsSection>
      {canSpeak ? <VoiceSection colors={colors} bot={bot} onPatch={onPatch} /> : null}
    </>
  );
}

function pictureHint(bot: Bot): string {
  if (bot.avatar.imageUrl?.startsWith("data:")) return tr(panelStrings, "identity.yourPicture");
  return bot.avatar.imageUrl ? tr(panelStrings, "identity.urlPicture") : AVATAR_STYLE_OPTIONS.find((entry) => entry.value === avatarStyle(bot.avatar.style))!.description;
}

/** Everything about the picture: the face, its colour and shape, or a picture of your own. */
function AvatarEditor({ colors, bot, setAvatar, onClose }: { colors: PanelProps["colors"]; bot: Bot; setAvatar(patch: Partial<BotAvatar>): void; onClose(): void }) {
  const toast = useToast();
  const t = useStrings(panelStrings);
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false), mounted = useRef(true);
  const latestSetAvatar = useRef(setAvatar);
  latestSetAvatar.current = setAvatar;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const upload = async () => {
    if (uploadLock.current) return;
    uploadLock.current = true;
    setUploading(true);
    try { const imageUrl = await pickPicture(); if (imageUrl && mounted.current) latestSetAvatar.current({ imageUrl }); }
    catch (error) { if (mounted.current) toast.error(errorText(error)); }
    finally { uploadLock.current = false; if (mounted.current) setUploading(false); }
  };
  return (
    <Modal title={t("identity.avatar")} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        <SettingsCard>
          <SettingsRow label={t("identity.picture")} hint={pictureHint(bot)}>
            <Avatar avatar={bot.avatar} size={56} dark={nativeTokens(colors).dark} />
          </SettingsRow>
          <SelectRow
            colors={colors}
            inModal
            label={t("identity.style")}
            value={bot.avatar.imageUrl ? "custom" : avatarStyle(bot.avatar.style)}
            options={[...AVATAR_STYLE_OPTIONS.map(({ label, value }) => ({ label, value })), ...(bot.avatar.imageUrl ? [{ label: t("identity.customPicture"), value: "custom" }] : [])]}
            onValueChange={(style) => { if (style !== "custom") setAvatar({ style: avatarStyle(style), imageUrl: null }); }}
          />
          <SettingsAction label={t("identity.newFace")} hint={t("identity.newFaceHint")} actionLabel={t("identity.reroll")} onPress={() => setAvatar({ seed: randomSeed(), imageUrl: null })} />
          {canPickFiles ? <SettingsAction label={t("identity.upload")} hint={t("identity.uploadHint")} actionLabel={uploading ? t("identity.uploading") : t("identity.uploadAction")} disabled={uploading} onPress={() => void upload()} /> : null}
          {!bot.avatar.imageUrl ? <>
            <ColourRow colors={colors} value={bot.avatar.palette} onChange={(palette) => setAvatar({ palette })} />
            <AvatarSeed seed={bot.avatar.seed} onChange={(seed) => setAvatar({ seed })} />
          </> : null}
          {bot.avatar.imageUrl || !(avatarStyle(bot.avatar.style) in FRAMELESS) ? <SelectRow
            colors={colors}
            inModal
            label={t("identity.shape")}
            value={bot.avatar.shape}
            options={[
              { label: t("identity.circle"), value: "circle" },
              { label: t("identity.rounded"), value: "rounded" },
              { label: t("identity.square"), value: "square" },
            ]}
            onValueChange={(shape) => setAvatar({ shape })}
          /> : null}
          <PictureSource colors={colors} imageUrl={bot.avatar.imageUrl} hint={t("identity.imageHint")} placeholder="https://example.com/avatar.png" onChange={(imageUrl) => setAvatar({ imageUrl })} />
        </SettingsCard>
        <SheetActions>
          <Button colors={colors} variant="default" label={t("common.done")} onPress={onClose} />
        </SheetActions>
      </Modal.Content>
    </Modal>
  );
}

function AvatarSeed({ seed, onChange }: { seed: string; onChange(seed: string): void }) {
  const input = useRef<SettingsInputHandle>(null);
  const t = useStrings(panelStrings);
  useEffect(() => { if (input.current?.getText() !== seed) input.current?.replaceText(seed); }, [seed]);
  return <SettingsInput ref={input} label={t("identity.seed")} hint={t("identity.seedHint")} initialValue={seed} onChangeText={(text) => {
    const next = text.slice(0, 200);
    if (next !== text) input.current?.replaceText(next);
    onChange(next);
  }} />;
}

/** The device voice a bot's replies are read in, and whether finished replies are read out. */
function VoiceSection({ colors, bot, onPatch }: Pick<PanelProps, "colors" | "bot" | "onPatch">) {
  const voices = useVoices();
  const setVoice = (patch: Partial<BotVoice>) => onPatch({ voice: { ...bot.voice, ...patch } });
  const missing = bot.voice.name !== null && voices.length > 0 && !voices.some((voice) => voice.name === bot.voice.name);
  const t = useStrings(panelStrings);
  return (
    <SettingsSection title={t("identity.voiceTitle")} info={t("identity.voiceInfo")}>
      <SettingsCard>
        <SelectRow
          colors={colors}
          label={t("identity.voice")}
          hint={missing ? t("identity.voiceMissing", { voice: bot.voice.name ?? "" }) : undefined}
          value={bot.voice.name ?? ""}
          options={[{ label: t("common.default"), value: "" }, ...voices.map((voice) => ({ label: voice.name.includes("(") ? voice.name : `${voice.name} (${voice.lang})`, value: voice.name }))]}
          onValueChange={(name) => setVoice({ name: name || null })}
        />
        <SettingsAction label={t("identity.hear")} hint={t("identity.hearHint")} actionLabel={t("identity.play")} onPress={() => speak(`voice-test:${bot.id}`, t("identity.greeting", { name: bot.name || t("identity.yourBot") }), bot.voice.name)} />
        <SettingsSwitch label={t("identity.readAloud")} hint={t("identity.readAloudHint")} value={bot.voice.readReplies} onValueChange={(readReplies) => setVoice({ readReplies })} />
      </SettingsCard>
    </SettingsSection>
  );
}
