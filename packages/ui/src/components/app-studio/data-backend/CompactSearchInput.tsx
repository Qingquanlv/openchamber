import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface CompactSearchInputProps
  extends Omit<React.ComponentPropsWithoutRef<typeof Input>, 'value' | 'onChange' | 'inputSize'> {
  value: string;
  onChange: (value: string) => void;
  clearAriaLabel: string;
  onClear?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  wrapperClassName?: string;
  iconClassName?: string;
  leadingPaddingClassName?: string;
}

export const CompactSearchInput: React.FC<CompactSearchInputProps> = ({
  value,
  onChange,
  clearAriaLabel,
  onClear,
  inputRef,
  wrapperClassName,
  iconClassName,
  leadingPaddingClassName = 'ps-7',
  className,
  ...inputProps
}) => {
  const handleClear = () => {
    if (onClear) {
      onClear();
      return;
    }
    onChange('');
  };

  return (
    <div className={cn('relative flex items-center', wrapperClassName)}>
      <Icon
        name="search"
        className={cn(
          'pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground',
          iconClassName,
        )}
      />
      <Input
        ref={inputRef}
        inputSize="compact"
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(leadingPaddingClassName, value ? 'pe-7' : 'pe-2.5', className)}
        {...inputProps}
      />
      {value ? (
        <button
          type="button"
          aria-label={clearAriaLabel}
          onClick={handleClear}
          className="absolute inset-e-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
        >
          <Icon name="close" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
};
