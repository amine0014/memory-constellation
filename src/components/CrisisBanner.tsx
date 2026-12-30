import { HeartHandshake } from 'lucide-react';
import { CRISIS_GUIDANCE } from '../utils/safety';
import type { CrisisGuidance } from '../types/constellation';

interface CrisisBannerProps {
  guidance?: CrisisGuidance;
  onDismiss?: () => void;
}

export function CrisisBanner({ guidance = CRISIS_GUIDANCE, onDismiss }: CrisisBannerProps) {
  return (
    <div className="crisis-banner" role="alert" aria-live="assertive">
      <h3>
        <HeartHandshake size={18} aria-hidden="true" />
        {guidance.title}
      </h3>
      <p>{guidance.message}</p>
      <ul>
        {guidance.steps.map((step, i) => (
          <li key={i}>
            {step.includes('https://findahelpline.com/') ? (
              <>
                Outside North America, find free, confidential local support at{' '}
                <a href="https://findahelpline.com/" target="_blank" rel="noreferrer">
                  findahelpline.com
                </a>
                .
              </>
            ) : (
              step
            )}
          </li>
        ))}
      </ul>
      {onDismiss && (
        <div>
          <button type="button" className="btn btn-sm" onClick={onDismiss}>
            I understand — return
          </button>
        </div>
      )}
    </div>
  );
}
