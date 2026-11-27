"use client";
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
type Appearance = "light" | "dark" | "system";
const key = "projectflow:appearance:v1";
const valid = (value: string | null): value is Appearance => value === "light" || value === "dark" || value === "system";
export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const [appearance, setAppearance] = useState<Appearance>("system");
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const current = document.documentElement.dataset.appearance ?? null;
      let preference: Appearance = valid(current) ? current : "system";
      try { const saved = localStorage.getItem(key); if (valid(saved)) preference = saved; } catch { /* storage unavailable */ }
      setAppearance(preference);
      document.documentElement.dataset.theme = preference === "system" ? media.matches ? "dark" : "light" : preference;
      document.documentElement.dataset.appearance = preference;
    };
    apply(); media.addEventListener("change", apply); window.addEventListener("storage", apply); window.addEventListener("projectflow-theme", apply);
    return () => { media.removeEventListener("change", apply); window.removeEventListener("storage", apply); window.removeEventListener("projectflow-theme", apply); };
  }, []);
  const choose = (value: Appearance) => {
    try { localStorage.setItem(key, value); } catch { /* page still changes */ }
    setAppearance(value);
    document.documentElement.dataset.theme = value === "system" ? matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" : value;
    document.documentElement.dataset.appearance = value;
    window.dispatchEvent(new Event("projectflow-theme"));
  };
  return <div className={`theme-switch${compact ? " compact" : ""}`} role="group" aria-label="Color theme">
    {([{value:"light",label:"Light",Icon:Sun},{value:"dark",label:"Dark",Icon:Moon},{value:"system",label:"System",Icon:Monitor}] as const).map(({value,label,Icon}) => <button type="button" key={value} title={`${label} theme`} aria-label={`${label} theme`} aria-pressed={appearance === value} onClick={() => choose(value)}><Icon size={15} />{!compact && <span>{label}</span>}</button>)}
  </div>;
}
