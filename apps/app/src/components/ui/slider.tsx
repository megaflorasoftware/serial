"use client";

import * as SliderPrimitive from "@radix-ui/react-slider";
import type * as React from "react";

import { cn } from "~/lib/utils";

const Slider = ({
  className,
  trackBackground,
  "aria-label": label,
  ref,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> &
  React.RefAttributes<React.ElementRef<typeof SliderPrimitive.Root>> & {
    /** Draws the track as this CSS background (a scale of what the value means) in place of the filled range. */
    trackBackground?: string;
  }) => (
  <SliderPrimitive.Root
    ref={ref}
    className={cn(
      "relative flex w-full touch-none items-center select-none data-disabled:pointer-events-none data-disabled:opacity-50",
      className,
    )}
    {...props}
  >
    {trackBackground ? (
      <SliderPrimitive.Track
        className="border-border relative h-2.5 w-full grow rounded-full border"
        style={{ background: trackBackground }}
      />
    ) : (
      <SliderPrimitive.Track className="bg-primary/20 relative h-1.5 w-full grow overflow-hidden rounded-full">
        <SliderPrimitive.Range className="bg-primary absolute h-full" />
      </SliderPrimitive.Track>
    )}
    <SliderPrimitive.Thumb
      aria-label={label}
      className="border-primary/50 bg-background focus-visible:ring-ring block h-4 w-4 rounded-full border shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-hidden"
    />
  </SliderPrimitive.Root>
);
Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };
