"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, Home, LogOut, Settings2 } from "lucide-react";

export function ProfileMenu({ name, email, onPreferences }: { name: string; email: string; onPreferences: () => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const openingEdge = useRef<"first" | "last">("first");
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase() || "?";
  const close = (restoreFocus = false) => { setOpen(false); if (restoreFocus) trigger.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    if (items?.length) items[openingEdge.current === "last" ? items.length - 1 : 0].focus();
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (event.key === "ArrowDown") next = (index + 1) % items.length;
    else if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else { if (event.key === "Tab") setOpen(false); return; }
    event.preventDefault(); items[next].focus();
  }

  return <div className="profile-menu" ref={container}>
    <button type="button" ref={trigger} className="profile-menu-trigger" aria-label={`Open profile menu for ${name}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { openingEdge.current = "first"; setOpen(value => !value); }} onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); openingEdge.current = event.key === "ArrowUp" ? "last" : "first"; setOpen(true); } }}>
      <span className="profile-avatar" aria-hidden="true">{initials}</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div className="profile-menu-panel" id={id} ref={menu} role="menu" aria-label="Your account" onKeyDown={move}>
      <div className="profile-menu-identity" role="presentation"><span className="profile-avatar" aria-hidden="true">{initials}</span><div><strong>{name}</strong><span>{email}</span></div></div>
      <div className="profile-menu-options">
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => { close(true); onPreferences(); }}><Settings2 size={17} />Preferences</button>
        <a role="menuitem" tabIndex={-1} href="/" onClick={() => close()}><Home size={17} />ProjectFlow home</a>
      </div>
      <div className="profile-menu-options profile-menu-signout"><a role="menuitem" tabIndex={-1} href="/signout-with-chatgpt?return_to=%2F" target="_top" onClick={() => close()}><LogOut size={17} />Log out</a></div>
    </div>}
  </div>;
}
