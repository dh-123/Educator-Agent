"use client";

import { Fragment, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { htmlLang, locales, type Locale } from "@/i18n/config";
import { setUserLocale } from "@/i18n/actions";

/**
 * 右上角语言切换按钮："English / 中文"。
 * 切换时只写入 cookie 并刷新服务端渲染的内容，不跳转网址，
 * 因此页面上的客户端状态（已选图片、识别结果等）都会保留。
 */
export default function LanguageSwitcher() {
  const t = useTranslations("LanguageSwitcher");
  const currentLocale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // 每种语言的按钮文字和无障碍说明
  const labels: Record<Locale, { text: string; aria: string }> = {
    en: { text: t("en"), aria: t("switchToEn") },
    zh: { text: t("zh"), aria: t("switchToZh") },
  };

  function changeLocale(next: Locale) {
    if (next === currentLocale) return;
    startTransition(async () => {
      await setUserLocale(next);
      // 用新语言重新获取服务端内容；客户端组件状态不受影响
      router.refresh();
    });
  }

  return (
    <div
      role="group"
      aria-label={t("groupLabel")}
      className="flex items-center gap-0.5 text-sm"
    >
      {locales.map((locale, index) => {
        const isActive = locale === currentLocale;
        return (
          <Fragment key={locale}>
            {index > 0 && (
              <span aria-hidden="true" className="text-muted-foreground">
                /
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              lang={htmlLang[locale]}
              aria-label={labels[locale].aria}
              aria-pressed={isActive}
              disabled={isPending}
              onClick={() => changeLocale(locale)}
              className={`h-10 px-3 ${isActive ? "font-semibold" : "font-normal text-muted-foreground"}`}
            >
              {labels[locale].text}
            </Button>
          </Fragment>
        );
      })}
    </div>
  );
}
