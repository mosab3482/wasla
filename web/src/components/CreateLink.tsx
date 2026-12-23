import { useMutation } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState, type FormEvent, type Ref } from "react";
import type { LinkDto, TimeWindow } from "../../../shared/types.ts";
import { api, errorField, errorText, refreshWorkspace, type LinkInput } from "../api.ts";
import { usePrefs } from "../prefs.tsx";
import { deviceRules } from "../visitors.ts";
import { OpenHours } from "./OpenHours.tsx";
import { Button, Field } from "./ui.tsx";

/** Reads the optional fields that the create form and the settings form share. */
export function readLimits(data: FormData) {
  const text = (name: string) => String(data.get(name) ?? "").trim();
  const expires = text("expiresAt");
  const maxClicks = text("maxClicks");
  const openHours = text("openHours");
  return {
    title: text("title"),
    tags: text("tags").split(/[,،]/).map((tag) => tag.trim()).filter(Boolean),
    expiresAt: expires ? new Date(expires).toISOString() : null,
    maxClicks: maxClicks ? Number(maxClicks) : null,
    openHours: openHours ? (JSON.parse(openHours) as TimeWindow) : null,
  };
}

export function CreateLink({ onCreated, options = false, inputRef }: { onCreated(link: LinkDto): void; options?: boolean; inputRef?: Ref<HTMLInputElement> }) {
  const { t } = usePrefs();
  const [open, setOpen] = useState(false);
  const create = useMutation({ mutationFn: api.createLink });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const slug = text("slug");
    const password = String(data.get("password") ?? "");
    const input: LinkInput = {
      destination: String(data.get("destination")),
      ...(open && { ...readLimits(data), rules: deviceRules({ ios: text("ios"), android: text("android") }), ...(slug && { slug }), ...(password && { password }) }),
    };
    create.mutate(input, {
      onSuccess: (link) => {
        form.reset();
        setOpen(false);
        void refreshWorkspace();
        onCreated(link);
      },
    });
  };

  // The server names a rule by its position; the form knows it by its device.
  const reported = errorField(create.error);
  const position = reported?.match(/^rules\.(\d+)\.to$/)?.[1];
  const field = position ? create.variables?.rules?.[Number(position)]?.id : reported;
  const errorAt = (name: string) => (create.isError && field === name ? errorText(create.error, t) : undefined);
  const known = ["destination", "ios", "android", "slug", "expiresAt", "maxClicks", "password"];
  const mainError = create.isError && (!field || !known.includes(field) || field === "destination") ? errorText(create.error, t) : undefined;

  return (
    <form className="create" onSubmit={submit} noValidate>
      <div className="create-main">
        <label className="visually-hidden" htmlFor="destination">{t.create.label}</label>
        <input id="destination" ref={inputRef} name="destination" type="text" inputMode="url" dir="auto" autoComplete="off" spellCheck={false}
          placeholder={t.create.placeholder} aria-invalid={mainError ? true : undefined} aria-describedby={mainError ? "destination-error" : undefined} />
        <Button kind="primary" type="submit" busy={create.isPending}>{create.isPending ? t.create.submitting : t.create.submit}</Button>
      </div>
      {mainError && <p id="destination-error" className="field-error" role="alert">{mainError}</p>}
      {options && (
        <>
          <button type="button" className={`disclosure ${open ? "open" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronDown aria-hidden />{t.create.options}
          </button>
          {open && (
            <>
              <div className="option-group" role="group" aria-labelledby="by-device">
                <h3 id="by-device">{t.create.devices}</h3>
                <div className="fields two">
                  <Field label={t.create.iphone} error={errorAt("ios")}>{(ids) => <input {...ids} name="ios" type="text" inputMode="url" dir="ltr" autoComplete="off" spellCheck={false} placeholder="apps.apple.com/app/…" />}</Field>
                  <Field label={t.create.android} error={errorAt("android")}>{(ids) => <input {...ids} name="android" type="text" inputMode="url" dir="ltr" autoComplete="off" spellCheck={false} placeholder="play.google.com/store/apps/…" />}</Field>
                </div>
                <p className="hint">{t.create.devicesHint}</p>
              </div>
              <div className="option-group fields three">
                <Field label={t.create.alias} hint={t.create.aliasHint} error={errorAt("slug")}>{(ids) => <input {...ids} name="slug" type="text" dir="auto" autoComplete="off" spellCheck={false} />}</Field>
                <LimitFields errorAt={errorAt} />
                <Field label={t.create.password} error={errorAt("password")}>{(ids) => <input {...ids} name="password" type="password" autoComplete="new-password" />}</Field>
              </div>
              <OpenHours />
            </>
          )}
        </>
      )}
    </form>
  );
}

export function LimitFields({ link, errorAt }: { link?: LinkDto; errorAt(name: string): string | undefined }) {
  const { t } = usePrefs();
  const expires = link?.expiresAt ? new Date(link.expiresAt) : null;
  const local = expires && new Date(expires.getTime() - expires.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return (
    <>
      <Field label={t.create.title}>{(ids) => <input {...ids} name="title" type="text" dir="auto" maxLength={120} defaultValue={link?.title} />}</Field>
      <Field label={t.create.tags} hint={t.create.tagsHint}>{(ids) => <input {...ids} name="tags" type="text" dir="auto" defaultValue={link?.tags.join(", ")} />}</Field>
      <Field label={t.create.expires} error={errorAt("expiresAt")}>{(ids) => <input {...ids} name="expiresAt" type="datetime-local" defaultValue={local ?? ""} />}</Field>
      <Field label={t.create.limit} hint={t.create.limitHint} error={errorAt("maxClicks")}>{(ids) => <input {...ids} name="maxClicks" type="number" min={1} max={1_000_000} defaultValue={link?.maxClicks ?? ""} />}</Field>
    </>
  );
}
