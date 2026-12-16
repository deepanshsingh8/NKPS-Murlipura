"use client"

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@nkps/shared/lib/utils"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  // `shrink-0` keeps the strip at its natural width inside the scroller below
  // instead of squeezing every tab when the screen is narrow.
  "group/tabs-list relative isolate inline-flex w-fit shrink-0 items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  return (
    // A horizontal strip is one fixed-height row, so on a narrow screen it has
    // to scroll rather than wrap: a wrapped second line lands on top of the
    // first, since every tab sizes itself to the full height of the list.
    // `flex` (not block) so the list stays a block-level child and the margin
    // utilities call sites put on it still take effect.
    <div
      data-slot="tabs-list-scroller"
      className={cn(
        "erp-scroll-x flex group-data-vertical/tabs:overflow-visible",
        // The active underline of the `line` variant hangs below the trigger,
        // and a scroll container clips both axes — leave it room.
        variant === "line" && "pb-1.5"
      )}
    >
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant}
        className={cn(tabsListVariants({ variant }), className)}
        {...props}
      >
        {children}
        {/* One mark for the whole strip, so it slides between tabs rather than
            switching off on one and on at the next. `-z-10` inside the list's
            `isolate` keeps it behind the labels. */}
        <TabsPrimitive.Indicator
          data-slot="tabs-indicator"
          className={cn(
            "pointer-events-none absolute -z-10 transition-[left,top,width,height] duration-300 ease-glide",
            variant === "line"
              ? "bg-foreground data-[orientation=horizontal]:top-[calc(var(--active-tab-top)+var(--active-tab-height)+3px)] data-[orientation=horizontal]:left-(--active-tab-left) data-[orientation=horizontal]:h-0.5 data-[orientation=horizontal]:w-(--active-tab-width) data-[orientation=vertical]:top-(--active-tab-top) data-[orientation=vertical]:left-[calc(var(--active-tab-left)+var(--active-tab-width)+2px)] data-[orientation=vertical]:h-(--active-tab-height) data-[orientation=vertical]:w-0.5"
              : "top-(--active-tab-top) left-(--active-tab-left) h-(--active-tab-height) w-(--active-tab-width) rounded-md border border-transparent bg-background shadow-sm dark:border-input dark:bg-input/30"
          )}
        />
      </TabsPrimitive.List>
    </div>
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "data-active:text-foreground dark:data-active:text-foreground",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
