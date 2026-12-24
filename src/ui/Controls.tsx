import { useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { Spinner } from "./Feedback";
import { useT } from "../lib/i18n";

/* ---------- 3.4 Buttons ---------- */

export type ButtonKind = "filled" | "tinted" | "gray" | "text" | "danger";

export function Button({
  kind = "filled",
  small = false,
  block = false,
  main = false,
  destructive = false,
  busy = false,
  disabled = false,
  icon,
  type = "button",
  onClick,
  children,
}: {
  kind?: ButtonKind;
  small?: boolean;
  block?: boolean;
  /** Text button that is the main action (Headline weight). */
  main?: boolean;
  /** Text button in red. */
  destructive?: boolean;
  /** Shows a spinner in place of the label, keeping the width. */
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  type?: "button" | "submit";
  onClick?: () => void;
  children: ReactNode;
}) {
  const cls = [
    "ui-btn",
    "ui-press",
    kind,
    small ? "small" : "",
    block ? "is-block" : "",
    main ? "is-main" : "",
    destructive ? "is-destructive" : "",
    busy ? "is-busy" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button type={type} className={cls} disabled={disabled || busy} aria-busy={busy || undefined} onClick={onClick}>
      {icon && <Icon name={icon} size={small ? 17 : 20} />}
      <span>{children}</span>
      {busy && <Spinner size={20} />}
    </button>
  );
}

export function ButtonStack({ children }: { children: ReactNode }) {
  return <div className="ui-btn-stack">{children}</div>;
}

/* ---------- 3.5 Search field ---------- */

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
}) {
  const t = useT();
  placeholder ??= t("common.search");
  label ??= t("common.search");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  return (
    <div className="ui-search" role="search">
      <div className="ui-search-field">
        <Icon name="search" size={17} />
        <label className="ui-sr" htmlFor={id}>
          {label}
        </label>
        <input
          ref={inputRef}
          id={id}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {value && (
          <button
            type="button"
            className="ui-search-clear"
            aria-label={t("common.clearSearch")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
          >
            <Icon name="x" size={17} />
          </button>
        )}
      </div>
      {focused && (
        <Button
          kind="text"
          onClick={() => {
            onChange("");
            inputRef.current?.blur();
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  );
}

/* ---------- 3.6 Segmented control ---------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  role = "radiogroup",
  fit = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** "tablist" when it switches views, "radiogroup" when it filters. */
  role?: "radiogroup" | "tablist";
  /** Segments size to their text instead of equal parts, so a long label stays on one line (DESIGN.md 2.9). */
  fit?: boolean;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const itemRole = role === "tablist" ? "tab" : "radio";
  const move = (delta: number) => onChange(options[(index + delta + options.length) % options.length].value);
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const labels = options.map((o) => o.label).join("|");
  useLayoutEffect(() => {
    if (!fit) return;
    const measure = () => {
      const button = box.current?.querySelectorAll<HTMLElement>(".ui-segment")[index];
      if (button) setThumb({ left: button.offsetLeft, width: button.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, [fit, index, labels]);
  const thumbStyle =
    fit && thumb
      ? { width: thumb.width, transform: `translateX(${thumb.left - 3}px)` }
      : { width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${index * 100}%)` };
  return (
    <div
      ref={box}
      className={`ui-segmented${fit ? " is-fit" : ""}`}
      role={role}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") move(1);
        if (e.key === "ArrowLeft") move(-1);
      }}
    >
      <span
        className="ui-segment-thumb"
        aria-hidden="true"
        style={thumbStyle}
      />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            className="ui-segment ui-press"
            role={itemRole}
            aria-checked={itemRole === "radio" ? on : undefined}
            aria-selected={itemRole === "tab" ? on : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- 3.7 Filter chips and pull-down menus ---------- */

export type MenuItem = {
  value: string;
  label: string;
  checked?: boolean;
  destructive?: boolean;
  /** Starts a new group (8 px gap above). */
  groupStart?: boolean;
};

export function Menu({
  anchor,
  items,
  label,
  multi = false,
  onSelect,
  onClose,
}: {
  anchor: HTMLElement;
  items: MenuItem[];
  label: string;
  multi?: boolean;
  onSelect: (value: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; maxHeight?: number; origin?: string }>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const width = Math.max(220, ref.current?.offsetWidth ?? 220);
    const height = ref.current?.offsetHeight ?? 0;
    // A wide anchor (a picker row) lines the menu up with its value on the trailing side; a chip, with its start.
    const edge = r.width > width ? r.right - width : r.left;
    const left = Math.max(16, Math.min(edge, window.innerWidth - width - 16));
    // The visible height: smaller than the window while a phone's keyboard is open.
    const viewport = window.visualViewport?.height ?? window.innerHeight;
    // The notch and home bar, from the menu's own scroll margins (env() has no JavaScript reader).
    const style = ref.current ? getComputedStyle(ref.current) : null;
    const safeTop = parseFloat(style?.scrollMarginTop ?? "") || 0;
    const safeBottom = parseFloat(style?.scrollMarginBottom ?? "") || 0;
    const below = viewport - safeBottom - r.bottom - 20;
    const above = r.top - safeTop - 20;
    // Below the anchor when it fits, else upward (menus in the bottom action bar, DESIGN.md 3.16), else on
    // the roomier side, scrolling inside: a menu is never drawn past the edge of the screen.
    const up = height > below && (height <= above || above > below);
    const room = Math.max(up ? above : below, 132);
    const maxHeight = height > room ? room : undefined;
    const origin = `${up ? "bottom" : "top"} ${edge === r.left ? "left" : "right"}`;
    setPos(up ? { bottom: window.innerHeight - r.top + 8, left, maxHeight, origin } : { top: r.bottom + 8, left, maxHeight, origin });
    // Start on the chosen item, as a picker does. preventScroll: focusing must never move the page.
    const items = ref.current?.querySelectorAll<HTMLElement>("[role^=menuitem]");
    const start = ref.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? items?.[0];
    start?.focus({ preventScroll: true });
    if (ref.current && start && maxHeight) ref.current.scrollTop = start.parentElement!.offsetTop - room / 2 + 22;
  }, [anchor]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [anchor, onClose]);

  const onKeyDown = (e: KeyboardEvent) => {
    const all = Array.from(ref.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? []);
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") (all[i + 1] ?? all[0])?.focus();
    else if (e.key === "ArrowUp") (all[i - 1] ?? all[all.length - 1])?.focus();
    else if (e.key === "Escape" || e.key === "Tab") {
      onClose();
      anchor.focus();
    } else return;
    e.preventDefault();
    // Esc closes only the menu, not the screen behind it (App's Esc goes back).
    e.stopPropagation();
  };

  return createPortal(
    <div
      ref={ref}
      className="ui-menu ui-glass ui-root"
      role="menu"
      aria-label={label}
      style={{ top: pos.top, bottom: pos.bottom, left: pos.left, maxHeight: pos.maxHeight, transformOrigin: pos.origin }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <div key={item.value}>
          {item.groupStart && <div className="ui-menu-gap" role="separator" />}
          <button
            type="button"
            className={`ui-menu-item${item.destructive ? " is-destructive" : ""}`}
            role={multi ? "menuitemcheckbox" : item.checked !== undefined ? "menuitemradio" : "menuitem"}
            aria-checked={item.checked}
            onClick={() => {
              onSelect(item.value);
              if (!multi) {
                onClose();
                anchor.focus();
              }
            }}
          >
            <span className="ui-menu-check">{item.checked && <Icon name="check" size={17} />}</span>
            {item.label}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Chip that opens a pull-down menu. With a value it turns tinted and shows it ("Italian +1"). */
export function FilterChip({
  label,
  options,
  selected,
  onChange,
  multi = true,
  format = (value) => value,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  multi?: boolean;
  /** How a value reads in the menu and on the chip (e.g. "No dairy" for an allergen). */
  format?: (value: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const shown =
    selected.length === 0 ? label : selected.length === 1 ? format(selected[0]) : `${format(selected[0])} +${selected.length - 1}`;
  return (
    <span className="ui-menu-anchor">
      <button
        ref={btn}
        type="button"
        className={`ui-chip ui-press${selected.length ? " is-set" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={selected.length ? `${label}: ${selected.map(format).join(", ")}` : label}
        onClick={() => setOpen((v) => !v)}
      >
        {shown}
        <Icon name="chevron-down" size={13} />
      </button>
      {open && btn.current && (
        <Menu
          anchor={btn.current}
          label={label}
          multi={multi}
          items={options.map((o) => ({ value: o, label: format(o), checked: selected.includes(o) }))}
          onSelect={(v) =>
            onChange(
              selected.includes(v) ? selected.filter((s) => s !== v) : multi ? [...selected, v] : [v],
            )
          }
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}

/** On/off chip with a leading icon and no menu, e.g. Favorites in Library (DESIGN.md 3.7). */
export function ToggleChip({
  label,
  icon,
  on,
  onChange,
}: {
  label: string;
  icon: IconName;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button type="button" className="ui-chip ui-press is-toggle" aria-pressed={on} onClick={() => onChange(!on)}>
      <Icon name={icon} size={13} filled={on} />
      {label}
    </button>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <div className="ui-chip-row">{children}</div>;
}

/* ---------- 3.9 Form rows ---------- */

export function TextRow({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  inputMode,
  autoComplete,
  enterKeyHint,
  error = false,
  maxLength,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "password" | "url" | "tel" | "number";
  /** Unit shown after the value, e.g. "min". */
  suffix?: string;
  placeholder?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
  enterKeyHint?: HTMLAttributes<HTMLInputElement>["enterKeyHint"];
  error?: boolean;
  maxLength?: number;
}) {
  const id = useId();
  return (
    <li className="ui-row-item">
      <div className={`ui-field-row${error ? " is-error" : ""}`}>
        <label className="ui-field-label" htmlFor={id}>
          {label}
        </label>
        <input
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          autoComplete={autoComplete}
          enterKeyHint={enterKeyHint}
          maxLength={maxLength}
          aria-invalid={error || undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix && <span className="ui-field-suffix">{suffix}</span>}
      </div>
    </li>
  );
}

/**
 * A text box with the search-field look (DESIGN.md 3.5): a 44 capsule on --fill with a leading icon,
 * used for the Add link field and the Join / Create a class forms. Its label is for screen readers;
 * the placeholder says what goes in.
 */
export function FieldBox({
  icon,
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
  autoComplete = "off",
  autoCapitalize,
  autoCorrect,
  spellCheck,
  enterKeyHint,
  maxLength,
  required = false,
  error = false,
  className,
}: {
  icon: IconName;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "url" | "email" | "password";
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
  autoCapitalize?: string;
  autoCorrect?: "on" | "off";
  spellCheck?: boolean;
  enterKeyHint?: HTMLAttributes<HTMLInputElement>["enterKeyHint"];
  maxLength?: number;
  required?: boolean;
  error?: boolean;
  /** Extra class on the input's box, e.g. for the class code's capitals. */
  className?: string;
}) {
  return (
    <div className={["ui-field-box", error ? "is-error" : "", className ?? ""].filter(Boolean).join(" ")}>
      <Icon name={icon} size={17} />
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        spellCheck={spellCheck}
        enterKeyHint={enterKeyHint}
        maxLength={maxLength}
        required={required}
        aria-label={label}
        aria-invalid={error || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function MultilineRow({
  label,
  value,
  onChange,
  placeholder,
  minHeight = 88,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
  maxLength?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
  }, [value, minHeight]);
  return (
    <li className="ui-row-item">
      <div className="ui-field-row">
        <textarea
          ref={ref}
          aria-label={label}
          value={value}
          placeholder={placeholder}
          maxLength={maxLength}
          style={{ minHeight }}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </li>
  );
}

export function PickerRow({
  label,
  value,
  options,
  onChange,
  format = (option) => option,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  /** How a value reads (a stored "Lunch" shows as "Almoço"). */
  format?: (option: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <li className="ui-row-item">
      <div className="ui-field-row">
        <button
          ref={btn}
          type="button"
          className="ui-picker-btn ui-press"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span>{label}</span>
          <span className="ui-field-value">
            {format(value)}
            <Icon name="chevrons-up-down" size={13} />
          </span>
        </button>
        {open && btn.current && (
          <Menu
            anchor={btn.current}
            label={label}
            items={options.map((o) => ({ value: o, label: format(o), checked: o === value }))}
            onSelect={onChange}
            onClose={() => setOpen(false)}
          />
        )}
      </div>
    </li>
  );
}

export function SwitchRow({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <li className="ui-row-item">
      <div className="ui-field-row">
        <label htmlFor={id} style={{ flex: 1 }}>
          {label}
        </label>
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="ui-switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
      </div>
    </li>
  );
}

export function Stepper({
  value,
  onChange,
  min = 1,
  max = 1000,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  const t = useT();
  return (
    <span className="ui-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={t("common.decrease", { label })} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Icon name="minus" size={17} />
      </button>
      <button type="button" aria-label={t("common.increase", { label })} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" size={17} />
      </button>
    </span>
  );
}
