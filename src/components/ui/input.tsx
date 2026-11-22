import type { ComponentProps, ReactNode, Ref } from 'react';
import OutlinedInput from '@mui/material/OutlinedInput';
import MuiNativeSelect from '@mui/material/NativeSelect';
import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
import { Icon } from '@/components/icon';

type Size = 'small' | 'medium';
type NativeProps<T extends 'input' | 'textarea'> = Omit<ComponentProps<T>, 'ref' | 'size'> & {
  ref?: Ref<HTMLInputElement | HTMLTextAreaElement>;
  size?: Size;
};

/**
 * Split native attributes between MUI's InputBase props and the inner element.
 * MUI handles value/change/focus itself; everything else (aria-*, maxLength,
 * spellCheck, data-*) must reach the real <input>/<textarea>.
 */
function split({
  ref,
  id,
  name,
  value,
  defaultValue,
  onChange,
  onBlur,
  onFocus,
  type,
  disabled,
  placeholder,
  autoFocus,
  autoComplete,
  readOnly,
  required,
  className,
  size,
  ...element
}: NativeProps<'input'>) {
  return {
    root: {
      inputRef: ref,
      id,
      name,
      value,
      defaultValue,
      onChange,
      onBlur,
      onFocus,
      type,
      disabled,
      placeholder,
      autoFocus,
      autoComplete,
      readOnly,
      required,
      className,
      size,
      error: element['aria-invalid'] === true || element['aria-invalid'] === 'true',
      fullWidth: true,
    },
    // Native <dialog> runs its own focusing steps, so mark the field explicitly.
    element: { ...element, ...(autoFocus ? { 'data-autofocus': '' } : {}) },
  };
}

export function Input(props: NativeProps<'input'>) {
  const { root, element } = split(props);
  return (
    <OutlinedInput
      {...(root as ComponentProps<typeof OutlinedInput>)}
      slotProps={{ input: element as ComponentProps<'input'> }}
    />
  );
}

export function Textarea({ rows, ...props }: NativeProps<'textarea'>) {
  const { root, element } = split(props as NativeProps<'input'>);
  return (
    <OutlinedInput
      {...(root as ComponentProps<typeof OutlinedInput>)}
      multiline
      minRows={rows ?? 3}
      slotProps={{ input: element as ComponentProps<'input'> }}
    />
  );
}

function SelectIcon({ className }: { className?: string }) {
  return <Icon icon={faChevronDown} className={className} />;
}

/** Native <select> styled by MUI: keeps mobile pickers, form semantics and keyboard support. */
export function Select({
  ref,
  children,
  className,
  size,
  disabled,
  id,
  name,
  value,
  defaultValue,
  onChange,
  onBlur,
  ...element
}: Omit<ComponentProps<'select'>, 'ref' | 'size'> & {
  ref?: Ref<HTMLSelectElement>;
  size?: Size;
  children: ReactNode;
}) {
  return (
    <MuiNativeSelect
      variant="outlined"
      input={<OutlinedInput size={size} />}
      inputRef={ref}
      IconComponent={SelectIcon}
      className={className}
      disabled={disabled}
      id={id}
      name={name}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      onBlur={onBlur as ComponentProps<typeof MuiNativeSelect>['onBlur']}
      inputProps={element}
      fullWidth
    >
      {children}
    </MuiNativeSelect>
  );
}
