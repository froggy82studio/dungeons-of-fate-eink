export function incrementCount(current: number, step = 1): number {
  return current + step;
}

export function resetCount(): number {
  return 0;
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
