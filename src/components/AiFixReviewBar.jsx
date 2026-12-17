import React from 'react';
import { AlertTriangle, Check, GitCompare, X } from 'lucide-react';
import '../styles/ai-code-staging.css';

export function AiFixReviewBar({
  stagedFix,
  onAccept,
  onReject,
  title = 'Reviewing AI Fix',
  ariaLabel = 'AI Fix Review',
  acceptLabel = 'Accept',
  rejectLabel = 'Reject',
}) {
  if (!stagedFix || !stagedFix.stagedCode) return null;

  const stats = stagedFix.diff?.stats || { added: 0, removed: 0 };
  const diffLines = Array.isArray(stagedFix.diff?.lines) ? stagedFix.diff.lines : [];

  return (
    <div className="zc-ai-review-shell" role="region" aria-label={ariaLabel}>
      <div className="zc-ai-review-bar" data-testid="ai-fix-review-bar">
        <div className="zc-ai-review-meta">
          <span className="zc-ai-review-title">
            <GitCompare size={14} />
            <span>{title}</span>
          </span>
          <span className="zc-ai-review-stats" aria-label="Diff line statistics">
            <span className="zc-ai-stat-add">+{stats.added}</span>
            <span>/</span>
            <span className="zc-ai-stat-rem">-{stats.removed}</span>
          </span>
          {stagedFix.isDestructiveRewrite && (
            <span className="zc-ai-review-warn" data-testid="ai-fix-destructive-warning">
              <AlertTriangle size={12} />
              <span>Large rewrite (&gt;70% removed)</span>
            </span>
          )}
        </div>

        <div className="zc-ai-review-actions">
          <button
            type="button"
            className="zc-ai-review-btn is-accept"
            onClick={onAccept}
            data-testid="ai-fix-accept"
          >
            <Check size={13} />
            <span>{acceptLabel}</span>
          </button>
          <button
            type="button"
            className="zc-ai-review-btn is-reject"
            onClick={onReject}
            data-testid="ai-fix-reject"
          >
            <X size={13} />
            <span>{rejectLabel}</span>
          </button>
        </div>
      </div>

      {diffLines.length > 0 && (
        <div className="zc-ai-diff-preview" data-testid="ai-fix-diff-preview">
          {diffLines.map((line, idx) => {
            const sign = line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';
            const lineNum = line.type === 'removed' ? line.oldLine : (line.newLine ?? line.oldLine ?? '');
            return (
              <div
                key={`${idx}-${line.type}`}
                className={`zc-ai-diff-line is-${line.type}`}
              >
                <span className="zc-ai-diff-gutter">{lineNum}</span>
                <span className="zc-ai-diff-sign">{sign}</span>
                <span>{line.text}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default AiFixReviewBar;
