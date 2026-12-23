import type { ToastAction } from './primitiveToastTypes';
import { TextButton } from './ShelfButtons';

export function ToastActionButton({
  action,
  onDismiss,
}: {
  action?: ToastAction;
  onDismiss: () => void;
}) {
  if (!action) return null;
  return (
    <TextButton
      className="pixb-toast-action"
      onClick={() => {
        onDismiss();
        action.onPress();
      }}
    >
      {action.label}
    </TextButton>
  );
}
