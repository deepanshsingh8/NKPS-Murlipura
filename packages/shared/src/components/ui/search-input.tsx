"use client"

import { useState } from "react"
import { Search, X } from "lucide-react"

import { Input } from "@nkps/shared/components/ui/input"
import { cn } from "@nkps/shared/lib/utils"

/**
 * A search field that widens when you use it and stays wide while it holds a
 * query. It is never collapsed to an icon: search is how staff find a record
 * here, and hiding it would cost a click every time. On a phone it is full
 * width throughout.
 *
 * In a toolbar put it last with `sm:ml-auto`, so it opens into empty space. A
 * control to its right would move as the field closes, out from under the
 * click that closed it.
 */
export function SearchInput({
  value,
  onValueChange,
  placeholder = "Search…",
  hint,
  className,
  onFocus,
  onBlur,
  ...props
}: Omit<
  React.ComponentProps<typeof Input>,
  "value" | "onChange" | "type" | "className"
> & {
  value: string
  onValueChange: (value: string) => void
  /** What can be searched by. Replaces the placeholder once there is room. */
  hint?: string
  /** Classes for the wrapper, e.g. to change the widths. */
  className?: string
}) {
  // An autofocused field can be focused before React is listening.
  const [focused, setFocused] = useState(Boolean(props.autoFocus))
  return (
    <div
      data-slot="search-input"
      data-filled={value ? "" : undefined}
      className={cn(
        "relative w-full transition-[width] duration-300 ease-glide sm:w-52 sm:focus-within:w-88 sm:data-filled:w-88",
        className
      )}
    >
      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <Input
        aria-label={hint ?? placeholder}
        {...props}
        type="text"
        value={value}
        placeholder={focused && hint ? hint : placeholder}
        onChange={(e) => onValueChange(e.target.value)}
        onFocus={(e) => {
          setFocused(true)
          onFocus?.(e)
        }}
        onBlur={(e) => {
          setFocused(false)
          onBlur?.(e)
        }}
        className={cn("pl-8", value && "pr-9")}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={(e) => {
            const field = e.currentTarget.parentElement?.querySelector("input")
            onValueChange("")
            field?.focus()
          }}
          className="absolute top-1/2 right-1 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 hover:text-navy-900 sm:h-6 sm:w-6 dark:hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
