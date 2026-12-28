import type { CalendarProps } from './Calendar';
import { Field } from './shared';

export function Calendar({ label, value, onChange }: CalendarProps) {
  return (
    <Field
      accessibilityLabel={label}
      value={value ?? ''}
      placeholder="YYYY-MM-DD"
      autoCorrect={false}
      maxLength={10}
      onChangeText={(text) => onChange(text || null)}
    />
  );
}
