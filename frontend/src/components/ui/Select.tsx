"use client";
import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState, type SelectHTMLAttributes } from "react";
import { ChevronDown, Check } from "lucide-react";

// The hidden select preserves form submission, native validation and existing change contracts.
export default function Select({ children, className = "", id, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  const generated = useId();
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<{value:string; text:string; disabled:boolean}[]>([]);
  const [open, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState({left:0,top:0,width:0,maxHeight:260});
  useEffect(() => { if (!open) return; const close = (event: Event) => { if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false); }; document.addEventListener("pointerdown",close); window.addEventListener("scroll",close,true); window.addEventListener("resize",close); return () => { document.removeEventListener("pointerdown",close); window.removeEventListener("scroll",close,true); window.removeEventListener("resize",close); }; },[open]);
  const [label, setLabel] = useState("");
  const [selected, setSelected] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [active, setActive] = useState(0);
  const listId = `${generated}-list`;
  function show() {
    setPortalTarget(trigger.current?.closest("dialog") ?? document.body);
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) { const below = window.innerHeight-rect.bottom-12; const above = rect.top-12; const upward = below < 180 && above > below; const height = Math.min(260, Math.max(60,upward ? above : below)); setPosition({left:Math.max(8,Math.min(rect.left,window.innerWidth-rect.width-8)),top:upward ? rect.top-height-4 : rect.bottom+4,width:Math.min(rect.width,window.innerWidth-16),maxHeight:height}); }
    const items = Array.from(native.current?.options ?? []).map(o => ({value:o.value,text:o.text,disabled:o.disabled}));
    setSelected(native.current?.value ?? ""); setOptions(items); setActive(Math.max(0, native.current?.selectedIndex ?? 0)); setOpen(true);
  }
  function choose(index: number) {
    const option = options[index]; if (!option || option.disabled || !native.current) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(native.current, option.value);
    native.current.dispatchEvent(new Event("change", { bubbles:true }));
    setLabel(option.text); setSelected(option.value); setInvalid(false); setOpen(false); trigger.current?.focus();
  }
  return <span className={`custom-select ${className}`} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <select {...props} id={undefined} ref={element => {
      native.current = element;
      if (element) { const text = element.selectedOptions[0]?.text ?? "Select an option"; if (text !== label) setLabel(text); }
    }} tabIndex={-1} aria-hidden="true" className="select-form-control" onInvalid={event => { event.preventDefault(); trigger.current?.focus(); setInvalid(true); }}>
      {children}
    </select>
    <button ref={trigger} id={id} type="button" disabled={props.disabled} role="combobox" aria-expanded={open} aria-controls={listId} aria-haspopup="listbox" aria-label={props["aria-label"]} aria-labelledby={props["aria-labelledby"]} aria-required={props.required} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${generated}-error` : props["aria-describedby"]} aria-activedescendant={open ? `${listId}-${active}` : undefined}
      onClick={() => open ? setOpen(false) : show()} onKeyDown={event => {
        if (event.key === "Escape") { setOpen(false); event.preventDefault(); }
        else if (["ArrowDown","ArrowUp","Home","End"].includes(event.key)) {
          event.preventDefault(); if (!open) { show(); return; }
          const next = event.key === "Home" ? 0 : event.key === "End" ? options.length-1 : Math.max(0,Math.min(options.length-1,active+(event.key === "ArrowDown" ? 1 : -1)));
          setActive(next); menu.current?.children[next]?.scrollIntoView({block:"nearest"});
        } else if (open && ["Enter"," "].includes(event.key)) { event.preventDefault(); choose(active); }
        else if (open && event.key.length === 1) { const index = options.findIndex(o => o.text.toLowerCase().startsWith(event.key.toLowerCase())); if(index >= 0) setActive(index); }
      }}><span>{label || "Select an option"}</span><ChevronDown size={16} aria-hidden="true"/></button>
    {open && createPortal(<div style={{position:"fixed",...position,minWidth:position.width}} ref={menu} id={listId} role="listbox" className="select-options">{options.map((option,index) => <div key={`${option.value}-${index}`} id={`${listId}-${index}`} role="option" aria-selected={selected === option.value} aria-disabled={option.disabled} className={active === index ? "is-active" : ""} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>{option.text}{selected === option.value && <Check size={14} aria-hidden="true"/>}</div>)}</div>, portalTarget ?? document.body)}
    {invalid && <span id={`${generated}-error`} role="alert" className="field-error">Please select an option.</span>}
  </span>;
}
