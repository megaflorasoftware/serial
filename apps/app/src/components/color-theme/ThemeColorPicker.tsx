"use client";

import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useId, useState } from "react";
import { Input } from "../ui/input";
import { Slider } from "../ui/slider";
import {
  fieldBackground,
  fieldColor,
  fieldColorAfterKey,
  fieldColorAt,
  fieldPosition,
  lightnessBackground,
} from "./themeColorField";
import type { ThemeHSL, ThemeMode } from "~/lib/constants/theme-colors";
import { THEME_LIGHTNESS_RANGES } from "~/lib/constants/theme-colors";
import { useCanMutate } from "~/lib/data/offline-mutations";
import { useThemeColor } from "~/lib/hooks/useThemeColor";
import { cn } from "~/lib/utils";

type ColorControlProps = {
  mode: ThemeMode;
  color: ThemeHSL;
  disabled: boolean;
  onPreview: (color: ThemeHSL) => void;
  onCommit: (color: ThemeHSL) => void;
};

/** Hue and saturation, set together by dragging or with the arrow keys. */
function ColorField({
  mode,
  color,
  disabled,
  onPreview,
  onCommit,
}: ColorControlProps) {
  const [hue, saturation, lightness] = color;
  const colorAt = (event: React.PointerEvent<HTMLDivElement>): ThemeHSL => [
    ...fieldColorAt(event, event.currentTarget.getBoundingClientRect()),
    lightness,
  ];
  const isDragging = (event: React.PointerEvent<HTMLDivElement>) =>
    event.currentTarget.hasPointerCapture(event.pointerId);

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Color"
      aria-disabled={disabled}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={hue}
      aria-valuetext={`Hue ${hue}, saturation ${saturation}%`}
      // The phone drawer would otherwise take a vertical drag as its own.
      data-vaul-no-drag
      className="border-border focus-visible:ring-ring relative h-24 cursor-crosshair touch-none rounded-md border focus-visible:ring-1 focus-visible:outline-hidden aria-disabled:pointer-events-none aria-disabled:opacity-50"
      style={{ background: fieldBackground(mode) }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        onPreview(colorAt(event));
      }}
      onPointerMove={(event) => {
        if (isDragging(event)) onPreview(colorAt(event));
      }}
      onPointerUp={(event) => {
        if (isDragging(event)) onCommit(colorAt(event));
      }}
      onPointerCancel={(event) => {
        if (isDragging(event)) onCommit(color);
      }}
      onKeyDown={(event) => {
        // Focus outlasts going offline, so the keys need their own check.
        if (disabled) return;
        const moved = fieldColorAfterKey(color, event.key, event.shiftKey);
        if (!moved) return;
        event.preventDefault();
        onCommit(moved);
      }}
    >
      <span
        className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.35)]"
        style={{ ...fieldPosition(color), background: fieldColor(mode, color) }}
      />
    </div>
  );
}

function BrightnessSlider({
  mode,
  color,
  disabled,
  onPreview,
  onCommit,
}: ColorControlProps) {
  const [hue, saturation, lightness] = color;
  const [min, max] = THEME_LIGHTNESS_RANGES[mode];
  const withLightness = (values: number[]): ThemeHSL => [
    hue,
    saturation,
    values[0] ?? lightness,
  ];

  return (
    <div className="grid gap-2">
      <span className="text-sm">Brightness</span>
      <Slider
        aria-label="Brightness"
        trackBackground={lightnessBackground(mode, color)}
        value={[lightness]}
        disabled={disabled}
        min={min}
        max={max}
        step={1}
        onValueChange={(values) => onPreview(withLightness(values))}
        onValueCommit={(values) => onCommit(withLightness(values))}
      />
    </div>
  );
}

/** The number in `text`, or undefined while it is empty or only begun. */
function typedNumber(text: string) {
  const number = parseInt(text, 10);
  return Number.isNaN(number) ? undefined : number;
}

/**
 * One typed number. What is typed stays as typed until Enter or leaving the
 * field saves it, so a value on its way to an allowed one (the 8 of 85)
 * isn't corrected mid-word.
 */
function ChannelField({
  label,
  value,
  disabled,
  onPreview,
  onRestore,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onPreview: (value: number) => void;
  onRestore: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  // `from` is the number the field held when typing began.
  const [typing, setTyping] = useState<{ text: string; from: number } | null>(
    null,
  );
  const save = () => {
    if (typing === null) return;
    setTyping(null);
    const number = typedNumber(typing.text);
    // Left empty: put back what was there, undoing any digits previewed on the way.
    if (number === undefined) onRestore(typing.from);
    else onCommit(number);
  };

  return (
    <label className="grid min-w-0 flex-1 gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <Input
        className="h-8 px-2 font-sans"
        type="number"
        value={typing?.text ?? value}
        disabled={disabled}
        onChange={(event) => {
          const text = event.target.value;
          setTyping({ text, from: typing?.from ?? value });
          const number = typedNumber(text);
          if (number !== undefined) onPreview(number);
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
        }}
      />
    </label>
  );
}

type CustomValuesProps = Omit<ColorControlProps, "mode"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Puts back a color that was only previewed, without saving. */
  onRestore: (color: ThemeHSL) => void;
};

const CHANNELS = ["Hue", "Saturation", "Lightness"];

function withChannel(color: ThemeHSL, channel: number, value: number) {
  const changed: ThemeHSL = [...color];
  changed[channel] = value;
  return changed;
}

/** The same color as exact numbers, for anyone who wants to set them by hand. */
function CustomValues({
  open,
  onOpenChange,
  color,
  disabled,
  onPreview,
  onRestore,
  onCommit,
}: CustomValuesProps) {
  const valuesId = useId();

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={valuesId}
        onClick={() => onOpenChange(!open)}
        className="text-muted-foreground hover:text-foreground flex w-full items-center justify-between text-sm transition-colors"
      >
        <span className="flex items-center gap-2">
          <SlidersHorizontalIcon size={14} />
          Custom
        </span>
        <ChevronDownIcon
          size={14}
          className={cn("transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div id={valuesId} className="flex gap-2">
          {CHANNELS.map((label, channel) => (
            <ChannelField
              key={label}
              label={label}
              value={color[channel]!}
              disabled={disabled}
              onPreview={(value) =>
                onPreview(withChannel(color, channel, value))
              }
              onRestore={(value) =>
                onRestore(withChannel(color, channel, value))
              }
              onCommit={(value) => onCommit(withChannel(color, channel, value))}
            />
          ))}
        </div>
      )}
    </>
  );
}

function ModeColorPicker({
  mode,
  custom,
}: {
  mode: ThemeMode;
  custom: Pick<CustomValuesProps, "open" | "onOpenChange">;
}) {
  const { color, preview, restore, commit } = useThemeColor(mode);
  const controls = {
    color,
    disabled: !useCanMutate(),
    onPreview: preview,
    onCommit: commit,
  };

  return (
    <div className="grid gap-3">
      <ColorField mode={mode} {...controls} />
      <BrightnessSlider mode={mode} {...controls} />
      <CustomValues {...custom} {...controls} onRestore={restore} />
    </div>
  );
}

/** Sets the Theme Color of whichever mode is showing. */
export function ThemeColorPicker() {
  const { resolvedTheme } = useTheme();
  const mode: ThemeMode = resolvedTheme === "dark" ? "dark" : "light";
  // Held here so Custom stays open when the mode, and with it the picker, changes.
  const [customOpen, setCustomOpen] = useState(false);

  return (
    <ModeColorPicker
      key={mode}
      mode={mode}
      custom={{ open: customOpen, onOpenChange: setCustomOpen }}
    />
  );
}
