import DateTimePicker from '@react-native-community/datetimepicker';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import { useState } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { pickerDate, pickerDay, prettyDay } from '../domain/dates';
import { Button, color } from './shared';

export type CalendarProps = {
  label: string;
  value: string | null;
  today: string;
  onChange: (day: string | null) => void;
};

export function Calendar({ label, value, today, onChange }: CalendarProps) {
  const [show, setShow] = useState(false);
  return (
    <View>
      <Button
        kind="outline"
        icon={CalendarDays}
        title={value ? prettyDay(value) : 'Choose date'}
        label={label + ', ' + (value ? prettyDay(value) : 'choose date')}
        onPress={() => {
          Keyboard.dismiss();
          setShow(!show);
        }}
      />
      {show && (
        <DateTimePicker
          value={pickerDate(value ?? today)}
          timeZoneName="UTC"
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          themeVariant="light"
          accentColor={color.green}
          onDismiss={() => setShow(false)}
          onValueChange={(_, date) => {
            onChange(pickerDay(date));
            setShow(false);
          }}
        />
      )}
    </View>
  );
}
