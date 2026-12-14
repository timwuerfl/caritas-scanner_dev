import { useState, type FormEvent } from "react";
import { api } from "../api";
import { useT } from "../i18n";
import { Logo } from "./Logo";

export function Login({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBad(false);
    try {
      await api.login(pw);
      onDone();
    } catch {
      setBad(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-[440px]">
        <Logo width={108} />
        <h1 className="text-[30px] leading-[38px] font-light mt-7">
          {t("app_name")} <span className="block">{t("app_region")}</span>
        </h1>
        <div aria-hidden className="relative h-[3px] mt-5">
          <span className="absolute inset-x-0 top-px h-px bg-current" />
          <span className="absolute left-0 top-0 w-1/3 h-[3px] bg-current" />
        </div>
        <p className="mut mt-5 mb-7">{t("app_sub")}</p>
        <label className="cap block mb-2" htmlFor="pw">
          {t("password")}
        </label>
        <input id="pw" type="password" className="w-full" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" />
        {bad && (
          <p role="alert" className="font-bold mt-2.5">
            {t("wrong_password")}
          </p>
        )}
        <button className="btn btn-pri mt-5" disabled={busy}>
          {t("sign_in")}
        </button>
      </form>
    </main>
  );
}
