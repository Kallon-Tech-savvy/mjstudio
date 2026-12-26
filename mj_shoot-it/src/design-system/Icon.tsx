import type { LucideIcon } from "lucide-react";

/** MA icon sizes in px. Default is md (20). */
export const iconSizes = { xs: 14, sm: 16, md: 20, lg: 24, xl: 32 } as const;
export type IconSize = keyof typeof iconSizes;

type IconProps = {
  icon: LucideIcon;
  size?: IconSize;
  /** Provide for icon-only meaning; omit when a visible label sits beside the icon. */
  label?: string;
  className?: string;
};

/**
 * One wrapper for every Lucide icon so size, stroke and accessibility stay consistent.
 * Decorative by default (aria-hidden); pass `label` only when the icon itself carries meaning.
 */
export function Icon({
  icon: Glyph,
  size = "md",
  label,
  className,
}: IconProps) {
  return (
    <Glyph
      className={className ? `icon ${className}` : "icon"}
      size={iconSizes[size]}
      strokeWidth={1.75}
      absoluteStrokeWidth
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      focusable="false"
    />
  );
}

/** An icon-only control body: the icon shows, the name stays for screen readers and as a tooltip. */
export function IconLabel({
  icon,
  label,
  size,
}: {
  icon: LucideIcon;
  label: string;
  size?: IconSize;
}) {
  return (
    <>
      <span title={label}>
        <Icon icon={icon} size={size} />
      </span>
      <span className="visually-hidden">{label}</span>
    </>
  );
}
