import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router";
import { api, errorField, errorText, queryClient, refreshWorkspace, useMe } from "../api.ts";
import { Button, CopyButton, Field, useToast } from "../components/ui.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";

type Mode = "register" | "signIn" | "forgot";
/** Lets other pages open this one on a certain form. */
export interface AccountState {
  mode: Mode;
}

export function AccountPage() {
  const { t } = usePrefs();
  const { data: me } = useMe();
  useTitle(t.account.title);
  const signOut = useMutation({
    mutationFn: api.signOut,
    onSuccess: () => {
      queryClient.clear();
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
  if (!me) return <div className="page"><div className="skeleton tall" aria-busy="true" /></div>;
  return (
    <div className="page account">
      <h1>{t.account.title}</h1>
      {me.email ? (
        <section className="card row spread"><p>{t.account.signedIn(me.email)}</p><Button busy={signOut.isPending} onClick={() => signOut.mutate()}>{t.account.signOut}</Button></section>
      ) : <Credentials canReset={me.passwordReset} />}
      <Keys enabled={me.id !== null} />
    </div>
  );
}

/** Outside the component, so React calls it only when the element appears. */
const focusOnArrival = (element: HTMLElement | null) => element?.focus();

function Credentials({ canReset }: { canReset: boolean }) {
  const { t, f, lang } = usePrefs();
  const toast = useToast();
  const state = useLocation().state as AccountState | null;
  const [mode, setMode] = useState<Mode>(state?.mode ?? "register");
  const emailInput = useRef<HTMLInputElement>(null);
  const forgot = useMutation({ mutationFn: (email: string) => api.forgotPassword(email, lang) });
  const enter = useMutation({
    mutationFn: async ({ email, password }: { email: string; password: string }) => {
      if (mode === "register") return { moved: 0, workspace: await api.register(email, password) };
      return api.signIn(email, password);
    },
    onSuccess: ({ moved }) => {
      void refreshWorkspace();
      if (moved > 0) toast({ text: t.account.moved(t.common.links(moved, f.number(moved))) });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email"));
    if (mode === "forgot") forgot.mutate(email);
    else enter.mutate({ email, password: String(data.get("password")) });
  };
  const change = (next: Mode) => {
    setMode(next);
    enter.reset();
    forgot.reset();
  };
  const text = {
    register: { title: t.account.guestTitle, lead: `${t.account.guestLead} ${canReset ? t.account.guestReset : t.account.guestNoReset}`, submit: t.account.register },
    signIn: { title: t.account.signInTitle, lead: t.account.signInLead, submit: t.account.signIn },
    forgot: { title: t.account.forgotTitle, lead: t.account.forgotLead, submit: t.account.forgotSend },
  }[mode];
  if (forgot.isSuccess) {
    return (
      <section className="card">
        <h2>{text.title}</h2>
        <p role="status" tabIndex={-1} ref={focusOnArrival}>{t.account.forgotSent(forgot.variables)}</p>
        <div className="row"><Button onClick={() => change("signIn")}>{t.account.backToSignIn}</Button></div>
      </section>
    );
  }
  const send = mode === "forgot" ? forgot : enter;
  const field = errorField(send.error);
  const errorAt = (name: string) => (send.isError && field === name ? errorText(send.error, t) : undefined);
  return (
    <section className="card">
      <h2>{text.title}</h2>
      <p className="hint">{text.lead}</p>
      <form onSubmit={submit} className="credentials">
        <Field label={t.account.email} error={errorAt("email")}>{(ids) => <input {...ids} ref={emailInput} name="email" type="email" dir="ltr" required autoComplete="email" />}</Field>
        {mode !== "forgot" && (
          <Field label={t.account.password} hint={mode === "signIn" ? undefined : t.account.passwordHint} error={errorAt("password")}>
            {(ids) => <input {...ids} name="password" type="password" dir="ltr" required minLength={mode === "signIn" ? 1 : 10} autoComplete={mode === "signIn" ? "current-password" : "new-password"} />}
          </Field>
        )}
        {mode === "signIn" && canReset && <Button kind="quiet" onClick={() => { change("forgot"); emailInput.current?.focus(); }}>{t.account.forgot}</Button>}
        {send.isError && !field && <p className="field-error" role="alert">{errorText(send.error, t)}</p>}
        <div className="row">
          <Button kind="primary" type="submit" busy={send.isPending}>{text.submit}</Button>
          {mode === "register" && <Button kind="quiet" onClick={() => change("signIn")}>{t.account.toSignIn}</Button>}
          {mode === "signIn" && <Button kind="quiet" onClick={() => change("register")}>{t.account.toRegister}</Button>}
          {mode === "forgot" && <Button kind="quiet" onClick={() => change("signIn")}>{t.account.backToSignIn}</Button>}
        </div>
      </form>
    </section>
  );
}

function Keys({ enabled }: { enabled: boolean }) {
  const { t, f } = usePrefs();
  const toast = useToast();
  const keys = useQuery({ queryKey: ["keys"], queryFn: api.keys, enabled });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["keys"] });
  const create = useMutation({ mutationFn: api.createKey, onSuccess: refresh });
  const revoke = useMutation({ mutationFn: api.deleteKey, onSuccess: refresh, onError: (error) => toast({ text: errorText(error, t), tone: "error" }) });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    create.mutate(String(new FormData(form).get("name")), { onSuccess: () => form.reset() });
  };
  return (
    <section className="card">
      <h2>{t.account.keys}</h2>
      <p className="hint">{t.account.keysLead}</p>
      {!enabled ? <p>{t.account.keysGuest}</p> : (
        <>
          <form className="key-form" onSubmit={submit}>
            <Field label={t.account.keyName} error={create.isError ? errorText(create.error, t) : undefined}>{(ids) => <input {...ids} name="name" type="text" dir="auto" required maxLength={60} />}</Field>
            <Button type="submit" busy={create.isPending}>{t.account.keyCreate}</Button>
          </form>
          {create.data && (
            <div className="new-key" role="status">
              <p>{t.account.keyOnce}</p>
              <div className="row"><code dir="ltr">{create.data.token}</code><CopyButton text={create.data.token} /></div>
            </div>
          )}
          {keys.data?.length === 0 && <p className="hint">{t.account.keysNone}</p>}
          <ul className="keys">
            {keys.data?.map((key) => (
              <li key={key.id}>
                <span><strong dir="auto">{key.name}</strong> <code dir="ltr">{key.prefix}…</code></span>
                <span className="hint">{t.account.keyUsed}: {key.lastUsedAt ? f.ago(key.lastUsedAt) : t.common.never}</span>
                <Button kind="danger" onClick={() => revoke.mutate(key.id, { onSuccess: () => key.id === create.data?.id && create.reset() })}>{t.account.keyRevoke}</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
