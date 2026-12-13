import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { copyText, SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { mcpOAuthCancelRpc, mcpOAuthDisconnectRpc, mcpOAuthFinishRpc, mcpOAuthStartRpc, mcpOAuthStatusRpc, type McpOAuthStatus } from "../../shared/mcp-oauth";
import { errorText } from "../native";
import { useStrings } from "../i18n";
import { libraryStrings } from "../i18n/library";

interface McpOAuthProps {
  serverId: string;
  /** A new sign-in can enable the server after its tools have been tested. */
  onConnected(newConnection: boolean): void;
  onDisconnected(): void;
}

/** Credentials and authorization codes stay in this mounted form, never in bot settings. */
export function McpOAuth({ serverId, onConnected, onDisconnected }: McpOAuthProps) {
  const t = useStrings(libraryStrings);
  const getStatus = useRpc(mcpOAuthStatusRpc);
  const start = useRpc(mcpOAuthStartRpc);
  const finish = useRpc(mcpOAuthFinishRpc);
  const cancel = useRpc(mcpOAuthCancelRpc);
  const disconnect = useRpc(mcpOAuthDisconnectRpc);
  const [status, setStatus] = useState<McpOAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [manual, setManual] = useState(false);
  const [clientId, setClientId] = useState<string | undefined>();
  const [clientSecret, setClientSecret] = useState("");
  const [callbackUrl, setCallbackUrl] = useState("");
  const [formRevision, setFormRevision] = useState(0);
  const operation = useRef<object | null>(null);
  const refreshing = useRef<object | null>(null);
  const lifetime = useRef(0);
  const revision = useRef(0);
  const observed = useRef<McpOAuthStatus | null>(null);
  const callbacks = useRef({ onConnected, onDisconnected });
  callbacks.current = { onConnected, onDisconnected };

  const receive = (next: McpOAuthStatus) => {
    const previous = observed.current;
    observed.current = next;
    setStatus(next);
    if (next.connected) setError(null);
    if (next.connected && !previous?.connected) callbacks.current.onConnected(previous !== null);
  };

  const refresh = async () => {
    if (operation.current || refreshing.current) return;
    const own = {};
    refreshing.current = own;
    const scope = lifetime.current, request = revision.current;
    try {
      const next = await getStatus({ serverId });
      if (scope !== lifetime.current || request !== revision.current) return;
      receive(next);
      setStatusError(null);
    } catch (caught) {
      if (scope === lifetime.current && request === revision.current) setStatusError(errorText(caught));
    } finally {
      if (refreshing.current === own) refreshing.current = null;
      if (scope === lifetime.current && request === revision.current) setLoading(false);
    }
  };

  useEffect(() => {
    lifetime.current++;
    operation.current = null;
    refreshing.current = null;
    observed.current = null;
    setStatus(null);
    setLoading(true);
    setBusy(null);
    setError(null);
    setStatusError(null);
    setClientId(undefined);
    setClientSecret("");
    setCallbackUrl("");
    setFormRevision((value) => value + 1);
    void refresh();
    return () => { lifetime.current++; };
  }, [serverId, getStatus]);

  // A closed form does not poll; a completed/canceled/expired login stops polling.
  useEffect(() => {
    if (!status?.login || busy) return;
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [status?.login?.url, busy, getStatus, serverId]);

  const perform = async (name: string, action: () => Promise<McpOAuthStatus>, after?: (next: McpOAuthStatus) => Promise<void> | void) => {
    if (operation.current) return;
    const own = {};
    operation.current = own;
    revision.current++;
    const scope = lifetime.current;
    setBusy(name);
    setError(null);
    setStatusError(null);
    try {
      const next = await action();
      if (scope !== lifetime.current) return;
      receive(next);
      await after?.(next);
    } catch (caught) {
      if (scope === lifetime.current) setError(errorText(caught));
    } finally {
      if (operation.current === own) operation.current = null;
      if (scope === lifetime.current) { setBusy(null); setLoading(false); }
    }
  };

  const begin = () => {
    if (operation.current) return;
    const input = { serverId, ...(clientId !== undefined ? { clientId: clientId.trim() } : {}), ...(clientSecret ? { clientSecret } : {}) };
    // Clear both React state and the native uncontrolled input as soon as it is submitted.
    setClientSecret("");
    setCallbackUrl("");
    setFormRevision((value) => value + 1);
    void perform("start", () => start(input), async (next) => {
      setClientId(undefined);
      if (!next.connected) callbacks.current.onDisconnected();
      if (next.login) await openExternalUrl(next.login.url);
    });
  };
  const disabled = !!busy || loading;
  const login = status?.login;

  return <SettingsSection title="OAuth" info={t("oauth.info")}>
    <SettingsCard>
      {loading ? <SettingsRow label={t("oauth.checking")} /> : null}
      {status ? <SettingsRow label={t("oauth.account")} hint={login ? t("oauth.waitingApproval") : status.connected ? t("common.connected") : t("oauth.notConnected")} /> : null}
      {error || statusError || status?.error ? <SettingsRow label={t("oauth.problem")} error={error ?? statusError ?? status?.error} /> : null}
      {!status && !loading ? <SettingsAction label={t("oauth.checkStatus")} actionLabel={t("oauth.retry")} disabled={!!busy} onPress={() => void refresh()} /> : null}
      {login ? <>
        <SettingsRow label={t("oauth.completeInBrowser")} hint={t("oauth.expiresAt", { time: new Date(login.expiresAt).toLocaleTimeString() })} />
        <SettingsAction label={t("common.continueSignIn")} actionLabel={t("common.openBrowser")} disabled={disabled} onPress={() => { setError(null); void openExternalUrl(login.url).catch((caught) => setError(errorText(caught))); }} />
        <SettingsAction label={t("common.cancelSignIn")} actionLabel={busy === "cancel" ? t("oauth.canceling") : t("common.cancel")} disabled={disabled} onPress={() => void perform("cancel", () => cancel({ serverId }), () => { setCallbackUrl(""); setFormRevision((value) => value + 1); })} />
        <SettingsAction label={t("oauth.otherDevice")} hint={t("oauth.otherDeviceHint")} actionLabel={manual ? t("common.hide") : t("common.show")} disabled={disabled} onPress={() => setManual((value) => !value)} />
        {manual ? <>
          <SettingsRow label={t("oauth.copyCallback")} hint={t("oauth.copyCallbackHint")} />
          <SettingsInput key={`callback-${formRevision}`} label={t("oauth.callbackUrl")} initialValue={callbackUrl} placeholder="http://127.0.0.1:…/callback?code=…&state=…" disabled={disabled} onChangeText={setCallbackUrl} />
          <SettingsAction label={t("oauth.finishSignIn")} actionLabel={busy === "finish" ? t("oauth.finishing") : t("oauth.finish")} disabled={disabled || !callbackUrl.trim()} onPress={() => void perform("finish", () => finish({ serverId, callbackUrl: callbackUrl.trim() }), () => { setCallbackUrl(""); setFormRevision((value) => value + 1); })} />
        </> : null}
      </> : <>
        <SettingsAction label={status?.connected ? t("oauth.reconnectAccount") : t("oauth.connectAccount")} actionLabel={busy === "start" ? t("oauth.opening") : status?.connected ? t("oauth.reconnect") : t("common.connect")} disabled={disabled || !status} onPress={begin} />
        {status?.connected || status?.clientId ? <SettingsAction label={t("oauth.disconnectAccount")} hint={t("oauth.disconnectHint")} actionLabel={busy === "disconnect" ? t("oauth.disconnecting") : t("common.disconnect")} disabled={disabled} onPress={() => void perform("disconnect", () => disconnect({ serverId }), () => { callbacks.current.onDisconnected(); setClientId(undefined); setClientSecret(""); setFormRevision((value) => value + 1); })} /> : null}
        <SettingsAction label={t("oauth.clientRegistration")} hint={t("oauth.clientRegistrationHint")} actionLabel={advanced ? t("common.hide") : t("oauth.configure")} disabled={disabled || !status} onPress={() => setAdvanced((value) => !value)} />
        {advanced ? <>
          <SettingsInput key={`client-${status?.clientId ?? ""}`} label={t("oauth.clientId")} initialValue={clientId ?? status?.clientId ?? ""} placeholder={t("oauth.clientIdPlaceholder")} hint={t("oauth.clientIdHint")} disabled={disabled} onChangeText={setClientId} />
          <SettingsInput key={`secret-${formRevision}`} label={t("oauth.clientSecret")} initialValue="" secureTextEntry placeholder={status?.hasClientSecret ? t("oauth.savedOnHost") : t("oauth.optional")} hint={status?.hasClientSecret ? t("oauth.keepSecretHint") : t("oauth.secretHint")} disabled={disabled} onChangeText={setClientSecret} />
          <SettingsAction label={t("oauth.redirectUri")} hint={status?.redirectUrl || t("oauth.loading")} actionLabel={t("oauth.copy")} disabled={disabled || !status?.redirectUrl} onPress={() => void copyText(status!.redirectUrl).catch((caught) => setError(errorText(caught)))} />
        </> : null}
      </>}
    </SettingsCard>
  </SettingsSection>;
}
