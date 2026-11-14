import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LockKeyhole } from "lucide-react";
import AccessForm from "@/components/AccessForm";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { ACCESS_COOKIE, isAccessControlEnabled, verifyAccessToken } from "@/lib/auth/access";
import "./access.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Access");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

export default async function AccessPage() {
  const cookieStore = await cookies();
  if (!isAccessControlEnabled() || verifyAccessToken(cookieStore.get(ACCESS_COOKIE)?.value)) {
    redirect("/prototype");
  }
  const t = await getTranslations("Access");
  return (
    <div className="ac-page">
      <header className="ac-header">
        <div className="ac-brand"><span className="ac-brand-symbol" aria-hidden="true"><i/><i/><i/><i/></span><span>智慧教材<span className="ac-brand-dot">.</span></span></div>
        <LanguageSwitcher />
      </header>
      <main className="ac-main">
        <div className="ac-intro"><span className="ac-eyebrow">SCIENCE, DISCOVERED.</span><h1>让好奇，有方向。</h1><p>连接问题与发现，让理解自然发生。</p></div>
        <section className="ac-card" aria-labelledby="access-title">
          <span className="ac-lock" aria-hidden="true"><LockKeyhole size={23}/></span>
          <h2 id="access-title">{t("title")}</h2><p className="ac-description">{t("description")}</p>
          <AccessForm />
        </section>
      </main>
      <footer className="ac-footer"><span>智慧教材</span>让好奇有方向，让探索有依据。</footer>
    </div>
  );
}
