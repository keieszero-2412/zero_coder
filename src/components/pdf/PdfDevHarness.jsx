import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { PdfWorkspace } from './PdfWorkspace';

/**
 * Dev-only harness for standalone PDF Workspace validation.
 * Imported ONLY behind `import.meta.env.DEV` so Vite excludes it from production builds.
 */
export function PdfDevHarness() {
  const { currentUser, loading } = useAuth();
  const [devUserId, setDevUserId] = useState('dev-synthetic-user-a');
  const [pdfBytes, setPdfBytes] = useState(null);
  const [docId, setDocId] = useState('dev-sample-pdf');
  const [docTitle, setDocTitle] = useState('Dev Sample PDF');
  const [fileError, setFileError] = useState(null);

  const effectiveUserId = devUserId === '__SIGNED_OUT__' ? null : (devUserId || currentUser?.uid || null);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    try {
      const buf = await file.arrayBuffer();
      setPdfBytes(new Uint8Array(buf));
      setDocId(`dev:${file.name}:${file.size}`);
      setDocTitle(file.name);
    } catch (err) {
      setFileError(err?.message || 'Unable to read file.');
    }
  };

  return (
    <div className="zc-pdf-dev-harness">
      <div className="zc-pdf-dev-banner">
        <strong>DEV-ONLY HARNESS (Standalone PDF Workspace)</strong>
        <label>
          Select PDF:
          <input type="file" accept="application/pdf,.pdf" onChange={handleFileChange} data-testid="dev-pdf-input" />
        </label>
        <label>
          Synthetic UID:
          <select
            value={devUserId}
            onChange={(e) => setDevUserId(e.target.value)}
            data-testid="dev-user-select"
          >
            {currentUser?.uid && <option value={currentUser.uid}>Auth ({currentUser.uid})</option>}
            <option value="dev-synthetic-user-a">dev-synthetic-user-a</option>
            <option value="dev-synthetic-user-b">dev-synthetic-user-b</option>
            <option value="__SIGNED_OUT__">Signed out (null)</option>
          </select>
        </label>
        {fileError && <span role="alert">{fileError}</span>}
      </div>

      <div className="zc-pdf-dev-canvas-wrap">
        <PdfWorkspace
          pdfBytes={pdfBytes}
          documentId={docId}
          documentTitle={docTitle}
          userId={effectiveUserId || null}
          authLoading={loading}
        />
      </div>
    </div>
  );
}

