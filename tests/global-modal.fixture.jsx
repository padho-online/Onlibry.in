import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import GlobalModal from '../src/components/GlobalModal';

function Fixture() {
  const [open, setOpen] = useState(false);
  const [nested, setNested] = useState(false);
  const [changes, setChanges] = useState(0);
  return <main>
    <button id="trigger" onClick={() => setOpen(true)}>Open test dialog</button>
    <output id="changes">{changes}</output>
    {open && <GlobalModal title="Regression dialog" size="large" onClose={() => setOpen(false)}
      actions={<><button onClick={() => setChanges(value => value + 1)}>Save</button><button onClick={() => setOpen(false)}>Cancel</button></>}>
      <div style={{ minHeight: 1600 }}>
        <label>First field <input data-initial-focus /></label>
        <button id="nested-trigger" onClick={() => setNested(true)}>Open nested dialog</button>
        {Array.from({ length: 35 }, (_, index) => <label key={index} style={{ display: 'block', padding: 8 }}>Field {index + 1}<input /></label>)}
      </div>
      {nested && <GlobalModal title="Nested dialog" size="small" onClose={() => setNested(false)}>
        <p>Nested content</p><button onClick={() => setNested(false)}>Close nested</button>
      </GlobalModal>}
    </GlobalModal>}
  </main>;
}

createRoot(document.getElementById('root')).render(<Fixture />);
