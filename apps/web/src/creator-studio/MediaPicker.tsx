import type { ChangeEvent } from "react";

type MediaPickerProps = {
  label: string;
  accept: string;
  isDisabled: boolean;
  onPick: (file: File) => void;
};

// Spec 011 FR-018, FR-019, spec 012 FR-018, FR-019: a file picker with its visible label, offering `accept`; the picked
// file goes to `onPick`.
export const MediaPicker = ({ label, accept, isDisabled, onPick }: MediaPickerProps) => {
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Emptied, so the same file can be picked again.
    event.target.value = "";
    if (file !== undefined) onPick(file);
  };

  return (
    <label>
      {label}
      <input type="file" accept={accept} disabled={isDisabled} onChange={handleChange} />
    </label>
  );
};
