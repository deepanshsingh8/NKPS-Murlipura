"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

import { cn } from "@nkps/shared/lib/utils"

/**
 * On/off switch. The thumb stretches while pressed and squashes back as it
 * travels. It is placed by its edges, not by a fixed translate, so it stays
 * inside the track at either width.
 */
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "group/switch relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full bg-gray-200 transition-colors outline-none select-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2 data-checked:bg-navy-900 data-disabled:cursor-not-allowed data-disabled:opacity-50 dark:bg-muted dark:focus-visible:ring-offset-card dark:data-checked:bg-gold-500",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="absolute left-1 h-5 w-5 rounded-full bg-white shadow transition-[left,translate,width,height] duration-300 ease-squash group-active/switch:not-group-data-disabled/switch:h-4.5 group-active/switch:not-group-data-disabled/switch:w-6.5 data-checked:left-[calc(100%-0.25rem)] data-checked:-translate-x-full dark:bg-navy-900"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
