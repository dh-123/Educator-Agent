"use client";
import { useState } from "react";

export default function ParameterNumber({ label, value, min, max, step, decimals, onCommit }: {
  label: string; value: number; min: number; max: number; step: number; decimals: number; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value.toFixed(decimals));
  function commit(raw: string) {
    const parsed = raw.trim() === "" ? NaN : Number(raw);
    const next = Number.isFinite(parsed) ? Number(Math.min(max, Math.max(min, min + Math.round((parsed - min) / step) * step)).toFixed(decimals)) : value;
    setDraft(next.toFixed(decimals)); onCommit(next);
  }
  return <input className="mmlab-number" type="number" aria-label={`${label}数值`} min={min} max={max} step={step} value={draft}
    onChange={event => setDraft(event.target.value)} onBlur={event => commit(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.preventDefault(); setDraft(value.toFixed(decimals)); } }} />;
}
