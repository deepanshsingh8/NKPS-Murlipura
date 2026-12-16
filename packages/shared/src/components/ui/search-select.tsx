"use client"

import * as React from "react"
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox"
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react"

import { cn } from "@nkps/shared/lib/utils"
import { selectTriggerClassName } from "@nkps/shared/components/ui/select"

export type SearchSelectOption = {
  value: string
  label: string
  /** Extra words that find this option without being shown, e.g. "11" for XI. */
  keywords?: string
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * Every typed word must start some word of the option, so "xi sci" finds
 * "XI - S (Science)" and "v" does not drag in "IV". The run-together form is
 * tried too, for people who type "10a" or "xis".
 */
function matchesQuery(option: SearchSelectOption, query: string): boolean {
  const typed = words(query)
  if (typed.length === 0) return true
  const label = words(option.label)
  const keywords = words(option.keywords ?? "")
  const haystack = [...label, ...keywords]
  if (typed.every((t) => haystack.some((w) => w.startsWith(t)))) return true
  const joined = typed.join("")
  const rest = label.slice(1).join("")
  return [label[0] ?? "", ...keywords].some((first) => (first + rest).startsWith(joined))
}

/**
 * A select for lists too long to show whole: about ten rows, the rest by
 * scrolling, and a search box that has focus as soon as it opens. Use the
 * plain Select for short, fixed lists.
 */
function SearchSelect({
  options,
  value,
  onValueChange,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyText = "No matches",
  disabled,
  className,
  ...triggerProps
}: {
  options: readonly SearchSelectOption[]
  value: string
  onValueChange: (value: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  id?: string
  "aria-label"?: string
  "aria-invalid"?: boolean
}) {
  const selected = options.find((o) => o.value === value) ?? null

  return (
    <ComboboxPrimitive.Root<SearchSelectOption>
      items={options}
      value={selected}
      onValueChange={(next) => next && onValueChange(next.value)}
      isItemEqualToValue={(a, b) => a.value === b.value}
      filter={matchesQuery}
      autoHighlight
      disabled={disabled}
    >
      <ComboboxPrimitive.Trigger
        data-slot="select-trigger"
        data-size="default"
        className={cn(selectTriggerClassName, "w-full", className)}
        {...triggerProps}
      >
        <span className="min-w-0 flex-1 truncate text-left">
          {selected?.label ?? placeholder}
        </span>
        <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxPrimitive.Portal>
        <ComboboxPrimitive.Positioner align="start" sideOffset={4} className="isolate z-50">
          <ComboboxPrimitive.Popup
            data-slot="search-select-content"
            aria-label={searchPlaceholder}
            className="flex max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) min-w-56 origin-(--transform-origin) flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 outline-none data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            <div className="relative shrink-0 border-b border-border">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <ComboboxPrimitive.Input
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-11 w-full bg-transparent pr-2.5 pl-8.5 text-base outline-none placeholder:text-muted-foreground sm:h-9 md:text-sm"
              />
            </div>
            <ComboboxPrimitive.Empty className="px-2.5 py-3 text-sm text-muted-foreground empty:hidden">
              {emptyText}
            </ComboboxPrimitive.Empty>
            {/* Ten rows and half of the next: the cut row is what says there
                is more below. */}
            <ComboboxPrimitive.List className="max-h-[calc(2.75rem*7.5)] min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden sm:max-h-[calc(2rem*10.5)]">
              {(option: SearchSelectOption) => (
                <ComboboxPrimitive.Item
                  key={option.value}
                  value={option}
                  data-slot="select-item"
                  className="relative flex min-h-11 w-full cursor-default items-center rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground sm:min-h-8"
                >
                  {option.label}
                  <ComboboxPrimitive.ItemIndicator className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
                    <CheckIcon className="size-4" />
                  </ComboboxPrimitive.ItemIndicator>
                </ComboboxPrimitive.Item>
              )}
            </ComboboxPrimitive.List>
          </ComboboxPrimitive.Popup>
        </ComboboxPrimitive.Positioner>
      </ComboboxPrimitive.Portal>
    </ComboboxPrimitive.Root>
  )
}

export { SearchSelect }
