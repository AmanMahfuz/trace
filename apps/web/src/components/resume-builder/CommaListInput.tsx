'use client';

import { useEffect, useState } from 'react';
import { parseSkillInputText } from '@/lib/schemas';
import { TextInput, type TextInputProps } from '@/components/ui/FormControls';

export interface CommaListInputProps
  extends Omit<TextInputProps, 'value' | 'onChange' | 'onBlur' | 'onFocus'> {
  values: string[];
  onChangeValues: (next: string[]) => void;
  onBlurValues?: (next: string[]) => void;
}

/**
 * Controlled comma-separated input that lets the user type trailing commas and spaces
 * freely while focused, syncing parsed items outward and formatting cleanly on blur.
 */
export function CommaListInput({
  values,
  onChangeValues,
  onBlurValues,
  ...rest
}: CommaListInputProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => values.join(', '));

  const joinedExternal = values.join(', ');

  useEffect(() => {
    if (!focused) {
      setDraft(joinedExternal);
    }
  }, [focused, joinedExternal]);

  return (
    <TextInput
      type="text"
      {...rest}
      value={focused ? draft : joinedExternal}
      onFocus={() => {
        setFocused(true);
        setDraft(joinedExternal);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        onChangeValues(parseSkillInputText(raw));
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = parseSkillInputText(draft);
        setDraft(parsed.join(', '));
        onBlurValues?.(parsed);
      }}
    />
  );
}
