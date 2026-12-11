export type Color =
  'default' | 'foreground' | 'primary' | 'secondary' | 'success' | 'warning' | 'danger';
export type Size = 'sm' | 'md' | 'lg' | 'xl' | 'full';
export type Variant =
  'solid' | 'flat' | 'bordered' | 'light' | 'ghost' | 'shadow' | 'faded' | 'filled';

export const colorClasses: Record<Color, { flat: string; text: string; border: string }> = {
  default: {
    flat: 'bg-content2 text-foreground',
    text: 'text-foreground',
    border: 'border-divider',
  },
  foreground: {
    flat: 'bg-foreground/10 text-foreground',
    text: 'text-foreground',
    border: 'border-foreground/25',
  },
  primary: {
    flat: 'bg-primary/10 text-primary',
    text: 'text-primary',
    border: 'border-primary/35',
  },
  secondary: {
    flat: 'bg-secondary/10 text-secondary',
    text: 'text-secondary',
    border: 'border-secondary/35',
  },
  success: {
    flat: 'bg-success/10 text-success',
    text: 'text-success',
    border: 'border-success/35',
  },
  warning: {
    flat: 'bg-warning/10 text-warning',
    text: 'text-warning',
    border: 'border-warning/35',
  },
  danger: {
    flat: 'bg-danger/10 text-danger',
    text: 'text-danger',
    border: 'border-danger/35',
  },
};

export const mapColor = (color?: Color): Color => color ?? 'default';
