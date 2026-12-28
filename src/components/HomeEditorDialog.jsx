import GlobalModal from './GlobalModal';

export default function HomeEditorDialog({ title, onClose, children, actions, busy = false }) {
  return <GlobalModal title={title} onClose={onClose} actions={actions} busy={busy} size="large">{children}</GlobalModal>;
}
