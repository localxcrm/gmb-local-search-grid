/** Joins class names, skipping the falsy ones. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** `true` becomes an empty attribute (`data-flat=""`), `false` leaves it out. */
export function flag(value: boolean | undefined): '' | undefined {
  return value ? '' : undefined;
}
