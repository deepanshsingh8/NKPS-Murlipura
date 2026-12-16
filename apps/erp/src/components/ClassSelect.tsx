"use client";

import { useMemo } from "react";
import {
  SearchSelect,
  type SearchSelectOption,
} from "@nkps/shared/components/ui/search-select";
import { CLASS_ORDER } from "@nkps/shared/lib/constants";
import { formatClassName } from "@nkps/shared/lib/utils";

type ClassLike = Parameters<typeof formatClassName>[0] & { id: string };

/** "XI" → "11", so a class can be found by the number people say. */
function classNumber(name: string): string {
  const i = (CLASS_ORDER as readonly string[]).indexOf(name);
  const first = CLASS_ORDER.indexOf("I");
  return i >= first ? String(i - first + 1) : "";
}

function toOption(c: ClassLike | string): SearchSelectOption {
  return typeof c === "string"
    ? { value: c, label: c, keywords: classNumber(c) }
    : { value: c.id, label: formatClassName(c), keywords: classNumber(c.name) };
}

/**
 * The class dropdown, for every screen that has one. Takes class rows (the
 * value is the id) or bare class names such as CLASS_ORDER (the value is the
 * name), and lists them in the order given.
 */
export function ClassSelect({
  classes,
  allLabel,
  placeholder = "Select class",
  ...props
}: {
  classes: readonly (ClassLike | string)[];
  /** Adds a first option whose value is "", e.g. "All classes". */
  allLabel?: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
}) {
  const options = useMemo(
    () => [...(allLabel ? [{ value: "", label: allLabel }] : []), ...classes.map(toOption)],
    [classes, allLabel]
  );
  return (
    <SearchSelect
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search class…"
      emptyText="No class found"
      {...props}
    />
  );
}
