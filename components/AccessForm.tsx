"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { submitAccessCode, type AccessFormState } from "@/app/access/actions";

const INITIAL_STATE: AccessFormState = { error: null };

/** 访问码输入框：提交给 server action 校验，通过后由服务端跳转到学习工作台 */
export default function AccessForm() {
  const t = useTranslations("Access");
  const [state, formAction, pending] = useActionState(submitAccessCode, INITIAL_STATE);
  const errorId = "access-code-error";

  return (
    <form action={formAction} className="ac-form" noValidate>
      <label htmlFor="access-code">
        {t("label")}
      </label>
      {/* 手机上字号 16px（text-base），避免 iOS 聚焦时自动放大 */}
      <input
        id="access-code"
        name="code"
        type="password"
        autoComplete="current-password"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? errorId : undefined}
        className="ac-input"
      />
      {state.error && (
        <p id={errorId} role="alert" className="ac-error">
          {t(`errors.${state.error}`)}
        </p>
      )}
      <button type="submit" className="ac-submit" disabled={pending} aria-label={t("submitLabel")}>
        {pending ? t("submitting") : t("submit")}<ArrowRight size={16} aria-hidden="true" />
      </button>
    </form>
  );
}
