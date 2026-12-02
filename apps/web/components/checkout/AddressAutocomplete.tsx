"use client";

import { useEffect, useId, useMemo, useRef, useState, type ComponentProps } from "react";
import type { PlaceSuggestionDto } from "@bloom/shared";
import { api } from "@/lib/api";
import { Input } from "@/components/ui";

/** One Places "session" per checkout/address form: many autocomplete calls + one geocode are billed as one. */
export function newPlacesSession(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

export interface PlacesSession {
  /** Current token, created on first use (never during render: random values break prerendering). */
  get(): string;
  /** Ends the session (call after a geocode); the next get() starts a new one. */
  renew(): void;
}

export function usePlacesSession(): PlacesSession {
  const ref = useRef<string | null>(null);
  return useMemo(
    () => ({
      get: () => (ref.current ??= newPlacesSession()),
      renew: () => {
        ref.current = null;
      },
    }),
    [],
  );
}

type Props = Omit<ComponentProps<"input">, "onChange" | "value" | "onSelect"> & {
  value: string;
  onChange: (value: string) => void;
  onSelect: (s: PlaceSuggestionDto) => void;
  session: PlacesSession;
  minChars?: number;
};

/**
 * Street-address input with an ARIA 1.2 combobox + listbox of suggestions from GET /delivery/autocomplete
 * (debounced). Typing still works on its own: picking a suggestion is optional.
 */
export function AddressAutocomplete({ value, onChange, onSelect, session, minChars = 3, id, className, ...rest }: Props) {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const [items, setItems] = useState<PlaceSuggestionDto[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState("");
  const typed = useRef(false); // only search after the user types (not after a programmatic fill)
  const q = value.trim();

  useEffect(() => {
    if (!typed.current || q.length < minChars) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .get<{ suggestions: PlaceSuggestionDto[] }>(
          `/delivery/autocomplete?q=${encodeURIComponent(q)}&session=${encodeURIComponent(session.get())}`,
        )
        .then((r) => {
          if (cancelled) return;
          setItems(r.suggestions);
          setActive(-1);
          setOpen(r.suggestions.length > 0);
          setStatus(
            r.suggestions.length
              ? `${r.suggestions.length} address suggestion${r.suggestions.length === 1 ? "" : "s"}. Use up and down arrows to choose.`
              : "No matching addresses. You can keep typing the address.",
          );
        })
        .catch(() => {
          // Autocomplete is an enhancement: on errors (rate limit, provider down) the field just works as text.
          if (!cancelled) setOpen(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, session, minChars]);

  const showList = open && items.length > 0 && q.length >= minChars;

  function choose(s: PlaceSuggestionDto) {
    typed.current = false;
    setOpen(false);
    setActive(-1);
    setStatus(`Selected ${s.primary}, ${s.secondary}`);
    onSelect(s);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      if (!items.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      if (showList && active >= 0 && items[active]) {
        e.preventDefault(); // don't submit the form
        choose(items[active]);
      }
    } else if (e.key === "Escape") {
      if (showList) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      }
    }
  }

  return (
    <div className="relative">
      <Input
        {...rest}
        id={inputId}
        className={className}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        onChange={(e) => {
          typed.current = true;
          onChange(e.target.value);
          if (e.target.value.trim().length < minChars) setOpen(false);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
        onFocus={() => items.length > 0 && typed.current && setOpen(true)}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Address suggestions"
        hidden={!showList}
        className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-xl border border-stone-200 bg-white py-1 shadow-lg"
      >
        {items.map((s, i) => (
          <li
            key={s.placeId}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown (not click) so the input's blur doesn't close the list first
            onMouseDown={(e) => {
              e.preventDefault();
              choose(s);
            }}
            onMouseEnter={() => setActive(i)}
            className={`cursor-pointer px-3 py-2 text-sm ${i === active ? "bg-rose-50" : ""}`}
          >
            <span className="font-medium text-stone-900">{s.primary}</span>{" "}
            <span className="text-stone-500">{s.secondary}</span>
          </li>
        ))}
      </ul>
      <p className="sr-only" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
