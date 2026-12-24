import { useMutation } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { api, errorField, errorText, queryClient } from "../api.ts";
import { Button, Field, useToast } from "../components/ui.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";
import type { AccountState } from "./Account.tsx";

/** Where the link in a password email leads. The token is the part of the address after #. */
export function ResetPage() {
  const token = useLocation().hash.slice(1);
  // Pasting a newer link into this tab changes only the token, and must not keep the old one's error.
  return <NewPassword key={token} token={token} />;
}

function NewPassword({ token }: { token: string }) {
  const { t } = usePrefs();
  const toast = useToast();
  const navigate = useNavigate();
  useTitle(t.reset.title);
  const save = useMutation({
    mutationFn: (password: string) => api.resetPassword(token, password),
    onSuccess: () => {
      // The session of this browser may have ended with the others.
      queryClient.clear();
      toast({ text: t.reset.done });
      // Takes the place of this page, so going back does not lead to a used link.
      void navigate("/app/account", { replace: true, state: { mode: "signIn" } satisfies AccountState });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate(String(new FormData(event.currentTarget).get("password")));
  };
  const field = errorField(save.error);
  const useless = !token || field === "token";
  return (
    <div className="page account">
      <h1>{t.reset.title}</h1>
      <section className="card">
        {useless ? (
          <>
            <p role="alert">{t.errors.reset_invalid}</p>
            <p><Link className="button primary" to="/app/account" state={{ mode: "forgot" } satisfies AccountState}>{t.reset.askAgain}</Link></p>
          </>
        ) : (
          <>
            <p className="hint">{t.reset.lead}</p>
            <form onSubmit={submit} className="credentials">
              <Field label={t.reset.password} hint={t.account.passwordHint} error={field === "password" ? errorText(save.error, t) : undefined}>
                {(ids) => <input {...ids} name="password" type="password" dir="ltr" required minLength={10} maxLength={200} autoComplete="new-password" />}
              </Field>
              {save.isError && field !== "password" && <p className="field-error" role="alert">{errorText(save.error, t)}</p>}
              <div className="row"><Button kind="primary" type="submit" busy={save.isPending}>{t.reset.submit}</Button></div>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
