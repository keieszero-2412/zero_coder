import { envConfig } from '../config/firebase';

const BASE_BANNER_STYLE = {
  position: 'fixed',
  bottom: '12px',
  right: '12px',
  zIndex: 9999,
  pointerEvents: 'none',
  userSelect: 'none',
};

const BASE_PILL_STYLE = {
  padding: '4px 12px',
  borderRadius: '9999px',
  border: '1px solid',
  boxShadow: '0 8px 20px rgba(0, 0, 0, 0.35)',
  fontSize: '12px',
  fontWeight: 600,
  letterSpacing: '0.02em',
  lineHeight: 1.4,
};

export function EnvironmentBanner() {
  if (envConfig.isProduction) {
    return null;
  }

  const isStaging = envConfig.appEnv === 'staging';
  const themeStyle = isStaging
    ? {
        backgroundColor: 'rgba(245, 158, 11, 0.96)',
        color: '#1c1917',
        borderColor: 'rgba(253, 230, 138, 0.9)',
      }
    : {
        backgroundColor: 'rgba(20, 184, 166, 0.96)',
        color: '#042f2e',
        borderColor: 'rgba(153, 246, 228, 0.9)',
      };

  const labelText = `Environment: ${envConfig.label}, Firebase project: ${envConfig.projectId}, Worker: ${envConfig.workerHost}`;

  return (
    <div
      data-testid="environment-banner"
      role="status"
      aria-live="polite"
      aria-label={labelText}
      style={BASE_BANNER_STYLE}
    >
      <div style={{ ...BASE_PILL_STYLE, ...themeStyle }}>
        <span>{envConfig.label}</span>
        <span> ({envConfig.projectId})</span>
        <span style={{ opacity: 0.85 }}> · Worker: {envConfig.workerHost}</span>
      </div>
    </div>
  );
}
