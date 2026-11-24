import { useRef, useState } from "react";

import Button from "../ui/Button";
import Modal from "../ui/Modal";

interface CaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (text: string) => Promise<void>;
}

export default function CaptureModal({ open, onClose, onCapture }: CaptureModalProps) {
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(false);

  function resetAndClose() {
    setText("");
    setError(false);
    onClose();
  }

  function cancel() {
    if (!pending.current) resetAndClose();
  }

  async function handleCapture() {
    const trimmed = text.trim();
    if (!trimmed || pending.current) return;

    pending.current = true;
    setSubmitting(true);
    setError(false);
    try {
      await onCapture(trimmed);
      resetAndClose();
    } catch {
      setError(true);
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} title="Quick Capture" onClose={cancel}
      description="Save a thought, note or idea to your LifeOS inbox."
      footer={<>
        <Button type="button" variant="secondary" onClick={cancel} disabled={submitting}>Cancel</Button>
        <Button type="submit" form="quick-capture-form" disabled={submitting || !text.trim()}>
          {submitting ? "Saving…" : "Capture"}
        </Button>
      </>}>
      <form id="quick-capture-form" onSubmit={event => { event.preventDefault(); void handleCapture(); }}>
        <label className="block text-sm font-semibold" htmlFor="quick-capture-text">Thought or note</label>
        <textarea id="quick-capture-text" rows={5} value={text} readOnly={submitting}
          onChange={event => setText(event.target.value)} placeholder="What's on your mind?"
          className="lifeos-field mt-2 w-full resize-y" />
        {error && <p role="alert" className="mt-3 text-sm text-lifeos-danger">
          LifeOS couldn’t confirm this capture was saved. Check the inbox before trying again.
        </p>}
      </form>
    </Modal>
  );
}
