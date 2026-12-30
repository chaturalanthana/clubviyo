import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

export function syncFormFromDom<T extends FieldValues>(form: UseFormReturn<T>, names: Path<T>[]): void {
  for (const name of names) {
    const field = document.querySelector<HTMLInputElement>(`[name="${String(name)}"]`);
    if (!field) continue;
    form.setValue(name, field.value as T[Path<T>], { shouldValidate: false, shouldDirty: false });
  }
}
