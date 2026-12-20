import { useState } from 'react';
import HomeEditorDialog from './HomeEditorDialog';

export function useHomeEditorConfirmation() {
  const [confirmation, setConfirmation] = useState(null);
  const close = () => setConfirmation(null);
  const confirm = (title, message, action) => setConfirmation({ title, message, action });
  const dialog = confirmation && <HomeEditorDialog title={confirmation.title} onClose={close}
    actions={<>
      <button type="button" data-initial-focus className="rounded-lg border" onClick={close}>Cancel</button>
      <button type="button" className="rounded-lg bg-red-700 text-white" onClick={() => {
        close();
        void confirmation.action();
      }}>Confirm</button>
    </>}>
    <p>{confirmation.message}</p>
  </HomeEditorDialog>;
  return [confirm, dialog];
}
