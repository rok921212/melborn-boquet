import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

interface ControlProps {
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

export interface FieldProps {
  label: ReactNode;
  error?: string | null;
  hint?: ReactNode;
  /** A single form control (Input, Select, Textarea…). It receives id / aria-invalid / aria-describedby. */
  children: ReactNode;
  className?: string;
  optional?: boolean;
}

/** Label + control + hint/error, wired up for screen readers. */
export function Field({ label, error, hint, children, className = "", optional }: FieldProps) {
  const autoId = useId();
  const only = Children.only(children);
  const child = isValidElement<ControlProps>(only) ? (only as ReactElement<ControlProps>) : null;
  const id = child?.props.id ?? autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [child?.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-stone-800">
        {label}
        {optional && <span className="ml-1 font-normal text-stone-500">(optional)</span>}
      </label>
      {child ? cloneElement(child, { id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy }) : only}
      {hint && !error && (
        <p id={hintId} className="text-xs text-stone-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
