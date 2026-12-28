import { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type PressableProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import Check from 'lucide-react-native/icons/check';
import X from 'lucide-react-native/icons/x';
import type { LucideIcon } from 'lucide-react-native';

export const color = {
  paper: '#FAF8F2',
  white: '#FFFFFF',
  ink: '#202C25',
  green: '#205C43',
  mint: '#E5F0E6',
  muted: '#58675F',
  line: '#E4E5DC',
  orange: '#875000',
  butter: '#FFF0CD',
  brick: '#9A382D',
  rose: '#FCE9E2',
};
export const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  flex: { flex: 1 },
  title: { color: color.ink, fontWeight: '800', fontSize: 32, letterSpacing: -1.1 },
  heading: { color: color.ink, fontWeight: '700', fontSize: 21, letterSpacing: -0.5 },
  name: { color: color.ink, fontWeight: '600', fontSize: 17, letterSpacing: -0.25 },
  body: { color: color.ink, fontSize: 16, lineHeight: 23 },
  detail: { color: color.muted, fontSize: 14, lineHeight: 20 },
  label: { color: color.ink, fontWeight: '600', fontSize: 15 },
  overline: { fontSize: 12, letterSpacing: 1.2, fontWeight: '800', color: color.green },
  field: {
    color: color.ink,
    fontSize: 17,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
    borderWidth: 1,
    borderColor: '#B7C2B8',
    backgroundColor: color.white,
    borderRadius: 12,
  },
  card: { backgroundColor: color.white, borderRadius: 18, borderColor: color.line, borderWidth: 1 },
  divider: { height: 1, backgroundColor: color.line },
  block: { gap: 10 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
export const reminder = 'Dates are reminders. This app can’t tell whether food is safe to eat.';

// React Native Web implements Enter for custom roles, but only buttons also get Space.
export function webKeys(onKeyDown: PressableProps['onKeyDown']) {
  return Platform.OS === 'web' ? { onKeyDown } : {};
}

type ButtonProps = {
  title: string;
  label?: string;
  nativeID?: string;
  onPress: () => void;
  icon?: LucideIcon;
  kind?: 'primary' | 'light' | 'plain' | 'outline' | 'danger' | 'delete';
  style?: ViewStyle;
  disabled?: boolean;
};
export function Button({
  title,
  label,
  nativeID,
  icon: Icon,
  onPress,
  kind = 'primary',
  style,
  disabled,
}: ButtonProps) {
  const bg = {
    primary: color.green,
    light: color.mint,
    plain: 'transparent',
    outline: color.white,
    danger: color.rose,
    delete: color.brick,
  }[kind];
  const fg =
    kind === 'primary' || kind === 'delete' ? color.white : kind === 'danger' ? color.brick : color.green;
  return (
    <Pressable
      nativeID={nativeID}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        s.center,
        {
          minHeight: 48,
          minWidth: 48,
          paddingHorizontal: kind === 'plain' ? 4 : 16,
          paddingVertical: 10,
          borderRadius: 14,
          backgroundColor: bg,
          opacity: disabled ? 0.55 : pressed ? 0.7 : 1,
        },
        kind === 'outline' && { borderWidth: 1, borderColor: '#C6D5C9' },
        style,
      ]}
    >
      {Icon && <Icon size={19} color={fg} strokeWidth={2.3} />}
      <Text style={{ color: fg, fontWeight: '700', fontSize: 15, flexShrink: 1, textAlign: 'center' }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  context,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  context?: string;
}) {
  const fg = selected ? color.white : color.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={context ? context + ', ' + label : label}
      accessibilityState={{ selected }}
      aria-pressed={Platform.OS === 'web' ? selected : undefined}
      style={({ pressed }) => ({
        minHeight: 48,
        minWidth: 48,
        maxWidth: '100%',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={[
          s.row,
          s.center,
          {
            gap: 5,
            paddingHorizontal: 12,
            paddingVertical: 9,
            borderRadius: 22,
            backgroundColor: selected ? color.green : color.white,
            borderWidth: 1,
            borderColor: selected ? color.green : '#CFD8CF',
          },
        ]}
      >
        <Text style={{ fontSize: 14, color: fg, fontWeight: '600', flexShrink: 1, textAlign: 'center' }}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function Field({ style, ...props }: React.ComponentProps<typeof TextInput>) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor="#66756B"
      {...(Platform.OS === 'android'
        ? { selectionColor: '#679F82', cursorColor: color.green, selectionHandleColor: color.green }
        : { selectionColor: color.green })}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[s.field, focused && { borderColor: color.green, backgroundColor: '#FCFFFC' }, style]}
      {...props}
    />
  );
}

export function ErrorText({ message }: { message: string }) {
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[s.body, { color: color.brick }]}
    >
      {message}
    </Text>
  );
}

export function ReloadPrompt({ reload }: { reload: () => void }) {
  return (
    <View style={s.block}>
      <ErrorText message="Your kitchen changed elsewhere. This change wasn’t saved. Reload to see the latest stock and clear unsaved edits." />
      <Button nativeID="reload-kitchen" title="Reload kitchen" onPress={reload} />
    </View>
  );
}

export function Close({
  onPress,
  label = 'Close',
  disabled = false,
}: {
  onPress: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={({ pressed }) => [s.center, { width: 48, height: 48, opacity: pressed ? 0.6 : 1 }]}
    >
      <X size={23} color={color.ink} />
    </Pressable>
  );
}

export function Sheet({
  title,
  close,
  children,
  footer,
  error,
  reload,
  focusID,
  busy,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  error?: string;
  reload?: () => void;
  focusID?: string;
  busy?: boolean;
}) {
  const { height, fontScale } = useWindowDimensions();
  const compact = height / fontScale < 540;
  const actions = (
    <View style={{ gap: 8, padding: 16, borderTopColor: color.line, borderTopWidth: 1 }}>
      {!!error && <ErrorText message={error} />}
      {reload ? <ReloadPrompt reload={reload} /> : footer}
    </View>
  );
  return (
    <Modal
      visible
      animationType="slide"
      aria-label={Platform.OS === 'web' ? title : undefined}
      onShow={Platform.OS === 'web' && focusID ? () => document.getElementById(focusID)?.focus() : undefined}
      onRequestClose={close}
      transparent
      statusBarTranslucent
    >
      <SafeAreaProvider>
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: '#15281F62' }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <SafeAreaView style={{ flex: 1, justifyContent: 'flex-end' }} edges={['top', 'right', 'left']}>
            <SafeAreaView
              edges={['bottom']}
              accessibilityViewIsModal
              style={{
                maxHeight: '98%',
                width: '100%',
                maxWidth: 640,
                alignSelf: 'center',
                backgroundColor: color.paper,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                overflow: 'hidden',
                flexShrink: 1,
              }}
            >
              <View
                style={[
                  s.row,
                  {
                    paddingLeft: 20,
                    paddingRight: 8,
                    paddingVertical: 6,
                    borderBottomColor: color.line,
                    borderBottomWidth: 1,
                  },
                ]}
              >
                <Text accessibilityRole="header" style={[s.heading, s.flex]}>
                  {title}
                </Text>
                <Close onPress={close} disabled={busy} />
              </View>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ flexShrink: 1 }}
              >
                <View style={{ gap: 18, padding: 20 }}>{children}</View>
                {compact && (footer || error || reload) ? actions : null}
              </ScrollView>
              {!compact && (footer || error || reload) ? actions : null}
            </SafeAreaView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </SafeAreaProvider>
    </Modal>
  );
}

export function Pill({
  children,
  tone = 'green',
  style,
}: {
  children: ReactNode;
  tone?: 'green' | 'red' | 'amber' | 'gray';
  style?: TextStyle;
}) {
  const [backgroundColor, fg] = {
    green: [color.mint, color.green],
    red: [color.rose, color.brick],
    amber: [color.butter, color.orange],
    gray: ['#EFF1EC', color.muted],
  }[tone] as [string, string];
  return (
    <Text
      style={[
        {
          alignSelf: 'flex-start',
          fontWeight: '600',
          fontSize: 13,
          borderRadius: 8,
          overflow: 'hidden',
          paddingHorizontal: 8,
          paddingVertical: 4,
          color: fg,
          backgroundColor,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Toggle({
  label,
  accessibilityLabel,
  checked,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  checked: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      accessibilityState={{ checked, disabled }}
      aria-checked={checked}
      {...webKeys((event) => {
        if (disabled || event.nativeEvent.key !== ' ') return;
        event.preventDefault();
        if (!event.nativeEvent.repeat) onPress();
      })}
      onPress={onPress}
      style={[s.row, { minHeight: 48 }]}
    >
      <View
        style={[
          s.center,
          {
            height: 24,
            width: 24,
            borderWidth: 1.5,
            borderColor: color.green,
            borderRadius: 7,
            backgroundColor: checked ? color.green : color.white,
          },
        ]}
      >
        {checked && <Check size={18} color={color.white} />}
      </View>
      <Text style={[s.label, s.flex]}>{label}</Text>
    </Pressable>
  );
}
